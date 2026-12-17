import { fileTypeFromBuffer } from 'file-type';
import type { DetectedFile } from '../types/converter';
import { formatBytesHex } from './formatBytes';

const FORMAT_LABELS: Record<string, { label: string; mime: string }> = {
  png: { label: 'PNG-Bild', mime: 'image/png' },
  jpg: { label: 'JPEG-Bild', mime: 'image/jpeg' },
  webp: { label: 'WebP-Bild', mime: 'image/webp' },
  avif: { label: 'AVIF-Bild', mime: 'image/avif' },
  bmp: { label: 'BMP-Bitmap', mime: 'image/bmp' },
  gif: { label: 'GIF-Bild', mime: 'image/gif' },
  heic: { label: 'HEIC / HEIF (Apple)', mime: 'image/heic' },
  tiff: { label: 'TIFF-Bild', mime: 'image/tiff' },
  svg: { label: 'SVG-Vektorgrafik', mime: 'image/svg+xml' },
  ico: { label: 'ICO-Icon', mime: 'image/x-icon' },
  pdf: { label: 'PDF-Dokument', mime: 'application/pdf' },
  docx: { label: 'Word-Dokument (DOCX)', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  doc: { label: 'Word-Dokument (DOC)', mime: 'application/msword' },
  odt: { label: 'OpenDocument Text (ODT)', mime: 'application/vnd.oasis.opendocument.text' },
  rtf: { label: 'Rich Text Format (RTF)', mime: 'application/rtf' },
  xlsx: { label: 'Excel-Tabelle (XLSX)', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  xls: { label: 'Excel-Tabelle (XLS)', mime: 'application/vnd.ms-excel' },
  ods: { label: 'OpenDocument Tabelle (ODS)', mime: 'application/vnd.oasis.opendocument.spreadsheet' },
  pptx: { label: 'PowerPoint (PPTX)', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  odp: { label: 'OpenDocument Präsentation (ODP)', mime: 'application/vnd.oasis.opendocument.presentation' },
  csv: { label: 'CSV-Tabelle', mime: 'text/csv' },
  tsv: { label: 'TSV-Tabelle', mime: 'text/tab-separated-values' },
  json: { label: 'JSON-Daten', mime: 'application/json' },
  yaml: { label: 'YAML-Konfiguration', mime: 'application/yaml' },
  xml: { label: 'XML-Dokument', mime: 'application/xml' },
  toml: { label: 'TOML-Konfiguration', mime: 'application/toml' },
  md: { label: 'Markdown-Dokument', mime: 'text/markdown' },
  html: { label: 'HTML-Dokument', mime: 'text/html' },
  txt: { label: 'Text / Base64', mime: 'text/plain' },
  base64: { label: 'Base64 / Data-URL', mime: 'text/plain' },
  mp4: { label: 'MP4-Video', mime: 'video/mp4' },
  webm: { label: 'WebM-Video', mime: 'video/webm' },
  mov: { label: 'QuickTime MOV-Video', mime: 'video/quicktime' },
  mkv: { label: 'Matroska MKV-Video', mime: 'video/x-matroska' },
  mp3: { label: 'MP3-Audio', mime: 'audio/mpeg' },
  wav: { label: 'WAV-Audio', mime: 'audio/wav' },
  ogg: { label: 'OGG-Audio', mime: 'audio/ogg' },
  flac: { label: 'FLAC-Audio', mime: 'audio/flac' },
  aac: { label: 'AAC-Audio', mime: 'audio/aac' },
  m4a: { label: 'M4A-Audio', mime: 'audio/mp4' },
  ttf: { label: 'TrueType-Schrift (TTF)', mime: 'font/ttf' },
  otf: { label: 'OpenType-Schrift (OTF)', mime: 'font/otf' },
  woff: { label: 'WOFF-Webfont', mime: 'font/woff' },
  woff2: { label: 'WOFF2-Webfont', mime: 'font/woff2' },
};

const EXTENSION_ALIASES: Record<string, string> = {
  jpeg: 'jpg',
  jpe: 'jpg',
  heif: 'heic',
  tif: 'tiff',
  yml: 'yaml',
  markdown: 'md',
  htm: 'html',
  b64: 'base64',
};

export function normalizeFormatKey(extOrKey: string): string {
  const clean = extOrKey.toLowerCase().replace(/^\./, '').trim();
  return EXTENSION_ALIASES[clean] ?? clean;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx <= 0) return '';
  return normalizeFormatKey(name.slice(idx + 1));
}

function isLikelyTextBuffer(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.length, 4096);
  if (sampleLen === 0) return true;
  let suspicious = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) return false; // Null-Byte deutet auf Binärdatei (außer UTF-16, hier selten)
    if (b < 0x09 || (b > 0x0d && b < 0x20)) {
      suspicious++;
    }
  }
  return suspicious / sampleLen < 0.05;
}

function detectContainerOfficeFormat(bytes: Uint8Array, extHint: string): string | null {
  // Inspect ASCII strings inside ZIP local file headers / central directory
  const scanLen = Math.min(bytes.length, 65536);
  const ascii = new TextDecoder('latin1').decode(bytes.subarray(0, scanLen));

  if (ascii.includes('application/vnd.oasis.opendocument.text')) return 'odt';
  if (ascii.includes('application/vnd.oasis.opendocument.spreadsheet')) return 'ods';
  if (ascii.includes('application/vnd.oasis.opendocument.presentation')) return 'odp';
  if (ascii.includes('word/document.xml') || ascii.includes('word/')) return 'docx';
  if (ascii.includes('xl/workbook.xml') || ascii.includes('xl/worksheets/')) return 'xlsx';
  if (ascii.includes('ppt/presentation.xml') || ascii.includes('ppt/slides/')) return 'pptx';

  if (['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'].includes(extHint)) {
    return extHint;
  }
  return null;
}

function detectTextBasedFormat(text: string, extHint: string): string {
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();

  // 1. Data-URL für Bilder
  if (/^data:image\/(png|jpeg|jpg|webp|avif|bmp|gif|svg\+xml);base64,/i.test(trimmed)) {
    return 'base64';
  }

  // 2. SVG
  if (
    /^<svg[\s>]/i.test(trimmed) ||
    (/^<\?xml[\s\S]{0,400}<svg[\s>]/i.test(trimmed))
  ) {
    return 'svg';
  }

  // 3. HTML
  if (
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed) ||
    (/^<(head|body|div|p|h1|h2|table|section|article|main)[\s>]/i.test(trimmed) &&
      /<\/(html|body|div|p|h1|h2|table|section|article|main)>/i.test(trimmed))
  ) {
    return 'html';
  }

  // 4. XML
  if (/^<\?xml[\s?]/i.test(trimmed) || (/^<[a-zA-Z_][\w:-]*(\s|>)/.test(trimmed) && extHint === 'xml')) {
    return 'xml';
  }

  // 5. RTF
  if (/^\{\\rtf1/i.test(trimmed)) {
    return 'rtf';
  }

  // 6. JSON
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    ((trimmed.startsWith('{') || trimmed.startsWith('[')) && extHint === 'json')
  ) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      if (extHint === 'json') return 'json';
    }
  }

  // 7. Reines Base64 von Bild-Signatur (z. B. iVBORw0KGgo = PNG, /9j/ = JPEG, UklGR = WebP)
  const compactB64 = trimmed.replace(/\s+/g, '');
  if (
    compactB64.length >= 32 &&
    /^[A-Za-z0-9+/=]+$/.test(compactB64.slice(0, 200)) &&
    (compactB64.startsWith('iVBORw0KGgo') ||
      compactB64.startsWith('/9j/') ||
      compactB64.startsWith('UklGR') ||
      compactB64.startsWith('Qk') ||
      extHint === 'base64')
  ) {
    return 'base64';
  }

  // 8. Respektiere eindeutige Text-Endungen, wenn Inhalt plausibel
  if (['csv', 'tsv', 'yaml', 'toml', 'md', 'xml', 'json', 'html', 'svg', 'txt'].includes(extHint)) {
    return extHint;
  }

  // 9. Heuristik für CSV / TSV / YAML / TOML / Markdown
  const lines = trimmed.split(/\r?\n/).slice(0, 10).filter((l) => l.trim().length > 0);
  if (lines.length >= 2) {
    const tabCounts = lines.map((l) => (l.match(/\t/g) ?? []).length);
    if (tabCounts[0] >= 1 && tabCounts.every((c) => c === tabCounts[0])) {
      return 'tsv';
    }
    const semiCounts = lines.map((l) => (l.match(/;/g) ?? []).length);
    if (semiCounts[0] >= 1 && semiCounts.every((c) => c === semiCounts[0])) {
      return 'csv';
    }
    const commaCounts = lines.map((l) => (l.match(/,/g) ?? []).length);
    if (commaCounts[0] >= 1 && commaCounts.every((c) => c === commaCounts[0])) {
      return 'csv';
    }
  }

  if (/^\[[a-zA-Z0-9_.-]+\]\s*$/m.test(trimmed) && /^[a-zA-Z0-9_-]+\s*=\s*.+$/m.test(trimmed)) {
    return 'toml';
  }

  if (/^(#{1,6}\s+.+|[-*]\s+.+|```)/m.test(trimmed)) {
    return 'md';
  }

  if (/^[a-zA-Z0-9_-]+:\s+.+$/m.test(trimmed)) {
    return 'yaml';
  }

  return 'txt';
}

function detectCustomMagicBytes(bytes: Uint8Array, extHint: string): string | null {
  if (bytes.length < 4) return null;

  // BMP: 42 4D ("BM")
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'bmp';

  // ICO: 00 00 01 00
  if (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) {
    return 'ico';
  }

  // PDF: "%PDF-"
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  ) {
    return 'pdf';
  }

  // OLE2 Compound Binary (DOC, XLS, PPT): D0 CF 11 E0 A1 B1 1A E1
  if (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  ) {
    if (extHint === 'xls') return 'xls';
    return 'doc';
  }

  // WOFF: 77 4F 46 46 ("wOFF")
  if (bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x46) {
    return 'woff';
  }

  // WOFF2: 77 4F 46 32 ("wOF2")
  if (bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x32) {
    return 'woff2';
  }

  // OTF: 4F 54 54 4F ("OTTO")
  if (bytes[0] === 0x4f && bytes[1] === 0x54 && bytes[2] === 0x54 && bytes[3] === 0x4f) {
    return 'otf';
  }

  // TTF: 00 01 00 00 oder "true"
  if (
    (bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) ||
    (bytes[0] === 0x74 && bytes[1] === 0x72 && bytes[2] === 0x75 && bytes[3] === 0x65)
  ) {
    return 'ttf';
  }

  // TIFF: II*\0 (49 49 2A 00) oder MM\0* (4D 4D 00 2A)
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  ) {
    return 'tiff';
  }

  // ZIP-basierte Office-Container: 50 4B 03 04
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return detectContainerOfficeFormat(bytes, extHint);
  }

  return null;
}

export async function analyzeFile(file: File): Promise<DetectedFile> {
  const headSlice = file.slice(0, 65536);
  const buffer = await headSlice.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const extHint = getFileExtension(file.name);
  const signatureHint = bytes.length > 0 ? formatBytesHex(bytes, 8) : 'Leer (0 B)';

  let detectedFormat = '';
  let detectedMime = file.type || 'application/octet-stream';
  let detectionMethod: DetectedFile['detectionMethod'] = 'extension-fallback';

  // Schritt 1: file-type Bibliothek auf Binär-Header
  try {
    const ft = await fileTypeFromBuffer(bytes);
    if (ft) {
      let ext = normalizeFormatKey(ft.ext);
      // ISO Base Media (ftyp): Unterscheide MP4 vs MOV vs M4A vs HEIC vs AVIF
      if (ext === 'mov' || ft.mime === 'video/quicktime') ext = 'mov';
      if (ext === 'm4a' || ft.mime === 'audio/mp4') ext = 'm4a';
      if (ext === 'heif') ext = 'heic';
      if (ext === 'zip') {
        const office = detectContainerOfficeFormat(bytes, extHint);
        if (office) ext = office;
      }
      if (ext !== 'zip') {
        detectedFormat = ext;
        detectedMime = ft.mime;
        detectionMethod = 'magic-bytes';
      }
    }
  } catch {
    // Fallback auf eigene Magic-Byte-Prüfung
  }

  // Schritt 2: Eigene Magic-Bytes (Office, Fonts, BMP, ICO, PDF, RTF, etc.)
  if (!detectedFormat) {
    const custom = detectCustomMagicBytes(bytes, extHint);
    if (custom) {
      detectedFormat = custom;
      detectionMethod = 'magic-bytes';
    }
  }

  // Schritt 3: Textbasierte Heuristik (SVG, JSON, YAML, XML, TOML, CSV, TSV, MD, HTML, Base64)
  if (!detectedFormat && isLikelyTextBuffer(bytes)) {
    const textSample = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    detectedFormat = detectTextBasedFormat(textSample, extHint);
    detectionMethod = 'content-heuristic';
  }

  // Schritt 4: Dateiendungs-Fallback
  if (!detectedFormat) {
    detectedFormat = extHint || 'unknown';
    detectionMethod = 'extension-fallback';
  }

  const info = FORMAT_LABELS[detectedFormat];
  const detectedLabel = info?.label ?? (detectedFormat !== 'unknown' ? detectedFormat.toUpperCase() : 'Unbekanntes Format');
  if (info?.mime) {
    detectedMime = info.mime;
  }

  // Prüfe Abweichung zwischen Dateiendung und echtem Magic-Byte-Typ
  const compatibleExtPairs: Record<string, string[]> = {
    jpg: ['jpg', 'jpeg', 'jpe'],
    heic: ['heic', 'heif'],
    tiff: ['tiff', 'tif'],
    yaml: ['yaml', 'yml'],
    md: ['md', 'markdown'],
    html: ['html', 'htm'],
    base64: ['txt', 'b64', 'base64'],
    m4a: ['m4a', 'aac', 'mp4'],
    aac: ['aac', 'm4a'],
  };

  let extensionMismatch = false;
  if (extHint && detectedFormat !== 'unknown' && detectionMethod === 'magic-bytes') {
    const allowed = compatibleExtPairs[detectedFormat] ?? [detectedFormat];
    if (!allowed.includes(extHint)) {
      extensionMismatch = true;
    }
  }

  return {
    id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    name: file.name,
    size: file.size,
    detectedFormat,
    detectedMime,
    detectedLabel,
    detectionMethod,
    signatureHint,
    extensionMismatch,
  };
}
