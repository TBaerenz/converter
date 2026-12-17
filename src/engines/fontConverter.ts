import type { ConversionOutput, ConverterModule } from '../types/converter';
import type { FontWorkerRequest, FontWorkerResponse } from '../workers/fontWorker';
import { formatSizeDelta, replaceFileExtension } from '../utils/formatBytes';
import { runWorkerTask, throwIfAborted } from '../utils/workerClient';
import { markWasmEngineLoaded } from '../utils/wasmLoader';

const createFontWorker = () =>
  new Worker(new URL('../workers/fontWorker.ts', import.meta.url), { type: 'module' });

function makeOutputId(prefix: string, idx: number): string {
  return `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
}

export const fontConverterModules: ConverterModule[] = [
  {
    id: 'fonts-webfont',
    name: 'Schriften & Webfonts (TTF ↔ OTF ↔ WOFF ↔ WOFF2)',
    category: 'fonts',
    description:
      'Konvertiert Desktop- und Webfonts inklusive Brotli-Kompression für WOFF2 und zeigt die Dateigrößen-Ersparnis an.',
    techInfo:
      'Unter der Haube: Kombiniert reines JavaScript (fonteditor-core) mit Googles Brotli-Kompression als WebAssembly (wawoff2) im Web Worker — vollständig lokal und offlinefähig.',
    engineType: 'wasm',
    inputFormats: ['ttf', 'otf', 'woff', 'woff2'],
    inputMimes: ['font/ttf', 'font/otf', 'font/woff', 'font/woff2'],
    inputExtensions: ['ttf', 'otf', 'woff', 'woff2'],
    outputFormats: [
      { id: 'woff2', label: 'WOFF2 (Webfont, kleinste Größe)', extension: 'woff2', mimeType: 'font/woff2' },
      { id: 'woff', label: 'WOFF (Webfont)', extension: 'woff', mimeType: 'font/woff' },
      { id: 'ttf', label: 'TTF (TrueType)', extension: 'ttf', mimeType: 'font/ttf' },
      { id: 'otf', label: 'OTF (OpenType)', extension: 'otf', mimeType: 'font/otf' },
    ],
    convert: async (files, targetFormat, _options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 85) + 10,
          stage: i === 0 ? 'loading-engine' : 'processing',
          message:
            i === 0
              ? `Font-WASM-Engine wird geladen und konvertiert ${item.name}…`
              : `Konvertiere Schrift ${item.name}…`,
        });

        const buf = await item.file.arrayBuffer();
        const res = await runWorkerTask<FontWorkerRequest, FontWorkerResponse>(
          createFontWorker,
          {
            id: `font-${i}-${Date.now()}`,
            buffer: buf,
            sourceFormat: item.detectedFormat as 'ttf' | 'otf' | 'woff' | 'woff2',
            targetFormat: targetFormat as 'ttf' | 'otf' | 'woff' | 'woff2',
          },
          [buf],
          abortSignal
        );

        const blob = new Blob([res.buffer], { type: res.mimeType });
        const delta = formatSizeDelta(item.size, blob.size);
        if (targetFormat === 'woff2' || item.detectedFormat === 'woff2') {
          markWasmEngineLoaded('WOFF2 Brotli WASM');
        }

        results.push({
          id: makeOutputId('font', i),
          fileName: replaceFileExtension(item.name, targetFormat),
          mimeType: res.mimeType,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          detail: `${item.detectedFormat.toUpperCase()} → ${targetFormat.toUpperCase()} · ${delta.label}`,
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Schriftkonvertierung abgeschlossen.' });
      return results;
    },
  },
];
