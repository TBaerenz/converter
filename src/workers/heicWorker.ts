/// <reference lib="webworker" />

export interface HeicWorkerRequest {
  id: string;
  buffer: ArrayBuffer;
  mimeType: string;
  targetFormat: 'jpg' | 'png' | 'webp';
  quality: number;
}

export type HeicWorkerResponse =
  | { id: string; ok: true; buffer: ArrayBuffer; mimeType: string }
  | { id: string; ok: false; error: string };

self.onmessage = async (event: MessageEvent<HeicWorkerRequest>) => {
  const { id, buffer, mimeType, targetFormat, quality } = event.data;
  try {
    const { heicTo } = await import('heic-to');
    const sourceBlob = new Blob([buffer], { type: mimeType || 'image/heic' });
    const q = Math.min(1, Math.max(0.1, quality / 100));

    if (targetFormat === 'webp') {
      const bitmap = await heicTo({ blob: sourceBlob, type: 'bitmap' });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('OffscreenCanvas nicht verfügbar.');
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const webpBlob = await canvas.convertToBlob({ type: 'image/webp', quality: q });
      const outBuf = await webpBlob.arrayBuffer();
      self.postMessage({ id, ok: true, buffer: outBuf, mimeType: 'image/webp' } satisfies HeicWorkerResponse, [outBuf]);
      return;
    }

    const outMime = targetFormat === 'png' ? 'image/png' : 'image/jpeg';
    const outBlob = await heicTo({
      blob: sourceBlob,
      type: outMime,
      quality: targetFormat === 'png' ? undefined : q,
    });
    const outBuf = await outBlob.arrayBuffer();
    self.postMessage({ id, ok: true, buffer: outBuf, mimeType: outMime } satisfies HeicWorkerResponse, [outBuf]);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'HEIC-Datei konnte im Worker nicht konvertiert werden.';
    self.postMessage({ id, ok: false, error: message } satisfies HeicWorkerResponse);
  }
};
