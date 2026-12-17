// Worker-Skript für ZetaJS (LibreOffice WASM Headless PDF-Export)
import { ZetaHelperThread } from 'zetajs/zetaHelper.js';

const zHT = new ZetaHelperThread();
const css = zHT.css;
const thrPort = zHT.thrPort;

function getExportFilter(ext) {
  const lower = String(ext || '').toLowerCase();
  if (['xlsx', 'xls', 'ods'].includes(lower)) return 'calc_pdf_Export';
  if (['pptx', 'odp'].includes(lower)) return 'impress_pdf_Export';
  return 'writer_pdf_Export';
}

thrPort.onmessage = (e) => {
  const msg = e.data;
  if (!msg || msg.cmd !== 'convert_to_pdf') return;

  try {
    const { inputPath, outputPath, ext, jobId } = msg;
    const loadProps = [
      new css.beans.PropertyValue({ Name: 'Hidden', Value: true }),
      new css.beans.PropertyValue({ Name: 'ReadOnly', Value: true }),
    ];

    const doc = zHT.desktop.loadComponentFromURL(
      'file://' + inputPath,
      '_blank',
      0,
      loadProps
    );

    if (!doc) {
      thrPort.postMessage({
        cmd: 'convert_error',
        jobId,
        error: 'LibreOffice WASM konnte das Dokument nicht öffnen.',
      });
      return;
    }

    try {
      const storeProps = [
        new css.beans.PropertyValue({ Name: 'FilterName', Value: getExportFilter(ext) }),
      ];
      doc.storeToURL('file://' + outputPath, storeProps);
      thrPort.postMessage({ cmd: 'convert_done', jobId, outputPath });
    } finally {
      doc.close(true);
    }
  } catch (err) {
    thrPort.postMessage({
      cmd: 'convert_error',
      jobId: msg.jobId,
      error: err && err.message ? err.message : 'Fehler beim PDF-Export in LibreOffice WASM.',
    });
  }
};

thrPort.postMessage({ cmd: 'worker_ready' });
