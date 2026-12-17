/// <reference lib="webworker" />

export interface PdfBuildRequest {
  id: string;
  images: Array<{
    buffer: ArrayBuffer;
    format: 'png' | 'jpg' | 'webp';
    name: string;
  }>;
  pageMode: 'original' | 'a4';
}

export type PdfBuildResponse =
  | { id: string; ok: true; buffer: ArrayBuffer; pageCount: number }
  | { id: string; ok: false; error: string };

async function ensurePngOrJpgBytes(
  buffer: ArrayBuffer,
  format: 'png' | 'jpg' | 'webp'
): Promise<{ bytes: ArrayBuffer; type: 'png' | 'jpg' }> {
  if (format === 'png' || format === 'jpg') {
    return { bytes: buffer, type: format };
  }
  // WebP über OffscreenCanvas zu PNG für pdf-lib konvertieren
  const blob = new Blob([buffer], { type: 'image/webp' });
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('OffscreenCanvas nicht verfügbar.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pngBlob = await canvas.convertToBlob({ type: 'image/png' });
  return { bytes: await pngBlob.arrayBuffer(), type: 'png' };
}

self.onmessage = async (event: MessageEvent<PdfBuildRequest>) => {
  const { id, images, pageMode } = event.data;
  try {
    const { PDFDocument } = await import('pdf-lib');
    const pdfDoc = await PDFDocument.create();

    const A4_SHORT = 595.28;
    const A4_LONG = 841.89;
    const MARGIN = 36; // 0.5 inch (~12.7 mm)

    for (const imgItem of images) {
      const { bytes, type } = await ensurePngOrJpgBytes(imgItem.buffer, imgItem.format);
      const embedded =
        type === 'png' ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);

      const imgW = embedded.width;
      const imgH = embedded.height;

      if (pageMode === 'original') {
        const page = pdfDoc.addPage([imgW, imgH]);
        page.drawImage(embedded, { x: 0, y: 0, width: imgW, height: imgH });
      } else {
        const isLandscape = imgW > imgH;
        const pageW = isLandscape ? A4_LONG : A4_SHORT;
        const pageH = isLandscape ? A4_SHORT : A4_LONG;
        const maxW = pageW - MARGIN * 2;
        const maxH = pageH - MARGIN * 2;
        const scale = Math.min(maxW / imgW, maxH / imgH, 1);
        const drawW = imgW * scale;
        const drawH = imgH * scale;
        const x = (pageW - drawW) / 2;
        const y = (pageH - drawH) / 2;

        const page = pdfDoc.addPage([pageW, pageH]);
        page.drawImage(embedded, { x, y, width: drawW, height: drawH });
      }
    }

    const pdfBytes = await pdfDoc.save();
    const outBuf = pdfBytes.buffer.slice(
      pdfBytes.byteOffset,
      pdfBytes.byteOffset + pdfBytes.byteLength
    ) as ArrayBuffer;

    self.postMessage(
      { id, ok: true, buffer: outBuf, pageCount: images.length } satisfies PdfBuildResponse,
      [outBuf]
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'PDF konnte aus den ausgewählten Bildern nicht erstellt werden.';
    self.postMessage({ id, ok: false, error: message } satisfies PdfBuildResponse);
  }
};
