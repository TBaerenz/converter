import type {
  ConversionOutput,
  ConversionProgress,
  ConverterModule,
  DetectedFile,
} from '../types/converter';
import { replaceFileExtension } from '../utils/formatBytes';
import { throwIfAborted } from '../utils/workerClient';
import { markWasmEngineLoaded } from '../utils/wasmLoader';

function makeOutputId(prefix: string, idx: number): string {
  return `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
}

interface ZetaInstance {
  FS: {
    writeFile: (path: string, data: Uint8Array) => void;
    readFile: (path: string) => Uint8Array;
    unlink: (path: string) => void;
    mkdir?: (path: string) => void;
  };
  thrPort: {
    postMessage: (msg: unknown) => void;
    onmessage: ((ev: MessageEvent) => void) | null;
  };
}

let zetaPromise: Promise<ZetaInstance> | null = null;

export function resetZetaOfficeInstance(): void {
  zetaPromise = null;
}

/** Ersetzt Zeichen außerhalb von WinAnsi (für pdf-lib StandardFonts), erhält deutsche Umlaute */
function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D|\u201E/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/\u2192/g, '->')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

function wrapTextToWidth(
  text: string,
  font: { widthOfTextAtSize: (t: string, size: number) => number },
  fontSize: number,
  maxWidth: number
): string[] {
  const clean = sanitizeWinAnsi(text).replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
        current = word;
      } else {
        // Sehr langes Wort umbrechen
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, fontSize) > maxWidth) {
            if (chunk) lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function decodeRtfToPlainText(rtf: string): string {
  // Entfernt Steuer-Gruppen wie fonttbl, colortbl, stylesheet, info
  let text = rtf
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return String.fromCharCode(code);
    })
    .replace(/\\u(-?\d+)\??/g, (_, num) => {
      const n = parseInt(num, 10);
      return String.fromCharCode(n < 0 ? n + 65536 : n);
    })
    .replace(/\\par\b|\\line\b/g, '\n')
    .replace(/\\tab\b/g, '  ')
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

async function convertOfficeFallbackToPdf(
  item: DetectedFile,
  abortSignal: AbortSignal
): Promise<{ blob: Blob; detail: string }> {
  throwIfAborted(abortSignal);
  const ext = item.detectedFormat;

  if (ext === 'doc' || ext === 'pptx' || ext === 'odp') {
    throw new Error(
      `Das Format .${ext.toUpperCase()} benötigt die vollständige LibreOffice-WASM-Engine (Cross-Origin Isolation / SharedArrayBuffer). Öffne diese App in einem eigenen Browser-Tab mit aktiven COOP/COEP-Headern oder speichere die Datei als .docx / .xlsx / .ods.`
    );
  }

  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const A4_W = 595.28;
  const A4_H = 841.89;
  const MARGIN = 48;

  if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') {
    const XLSX = await import('xlsx');
    const buf = await item.file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });

    if (wb.SheetNames.length === 0) {
      throw new Error('Die Arbeitsmappe enthält kein Tabellenblatt.');
    }

    for (const sheetName of wb.SheetNames) {
      throwIfAborted(abortSignal);
      const sheet = wb.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
      const colCount = Math.max(1, ...rows.map((r) => r.length));
      const isLandscape = colCount > 5;
      const pageW = isLandscape ? A4_H : A4_W;
      const pageH = isLandscape ? A4_W : A4_H;
      const usableW = pageW - MARGIN * 2;
      const colW = usableW / Math.min(colCount, 12);
      const visibleCols = Math.min(colCount, 12);

      let page = pdfDoc.addPage([pageW, pageH]);
      let y = pageH - MARGIN;

      // Blatt-Titel
      page.drawText(sanitizeWinAnsi(sheetName), {
        x: MARGIN,
        y,
        size: 13,
        font: fontBold,
        color: rgb(0.06, 0.09, 0.16),
      });
      y -= 22;

      const rowHeight = 18;
      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        if (y - rowHeight < MARGIN) {
          page = pdfDoc.addPage([pageW, pageH]);
          y = pageH - MARGIN;
        }
        const row = rows[rIdx] || [];
        const isHeader = rIdx === 0;

        if (isHeader) {
          page.drawRectangle({
            x: MARGIN,
            y: y - rowHeight + 4,
            width: usableW,
            height: rowHeight,
            color: rgb(0.95, 0.96, 0.98),
          });
        }

        for (let cIdx = 0; cIdx < visibleCols; cIdx++) {
          const cellRaw = sanitizeWinAnsi(String(row[cIdx] ?? ''));
          let cellText = cellRaw;
          const activeFont = isHeader ? fontBold : fontRegular;
          while (
            cellText.length > 1 &&
            activeFont.widthOfTextAtSize(cellText, 8.5) > colW - 8
          ) {
            cellText = cellText.slice(0, -1);
          }
          if (cellText.length < cellRaw.length && cellText.length > 2) {
            cellText = cellText.slice(0, -1) + '…';
          }

          page.drawText(sanitizeWinAnsi(cellText), {
            x: MARGIN + cIdx * colW + 4,
            y: y - 9,
            size: 8.5,
            font: activeFont,
            color: rgb(0.12, 0.16, 0.23),
          });
        }

        page.drawLine({
          start: { x: MARGIN, y: y - rowHeight + 4 },
          end: { x: MARGIN + usableW, y: y - rowHeight + 4 },
          thickness: 0.5,
          color: rgb(0.88, 0.9, 0.94),
        });
        y -= rowHeight;
      }
    }

    const bytes = await pdfDoc.save();
    return {
      blob: new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
      detail: 'Lokaler JS-Tabellen-PDF-Export (Standard-Layout)',
    };
  }

  // DOCX oder RTF -> HTML/Text -> A4 PDF
  interface PdfBlock {
    text: string;
    size: number;
    bold: boolean;
    indent: number;
    spaceAfter: number;
  }

  const blocks: PdfBlock[] = [];

  if (ext === 'rtf') {
    const raw = await item.file.text();
    const plain = decodeRtfToPlainText(raw);
    for (const para of plain.split(/\n+/)) {
      if (para.trim()) {
        blocks.push({ text: para.trim(), size: 11, bold: false, indent: 0, spaceAfter: 8 });
      }
    }
  } else {
    // DOCX via mammoth
    const mammoth = await import('mammoth');
    const arrayBuffer = await item.file.arrayBuffer();
    const htmlRes = await mammoth.convertToHtml({ arrayBuffer });
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlRes.value || '<p></p>', 'text/html');

    const walk = (el: Element) => {
      const tag = el.tagName.toLowerCase();
      if (tag === 'h1') {
        blocks.push({ text: el.textContent || '', size: 18, bold: true, indent: 0, spaceAfter: 10 });
      } else if (tag === 'h2') {
        blocks.push({ text: el.textContent || '', size: 15, bold: true, indent: 0, spaceAfter: 8 });
      } else if (tag === 'h3' || tag === 'h4') {
        blocks.push({ text: el.textContent || '', size: 12.5, bold: true, indent: 0, spaceAfter: 6 });
      } else if (tag === 'p') {
        const txt = el.textContent || '';
        if (txt.trim()) {
          blocks.push({ text: txt, size: 10.5, bold: false, indent: 0, spaceAfter: 8 });
        }
      } else if (tag === 'li') {
        const txt = el.textContent || '';
        if (txt.trim()) {
          blocks.push({ text: `* ${txt}`, size: 10.5, bold: false, indent: 14, spaceAfter: 5 });
        }
      } else if (tag === 'tr') {
        const cells = Array.from(el.querySelectorAll('th, td')).map((c) =>
          (c.textContent || '').trim()
        );
        if (cells.some(Boolean)) {
          const isHead = Boolean(el.querySelector('th'));
          blocks.push({
            text: cells.join('   |   '),
            size: 9.5,
            bold: isHead,
            indent: 4,
            spaceAfter: 5,
          });
        }
      } else {
        for (const child of Array.from(el.children)) {
          walk(child);
        }
      }
    };

    walk(doc.body);
  }

  if (blocks.length === 0) {
    blocks.push({
      text: '(Das Dokument enthält keinen extrahierbaren Text.)',
      size: 11,
      bold: false,
      indent: 0,
      spaceAfter: 8,
    });
  }

  let page = pdfDoc.addPage([A4_W, A4_H]);
  let y = A4_H - MARGIN;
  const usableW = A4_W - MARGIN * 2;

  for (const block of blocks) {
    throwIfAborted(abortSignal);
    const activeFont = block.bold ? fontBold : fontRegular;
    const lineHeight = block.size * 1.42;
    const lines = wrapTextToWidth(block.text, activeFont, block.size, usableW - block.indent);

    for (const line of lines) {
      if (y - lineHeight < MARGIN) {
        page = pdfDoc.addPage([A4_W, A4_H]);
        y = A4_H - MARGIN;
      }
      page.drawText(line, {
        x: MARGIN + block.indent,
        y,
        size: block.size,
        font: activeFont,
        color: rgb(0.08, 0.11, 0.18),
      });
      y -= lineHeight;
    }
    y -= block.spaceAfter;
  }

  const pdfBytes = await pdfDoc.save();
  return {
    blob: new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }),
    detail: `Lokaler JS-PDF-Export (${pdfDoc.getPageCount()} Seite${
      pdfDoc.getPageCount() === 1 ? '' : 'n'
    })`,
  };
}

const ZETA_TOTAL_BYTES = 53 * 1024 * 1024; // soffice.wasm (~36 MB) + soffice.data (~16 MB) + soffice.js

async function ensureZetaOffice(
  onProgress: (p: ConversionProgress) => void,
  abortSignal: AbortSignal
): Promise<ZetaInstance> {
  throwIfAborted(abortSignal);

  if (zetaPromise) return zetaPromise;

  onProgress({
    percent: 4,
    stage: 'loading-engine',
    engineName: 'LibreOffice WASM (ZetaJS)',
    loadedBytes: 0,
    totalBytes: ZETA_TOTAL_BYTES,
    message: 'WASM-Engine (LibreOffice / ZetaJS) wird einmalig in den Browser-Cache geladen…',
  });

  zetaPromise = new Promise<ZetaInstance>((resolve, reject) => {
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      settled = true;
      zetaPromise = null;
      reject(new DOMException('Download durch Nutzer abgebrochen.', 'AbortError'));
    };
    abortSignal.addEventListener('abort', onAbort, { once: true });

    const init = async () => {
      try {
        if (!document.getElementById('qtcanvas')) {
          const canvas = document.createElement('canvas');
          canvas.id = 'qtcanvas';
          canvas.style.display = 'none';
          document.body.appendChild(canvas);
        }

        const { ZetaHelperMain } = await import('zetajs/zetaHelper.js');
        if (abortSignal.aborted) return;

        const customBase = (import.meta.env.VITE_ZETAOFFICE_URL as string | undefined) || '';
        const wasmPkg = customBase ? `url:${customBase}` : 'free';
        const workerPath = `${import.meta.env.BASE_URL}zeta-pdf-worker.js`;

        const zHM = new ZetaHelperMain(workerPath, {
          threadJsType: 'module',
          wasmPkg,
          blockPageScroll: false,
        });

        const mod = (zHM as unknown as { Module: { setStatus?: (s: string) => void } }).Module;
        if (mod) {
          mod.setStatus = (status: string) => {
            if (settled || !status) return;
            const match = status.match(/\((\d+)\/(\d+)\)/);
            if (match) {
              const loaded = Number(match[1]);
              const total = Number(match[2]) || ZETA_TOTAL_BYTES;
              const pct = Math.min(95, Math.max(5, Math.round((loaded / total) * 90)));
              onProgress({
                percent: pct,
                stage: 'loading-engine',
                engineName: 'LibreOffice WASM (ZetaJS)',
                loadedBytes: loaded,
                totalBytes: total,
                message: 'Lade LibreOffice WASM-Laufzeit einmalig in den Browser-Cache…',
              });
            }
          };
        }

        const timeout = setTimeout(() => {
          if (settled) return;
          settled = true;
          abortSignal.removeEventListener('abort', onAbort);
          zetaPromise = null;
          reject(new Error('Zeitüberschreitung beim Laden der LibreOffice WASM-Engine.'));
        }, 45000);

        zHM.start(() => {
          const prevHandler = zHM.thrPort.onmessage;
          zHM.thrPort.onmessage = (e: MessageEvent) => {
            if (e.data?.cmd === 'worker_ready') {
              if (settled) return;
              settled = true;
              clearTimeout(timeout);
              abortSignal.removeEventListener('abort', onAbort);
              markWasmEngineLoaded('LibreOffice WASM (ZetaJS)');
              const fs = (zHM as unknown as { FS: ZetaInstance['FS'] }).FS;
              try {
                fs.mkdir?.('/tmp');
              } catch {
                // /tmp existiert bereits
              }
              resolve({
                FS: fs,
                thrPort: zHM.thrPort,
              });
            } else if (prevHandler) {
              prevHandler.call(zHM.thrPort, e);
            }
          };
        });
      } catch (err) {
        if (settled) return;
        settled = true;
        abortSignal.removeEventListener('abort', onAbort);
        zetaPromise = null;
        reject(
          new Error(
            `LibreOffice WASM konnte nicht initialisiert werden: ${
              err instanceof Error ? err.message : 'Unbekannter Fehler'
            }`
          )
        );
      }
    };
    init();
  });

  return zetaPromise;
}

export const officeConverterModules: ConverterModule[] = [
  {
    id: 'office-to-pdf',
    name: 'Office-Dokumente → PDF',
    category: 'documents',
    description:
      'Konvertiert Word (DOCX/DOC/ODT/RTF), Excel (XLSX/XLS/ODS) und PowerPoint (PPTX/ODP) lokal in PDF.',
    techInfo:
      'Unter der Haube: Nutzt wahlweise LibreOffice WebAssembly (ZetaJS, ~53 MB einmalig) für höchste Layouttreue oder den sofortigen JS-PDF-Export (mammoth/xlsx + pdf-lib) komplett ohne Download. Bei Verbindungsproblemen schaltet DOCX/RTF/XLSX/ODS automatisch auf den Offline-JS-Modus um.',
    engineType: 'wasm',
    inputFormats: ['docx', 'doc', 'odt', 'rtf', 'xlsx', 'xls', 'ods', 'pptx', 'odp'],
    inputMimes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
      'application/vnd.oasis.opendocument.text',
      'application/rtf',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'application/vnd.oasis.opendocument.spreadsheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.oasis.opendocument.presentation',
    ],
    inputExtensions: ['docx', 'doc', 'odt', 'rtf', 'xlsx', 'xls', 'ods', 'pptx', 'odp'],
    outputFormats: [
      { id: 'pdf', label: 'PDF-Dokument', extension: 'pdf', mimeType: 'application/pdf' },
    ],
    options: [
      {
        key: 'officePdfEngine',
        label: 'Verarbeitungs-Modus',
        type: 'select',
        defaultValue: 'auto',
        forInputFormats: ['docx', 'rtf', 'xlsx', 'xls', 'ods'],
        options: [
          {
            value: 'auto',
            label: 'Automatisch (LibreOffice WASM + Offline-JS-Fallback)',
          },
          {
            value: 'instant',
            label: 'Sofort-Modus (100 % Offline JS, ohne ~53 MB WASM-Download)',
          },
        ],
      },
    ],
    warningHint:
      typeof window !== 'undefined' && !window.crossOriginIsolated
        ? 'Ohne Cross-Origin-Isolation (z. B. im eingebetteten iFrame) nutzt Word/Excel (DOCX/RTF/XLSX/ODS) automatisch den lokalen JS-PDF-Export.'
        : 'Tipp: Für schnelle Text-/Tabellen-PDFs ohne ~53 MB WASM-Download kannst du oben den „Sofort-Modus (Offline JS)“ wählen.',
    convert: async (files, _targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const canUseZeta = typeof window !== 'undefined' && window.crossOriginIsolated === true;
      const preferInstant = options.officePdfEngine === 'instant';

      const runJsFallbackBatch = async (reasonNote: string) => {
        for (let i = 0; i < files.length; i++) {
          throwIfAborted(abortSignal);
          const item = files[i];
          onProgress({
            percent: Math.round(15 + (i / files.length) * 75),
            stage: 'processing',
            message: `Erzeuge lokales PDF aus ${item.name} (${reasonNote})…`,
          });

          const out = await convertOfficeFallbackToPdf(item, abortSignal);
          results.push({
            id: makeOutputId('officepdf-js', i),
            fileName: replaceFileExtension(item.name, 'pdf'),
            mimeType: 'application/pdf',
            blob: out.blob,
            size: out.blob.size,
            sourceFileName: item.name,
            sourceSize: item.size,
            detail: `${out.detail} · ${reasonNote}`,
          });
        }
        onProgress({ percent: 100, stage: 'finalizing', message: 'PDF-Export abgeschlossen.' });
        return results;
      };

      if (!canUseZeta || preferInstant) {
        return await runJsFallbackBatch(
          preferInstant ? 'Sofort-Modus Offline JS' : 'Lokaler JS-Fallback'
        );
      }

      let zeta: ZetaInstance;
      try {
        zeta = await ensureZetaOffice(onProgress, abortSignal);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        const allFallbackCompatible = files.every((f) =>
          ['docx', 'rtf', 'xlsx', 'xls', 'ods'].includes(f.detectedFormat)
        );
        if (allFallbackCompatible) {
          return await runJsFallbackBatch('Auto-Fallback ohne WASM');
        }
        throw err;
      }

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round(30 + (i / files.length) * 65),
          stage: 'processing',
          message: `Konvertiere ${item.name} in LibreOffice WASM…`,
        });

        const bytes = new Uint8Array(await item.file.arrayBuffer());
        const jobId = `job-${Date.now()}-${i}`;
        const inputPath = `/tmp/${jobId}.${item.detectedFormat}`;
        const outputPath = `/tmp/${jobId}.pdf`;

        zeta.FS.writeFile(inputPath, bytes);

        await new Promise<void>((resolve, reject) => {
          const onAbort = () => reject(new DOMException('Abgebrochen.', 'AbortError'));
          abortSignal.addEventListener('abort', onAbort, { once: true });

          zeta.thrPort.onmessage = (e: MessageEvent) => {
            if (e.data?.jobId !== jobId) return;
            abortSignal.removeEventListener('abort', onAbort);
            if (e.data.cmd === 'convert_done') {
              resolve();
            } else if (e.data.cmd === 'convert_error') {
              reject(new Error(e.data.error || 'Office-zu-PDF-Export fehlgeschlagen.'));
            }
          };

          zeta.thrPort.postMessage({
            cmd: 'convert_to_pdf',
            jobId,
            inputPath,
            outputPath,
            ext: item.detectedFormat,
          });
        });

        const pdfData = zeta.FS.readFile(outputPath);
        const pdfCopy = new Uint8Array(pdfData);
        try {
          zeta.FS.unlink(inputPath);
          zeta.FS.unlink(outputPath);
        } catch {
          // ignore
        }

        const blob = new Blob([pdfCopy], { type: 'application/pdf' });
        results.push({
          id: makeOutputId('officepdf', i),
          fileName: replaceFileExtension(item.name, 'pdf'),
          mimeType: 'application/pdf',
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          detail: 'Exportiert mit LibreOffice WASM',
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'PDF-Export abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'docx-text-formats',
    name: 'Word DOCX → HTML / Markdown / TXT',
    category: 'documents',
    description:
      'Extrahiert strukturierten Text und Formatierungen aus DOCX-Dateien blitzschnell ohne schwere WASM-Engine.',
    techInfo:
      'Unter der Haube: Klassischer DOM- & XML-Parser in JavaScript (mammoth, DOMPurify, Turndown) — läuft sofort offline ohne Download (prüfbar per Flugmodus-Test & F12-Netzwerk-Tab).',
    engineType: 'js',
    inputFormats: ['docx'],
    inputMimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    inputExtensions: ['docx'],
    outputFormats: [
      { id: 'html', label: 'HTML (.html)', extension: 'html', mimeType: 'text/html' },
      { id: 'md', label: 'Markdown (.md)', extension: 'md', mimeType: 'text/markdown' },
      { id: 'txt', label: 'Reintext (.txt)', extension: 'txt', mimeType: 'text/plain' },
    ],
    convert: async (files, targetFormat, _options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const mammoth = await import('mammoth');
      const DOMPurify = (await import('dompurify')).default;
      const TurndownService = (await import('turndown')).default;

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: 'processing',
          message: `Lese DOCX-Struktur aus ${item.name}…`,
        });

        const arrayBuffer = await item.file.arrayBuffer();
        let outputText = '';
        let mimeType = 'text/plain;charset=utf-8';

        if (targetFormat === 'txt') {
          const res = await mammoth.extractRawText({ arrayBuffer });
          outputText = res.value;
          mimeType = 'text/plain;charset=utf-8';
        } else {
          const res = await mammoth.convertToHtml({ arrayBuffer });
          const cleanHtml = DOMPurify.sanitize(res.value);
          if (targetFormat === 'html') {
            outputText = `<!doctype html>\n<html lang="de">\n<head>\n  <meta charset="utf-8" />\n  <title>${item.name}</title>\n</head>\n<body>\n${cleanHtml}\n</body>\n</html>\n`;
            mimeType = 'text/html;charset=utf-8';
          } else {
            const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
            outputText = td.turndown(cleanHtml);
            mimeType = 'text/markdown;charset=utf-8';
          }
        }

        const blob = new Blob([outputText], { type: mimeType });
        results.push({
          id: makeOutputId('docx', i),
          fileName: replaceFileExtension(item.name, targetFormat),
          mimeType,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          textPreview: outputText.slice(0, 5000),
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
];
