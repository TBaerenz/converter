import type {
  ConversionOutput,
  ConverterModule,
} from '../types/converter';
import type { PdfBuildRequest, PdfBuildResponse } from '../workers/pdfWorker';
import { replaceFileExtension } from '../utils/formatBytes';
import { runWorkerTask, throwIfAborted } from '../utils/workerClient';
import { extractRotationParams, rotateBufferInWorker } from './imageConverter';

const createPdfWorker = () =>
  new Worker(new URL('../workers/pdfWorker.ts', import.meta.url), { type: 'module' });

let pdfJsConfigured = false;
async function getPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfJsConfigured) {
    const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
    pdfJsConfigured = true;
  }
  return pdfjs;
}

function makeOutputId(prefix: string, idx: number): string {
  return `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
}

export const pdfConverterModules: ConverterModule[] = [
  {
    id: 'pdf-from-images',
    name: 'Bilder → PDF (Mehrseitig)',
    category: 'documents',
    description:
      'Fügt ein oder mehrere JPG-, PNG- oder WebP-Bilder in ein mehrseitiges PDF-Dokument zusammen.',
    techInfo: 'Erstellt die PDF-Struktur direkt im Web Worker via pdf-lib.',
    engineType: 'js',
    inputFormats: ['jpg', 'png', 'webp'],
    inputMimes: ['image/jpeg', 'image/png', 'image/webp'],
    inputExtensions: ['jpg', 'jpeg', 'png', 'webp'],
    outputFormats: [
      { id: 'pdf', label: 'PDF-Dokument', extension: 'pdf', mimeType: 'application/pdf' },
    ],
    supportsMultiFileMerge: true,
    options: [
      {
        key: 'pageMode',
        label: 'Seitenformat',
        type: 'select',
        defaultValue: 'a4',
        options: [
          { value: 'a4', label: 'DIN A4 mit Rand (automatische Ausrichtung)' },
          { value: 'original', label: 'Originalgröße des jeweiligen Bildes' },
        ],
      },
    ],
    convert: async (files, _targetFormat, options, onProgress, abortSignal) => {
      throwIfAborted(abortSignal);
      onProgress({
        percent: 15,
        stage: 'processing',
        message: `Bereite ${files.length} Bild(er) für das PDF vor…`,
      });

      const pageMode = (options.pageMode === 'original' ? 'original' : 'a4') as 'original' | 'a4';
      const rot = extractRotationParams(options);
      const images: PdfBuildRequest['images'] = [];
      const transferables: Transferable[] = [];

      for (const item of files) {
        throwIfAborted(abortSignal);
        let buf = await item.file.arrayBuffer();
        let fmt = item.detectedFormat as 'png' | 'jpg' | 'webp';

        if (rot.enabled) {
          const targetPdfImgFmt = fmt === 'jpg' ? 'jpg' : 'png';
          const rotated = await rotateBufferInWorker({
            buffer: buf,
            sourceFormat: fmt,
            targetFormat: targetPdfImgFmt,
            angleDeg: rot.angleDeg,
            cropMode: rot.cropMode,
            background: rot.background === 'transparent' && targetPdfImgFmt === 'jpg' ? 'white' : rot.background,
            quality: 92,
            abortSignal,
          });
          buf = rotated.buffer;
          fmt = targetPdfImgFmt;
        }

        transferables.push(buf);
        images.push({
          buffer: buf,
          format: fmt,
          name: item.name,
        });
      }

      onProgress({
        percent: 55,
        stage: 'processing',
        message: 'Erzeuge PDF-Seiten im Web Worker…',
      });

      const res = await runWorkerTask<PdfBuildRequest, PdfBuildResponse>(
        createPdfWorker,
        {
          id: `pdf-build-${Date.now()}`,
          images,
          pageMode,
        },
        transferables,
        abortSignal
      );

      const totalSourceSize = files.reduce((sum, f) => sum + f.size, 0);
      const outName =
        files.length === 1
          ? replaceFileExtension(files[0].name, 'pdf')
          : `bilder-sammlung-${files.length}-seiten.pdf`;

      const blob = new Blob([res.buffer], { type: 'application/pdf' });
      onProgress({ percent: 100, stage: 'finalizing', message: 'PDF erstellt.' });

      return [
        {
          id: makeOutputId('img2pdf', 0),
          fileName: outName,
          mimeType: 'application/pdf',
          blob,
          size: blob.size,
          sourceFileName: files.map((f) => f.name).join(', '),
          sourceSize: totalSourceSize,
          detail: `${res.pageCount} Seite${res.pageCount === 1 ? '' : 'n'} (${
            pageMode === 'a4' ? 'DIN A4' : 'Originalgröße'
          })`,
        },
      ];
    },
  },
  {
    id: 'pdf-to-images',
    name: 'PDF → Einzelbilder (PNG / JPG / WebP)',
    category: 'documents',
    description:
      'Rendert jede PDF-Seite als eigenständiges, hochauflösendes Bild (ohne ZIP-Zwang, jede Seite einzeln herunterladbar).',
    techInfo:
      'Unter der Haube: Browser-eigener PDF.js-Renderer (Mozilla) als lokaler Web Worker. Rendert jede Seite direkt im RAM — prüfbar per Flugmodus-Test & F12-Netzwerk-Tab.',
    engineType: 'wasm',
    inputFormats: ['pdf'],
    inputMimes: ['application/pdf'],
    inputExtensions: ['pdf'],
    outputFormats: [
      { id: 'png', label: 'PNG', extension: 'png', mimeType: 'image/png' },
      { id: 'jpg', label: 'JPG', extension: 'jpg', mimeType: 'image/jpeg' },
      { id: 'webp', label: 'WebP', extension: 'webp', mimeType: 'image/webp' },
    ],
    options: [
      {
        key: 'pdfScale',
        label: 'Auflösung / Skalierung (DPI)',
        type: 'select',
        defaultValue: 2,
        options: [
          { value: 1, label: '1× (~72 DPI, schnell & kompakt)' },
          { value: 2, label: '2× (~144 DPI, scharf & empfohlen)' },
          { value: 3, label: '3× (~216 DPI, Druckqualität)' },
        ],
      },
      {
        key: 'quality',
        label: 'Bildqualität',
        type: 'range',
        defaultValue: 90,
        min: 30,
        max: 100,
        step: 5,
        unit: '%',
        forOutputFormats: ['jpg', 'webp'],
      },
    ],
    convert: async (files, targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const scale = Number(options.pdfScale ?? 2);
      const quality = Number(options.quality ?? 90) / 100;
      const mime =
        targetFormat === 'jpg'
          ? 'image/jpeg'
          : targetFormat === 'webp'
          ? 'image/webp'
          : 'image/png';

      onProgress({
        percent: 8,
        stage: 'loading-engine',
        message: 'PDF.js-Renderer wird einmalig geladen…',
      });
      const pdfjs = await getPdfJs();

      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        throwIfAborted(abortSignal);
        const item = files[fIdx];
        const data = new Uint8Array(await item.file.arrayBuffer());

        let loadingTask: ReturnType<typeof pdfjs.getDocument>;
        let pdfDoc: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;
        try {
          loadingTask = pdfjs.getDocument({ data });
          pdfDoc = await loadingTask.promise;
        } catch {
          throw new Error(
            `Die PDF-Datei "${item.name}" ist beschädigt oder passwortgeschützt.`
          );
        }

        const numPages = pdfDoc.numPages;
        const baseName = item.name.replace(/\.pdf$/i, '');

        try {
          for (let pageNum = 1; pageNum <= numPages; pageNum++) {
            throwIfAborted(abortSignal);
            const overallPct = Math.round(
              15 + ((fIdx + (pageNum - 1) / numPages) / files.length) * 80
            );
            onProgress({
              percent: overallPct,
              stage: 'processing',
              message: `${item.name}: Rendere Seite ${pageNum} von ${numPages}…`,
            });

            const page = await pdfDoc.getPage(pageNum);
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas-Kontext nicht verfügbar.');

            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            await page.render({ canvasContext: ctx, viewport, canvas }).promise;

            const blob = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error('Seite konnte nicht exportiert werden.'))),
                mime,
                targetFormat === 'png' ? undefined : quality
              );
            });

            const pagePad = String(pageNum).padStart(String(numPages).length, '0');
            results.push({
              id: makeOutputId('pdfimg', results.length),
              fileName: `${baseName}-seite-${pagePad}.${targetFormat}`,
              mimeType: mime,
              blob,
              size: blob.size,
              sourceFileName: item.name,
              sourceSize: item.size,
              detail: `Seite ${pageNum} von ${numPages} · ${canvas.width} × ${canvas.height} px`,
            });

            page.cleanup();
          }
        } finally {
          await loadingTask.destroy();
        }
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Alle Seiten gerendert.' });
      return results;
    },
  },
  {
    id: 'pdf-to-text',
    name: 'PDF → Reintext (TXT)',
    category: 'documents',
    description: 'Extrahiert den gesamten durchsuchbaren Text aus PDF-Dateien seitenweise als TXT.',
    techInfo: 'Verwendet pdfjs-dist Text-Layer-Extraktion lokal im Browser.',
    engineType: 'js',
    inputFormats: ['pdf'],
    inputMimes: ['application/pdf'],
    inputExtensions: ['pdf'],
    outputFormats: [
      { id: 'txt', label: 'Reintext (.txt)', extension: 'txt', mimeType: 'text/plain' },
    ],
    convert: async (files, _targetFormat, _options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      onProgress({
        percent: 10,
        stage: 'loading-engine',
        message: 'PDF-Text-Engine wird geladen…',
      });
      const pdfjs = await getPdfJs();

      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        throwIfAborted(abortSignal);
        const item = files[fIdx];
        const data = new Uint8Array(await item.file.arrayBuffer());

        let loadingTask: ReturnType<typeof pdfjs.getDocument>;
        let pdfDoc: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;
        try {
          loadingTask = pdfjs.getDocument({ data });
          pdfDoc = await loadingTask.promise;
        } catch {
          throw new Error(
            `Die PDF-Datei "${item.name}" ist beschädigt oder passwortgeschützt.`
          );
        }

        const chunks: string[] = [];
        try {
          for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
            throwIfAborted(abortSignal);
            onProgress({
              percent: Math.round(15 + (pageNum / pdfDoc.numPages) * 80),
              stage: 'processing',
              message: `${item.name}: Lese Seite ${pageNum}/${pdfDoc.numPages}…`,
            });
            const page = await pdfDoc.getPage(pageNum);
            const content = await page.getTextContent();
            const textLines: string[] = [];
            let lastY: number | null = null;
            for (const textItem of content.items) {
              if ('str' in textItem) {
                const y = Array.isArray(textItem.transform) ? textItem.transform[5] : null;
                if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
                  textLines.push('\n');
                } else if (textLines.length > 0 && !textLines[textLines.length - 1].endsWith('\n')) {
                  textLines.push(' ');
                }
                textLines.push(textItem.str);
                if (y !== null) lastY = y;
              }
            }
            chunks.push(`--- Seite ${pageNum} ---\n${textLines.join('').trim()}`);
            page.cleanup();
          }
        } finally {
          await loadingTask.destroy();
        }

        const fullText = chunks.join('\n\n').trim() || '(Kein auslesbarer Text in diesem PDF gefunden — evtl. reiner Scan.)';
        const blob = new Blob([fullText], { type: 'text/plain;charset=utf-8' });
        results.push({
          id: makeOutputId('pdftxt', fIdx),
          fileName: replaceFileExtension(item.name, 'txt'),
          mimeType: 'text/plain;charset=utf-8',
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          textPreview: fullText.slice(0, 6000),
          detail: `${pdfDoc.numPages} Seite${pdfDoc.numPages === 1 ? '' : 'n'} extrahiert`,
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Textextraktion abgeschlossen.' });
      return results;
    },
  },
];
