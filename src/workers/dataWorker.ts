/// <reference lib="webworker" />

export type DataWorkerRequest =
  | {
      id: string;
      mode: 'spreadsheet';
      buffer: ArrayBuffer;
      sourceFormat: 'xlsx' | 'csv' | 'tsv' | 'ods';
      targetFormat: 'xlsx' | 'csv' | 'tsv' | 'ods';
      delimiter: ',' | ';';
      utf8Bom: boolean;
    }
  | {
      id: string;
      mode: 'structured';
      text: string;
      sourceFormat: 'json' | 'yaml' | 'xml' | 'csv' | 'toml';
      targetFormat: 'json' | 'yaml' | 'xml' | 'csv' | 'toml';
      delimiter: ',' | ';';
      utf8Bom: boolean;
    }
  | {
      id: string;
      mode: 'table-export';
      buffer: ArrayBuffer;
      sourceFormat: 'csv' | 'xlsx' | 'json';
      targetFormat: 'md-table' | 'html-table' | 'sql';
      tableName: string;
      delimiter: ',' | ';';
    };

export type DataWorkerResponse =
  | { id: string; ok: true; buffer: ArrayBuffer; mimeType: string; textPreview?: string; detail?: string }
  | { id: string; ok: false; error: string };

function withOptionalBom(text: string, utf8Bom: boolean): Uint8Array {
  const encoder = new TextEncoder();
  const body = encoder.encode(text);
  if (!utf8Bom) return body;
  const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
  const combined = new Uint8Array(bom.length + body.length);
  combined.set(bom, 0);
  combined.set(body, bom.length);
  return combined;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeSqlValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'NULL';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  const str = String(value).replace(/'/g, "''");
  return `'${str}'`;
}

function sanitizeIdentifier(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1');
  return cleaned || 'daten_tabelle';
}

function normalizeRowsForTable(data: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(data)) {
    if (data.length === 0) return [];
    if (typeof data[0] === 'object' && data[0] !== null && !Array.isArray(data[0])) {
      return data as Array<Record<string, unknown>>;
    }
    return data.map((val, idx) => ({ index: idx, wert: val }));
  }
  if (typeof data === 'object' && data !== null) {
    const obj = data as Record<string, unknown>;
    const firstArrayKey = Object.keys(obj).find((k) => Array.isArray(obj[k]));
    if (firstArrayKey) {
      return normalizeRowsForTable(obj[firstArrayKey]);
    }
    return [obj];
  }
  throw new Error('Die Eingabedaten enthalten keine tabellarische Struktur.');
}

self.onmessage = async (event: MessageEvent<DataWorkerRequest>) => {
  const req = event.data;

  try {
    if (req.mode === 'spreadsheet') {
      const XLSX = await import('xlsx');
      const Papa = (await import('papaparse')).default;

      let workbook: import('xlsx').WorkBook;

      if (req.sourceFormat === 'csv' || req.sourceFormat === 'tsv') {
        const rawText = new TextDecoder('utf-8').decode(req.buffer).replace(/^\uFEFF/, '');
        const parsed = Papa.parse<string[]>(rawText, {
          delimiter: req.sourceFormat === 'tsv' ? '\t' : '',
          skipEmptyLines: true,
        });
        if (parsed.errors.length > 0 && parsed.data.length === 0) {
          throw new Error(`CSV/TSV-Syntaxfehler: ${parsed.errors[0].message}`);
        }
        const ws = XLSX.utils.aoa_to_sheet(parsed.data);
        workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, ws, 'Tabelle1');
      } else {
        workbook = XLSX.read(req.buffer, { type: 'array' });
      }

      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        throw new Error('Die Arbeitsmappe enthält kein Tabellenblatt.');
      }
      const sheet = workbook.Sheets[firstSheetName];

      if (req.targetFormat === 'xlsx' || req.targetFormat === 'ods') {
        const outBytes = XLSX.write(workbook, {
          bookType: req.targetFormat,
          type: 'array',
        }) as ArrayBuffer;
        const mime =
          req.targetFormat === 'xlsx'
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'application/vnd.oasis.opendocument.spreadsheet';
        self.postMessage(
          {
            id: req.id,
            ok: true,
            buffer: outBytes,
            mimeType: mime,
            detail: `${workbook.SheetNames.length} Tabellenblatt/Blätter`,
          } satisfies DataWorkerResponse,
          [outBytes]
        );
        return;
      }

      const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
      const delim = req.targetFormat === 'tsv' ? '\t' : req.delimiter;
      const csvText = Papa.unparse(aoa, { delimiter: delim });
      const outBytes = withOptionalBom(csvText, req.targetFormat === 'csv' && req.utf8Bom);
      const outBuf = new Uint8Array(outBytes).buffer;

      self.postMessage(
        {
          id: req.id,
          ok: true,
          buffer: outBuf,
          mimeType: req.targetFormat === 'tsv' ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8',
          textPreview: csvText.slice(0, 4000),
          detail: `${aoa.length} Zeilen${req.targetFormat === 'csv' && req.utf8Bom ? ' · UTF-8 BOM' : ''}`,
        } satisfies DataWorkerResponse,
        [outBuf]
      );
      return;
    }

    if (req.mode === 'structured') {
      const yaml = await import('js-yaml');
      const { XMLParser, XMLBuilder } = await import('fast-xml-parser');
      const Papa = (await import('papaparse')).default;
      const TOML = await import('smol-toml');

      const cleanText = req.text.replace(/^\uFEFF/, '').trim();
      if (!cleanText) {
        throw new Error('Die Eingabedatei ist leer.');
      }

      let parsedData: unknown;

      switch (req.sourceFormat) {
        case 'json': {
          try {
            parsedData = JSON.parse(cleanText);
          } catch (e) {
            throw new Error(`Ungültiges JSON: ${e instanceof Error ? e.message : 'Syntaxfehler'}`);
          }
          break;
        }
        case 'yaml': {
          try {
            parsedData = yaml.load(cleanText);
          } catch (e) {
            throw new Error(`Ungültiges YAML: ${e instanceof Error ? e.message : 'Syntaxfehler'}`);
          }
          break;
        }
        case 'xml': {
          try {
            const parser = new XMLParser({
              ignoreAttributes: false,
              attributeNamePrefix: '@_',
              parseTagValue: true,
            });
            parsedData = parser.parse(cleanText);
          } catch (e) {
            throw new Error(`Ungültiges XML: ${e instanceof Error ? e.message : 'Syntaxfehler'}`);
          }
          break;
        }
        case 'toml': {
          try {
            parsedData = TOML.parse(cleanText);
          } catch (e) {
            throw new Error(`Ungültiges TOML: ${e instanceof Error ? e.message : 'Syntaxfehler'}`);
          }
          break;
        }
        case 'csv': {
          const parsed = Papa.parse<Record<string, unknown>>(cleanText, {
            header: true,
            skipEmptyLines: true,
            dynamicTyping: true,
          });
          if (parsed.errors.length > 0 && parsed.data.length === 0) {
            throw new Error(`Ungültiges CSV: ${parsed.errors[0].message}`);
          }
          parsedData = parsed.data;
          break;
        }
      }

      let outputText = '';
      let mimeType = 'text/plain;charset=utf-8';

      switch (req.targetFormat) {
        case 'json':
          outputText = JSON.stringify(parsedData, null, 2);
          mimeType = 'application/json;charset=utf-8';
          break;
        case 'yaml':
          outputText = yaml.dump(parsedData, { indent: 2, noRefs: true });
          mimeType = 'application/yaml;charset=utf-8';
          break;
        case 'xml': {
          const builder = new XMLBuilder({
            ignoreAttributes: false,
            attributeNamePrefix: '@_',
            format: true,
            indentBy: '  ',
          });
          const wrapped =
            typeof parsedData === 'object' && parsedData !== null && !Array.isArray(parsedData)
              ? parsedData
              : { daten: { eintrag: parsedData } };
          outputText = `<?xml version="1.0" encoding="UTF-8"?>\n${builder.build(wrapped)}`;
          mimeType = 'application/xml;charset=utf-8';
          break;
        }
        case 'toml': {
          const obj =
            typeof parsedData === 'object' && parsedData !== null && !Array.isArray(parsedData)
              ? (parsedData as Record<string, unknown>)
              : { eintraege: parsedData };
          try {
            outputText = TOML.stringify(obj);
          } catch (e) {
            throw new Error(
              `TOML-Serialisierung fehlgeschlagen (TOML benötigt ein Objekt als Wurzel ohne null-Werte): ${
                e instanceof Error ? e.message : ''
              }`
            );
          }
          mimeType = 'application/toml;charset=utf-8';
          break;
        }
        case 'csv': {
          const rows = normalizeRowsForTable(parsedData);
          outputText = Papa.unparse(rows, { delimiter: req.delimiter });
          mimeType = 'text/csv;charset=utf-8';
          break;
        }
      }

      const encoded = withOptionalBom(outputText, req.targetFormat === 'csv' && req.utf8Bom);
      const outBuf = new Uint8Array(encoded).buffer;

      self.postMessage(
        {
          id: req.id,
          ok: true,
          buffer: outBuf,
          mimeType,
          textPreview: outputText.slice(0, 5000),
        } satisfies DataWorkerResponse,
        [outBuf]
      );
      return;
    }

    if (req.mode === 'table-export') {
      const XLSX = await import('xlsx');
      const Papa = (await import('papaparse')).default;

      let rows: Array<Record<string, unknown>> = [];

      if (req.sourceFormat === 'csv') {
        const text = new TextDecoder('utf-8').decode(req.buffer).replace(/^\uFEFF/, '');
        const parsed = Papa.parse<Record<string, unknown>>(text, {
          header: true,
          skipEmptyLines: true,
          dynamicTyping: true,
        });
        rows = parsed.data;
      } else if (req.sourceFormat === 'xlsx') {
        const wb = XLSX.read(req.buffer, { type: 'array' });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) throw new Error('Keine Tabelle in der XLSX-Datei gefunden.');
        rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], { defval: '' });
      } else if (req.sourceFormat === 'json') {
        const text = new TextDecoder('utf-8').decode(req.buffer).replace(/^\uFEFF/, '');
        const parsed = JSON.parse(text);
        rows = normalizeRowsForTable(parsed);
      }

      if (rows.length === 0) {
        throw new Error('Die Eingabedatei enthält keine Datenzeilen.');
      }

      const columns = Array.from(
        rows.reduce((set, row) => {
          Object.keys(row).forEach((k) => set.add(k));
          return set;
        }, new Set<string>())
      );

      let outputText = '';
      let mimeType = 'text/plain;charset=utf-8';

      if (req.targetFormat === 'md-table') {
        const header = `| ${columns.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`;
        const sep = `| ${columns.map(() => '---').join(' | ')} |`;
        const body = rows.map(
          (row) =>
            `| ${columns
              .map((c) => String(row[c] ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|'))
              .join(' | ')} |`
        );
        outputText = [header, sep, ...body].join('\n');
        mimeType = 'text/markdown;charset=utf-8';
      } else if (req.targetFormat === 'html-table') {
        const ths = columns.map((c) => `      <th>${escapeHtml(c)}</th>`).join('\n');
        const trs = rows
          .map(
            (row) =>
              `    <tr>\n${columns
                .map((c) => `      <td>${escapeHtml(row[c] ?? '')}</td>`)
                .join('\n')}\n    </tr>`
          )
          .join('\n');
        outputText = `<table>\n  <thead>\n    <tr>\n${ths}\n    </tr>\n  </thead>\n  <tbody>\n${trs}\n  </tbody>\n</table>`;
        mimeType = 'text/html;charset=utf-8';
      } else {
        const tbl = sanitizeIdentifier(req.tableName);
        const colList = columns.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
        outputText = rows
          .map(
            (row) =>
              `INSERT INTO "${tbl}" (${colList}) VALUES (${columns
                .map((c) => escapeSqlValue(row[c]))
                .join(', ')});`
          )
          .join('\n');
        mimeType = 'application/sql;charset=utf-8';
      }

      const bytes = new TextEncoder().encode(outputText);
      const outBuf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      self.postMessage(
        {
          id: req.id,
          ok: true,
          buffer: outBuf,
          mimeType,
          textPreview: outputText.slice(0, 5000),
          detail: `${rows.length} Zeilen · ${columns.length} Spalten`,
        } satisfies DataWorkerResponse,
        [outBuf]
      );
      return;
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Fehler bei der Datenkonvertierung.';
    self.postMessage({ id: req.id, ok: false, error: message } satisfies DataWorkerResponse);
  }
};
