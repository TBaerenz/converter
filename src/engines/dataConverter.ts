import type {
  ConversionOutput,
  ConverterModule,
} from '../types/converter';
import type { DataWorkerRequest, DataWorkerResponse } from '../workers/dataWorker';
import { replaceFileExtension } from '../utils/formatBytes';
import { runWorkerTask, throwIfAborted } from '../utils/workerClient';

const createDataWorker = () =>
  new Worker(new URL('../workers/dataWorker.ts', import.meta.url), { type: 'module' });

function makeOutputId(prefix: string, idx: number): string {
  return `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
}

const TARGET_EXT_MAP: Record<string, string> = {
  xlsx: 'xlsx',
  csv: 'csv',
  tsv: 'tsv',
  ods: 'ods',
  json: 'json',
  yaml: 'yaml',
  xml: 'xml',
  toml: 'toml',
  'md-table': 'md',
  'html-table': 'html',
  sql: 'sql',
  md: 'md',
  html: 'html',
};

export const dataConverterModules: ConverterModule[] = [
  {
    id: 'data-spreadsheet',
    name: 'Tabellenkalkulation (XLSX ↔ CSV ↔ TSV ↔ ODS)',
    category: 'data',
    description:
      'Konvertiert Excel-, LibreOffice- und Text-Tabellen mit wählbarem Trennzeichen und UTF-8-BOM für deutsches Excel.',
    techInfo: 'Läuft im Web Worker via SheetJS (xlsx) und PapaParse.',
    engineType: 'js',
    inputFormats: ['xlsx', 'csv', 'tsv', 'ods'],
    inputMimes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv',
      'text/tab-separated-values',
      'application/vnd.oasis.opendocument.spreadsheet',
    ],
    inputExtensions: ['xlsx', 'csv', 'tsv', 'ods'],
    outputFormats: [
      {
        id: 'xlsx',
        label: 'Excel (XLSX)',
        extension: 'xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
      { id: 'csv', label: 'CSV', extension: 'csv', mimeType: 'text/csv' },
      { id: 'tsv', label: 'TSV', extension: 'tsv', mimeType: 'text/tab-separated-values' },
      {
        id: 'ods',
        label: 'OpenDocument (ODS)',
        extension: 'ods',
        mimeType: 'application/vnd.oasis.opendocument.spreadsheet',
      },
    ],
    options: [
      {
        key: 'delimiter',
        label: 'CSV-Trennzeichen',
        type: 'select',
        defaultValue: ';',
        forOutputFormats: ['csv'],
        options: [
          { value: ';', label: 'Semikolon (;) — Deutsches Excel' },
          { value: ',', label: 'Komma (,) — International' },
        ],
      },
      {
        key: 'utf8Bom',
        label: 'UTF-8 mit BOM (empfohlen für Umlaute in Excel)',
        type: 'boolean',
        defaultValue: true,
        forOutputFormats: ['csv'],
      },
    ],
    convert: async (files, targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const delimiter = (options.delimiter === ',' ? ',' : ';') as ',' | ';';
      const utf8Bom = Boolean(options.utf8Bom ?? true);

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: 'processing',
          message: `Konvertiere Tabelle ${item.name}…`,
        });

        const buf = await item.file.arrayBuffer();
        const res = await runWorkerTask<DataWorkerRequest, DataWorkerResponse>(
          createDataWorker,
          {
            id: `sheet-${i}-${Date.now()}`,
            mode: 'spreadsheet',
            buffer: buf,
            sourceFormat: item.detectedFormat as 'xlsx' | 'csv' | 'tsv' | 'ods',
            targetFormat: targetFormat as 'xlsx' | 'csv' | 'tsv' | 'ods',
            delimiter,
            utf8Bom,
          },
          [buf],
          abortSignal
        );

        const blob = new Blob([res.buffer], { type: res.mimeType });
        results.push({
          id: makeOutputId('sheet', i),
          fileName: replaceFileExtension(item.name, TARGET_EXT_MAP[targetFormat]),
          mimeType: res.mimeType,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          textPreview: res.textPreview,
          detail: res.detail,
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'data-structured',
    name: 'Strukturierte Daten (JSON ↔ YAML ↔ XML ↔ CSV ↔ TOML)',
    category: 'data',
    description:
      'Transformiert Konfigurations- und Datenaustauschformate mit Syntax-Validierung und klaren Fehlermeldungen.',
    techInfo: 'Web Worker mit js-yaml, fast-xml-parser, smol-toml und PapaParse.',
    engineType: 'js',
    inputFormats: ['json', 'yaml', 'xml', 'csv', 'toml'],
    inputMimes: [
      'application/json',
      'application/yaml',
      'application/xml',
      'text/csv',
      'application/toml',
    ],
    inputExtensions: ['json', 'yaml', 'yml', 'xml', 'csv', 'toml'],
    outputFormats: [
      { id: 'json', label: 'JSON', extension: 'json', mimeType: 'application/json' },
      { id: 'yaml', label: 'YAML', extension: 'yaml', mimeType: 'application/yaml' },
      { id: 'xml', label: 'XML', extension: 'xml', mimeType: 'application/xml' },
      { id: 'csv', label: 'CSV', extension: 'csv', mimeType: 'text/csv' },
      { id: 'toml', label: 'TOML', extension: 'toml', mimeType: 'application/toml' },
    ],
    options: [
      {
        key: 'delimiter',
        label: 'CSV-Trennzeichen',
        type: 'select',
        defaultValue: ';',
        forOutputFormats: ['csv'],
        options: [
          { value: ';', label: 'Semikolon (;) — Deutsches Excel' },
          { value: ',', label: 'Komma (,) — Standard' },
        ],
      },
      {
        key: 'utf8Bom',
        label: 'UTF-8 mit BOM',
        type: 'boolean',
        defaultValue: true,
        forOutputFormats: ['csv'],
      },
    ],
    convert: async (files, targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const delimiter = (options.delimiter === ',' ? ',' : ';') as ',' | ';';
      const utf8Bom = Boolean(options.utf8Bom ?? true);

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: 'processing',
          message: `Transformiere ${item.name} nach ${targetFormat.toUpperCase()}…`,
        });

        const text = await item.file.text();
        const res = await runWorkerTask<DataWorkerRequest, DataWorkerResponse>(
          createDataWorker,
          {
            id: `struct-${i}-${Date.now()}`,
            mode: 'structured',
            text,
            sourceFormat: item.detectedFormat as 'json' | 'yaml' | 'xml' | 'csv' | 'toml',
            targetFormat: targetFormat as 'json' | 'yaml' | 'xml' | 'csv' | 'toml',
            delimiter,
            utf8Bom,
          },
          [],
          abortSignal
        );

        const blob = new Blob([res.buffer], { type: res.mimeType });
        results.push({
          id: makeOutputId('struct', i),
          fileName: replaceFileExtension(item.name, TARGET_EXT_MAP[targetFormat]),
          mimeType: res.mimeType,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          textPreview: res.textPreview,
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'data-table-export',
    name: 'Tabellen-Export (Markdown / HTML / SQL INSERT)',
    category: 'data',
    description:
      'Erzeugt aus CSV-, XLSX- oder JSON-Dateien saubere Markdown-Tabellen, HTML-Tabellen oder SQL-INSERT-Statements.',
    techInfo: 'Verarbeitung im Web Worker mit automatischer Spaltenerkennung und SQL-Escaping.',
    engineType: 'js',
    inputFormats: ['csv', 'xlsx', 'json'],
    inputMimes: [
      'text/csv',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/json',
    ],
    inputExtensions: ['csv', 'xlsx', 'json'],
    outputFormats: [
      { id: 'md-table', label: 'Markdown-Tabelle (.md)', extension: 'md', mimeType: 'text/markdown' },
      { id: 'html-table', label: 'HTML-Tabelle (.html)', extension: 'html', mimeType: 'text/html' },
      { id: 'sql', label: 'SQL INSERT (.sql)', extension: 'sql', mimeType: 'application/sql' },
    ],
    convert: async (files, targetFormat, options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const delimiter = (options.delimiter === ',' ? ',' : ';') as ',' | ';';

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: 'processing',
          message: `Exportiere ${item.name}…`,
        });

        const buf = await item.file.arrayBuffer();
        const tableBaseName = item.name.replace(/\.[^.]+$/, '');
        const res = await runWorkerTask<DataWorkerRequest, DataWorkerResponse>(
          createDataWorker,
          {
            id: `export-${i}-${Date.now()}`,
            mode: 'table-export',
            buffer: buf,
            sourceFormat: item.detectedFormat as 'csv' | 'xlsx' | 'json',
            targetFormat: targetFormat as 'md-table' | 'html-table' | 'sql',
            tableName: tableBaseName,
            delimiter,
          },
          [buf],
          abortSignal
        );

        const blob = new Blob([res.buffer], { type: res.mimeType });
        results.push({
          id: makeOutputId('export', i),
          fileName: replaceFileExtension(item.name, TARGET_EXT_MAP[targetFormat]),
          mimeType: res.mimeType,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          textPreview: res.textPreview,
          detail: res.detail,
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
  {
    id: 'doc-markdown-html',
    name: 'Markdown ↔ HTML',
    category: 'documents',
    description:
      'Wandelt Markdown (.md) in bereinigtes, sicheres HTML um oder konvertiert HTML-Dokumente zurück in sauberes Markdown.',
    techInfo: 'Verwendet marked, DOMPurify (XSS-Schutz) und Turndown lokal im Browser.',
    engineType: 'js',
    inputFormats: ['md', 'html'],
    inputMimes: ['text/markdown', 'text/html'],
    inputExtensions: ['md', 'markdown', 'html', 'htm'],
    outputFormats: [
      { id: 'html', label: 'HTML (.html)', extension: 'html', mimeType: 'text/html' },
      { id: 'md', label: 'Markdown (.md)', extension: 'md', mimeType: 'text/markdown' },
    ],
    convert: async (files, targetFormat, _options, onProgress, abortSignal) => {
      const results: ConversionOutput[] = [];
      const { marked } = await import('marked');
      const DOMPurify = (await import('dompurify')).default;
      const TurndownService = (await import('turndown')).default;

      for (let i = 0; i < files.length; i++) {
        throwIfAborted(abortSignal);
        const item = files[i];
        onProgress({
          percent: Math.round((i / files.length) * 90) + 5,
          stage: 'processing',
          message: `Konvertiere ${item.name}…`,
        });

        const text = await item.file.text();
        let outputText = '';
        let mimeType = 'text/plain;charset=utf-8';

        if (targetFormat === 'html') {
          const rendered = await marked.parse(text);
          const cleanHtml = DOMPurify.sanitize(rendered);
          outputText = `<!doctype html>\n<html lang="de">\n<head>\n  <meta charset="utf-8" />\n  <title>${item.name}</title>\n</head>\n<body>\n${cleanHtml}\n</body>\n</html>\n`;
          mimeType = 'text/html;charset=utf-8';
        } else {
          const cleanHtml = DOMPurify.sanitize(text);
          const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
          outputText = td.turndown(cleanHtml);
          mimeType = 'text/markdown;charset=utf-8';
        }

        const blob = new Blob([outputText], { type: mimeType });
        results.push({
          id: makeOutputId('mdhtml', i),
          fileName: replaceFileExtension(item.name, TARGET_EXT_MAP[targetFormat]),
          mimeType,
          blob,
          size: blob.size,
          sourceFileName: item.name,
          sourceSize: item.size,
          textPreview: outputText.slice(0, 5000),
        });
      }

      onProgress({ percent: 100, stage: 'finalizing', message: 'Abgeschlossen.' });
      return results;
    },
  },
];
