/// <reference lib="webworker" />

import {
  computeRotatedDimensions,
  getExactCosSin,
  type RotationBackground,
  type RotationCropMode,
} from '../utils/imageRotationMath';

export type ImageWorkerRequest =
  | {
      id: string;
      mode: 'raster';
      buffer: ArrayBuffer;
      sourceFormat: string;
      targetFormat: 'png' | 'jpg' | 'webp' | 'avif' | 'bmp';
      quality: number; // 10..100
      maxWidth?: number; // 0 = original
      angleDeg?: number;
      cropMode?: RotationCropMode;
      background?: RotationBackground;
    }
  | {
      id: string;
      mode: 'rotate';
      buffer: ArrayBuffer;
      sourceFormat: string;
      targetFormat: 'png' | 'jpg' | 'webp' | 'avif' | 'bmp';
      angleDeg: number;
      cropMode: RotationCropMode;
      background: RotationBackground;
      quality: number;
    }
  | {
      id: string;
      mode: 'tiff';
      buffer: ArrayBuffer;
      targetFormat: 'png' | 'jpg';
      quality: number;
      angleDeg?: number;
      cropMode?: RotationCropMode;
      background?: RotationBackground;
    }
  | {
      id: string;
      mode: 'ico';
      buffer: ArrayBuffer;
      sourceFormat: string;
      angleDeg?: number;
      cropMode?: RotationCropMode;
      background?: RotationBackground;
    };

export type ImageWorkerResponse =
  | { id: string; ok: true; buffer: ArrayBuffer; mimeType: string; detail?: string }
  | { id: string; ok: false; error: string };

const MIME_MAP: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
};

function encodeBmpFromImageData(imageData: ImageData): ArrayBuffer {
  const { width, height, data } = imageData;
  const rowSize = width * 4;
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // BITMAPFILEHEADER (14 bytes)
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4d); // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, 0, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, -height, true); // top-down DIB
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true); // BGRA 32-bit
  view.setUint32(30, 0, true); // BI_RGB
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  let offset = 54;
  for (let i = 0; i < data.length; i += 4) {
    out[offset++] = data[i + 2]; // B
    out[offset++] = data[i + 1]; // G
    out[offset++] = data[i];     // R
    out[offset++] = data[i + 3]; // A
  }
  return buf;
}

function buildMultiSizeIco(pngFrames: Array<{ size: number; data: Uint8Array }>): ArrayBuffer {
  const count = pngFrames.length;
  const headerSize = 6 + count * 16;
  const totalBytes = headerSize + pngFrames.reduce((sum, f) => sum + f.data.byteLength, 0);
  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // ICONDIR
  view.setUint16(0, 0, true);     // Reserved
  view.setUint16(2, 1, true);     // Type: 1 = ICO
  view.setUint16(4, count, true); // Count

  let dataOffset = headerSize;
  for (let i = 0; i < count; i++) {
    const frame = pngFrames[i];
    const entryOffset = 6 + i * 16;
    const dimByte = frame.size >= 256 ? 0 : frame.size;
    view.setUint8(entryOffset, dimByte);        // Width
    view.setUint8(entryOffset + 1, dimByte);    // Height
    view.setUint8(entryOffset + 2, 0);          // ColorCount
    view.setUint8(entryOffset + 3, 0);          // Reserved
    view.setUint16(entryOffset + 4, 1, true);   // Planes
    view.setUint16(entryOffset + 6, 32, true);  // BitCount
    view.setUint32(entryOffset + 8, frame.data.byteLength, true);
    view.setUint32(entryOffset + 12, dataOffset, true);

    bytes.set(frame.data, dataOffset);
    dataOffset += frame.data.byteLength;
  }

  return buffer;
}

async function decodeToImageData(buffer: ArrayBuffer, sourceFormat: string): Promise<ImageData> {
  if (sourceFormat === 'tiff') {
    const UTIF = (await import('utif')).default;
    const ifds = UTIF.decode(buffer);
    if (!ifds || ifds.length === 0) {
      throw new Error('Keine gültigen TIFF-Bilddaten gefunden.');
    }
    UTIF.decodeImage(buffer, ifds[0]);
    const rgba = UTIF.toRGBA8(ifds[0]);
    return new ImageData(new Uint8ClampedArray(rgba), ifds[0].width, ifds[0].height);
  }

  const blob = new Blob([buffer], { type: MIME_MAP[sourceFormat] ?? 'application/octet-stream' });

  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D-Kontext im OffscreenCanvas nicht verfügbar.');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    if (sourceFormat === 'avif') {
      const avif = await import('@jsquash/avif');
      const decoded = await avif.decode(buffer);
      if (!decoded) throw new Error('AVIF-Datei konnte nicht dekodiert werden.');
      return decoded;
    }
    if (sourceFormat === 'webp') {
      const webp = await import('@jsquash/webp');
      return await webp.decode(buffer);
    }
    if (sourceFormat === 'jpg' || sourceFormat === 'jpeg') {
      const jpeg = await import('@jsquash/jpeg');
      return await jpeg.decode(buffer);
    }
    if (sourceFormat === 'png') {
      const png = await import('@jsquash/png');
      return await png.decode(buffer);
    }
    throw new Error('Die Bilddatei ist beschädigt oder nutzt ein nicht unterstütztes Unterformat.');
  }
}

function rotateImageData(
  imageData: ImageData,
  angleDeg: number | undefined,
  cropMode: RotationCropMode = 'fit',
  background: RotationBackground = 'transparent',
  targetFormat = 'png'
): ImageData {
  if (angleDeg === undefined || !Number.isFinite(angleDeg) || Math.abs(angleDeg) < 1e-4) {
    return imageData;
  }

  const srcCanvas = new OffscreenCanvas(imageData.width, imageData.height);
  srcCanvas.getContext('2d')!.putImageData(imageData, 0, 0);

  const { outWidth, outHeight } = computeRotatedDimensions(
    imageData.width,
    imageData.height,
    angleDeg,
    cropMode
  );
  const { rad } = getExactCosSin(angleDeg);

  const dstCanvas = new OffscreenCanvas(outWidth, outHeight);
  const ctx = dstCanvas.getContext('2d');
  if (!ctx) throw new Error('OffscreenCanvas-Kontext nicht verfügbar.');

  const effectiveBg =
    targetFormat === 'jpg' && background === 'transparent' ? 'white' : background;

  if (effectiveBg === 'white') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outWidth, outHeight);
  } else if (effectiveBg === 'black') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, outWidth, outHeight);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(outWidth / 2, outHeight / 2);
  ctx.rotate(rad);
  ctx.drawImage(srcCanvas, -imageData.width / 2, -imageData.height / 2);

  return ctx.getImageData(0, 0, outWidth, outHeight);
}

function resizeImageDataIfNeeded(imageData: ImageData, maxWidth?: number): ImageData {
  if (!maxWidth || maxWidth <= 0 || imageData.width <= maxWidth) {
    return imageData;
  }
  const scale = maxWidth / imageData.width;
  const targetW = Math.max(1, Math.round(imageData.width * scale));
  const targetH = Math.max(1, Math.round(imageData.height * scale));

  const srcCanvas = new OffscreenCanvas(imageData.width, imageData.height);
  const srcCtx = srcCanvas.getContext('2d')!;
  srcCtx.putImageData(imageData, 0, 0);

  const dstCanvas = new OffscreenCanvas(targetW, targetH);
  const dstCtx = dstCanvas.getContext('2d')!;
  dstCtx.imageSmoothingEnabled = true;
  dstCtx.imageSmoothingQuality = 'high';
  dstCtx.drawImage(srcCanvas, 0, 0, targetW, targetH);
  return dstCtx.getImageData(0, 0, targetW, targetH);
}

async function encodeImageData(
  imageData: ImageData,
  targetFormat: 'png' | 'jpg' | 'webp' | 'avif' | 'bmp',
  quality: number
): Promise<ArrayBuffer> {
  if (targetFormat === 'bmp') {
    return encodeBmpFromImageData(imageData);
  }

  const canvas = new OffscreenCanvas(imageData.width, imageData.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('OffscreenCanvas konnte nicht initialisiert werden.');

  if (targetFormat === 'jpg') {
    // Transparenz auf weißem Hintergrund abflachen
    const temp = new OffscreenCanvas(imageData.width, imageData.height);
    temp.getContext('2d')!.putImageData(imageData, 0, 0);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, imageData.width, imageData.height);
    ctx.drawImage(temp, 0, 0);
  } else {
    ctx.putImageData(imageData, 0, 0);
  }

  const targetMime = MIME_MAP[targetFormat];
  const qNorm = Math.min(1, Math.max(0.1, quality / 100));

  // Browser-natives Encoding versuchen für PNG/JPG/WebP
  if (targetFormat !== 'avif') {
    try {
      const blob = await canvas.convertToBlob({
        type: targetMime,
        quality: targetFormat === 'png' ? undefined : qNorm,
      });
      if (blob && blob.type === targetMime) {
        return await blob.arrayBuffer();
      }
    } catch {
      // Fallback auf @jsquash WASM unten
    }
  } else {
    // AVIF: Erst nativ probieren, sonst @jsquash/avif WASM
    try {
      const blob = await canvas.convertToBlob({ type: 'image/avif', quality: qNorm });
      if (blob && blob.type === 'image/avif') {
        return await blob.arrayBuffer();
      }
    } catch {
      // Fallback auf @jsquash/avif
    }
  }

  const finalData = ctx.getImageData(0, 0, imageData.width, imageData.height);
  if (targetFormat === 'avif') {
    const avif = await import('@jsquash/avif');
    return await avif.encode(finalData, { quality });
  }
  if (targetFormat === 'webp') {
    const webp = await import('@jsquash/webp');
    return await webp.encode(finalData, { quality });
  }
  if (targetFormat === 'jpg') {
    const jpeg = await import('@jsquash/jpeg');
    return await jpeg.encode(finalData, { quality });
  }
  const png = await import('@jsquash/png');
  return await png.encode(finalData);
}

self.onmessage = async (event: MessageEvent<ImageWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.mode === 'raster') {
      const decoded = await decodeToImageData(req.buffer, req.sourceFormat);
      const rotated = rotateImageData(
        decoded,
        req.angleDeg,
        req.cropMode ?? 'fit',
        req.background ?? 'transparent',
        req.targetFormat
      );
      const resized = resizeImageDataIfNeeded(rotated, req.maxWidth);
      const encoded = await encodeImageData(resized, req.targetFormat, req.quality);
      const hasAngle =
        req.angleDeg !== undefined && Number.isFinite(req.angleDeg) && Math.abs(req.angleDeg) >= 1e-4;
      const angleFormatted = hasAngle
        ? (Math.round(req.angleDeg! * 10) / 10).toLocaleString('de-DE')
        : '';
      const resp: ImageWorkerResponse = {
        id: req.id,
        ok: true,
        buffer: encoded,
        mimeType: MIME_MAP[req.targetFormat],
        detail: hasAngle
          ? `${angleFormatted}° gedreht · ${resized.width} × ${resized.height} px`
          : `${resized.width} × ${resized.height} px`,
      };
      self.postMessage(resp, [encoded]);
      return;
    }

    if (req.mode === 'rotate') {
      const decoded = await decodeToImageData(req.buffer, req.sourceFormat);
      const rotatedData = rotateImageData(
        decoded,
        req.angleDeg,
        req.cropMode,
        req.background,
        req.targetFormat
      );
      const encoded = await encodeImageData(rotatedData, req.targetFormat, req.quality);
      const angleFormatted = (Math.round(req.angleDeg * 10) / 10).toLocaleString('de-DE');

      const resp: ImageWorkerResponse = {
        id: req.id,
        ok: true,
        buffer: encoded,
        mimeType: MIME_MAP[req.targetFormat],
        detail: `${angleFormatted}° gedreht · ${rotatedData.width} × ${rotatedData.height} px`,
      };
      self.postMessage(resp, [encoded]);
      return;
    }

    if (req.mode === 'tiff') {
      const UTIF = (await import('utif')).default;
      const ifds = UTIF.decode(req.buffer);
      if (!ifds || ifds.length === 0) {
        throw new Error('Keine gültigen TIFF-Bilddaten gefunden.');
      }
      UTIF.decodeImage(req.buffer, ifds[0]);
      const rgba = UTIF.toRGBA8(ifds[0]);
      const width = ifds[0].width;
      const height = ifds[0].height;
      const imageData = new ImageData(new Uint8ClampedArray(rgba), width, height);
      const rotated = rotateImageData(
        imageData,
        req.angleDeg,
        req.cropMode ?? 'fit',
        req.background ?? 'transparent',
        req.targetFormat
      );
      const encoded = await encodeImageData(rotated, req.targetFormat, req.quality);
      const hasAngle =
        req.angleDeg !== undefined && Number.isFinite(req.angleDeg) && Math.abs(req.angleDeg) >= 1e-4;
      const angleFormatted = hasAngle
        ? (Math.round(req.angleDeg! * 10) / 10).toLocaleString('de-DE')
        : '';
      const resp: ImageWorkerResponse = {
        id: req.id,
        ok: true,
        buffer: encoded,
        mimeType: MIME_MAP[req.targetFormat],
        detail: hasAngle
          ? `${angleFormatted}° gedreht · ${rotated.width} × ${rotated.height} px`
          : `${rotated.width} × ${rotated.height} px`,
      };
      self.postMessage(resp, [encoded]);
      return;
    }

    if (req.mode === 'ico') {
      const decoded = await decodeToImageData(req.buffer, req.sourceFormat);
      const rotated = rotateImageData(
        decoded,
        req.angleDeg,
        req.cropMode ?? 'fit',
        req.background ?? 'transparent',
        'png'
      );
      const srcCanvas = new OffscreenCanvas(rotated.width, rotated.height);
      srcCanvas.getContext('2d')!.putImageData(rotated, 0, 0);

      const sizes = [16, 32, 48, 256];
      const frames: Array<{ size: number; data: Uint8Array }> = [];

      for (const size of sizes) {
        const iconCanvas = new OffscreenCanvas(size, size);
        const ctx = iconCanvas.getContext('2d')!;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Zentriert einpassen (Contain), falls nicht quadratisch
        const ratio = Math.min(size / rotated.width, size / rotated.height);
        const drawW = Math.max(1, Math.round(rotated.width * ratio));
        const drawH = Math.max(1, Math.round(rotated.height * ratio));
        const dx = Math.floor((size - drawW) / 2);
        const dy = Math.floor((size - drawH) / 2);
        ctx.drawImage(srcCanvas, dx, dy, drawW, drawH);

        const pngBlob = await iconCanvas.convertToBlob({ type: 'image/png' });
        const pngBuf = await pngBlob.arrayBuffer();
        frames.push({ size, data: new Uint8Array(pngBuf) });
      }

      const icoBuffer = buildMultiSizeIco(frames);
      const hasAngle =
        req.angleDeg !== undefined && Number.isFinite(req.angleDeg) && Math.abs(req.angleDeg) >= 1e-4;
      const angleFormatted = hasAngle
        ? (Math.round(req.angleDeg! * 10) / 10).toLocaleString('de-DE')
        : '';
      const resp: ImageWorkerResponse = {
        id: req.id,
        ok: true,
        buffer: icoBuffer,
        mimeType: 'image/x-icon',
        detail: hasAngle
          ? `${angleFormatted}° gedreht · Multi-Size ICO (16, 32, 48, 256 px)`
          : 'Multi-Size ICO (16, 32, 48, 256 px)',
      };
      self.postMessage(resp, [icoBuffer]);
      return;
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unbekannter Fehler bei der Bildverarbeitung.';
    const resp: ImageWorkerResponse = { id: req.id, ok: false, error: message };
    self.postMessage(resp);
  }
};
