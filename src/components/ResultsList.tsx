import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  FolderOutput,
  Trash2,
} from 'lucide-react';
import type { ConversionOutput } from '../types/converter';
import { formatBytes, formatSizeDelta } from '../utils/formatBytes';
import {
  createManagedObjectUrl,
  downloadAllOutputs,
  downloadSingleOutput,
  revokeManagedObjectUrl,
  supportsDirectoryPicker,
} from '../utils/download';

interface ResultsListProps {
  outputs: ConversionOutput[];
  onClearOutputs: () => void;
}

export const ResultsList: React.FC<ResultsListProps> = ({ outputs, onClearOutputs }) => {
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [batchStatus, setBatchStatus] = useState<string | null>(null);

  useEffect(() => {
    const urls: Record<string, string> = {};
    for (const out of outputs) {
      if (
        out.mimeType.startsWith('image/') ||
        out.mimeType.startsWith('audio/') ||
        out.mimeType.startsWith('video/')
      ) {
        urls[out.id] = createManagedObjectUrl(out.blob);
      }
    }
    setPreviewUrls(urls);

    return () => {
      for (const url of Object.values(urls)) {
        revokeManagedObjectUrl(url);
      }
    };
  }, [outputs]);

  if (outputs.length === 0) return null;

  const canPickDirectory = supportsDirectoryPicker();

  const handleCopyText = async (out: ConversionOutput) => {
    if (!out.textPreview) return;
    try {
      await navigator.clipboard.writeText(out.textPreview);
      setCopiedId(out.id);
      setTimeout(() => setCopiedId((prev) => (prev === out.id ? null : prev)), 2000);
    } catch {
      // Fallback nicht nötig, Download steht immer bereit
    }
  };

  const handleDownloadAll = async (useFolderPicker: boolean) => {
    try {
      const res = await downloadAllOutputs(outputs, useFolderPicker);
      setBatchStatus(
        res.method === 'directory-picker'
          ? `${res.savedCount} Dateien direkt in den gewählten Ordner gespeichert.`
          : `${res.savedCount} Einzel-Downloads gestartet.`
      );
      setTimeout(() => setBatchStatus(null), 4000);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setBatchStatus('Ordner-Speicherung abgebrochen oder nicht verfügbar.');
    }
  };

  return (
    <section
      aria-label="Konvertierungsergebnisse"
      className="rounded-xl border border-slate-200 bg-white p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Fertige Ergebnisse ({outputs.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Jede Datei steht direkt ohne ZIP-Archiv einzeln zum Speichern bereit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {outputs.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => handleDownloadAll(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Alle einzeln herunterladen</span>
              </button>

              {canPickDirectory && (
                <button
                  type="button"
                  onClick={() => handleDownloadAll(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FolderOutput className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>In Ordner speichern…</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={onClearOutputs}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Verwerfen</span>
          </button>
        </div>
      </div>

      {batchStatus && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
          {batchStatus}
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4">
        {outputs.map((out) => {
          const delta = formatSizeDelta(out.sourceSize, out.size);
          const url = previewUrls[out.id];
          const isImage = out.mimeType.startsWith('image/');
          const isAudio = out.mimeType.startsWith('audio/');
          const isVideo = out.mimeType.startsWith('video/');

          return (
            <article
              key={out.id}
              className="flex min-w-0 max-w-full flex-col gap-4 overflow-hidden rounded-lg border border-slate-200 bg-slate-50/50 p-4 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="flex min-w-0 w-full flex-1 items-start gap-4">
                {/* Vorschau-Slot */}
                {isImage && url ? (
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <img
                      src={url}
                      alt={`Vorschau von ${out.fileName}`}
                      className="h-full w-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </div>
                )}

                <div className="min-w-0 w-full flex-1">
                  <h3 className="truncate text-sm font-semibold text-slate-900">
                    {out.fileName}
                  </h3>

                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                    <span className="font-mono tabular-nums">
                      {formatBytes(out.sourceSize)} → <strong className="text-slate-900">{formatBytes(out.size)}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-medium tabular-nums ${
                        delta.isSmaller ? 'text-emerald-700' : 'text-slate-600'
                      }`}
                    >
                      {delta.label}
                    </span>
                    {out.detail && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">{out.detail}</span>
                      </>
                    )}
                  </div>

                  {/* Audio / Video Inline-Vorschau */}
                  {isAudio && url && (
                    <audio controls src={url} className="mt-3 h-8 w-full max-w-md" />
                  )}
                  {isVideo && url && (
                    <video
                      controls
                      src={url}
                      className="mt-3 max-h-48 w-full max-w-md rounded-lg border border-slate-200 bg-black"
                    />
                  )}

                  {/* Text / Code / Base64 Vorschau */}
                  {out.textPreview && (
                    <pre className="mt-3 max-h-36 w-full max-w-full overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[11px] leading-relaxed text-slate-700">
                      {out.textPreview}
                    </pre>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {out.textPreview && (
                  <button
                    type="button"
                    onClick={() => handleCopyText(out)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedId === out.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        <span>Kopiert</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Kopieren</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => downloadSingleOutput(out)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Herunterladen</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
