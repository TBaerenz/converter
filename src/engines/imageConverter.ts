import type {
  ConversionOptions,
  ConversionOutput,
  ConversionProgress,
  ConverterModule,
  DetectedFile,
} from '../types/converter';
import type { ImageWorkerRequest, ImageWorkerResponse } from '../workers/imageWorker';
import type { HeicWorkerRequest, HeicWorkerResponse } from '../workers/heicWorker';
import { replaceFileExtension } from '../utils/formatBytes';
import { runWorkerTask, throwIfAborted } from '../utils/workerClient';
import type { RotationBackground, RotationCropMode } from '../utils/imageRotationMath';

const createImageWorker = () =>
  new Worker(new URL('../workers/imageWorker.ts', import.meta.url), { type: 'module' });

const createHeicWorker = () =>
  new Worker(new URL('../workers/heicWorker.ts', import.meta.url), { type: 'module' });

function makeOutputId(prefix: string, idx: number): string {
  return `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
}

export const ROTATABLE_CONVERSION_MODULES = new Set([
  'image-raster',
  'image-heic',
  'image-tiff',
  'image-svg',
  'image-ico',
  'pdf-from-images',
]);

export function extractRotationParams(options: ConversionOptions): {
  enabled: boolean;
  angleDeg: number;
  cropMode: RotationCropMode;
  background: RotationBackground;
} {
  const enabled = Boolean(options.rotateEnabled);
  const rawAngle = Number(options.rotateAngle ?? 0);
  const angleDeg = enabled && Number.isFinite(rawAngle) ? rawAngle : 0;
  const cropMode: RotationCropMode = options.rotateCropMode === 'crop' ? 'crop' : 'fit';
  const background: RotationBackground =
    options.rotateBackground === 'white' || options.rotateBackground === 'black'
      ? options.rotateBackground
      : 'transparent';
  return {
    enabled: enabled && Math.abs(angleDeg) >= 1e-4,
    angleDeg,
    cropMode,
    background,
  };
}

export async function rotateBufferInWorker(params: {
  buffer: ArrayBuffer;
  sourceFormat: string;
  targetFormat: 'png' | 'jpg' | 'webp' | 'avif' | 'bmp';
  angleDeg: number;
  cropMode: RotationCropMode;
  background: RotationBackground;
  quality: number;
  abortSignal: AbortSignal;
}): Promise<{ buffer: ArrayBuffer; mimeType: string; detail?: string }> {
  const res = await runWorkerTask<ImageWorkerRequest, ImageWorkerResponse>(
    createImageWorker,
    {
      id: `rotate-opt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mode: 'rotate',
      buffer: params.buffer,
      sourceFormat: params.sourceFormat,
      targetFormat: params.targetFormat,
      angleDeg: params.angleDeg,
      cropMode: params.cropMode,
      background: params.background,
      quality: params.quality,
    },
    [params.buffer],
    params.abortSignal
  );
  return { buffer: res.buffer, mimeType: res.mimeType, detail: res.detail };
}

/** SVG-Abmessungen aus width/height/viewBox ermitteln und sicher auf Canvas rendern */
async function renderSvgToRaster(
  file: File,
  targetFormat: 'png' | 'jpg' | 'webp' | 'ico',
  options: { scale: number; maxWidth: number; quality: number },
  abortSignal: AbortSignal
): Promise<{ blob: Blob; detail: string }> {
  throwIfAborted(abortSignal);
  const svgText = await file.text();
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.documentElement;
  if (!svgEl || svgEl.nodeName.toLowerCase() !== 'svg') {
    throw new Error('Die Datei enthält kein gültiges SVG-Dokument.');
  }

  let baseW = parseFloat(svgEl.getAttribute('width') || '0');
  let baseH = parseFloat(svgEl.getAttribute('height') || '0');
  const viewBox = svgEl.getAttribute('viewBox');
  if ((!baseW || !baseH) && viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      baseW = baseW || parts[2];
      baseH = baseH || parts[3];
    }
  }
  if (!baseW || !baseH) {
    baseW = 512;
    baseH = 512;
  }

  let targetW = Math.round(baseW * options.scale);
  let targetH = Math.round(baseH * options.scale);
  if (options.maxWidth > 0) {
    const ratio = options.maxWidth / baseW;
    targetW = Math.round(options.maxWidth);
    targetH = Math.max(1, Math.round(baseH * ratio));
  }
  targetW = Math.min(8192, Math.max(16, targetW));
  targetH = Math.min(8192, Math.max(16, targetH));

  svgEl.setAttribute('width', String(targetW));
  svgEl.setAttribute('height', String(targetH));
  const serialized = new XMLSerializer().serializeToString(svgEl);
  const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('SVG konnte nicht im Browser gerendert werden.'));
      image.src = svgUrl;
    });
    throwIfAborted(abortSignal);

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas-Kontext nicht verfügbar.');

    if (targetFormat === 'jpg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const mime =
      targetFormat === 'jpg'
        ? 'image/jpeg'
        : targetFormat === 'webp'
        ? 'image/webp'
        : 'image/png';
    const q = Math.min(1, Math.max(0.1, options.quality / 100));

    const rasterBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Rasterbild konnte nicht exportiert werden.'))),
        mime,
        mime === 'image/png' ? undefined : q
      );
    });

    if (targetFormat === 'ico') {
      // Gerendertes hochauflösendes PNG an imageWorker zur Multi-Size-ICO-Erstellung übergeben
      const buf = await rasterBlob.arrayBuffer();
      const res = await runWorkerTask<ImageWorkerRequest, ImageWorkerResponse>(
        createImageWorker,
        { id: `svg-ico-${Date.now()}`, mode: 'ico', buffer: buf, sourceFormat: 'png' },
        [buf],
        abortSignal
      );
      return {
        blob: new Blob([res.buffer], { type: res.mimeType }),
        detail: res.detail || 'Multi-Size ICO (16, 32, 48, 256 px)',
      };
    }

    return { blob: rasterBlob, detail: `${targetW} × ${targetH} px` };
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export const imageConverterModules: ConverterModule[] = [
  {
    id: 'image-raster',
    name: 'Rasterbilder (PNG, JPG, WebP, AVIF, BMP)',
    category: 'images',
    description:
      'Wandelt verlustfrei oder komprimiert zwischen PNG, JPG, WebP, AVIF und BMP um.',
    techInfo:
      'Unter der Haube: Klassische Pixel-Transformationen über OffscreenCanvas im Web Worker (sofort & offline). Nur bei fehlendem nativem AVIF/WebP-Codec wird einmalig @jsquash WebAssembly geladen — prüfbar per Flugmodus-Test & F12-Netzwerk-Tab.',
    engineType: 'native',
    inputFormats: ['png', 'jpg', 'webp', 'avif', 'bmp'],
    inputMimes: ['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'image/bmp'],
    inputExtensions: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp'],
    outputFormats: [
      { id: 'png', label: 'PNG', extension: 'png', mimeType: 'image/png' },
      { id: 'jpg', label: 'JPG', extension: 'jpg', mimeType: 'image/jpeg' },
      { id: 'webp', label: 'WebP', extension: 'webp', mimeType: 'image/webp' },
      { id: 'avif', label: 'AVIF', extension: 'avif', mimeType: 'image/avif' },
      { id: 'bmp', label: 'BMP', extension: 'bmp', mimeType: 'image/bmp' },
    ],
    options: [
      {
        key: 'quality',
        label: 'Bildqualität',
        type: 'range',
        defaultValue: 85,
        min: 10,
        max: 100,
        step: 5,
        unit: '%',
        forOutputFormats: ['jpg', 'webp', 'avif'],
        helperText: 'Höhere Werte erhalten mehr Details, erzeugen aber größere Dateien.',
      },
      {
        key: 'maxWidth',
        label: 'Max. Breite (0 = Original)',
        type: 'number',
        defaultValue: 0,
        min: 0,
        max: 8000,
        step: 10,
        unit: 'px',
        helperText: 'Skaliert Bilder proportional herunter, falls sie breiter sind.',
      },
    ],
    convert: async (files, targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const quality = Number(options.quality ?? 85);
      const maxWidth = Number(options.maxWidth ?? 0);
      const rot = extractRotationParams(options);

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: targetFormat === 'avif' ? 'loading-engine' : 'processing',
          message: `Verarbeite ${item.name} (${i + 1}/${files.length})…`,
        });

        const buf = await item.file.arrayBuffer();
        const res = await runWorkerTask<ImageWorkerRequest, ImageWorkerResponse>(
          createImageWorker,
          {
            id: `raster-${i}-${Date.now()}`,
            mode: 'raster',
            buffer: buf,
            sourceFormat: item.detectedFormat,
            targetFormat: targetFormat as 'png' | 'jpg' | 'webp' | 'avif' | 'bmp',
            quality,
            maxWidth,
            ...(rot.enabled
              ? {
                  angleDeg: rot.angleDeg,
                  cropMode: rot.cropMode,
                  background: rot.background,
                }
              : {}),
          },
          [buf],
          abortSignal
        );

        const blob = new Blob([res.buffer], { type: res.mimeType });
        results.push({
          id: makeOutputId('img', i),
          fileName: replaceFileExtension(item.name, targetFormat),
          mimeType: res.mimeType,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          detail: res.detail,
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'image-heic',
    name: 'Apple HEIC / HEIF → Standardbild',
    category: 'images',
    description:
      'Konvertiert iPhone-Fotos (HEIC/HEIF) lokal in kompatible JPG-, PNG- oder WebP-Bilder.',
    techInfo:
      'Unter der Haube: Kompilierte libheif-C++-Bibliothek als WebAssembly (heic-to) direkt im lokalen Web Worker — keine Cloud-Übertragung (F12-Netzwerk-Tab: 0 Bytes Upload).',
    engineType: 'wasm',
    inputFormats: ['heic'],
    inputMimes: ['image/heic', 'image/heif'],
    inputExtensions: ['heic', 'heif'],
    outputFormats: [
      { id: 'jpg', label: 'JPG', extension: 'jpg', mimeType: 'image/jpeg' },
      { id: 'png', label: 'PNG', extension: 'png', mimeType: 'image/png' },
      { id: 'webp', label: 'WebP', extension: 'webp', mimeType: 'image/webp' },
    ],
    options: [
      {
        key: 'quality',
        label: 'Bildqualität',
        type: 'range',
        defaultValue: 90,
        min: 20,
        max: 100,
        step: 5,
        unit: '%',
        forOutputFormats: ['jpg', 'webp'],
      },
    ],
    convert: async (files, targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const quality = Number(options.quality ?? 90);
      const rot = extractRotationParams(options);

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 85) + 10,
          stage: i === 0 ? 'loading-engine' : 'processing',
          message:
            i === 0
              ? `HEIC-WASM-Engine wird geladen und dekodiert ${item.name}…`
              : `Konvertiere ${item.name} (${i + 1}/${files.length})…`,
        });

        let blob: Blob;
        let detail: string | undefined;
        const decodeFormat = rot.enabled ? 'png' : (targetFormat as 'jpg' | 'png' | 'webp');

        try {
          const buf = await item.file.arrayBuffer();
          const res = await runWorkerTask<HeicWorkerRequest, HeicWorkerResponse>(
            createHeicWorker,
            {
              id: `heic-${i}-${Date.now()}`,
              buffer: buf,
              mimeType: item.detectedMime,
              targetFormat: decodeFormat,
              quality,
            },
            [buf],
            abortSignal
          );
          blob = new Blob([res.buffer], { type: res.mimeType });
        } catch (err) {
          // Fallback auf Hauptthread, falls Worker-Environment für Canvas im Codec eingeschränkt ist
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          const { heicTo } = await import('heic-to');
          const mime =
            decodeFormat === 'png'
              ? 'image/png'
              : decodeFormat === 'webp'
              ? 'image/webp'
              : 'image/jpeg';
          if (decodeFormat === 'webp') {
            const bmp = await heicTo({ blob: item.file, type: 'bitmap' });
            const canvas = document.createElement('canvas');
            canvas.width = bmp.width;
            canvas.height = bmp.height;
            canvas.getContext('2d')!.drawImage(bmp, 0, 0);
            bmp.close();
            blob = await new Promise<Blob>((resolve, reject) =>
              canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error('WebP-Export fehlgeschlagen.'))),
                'image/webp',
                quality / 100
              )
            );
          } else {
            blob = await heicTo({
              blob: item.file,
              type: mime,
              quality: decodeFormat === 'png' ? undefined : quality / 100,
            });
          }
        }

        if (rot.enabled) {
          const pngBuf = await blob.arrayBuffer();
          const rotated = await rotateBufferInWorker({
            buffer: pngBuf,
            sourceFormat: 'png',
            targetFormat: targetFormat as 'jpg' | 'png' | 'webp',
            angleDeg: rot.angleDeg,
            cropMode: rot.cropMode,
            background: rot.background,
            quality,
            abortSignal,
          });
          blob = new Blob([rotated.buffer], { type: rotated.mimeType });
          detail = rotated.detail;
        }

        results.push({
          id: makeOutputId('heic', i),
          fileName: replaceFileExtension(item.name, targetFormat),
          mimeType: blob.type || `image/${targetFormat === 'jpg' ? 'jpeg' : targetFormat}`,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          detail,
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'image-tiff',
    name: 'TIFF → PNG / JPG',
    category: 'images',
    description: 'Dekodiert hochauflösende TIFF-Scans und wandelt sie in PNG oder JPG um.',
    techInfo:
      'Unter der Haube: Reiner JavaScript-TIFF-Decoder (utif) im Web Worker — funktioniert sofort und vollständig offline im Flugmodus.',
    engineType: 'js',
    inputFormats: ['tiff'],
    inputMimes: ['image/tiff'],
    inputExtensions: ['tif', 'tiff'],
    outputFormats: [
      { id: 'png', label: 'PNG', extension: 'png', mimeType: 'image/png' },
      { id: 'jpg', label: 'JPG', extension: 'jpg', mimeType: 'image/jpeg' },
    ],
    options: [
      {
        key: 'quality',
        label: 'JPG-Qualität',
        type: 'range',
        defaultValue: 90,
        min: 20,
        max: 100,
        step: 5,
        unit: '%',
        forOutputFormats: ['jpg'],
      },
    ],
    convert: async (files, targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const quality = Number(options.quality ?? 90);
      const rot = extractRotationParams(options);

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: 'processing',
          message: `Dekodiere TIFF ${item.name}…`,
        });

        const buf = await item.file.arrayBuffer();
        const res = await runWorkerTask<ImageWorkerRequest, ImageWorkerResponse>(
          createImageWorker,
          {
            id: `tiff-${i}-${Date.now()}`,
            mode: 'tiff',
            buffer: buf,
            targetFormat: targetFormat as 'png' | 'jpg',
            quality,
            ...(rot.enabled
              ? {
                  angleDeg: rot.angleDeg,
                  cropMode: rot.cropMode,
                  background: rot.background,
                }
              : {}),
          },
          [buf],
          abortSignal
        );

        const blob = new Blob([res.buffer], { type: res.mimeType });
        results.push({
          id: makeOutputId('tiff', i),
          fileName: replaceFileExtension(item.name, targetFormat),
          mimeType: res.mimeType,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          detail: res.detail,
        });
      }
      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'image-svg',
    name: 'SVG-Vektor → Rasterbild',
    category: 'images',
    description:
      'Rendert SVG-Vektorgrafiken mit wählbarem Skalierungsfaktor oder Zielbreite sauber als PNG, JPG oder WebP.',
    techInfo:
      'Unter der Haube: Browser-nativer Vektor-Renderer auf Canvas — läuft sofort lokal ohne Download.',
    engineType: 'native',
    inputFormats: ['svg'],
    inputMimes: ['image/svg+xml'],
    inputExtensions: ['svg'],
    outputFormats: [
      { id: 'png', label: 'PNG', extension: 'png', mimeType: 'image/png' },
      { id: 'jpg', label: 'JPG', extension: 'jpg', mimeType: 'image/jpeg' },
      { id: 'webp', label: 'WebP', extension: 'webp', mimeType: 'image/webp' },
    ],
    options: [
      {
        key: 'svgScale',
        label: 'Skalierungsfaktor',
        type: 'select',
        defaultValue: 2,
        options: [
          { value: 1, label: '1× (Originalgröße)' },
          { value: 2, label: '2× (Retina / Scharf)' },
          { value: 3, label: '3× (Hochauflösend)' },
          { value: 4, label: '4× (Druck / Ultra)' },
        ],
      },
      {
        key: 'maxWidth',
        label: 'Zielbreite überschreiben (0 = Faktor nutzen)',
        type: 'number',
        defaultValue: 0,
        min: 0,
        max: 4096,
        step: 16,
        unit: 'px',
      },
      {
        key: 'quality',
        label: 'Bildqualität',
        type: 'range',
        defaultValue: 92,
        min: 20,
        max: 100,
        step: 4,
        unit: '%',
        forOutputFormats: ['jpg', 'webp'],
      },
    ],
    convert: async (files, targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const scale = Number(options.svgScale ?? 2);
      const maxWidth = Number(options.maxWidth ?? 0);
      const quality = Number(options.quality ?? 92);
      const rot = extractRotationParams(options);

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: 'processing',
          message: `Rendere SVG ${item.name}…`,
        });

        let outBlob: Blob;
        let outDetail: string | undefined;

        if (rot.enabled) {
          const renderedPng = await renderSvgToRaster(
            item.file,
            'png',
            { scale, maxWidth, quality: 100 },
            abortSignal
          );
          const pngBuf = await renderedPng.blob.arrayBuffer();
          const rotated = await rotateBufferInWorker({
            buffer: pngBuf,
            sourceFormat: 'png',
            targetFormat: targetFormat as 'png' | 'jpg' | 'webp',
            angleDeg: rot.angleDeg,
            cropMode: rot.cropMode,
            background: rot.background,
            quality,
            abortSignal,
          });
          outBlob = new Blob([rotated.buffer], { type: rotated.mimeType });
          outDetail = rotated.detail;
        } else {
          const rendered = await renderSvgToRaster(
            item.file,
            targetFormat as 'png' | 'jpg' | 'webp',
            { scale, maxWidth, quality },
            abortSignal
          );
          outBlob = rendered.blob;
          outDetail = rendered.detail;
        }

        results.push({
          id: makeOutputId('svg', i),
          fileName: replaceFileExtension(item.name, targetFormat),
          mimeType: outBlob.type,
          blob: outBlob,
          size: outBlob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          detail: outDetail,
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'image-ico',
    name: 'Favicon / Multi-Size ICO erzeugen',
    category: 'images',
    description:
      'Erstellt aus PNG-, JPG- oder SVG-Dateien eine echte Multi-Size-ICO-Datei (16×16, 32×32, 48×48 und 256×256 px).',
    techInfo:
      'Unter der Haube: Reiner TypeScript-Binär-Packer für Multi-Size-ICO — läuft sofort lokal und offline ohne Nachladen.',
    engineType: 'js',
    inputFormats: ['png', 'jpg', 'svg'],
    inputMimes: ['image/png', 'image/jpeg', 'image/svg+xml'],
    inputExtensions: ['png', 'jpg', 'jpeg', 'svg'],
    outputFormats: [
      { id: 'ico', label: 'ICO (Multi-Size)', extension: 'ico', mimeType: 'image/x-icon' },
    ],
    convert: async (files, _targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const rot = extractRotationParams(options);

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: 'processing',
          message: `Erzeuge Multi-Size ICO für ${item.name}…`,
        });

        let blob: Blob;
        let detail = '16×16, 32×32, 48×48, 256×256 px';

        if (item.detectedFormat === 'svg') {
          const renderedPng = await renderSvgToRaster(
            item.file,
            rot.enabled ? 'png' : 'ico',
            { scale: 1, maxWidth: 512, quality: 100 },
            abortSignal
          );
          if (rot.enabled) {
            const pngBuf = await renderedPng.blob.arrayBuffer();
            const res = await runWorkerTask<ImageWorkerRequest, ImageWorkerResponse>(
              createImageWorker,
              {
                id: `ico-svg-rot-${i}-${Date.now()}`,
                mode: 'ico',
                buffer: pngBuf,
                sourceFormat: 'png',
                angleDeg: rot.angleDeg,
                cropMode: rot.cropMode,
                background: rot.background,
              },
              [pngBuf],
              abortSignal
            );
            blob = new Blob([res.buffer], { type: res.mimeType });
            detail = res.detail || detail;
          } else {
            blob = renderedPng.blob;
            detail = renderedPng.detail;
          }
        } else {
          const buf = await item.file.arrayBuffer();
          const res = await runWorkerTask<ImageWorkerRequest, ImageWorkerResponse>(
            createImageWorker,
            {
              id: `ico-${i}-${Date.now()}`,
              mode: 'ico',
              buffer: buf,
              sourceFormat: item.detectedFormat,
              ...(rot.enabled
                ? {
                    angleDeg: rot.angleDeg,
                    cropMode: rot.cropMode,
                    background: rot.background,
                  }
                : {}),
            },
            [buf],
            abortSignal
          );
          blob = new Blob([res.buffer], { type: res.mimeType });
          detail = res.detail || detail;
        }

        results.push({
          id: makeOutputId('ico', i),
          fileName: replaceFileExtension(item.name, 'ico'),
          mimeType: 'image/x-icon',
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          detail,
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'image-base64-encode',
    name: 'Bild → Base64 / Data-URL',
    category: 'images',
    description:
      'Kodiert Bilder direkt in eine einbettbare Data-URL (Base64) zum Kopieren oder Herunterladen.',
    techInfo: 'Lokaler FileReader / ArrayBuffer-Base64-Encoder im Browser.',
    engineType: 'native',
    inputFormats: ['png', 'jpg', 'webp', 'avif', 'bmp', 'svg', 'gif'],
    inputMimes: [
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/avif',
      'image/bmp',
      'image/svg+xml',
      'image/gif',
    ],
    inputExtensions: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'svg', 'gif'],
    outputFormats: [
      { id: 'base64', label: 'Base64 / Data-URL (.txt)', extension: 'txt', mimeType: 'text/plain' },
    ],
    convert: async (files, _targetFormat, _options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: 'processing',
          message: `Kodiere ${item.name} in Base64…`,
        });

        const bytes = new Uint8Array(await item.file.arrayBuffer());
        let binary = '';
        const chunkSize = 0x8000;
        for (let offset = 0; offset < bytes.length; offset += chunkSize) {
          binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
        }
        const dataUrl = `data:${item.detectedMime};base64,${btoa(binary)}`;
        const blob = new Blob([dataUrl], { type: 'text/plain;charset=utf-8' });

        results.push({
          id: makeOutputId('b64', i),
          fileName: `${item.name}.base64.txt`,
          mimeType: 'text/plain;charset=utf-8',
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          textPreview: dataUrl,
          detail: 'Direkt als Data-URL kopierbar',
        });
      }
      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'image-base64-decode',
    name: 'Base64 / Data-URL → Bild',
    category: 'images',
    description: 'Dekodiert gespeicherte Base64-Strings oder Data-URLs wieder zurück in echte Bilddateien.',
    techInfo: 'Base64-Parser + Canvas/Worker-Transcoding im Browser.',
    engineType: 'native',
    inputFormats: ['base64', 'txt'],
    inputMimes: ['text/plain'],
    inputExtensions: ['txt', 'b64', 'base64'],
    outputFormats: [
      { id: 'png', label: 'PNG', extension: 'png', mimeType: 'image/png' },
      { id: 'jpg', label: 'JPG', extension: 'jpg', mimeType: 'image/jpeg' },
      { id: 'webp', label: 'WebP', extension: 'webp', mimeType: 'image/webp' },
    ],
    convert: async (files, targetFormat, _options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: 'processing',
          message: `Dekodiere Base64 aus ${item.name}…`,
        });

        const raw = (await item.file.text()).trim();
        const dataUrlMatch = raw.match(/^data:([^;]+);base64,(.+)$/s);
        const b64Payload = (dataUrlMatch ? dataUrlMatch[2] : raw).replace(/\s+/g, '');

        let binStr: string;
        try {
          binStr = atob(b64Payload);
        } catch {
          throw new Error(`Die Datei "${item.name}" enthält keinen gültigen Base64-Code.`);
        }

        const bytes = new Uint8Array(binStr.length);
        for (let k = 0; k < binStr.length; k++) {
          bytes[k] = binStr.charCodeAt(k);
        }

        const res = await runWorkerTask<ImageWorkerRequest, ImageWorkerResponse>(
          createImageWorker,
          {
            id: `b64-dec-${i}-${Date.now()}`,
            mode: 'raster',
            buffer: bytes.buffer,
            sourceFormat: 'png',
            targetFormat: targetFormat as 'png' | 'jpg' | 'webp',
            quality: 90,
          },
          [bytes.buffer],
          abortSignal
        );

        const blob = new Blob([res.buffer], { type: res.mimeType });
        results.push({
          id: makeOutputId('b64dec', i),
          fileName: replaceFileExtension(item.name.replace(/\.base64\.txt$/i, '.img'), targetFormat),
          mimeType: res.mimeType,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          detail: res.detail,
        });
      }
      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'image-rotate',
    name: 'Bild drehen (gradgenau mit Vorschau)',
    category: 'images',
    description:
      'Dreht Bilder auf 0,1° genau mit interaktiver Live-Vorschau, Raster-Hilfslinien, optionalem Begradigungs-Zuschnitt und Neuspeicherung.',
    techInfo:
      'Unter der Haube: Echtzeit-Canvas-Vorschau im Browser und verlustarme Transformation in voller Auflösung über OffscreenCanvas im Web Worker — vollständig lokal ohne Upload.',
    engineType: 'native',
    allowSameFormat: true,
    inputFormats: ['png', 'jpg', 'webp', 'avif', 'bmp', 'svg', 'tiff', 'heic'],
    inputMimes: [
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/avif',
      'image/bmp',
      'image/svg+xml',
      'image/tiff',
      'image/heic',
      'image/heif',
    ],
    inputExtensions: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'svg', 'tif', 'tiff', 'heic', 'heif'],
    outputFormats: [
      {
        id: 'rotate',
        label: 'Drehen & neu speichern',
        extension: 'png',
        mimeType: 'image/png',
      },
    ],
    convert: async (files, _targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const angleDeg = Number(options.rotateAngle ?? 0);
      const cropMode = (options.rotateCropMode === 'crop' ? 'crop' : 'fit') as RotationCropMode;
      const background = (
        options.rotateBackground === 'white' || options.rotateBackground === 'black'
          ? options.rotateBackground
          : 'transparent'
      ) as RotationBackground;
      const outFmtOption = String(options.rotateOutputFormat ?? 'keep');
      const quality = Number(options.quality ?? 90);

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 85) + 10,
          stage: item.detectedFormat === 'heic' ? 'loading-engine' : 'processing',
          message: `Drehe ${item.name} um ${angleDeg.toLocaleString('de-DE')}° (${i + 1}/${files.length})…`,
        });

        let resolvedTarget: 'png' | 'jpg' | 'webp' | 'avif' | 'bmp';
        if (outFmtOption === 'keep') {
          if (['png', 'jpg', 'webp', 'avif', 'bmp'].includes(item.detectedFormat)) {
            resolvedTarget = item.detectedFormat as 'png' | 'jpg' | 'webp' | 'avif' | 'bmp';
          } else {
            resolvedTarget = 'png';
          }
        } else {
          resolvedTarget = outFmtOption as 'png' | 'jpg' | 'webp' | 'avif' | 'bmp';
        }

        let sourceBuffer: ArrayBuffer;
        let workerSourceFormat = item.detectedFormat;

        if (item.detectedFormat === 'svg') {
          const rendered = await renderSvgToRaster(
            item.file,
            'png',
            { scale: 2, maxWidth: 0, quality: 100 },
            abortSignal
          );
          sourceBuffer = await rendered.blob.arrayBuffer();
          workerSourceFormat = 'png';
        } else if (item.detectedFormat === 'heic') {
          const { heicTo } = await import('heic-to');
          const pngBlob = await heicTo({ blob: item.file, type: 'image/png' });
          sourceBuffer = await pngBlob.arrayBuffer();
          workerSourceFormat = 'png';
        } else {
          sourceBuffer = await item.file.arrayBuffer();
        }

        const res = await runWorkerTask<ImageWorkerRequest, ImageWorkerResponse>(
          createImageWorker,
          {
            id: `rotate-${i}-${Date.now()}`,
            mode: 'rotate',
            buffer: sourceBuffer,
            sourceFormat: workerSourceFormat,
            targetFormat: resolvedTarget,
            angleDeg,
            cropMode,
            background,
            quality,
          },
          [sourceBuffer],
          abortSignal
        );

        const blob = new Blob([res.buffer], { type: res.mimeType });
        const lastDot = item.name.lastIndexOf('.');
        const baseName = lastDot > 0 ? item.name.slice(0, lastDot) : item.name;
        const newFileName = `${baseName}-gedreht.${resolvedTarget}`;

        results.push({
          id: makeOutputId('rotate', i),
          fileName: newFileName,
          mimeType: res.mimeType,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          detail: res.detail,
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Bilddrehung abgeschlossen.' });
      return results;
    },
  },
];

/** Dekodiert beliebige unterstützte Bilddateien in ein skaliertes Canvas-Element für schnelle Live-Vorschau */
export async function decodeImageFileForPreview(
  item: DetectedFile,
  maxPreviewDim = 900
): Promise<{ canvas: HTMLCanvasElement; naturalWidth: number; naturalHeight: number }> {
  let bitmap: ImageBitmap | null = null;

  if (item.detectedFormat === 'tiff') {
    const buf = await item.file.arrayBuffer();
    const res = await runWorkerTask<ImageWorkerRequest, ImageWorkerResponse>(
      createImageWorker,
      {
        id: `preview-tiff-${Date.now()}`,
        mode: 'tiff',
        buffer: buf,
        targetFormat: 'png',
        quality: 90,
      },
      [buf],
      new AbortController().signal
    );
    bitmap = await createImageBitmap(new Blob([res.buffer], { type: 'image/png' }));
  } else if (item.detectedFormat === 'heic') {
    const { heicTo } = await import('heic-to');
    bitmap = await heicTo({ blob: item.file, type: 'bitmap' });
  } else if (item.detectedFormat === 'svg') {
    const rendered = await renderSvgToRaster(
      item.file,
      'png',
      { scale: 2, maxWidth: 0, quality: 100 },
      new AbortController().signal
    );
    bitmap = await createImageBitmap(rendered.blob);
  } else {
    try {
      bitmap = await createImageBitmap(item.file);
    } catch {
      const buf = await item.file.arrayBuffer();
      const res = await runWorkerTask<ImageWorkerRequest, ImageWorkerResponse>(
        createImageWorker,
        {
          id: `preview-dec-${Date.now()}`,
          mode: 'raster',
          buffer: buf,
          sourceFormat: item.detectedFormat,
          targetFormat: 'png',
          quality: 90,
          maxWidth: maxPreviewDim,
        },
        [buf],
        new AbortController().signal
      );
      bitmap = await createImageBitmap(new Blob([res.buffer], { type: 'image/png' }));
    }
  }

  try {
    const naturalWidth = bitmap.width;
    const naturalHeight = bitmap.height;
    const scale = Math.min(1, maxPreviewDim / Math.max(naturalWidth, naturalHeight));
    const drawW = Math.max(1, Math.round(naturalWidth * scale));
    const drawH = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = drawW;
    canvas.height = drawH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas-Kontext nicht verfügbar.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, drawW, drawH);

    return { canvas, naturalWidth, naturalHeight };
  } finally {
    bitmap.close();
  }
}
