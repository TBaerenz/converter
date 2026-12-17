// Worker-Skript für ZetaJS (LibreOffice WASM Headless PDF-Export)
// Greift direkt auf globalThis.zetajsStore zu (gesetzt durch ZetaHelperMain / zetaHelperWrapThread)
// ohne bare npm-Imports, damit das Skript direkt aus /public/ geladen werden kann.

const store = globalThis.zetajsStore;
if (!store || !store.zetajs) {
  throw new Error('zetajsStore nicht im Worker initialisiert.');
}

const zetajs = store.zetajs;
const thrPort = zetajs.mainPort;
const css = zetajs.uno.com.sun.star;
const context = zetajs.getUnoComponentContext();
const desktop = css.frame.Desktop.create(context);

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

    const doc = desktop.loadComponentFromURL(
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
      const storable =
        typeof doc.storeToURL === 'function' ? doc : css.frame.XStorable.query(doc);
      storable.storeToURL('file://' + outputPath, storeProps);
      thrPort.postMessage({ cmd: 'convert_done', jobId, outputPath });
    } finally {
      if (typeof doc.close === 'function') {
        doc.close(true);
      } else {
        doc.dispose();
      }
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
