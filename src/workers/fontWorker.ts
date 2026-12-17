/// <reference lib="webworker" />

export interface FontWorkerRequest {
  id: string;
  buffer: ArrayBuffer;
  sourceFormat: 'ttf' | 'otf' | 'woff' | 'woff2';
  targetFormat: 'ttf' | 'otf' | 'woff' | 'woff2';
}

export type FontWorkerResponse =
  | { id: string; ok: true; buffer: ArrayBuffer; mimeType: string }
  | { id: string; ok: false; error: string };

const FONT_MIME: Record<string, string> = {
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

self.onmessage = async (event: MessageEvent<FontWorkerRequest>) => {
  const { id, buffer, sourceFormat, targetFormat } = event.data;

  try {
    const { Font } = await import('fonteditor-core');
    let workingBuffer = buffer;
    let currentType: 'ttf' | 'otf' | 'woff' =
      sourceFormat === 'woff2' ? 'ttf' : sourceFormat;

    if (sourceFormat === 'woff2') {
      const decompress = (await import('wawoff2/decompress')).default;
      const decompressed = await decompress(new Uint8Array(buffer));
      workingBuffer = decompressed.buffer.slice(
        decompressed.byteOffset,
        decompressed.byteOffset + decompressed.byteLength
      ) as ArrayBuffer;
      currentType = 'ttf';
    }

    if (targetFormat === 'ttf' && sourceFormat === 'woff2') {
      self.postMessage(
        { id, ok: true, buffer: workingBuffer, mimeType: FONT_MIME.ttf } satisfies FontWorkerResponse,
        [workingBuffer]
      );
      return;
    }

    const font = Font.create(workingBuffer, {
      type: currentType,
      hinting: true,
    });

    if (targetFormat === 'woff2') {
      const ttfOut = font.write({ type: 'ttf', hinting: true }) as Uint8Array | ArrayBuffer;
      const ttfUint8 =
        ttfOut instanceof Uint8Array ? ttfOut : new Uint8Array(ttfOut);
      const compress = (await import('wawoff2/compress')).default;
      const woff2Out = await compress(ttfUint8);
      const outBuf = woff2Out.buffer.slice(
        woff2Out.byteOffset,
        woff2Out.byteOffset + woff2Out.byteLength
      ) as ArrayBuffer;

      self.postMessage(
        { id, ok: true, buffer: outBuf, mimeType: FONT_MIME.woff2 } satisfies FontWorkerResponse,
        [outBuf]
      );
      return;
    }

    const written = font.write({
      type: targetFormat,
      hinting: true,
    }) as Uint8Array | ArrayBuffer;
    const outBuf =
      written instanceof ArrayBuffer
        ? written
        : (written.buffer.slice(
            written.byteOffset,
            written.byteOffset + written.byteLength
          ) as ArrayBuffer);

    self.postMessage(
      {
        id,
        ok: true,
        buffer: outBuf,
        mimeType: FONT_MIME[targetFormat],
      } satisfies FontWorkerResponse,
      [outBuf]
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Schriftdatei ist beschädigt oder enthält eine nicht unterstützte Glyphen-Tabelle.';
    self.postMessage({ id, ok: false, error: message } satisfies FontWorkerResponse);
  }
};
