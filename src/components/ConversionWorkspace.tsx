import React, { useMemo, useState, useEffect } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Cpu,
  FileCheck2,
  Play,
  RotateCw,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  ENGINE_BADGE_LABELS,
  type ConversionOptions,
  type ConversionProgress,
  type DetectedFile,
  type OptionField,
} from '../types/converter';
import { converterRegistry, type TargetMatch } from '../registry/ConverterRegistry';
import { formatBytes } from '../utils/formatBytes';
import { Tooltip } from './Tooltip';
import { ImageRotatePanel } from './ImageRotatePanel';

interface ConversionWorkspaceProps {
  files: DetectedFile[];
  onRemoveFile: (id: string) => void;
  onClearFiles: () => void;
  onStartConvert: (
    match: TargetMatch,
    options: ConversionOptions
  ) => void;
  onCancelConvert: () => void;
  isConverting: boolean;
  progress: ConversionProgress | null;
  errorMessage: string | null;
  onDismissError: () => void;
}

const THREE_HUNDRED_MB = 300 * 1024 * 1024;

export const ConversionWorkspace: React.FC<ConversionWorkspaceProps> = ({
  files,
  onRemoveFile,
  onClearFiles,
  onStartConvert,
  onCancelConvert,
  isConverting,
  progress,
  errorMessage,
  onDismissError,
}) => {
  const targets = useMemo(() => {
    const raw = converterRegistry.getCommonTargetsForFiles(files);
    const rotateIdx = raw.findIndex((t) => t.module.id === 'image-rotate');
    if (rotateIdx > 0) {
      return [raw[rotateIdx], ...raw.slice(0, rotateIdx), ...raw.slice(rotateIdx + 1)];
    }
    return raw;
  }, [files]);

  const [selectedKey, setSelectedKey] = useState<string>('');
  const [options, setOptions] = useState<ConversionOptions>({});

  // Automatisch erstes verfügbares Zielformat wählen, wenn sich Dateien ändern
  // („Drehen & neu speichern“ bleibt als erste Option sichtbar, öffnet sich aber erst bei Klick)
  useEffect(() => {
    if (targets.length === 0) {
      setSelectedKey('');
      return;
    }
    const stillValid = targets.some((t) => `${t.module.id}:${t.format.id}` === selectedKey);
    if (!stillValid) {
      const initial = targets.find((t) => t.module.id !== 'image-rotate') ?? targets[0];
      setSelectedKey(`${initial.module.id}:${initial.format.id}`);
    }
  }, [targets, selectedKey]);

  const activeMatch = useMemo(
    () => targets.find((t) => `${t.module.id}:${t.format.id}` === selectedKey) ?? null,
    [targets, selectedKey]
  );

  // Standardwerte für Optionen setzen, wenn aktives Modul wechselt
  useEffect(() => {
    if (activeMatch?.module.id === 'image-rotate') {
      setOptions({
        rotateAngle: 0,
        rotateCropMode: 'fit',
        rotateBackground: 'transparent',
        rotateOutputFormat: 'keep',
        quality: 90,
      });
      return;
    }
    if (!activeMatch?.module.options) {
      setOptions({});
      return;
    }
    const defaults: ConversionOptions = {};
    for (const field of activeMatch.module.options) {
      defaults[field.key] = field.defaultValue;
    }
    setOptions(defaults);
  }, [activeMatch?.module.id]);

  const visibleOptions: OptionField[] = useMemo(() => {
    if (!activeMatch?.module.options) return [];
    const inputFormats = new Set(files.map((f) => f.detectedFormat));
    return activeMatch.module.options.filter((opt) => {
      if (opt.forOutputFormats && !opt.forOutputFormats.includes(activeMatch.format.id)) {
        return false;
      }
      if (
        opt.forInputFormats &&
        !opt.forInputFormats.some((fmt) => inputFormats.has(fmt))
      ) {
        return false;
      }
      return true;
    });
  }, [activeMatch, files]);

  const hasLargeFileWarning = useMemo(
    () => files.some((f) => f.size > THREE_HUNDRED_MB),
    [files]
  );

  if (files.length === 0) return null;

  const activeEngineMeta = activeMatch ? ENGINE_BADGE_LABELS[activeMatch.module.engineType] : null;

  return (
    <section
      aria-label="Aktive Konvertierung"
      className="rounded-xl border border-slate-200 bg-white p-6"
    >
      {/* Kopfzeile Dateiliste */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Ausgewählte Dateien ({files.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Erkannt über Magic-Byte-Inspektion im lokalen Arbeitsspeicher
          </p>
        </div>
        <button
          type="button"
          onClick={onClearFiles}
          disabled={isConverting}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Liste leeren</span>
        </button>
      </div>

      {/* Dateiliste */}
      <ul className="divide-y divide-slate-100">
        {files.map((file) => (
          <li
            key={file.id}
            className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <FileCheck2 className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                <span className="truncate font-medium text-slate-900">{file.name}</span>
                {file.extensionMismatch && (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    Endung weicht vom echten Typ ab
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-6 text-xs text-slate-500">
                <span className="font-medium text-slate-700">{file.detectedLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatBytes(file.size)}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] text-slate-400">
                  {file.detectionMethod === 'magic-bytes'
                    ? `Magic Bytes: ${file.signatureHint}`
                    : file.detectionMethod === 'content-heuristic'
                    ? 'Inhaltsanalyse'
                    : 'Dateiendung'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onRemoveFile(file.id)}
              disabled={isConverting}
              aria-label={`${file.name} entfernen`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>

      {/* RAM-Warnung bei Dateien > 300 MB */}
      {hasLargeFileWarning && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <div>
            <p className="font-semibold">Große Datei erkannt (&gt; 300 MB)</p>
            <p className="mt-0.5 text-amber-800">
              Da alle Daten zu 100 % im Arbeitsspeicher des Browsers verarbeitet werden, können sehr
              große Mediendateien je nach Gerät zu Speicherengpässen führen.
            </p>
          </div>
        </div>
      )}

      {/* Zielformat-Auswahl oder Hinweis bei gemischten/nicht unterstützten Formaten */}
      <div className="mt-6 border-t border-slate-200 pt-5">
        {targets.length === 0 ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-medium">
              {files.length > 1
                ? 'Für diese Kombination unterschiedlicher Dateitypen gibt es kein gemeinsames Zielformat.'
                : `Das erkannte Format (${files[0].detectedLabel}) wird nicht unterstützt oder liegt in einem ausgeschlossenen Format vor.`}
            </p>
            <p className="mt-1 text-xs text-amber-800">
              {files.length > 1
                ? 'Entferne abweichende Dateien aus der Liste, um passende Zielformate auszuwählen (z. B. nur Bilder für Mehrseiten-PDF oder einheitliche Formate).'
                : 'Prüfe im Format-Katalog unten alle unterstützten Eingabe- und Zielformate.'}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-sm font-semibold text-slate-900">
                  Zielformat wählen
                </label>
                {activeMatch && activeEngineMeta && (
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {activeMatch.module.engineType === 'wasm' ? (
                        <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                      ) : (
                        <Zap className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      )}
                      {activeEngineMeta.label}
                    </span>
                    <Tooltip
                      text={activeMatch.module.techInfo}
                      label={`Technik-Info zu ${activeMatch.module.name}`}
                    />
                  </div>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap gap-2">
                {targets.map((match) => {
                  const key = `${match.module.id}:${match.format.id}`;
                  const isSelected = key === selectedKey;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={isConverting}
                      onClick={() => setSelectedKey(key)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                        isSelected
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {match.format.id === 'rotate' && (
                        <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{match.format.label}</span>
                      {match.module.supportsMultiFileMerge && files.length > 1 && (
                        <span
                          className={`text-xs ${
                            isSelected ? 'text-blue-100' : 'text-slate-400'
                          }`}
                        >
                          ({files.length} Seiten)
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {activeMatch?.module.warningHint && (
                <p className="mt-2.5 text-xs text-slate-500">
                  Hinweis: {activeMatch.module.warningHint}
                </p>
              )}
            </div>

            {/* Interaktives Dreh-Werkzeug (nur sichtbar bei Klick auf „Drehen & neu speichern“) */}
            {activeMatch?.module.id === 'image-rotate' && (
              <ImageRotatePanel
                files={files}
                options={options}
                onChangeOptions={setOptions}
                disabled={isConverting}
              />
            )}

            {/* Kontextabhängige Optionen */}
            {visibleOptions.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                <p className="mb-3 text-xs font-semibold tracking-wide text-slate-700">
                  Konvertierungs-Optionen
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  {visibleOptions.map((field) => {
                    const currentVal = options[field.key] ?? field.defaultValue;

                    if (field.type === 'range') {
                      return (
                        <div key={field.key} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <label
                              htmlFor={`opt-${field.key}`}
                              className="font-medium text-slate-700"
                            >
                              {field.label}
                            </label>
                            <span className="font-mono font-medium tabular-nums text-slate-900">
                              {String(currentVal)} {field.unit ?? ''}
                            </span>
                          </div>
                          <input
                            id={`opt-${field.key}`}
                            type="range"
                            min={field.min ?? 10}
                            max={field.max ?? 100}
                            step={field.step ?? 5}
                            disabled={isConverting}
                            value={Number(currentVal)}
                            onChange={(e) =>
                              setOptions((prev) => ({
                                ...prev,
                                [field.key]: Number(e.target.value),
                              }))
                            }
                            className="w-full accent-blue-600 cursor-pointer"
                          />
                          {field.helperText && (
                            <p className="text-[11px] text-slate-500">{field.helperText}</p>
                          )}
                        </div>
                      );
                    }

                    if (field.type === 'select') {
                      return (
                        <div key={field.key} className="space-y-1.5">
                          <label
                            htmlFor={`opt-${field.key}`}
                            className="block text-xs font-medium text-slate-700"
                          >
                            {field.label}
                          </label>
                          <select
                            id={`opt-${field.key}`}
                            disabled={isConverting}
                            value={String(currentVal)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const numVal = Number(raw);
                              const matchedOpt = field.options?.find(
                                (o) => String(o.value) === raw
                              );
                              setOptions((prev) => ({
                                ...prev,
                                [field.key]:
                                  matchedOpt && typeof matchedOpt.value === 'number'
                                    ? numVal
                                    : raw,
                              }));
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                          >
                            {field.options?.map((o) => (
                              <option key={String(o.value)} value={String(o.value)}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    }

                    if (field.type === 'number') {
                      return (
                        <div key={field.key} className="space-y-1.5">
                          <label
                            htmlFor={`opt-${field.key}`}
                            className="block text-xs font-medium text-slate-700"
                          >
                            {field.label}
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              id={`opt-${field.key}`}
                              type="number"
                              min={field.min ?? 0}
                              max={field.max ?? 8000}
                              step={field.step ?? 10}
                              disabled={isConverting}
                              value={Number(currentVal)}
                              onChange={(e) =>
                                setOptions((prev) => ({
                                  ...prev,
                                  [field.key]: Math.max(0, Number(e.target.value) || 0),
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-800 focus:border-blue-600 focus:outline-none"
                            />
                            {field.unit && (
                              <span className="text-xs text-slate-500">{field.unit}</span>
                            )}
                          </div>
                          {field.helperText && (
                            <p className="text-[11px] text-slate-500">{field.helperText}</p>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div key={field.key} className="flex items-center gap-2.5 sm:col-span-2">
                        <input
                          id={`opt-${field.key}`}
                          type="checkbox"
                          disabled={isConverting}
                          checked={Boolean(currentVal)}
                          onChange={(e) =>
                            setOptions((prev) => ({
                              ...prev,
                              [field.key]: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 cursor-pointer"
                        />
                        <label
                          htmlFor={`opt-${field.key}`}
                          className="text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          {field.label}
                        </label>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Fehler- oder Abbruch-Hinweis */}
            {errorMessage && (
              <div
                role="alert"
                className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
                  errorMessage.includes('abgebrochen')
                    ? 'border-blue-200 bg-blue-50 text-blue-950'
                    : 'border-red-200 bg-red-50 text-red-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      errorMessage.includes('abgebrochen') ? 'text-blue-600' : 'text-red-600'
                    }`}
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold">
                      {errorMessage.includes('abgebrochen')
                        ? 'Vorgang gestoppt — keine Datenreste gespeichert'
                        : 'Konvertierung fehlgeschlagen'}
                    </p>
                    <p
                      className={`mt-0.5 text-xs ${
                        errorMessage.includes('abgebrochen') ? 'text-blue-900' : 'text-red-800'
                      }`}
                    >
                      {errorMessage}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDismissError}
                  aria-label="Hinweis schließen"
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Fortschritt oder Transparenter WASM-Lade-Dialog */}
            {isConverting && progress ? (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-blue-200 bg-blue-50/80 p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Cpu className="h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />
                      <p className="text-sm font-semibold text-blue-950">
                        {progress.stage === 'loading-engine'
                          ? `${progress.engineName || 'WASM-Engine'} wird einmalig geladen…`
                          : 'Lokale Verarbeitung im Web Worker…'}
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-blue-900">{progress.message}</p>

                    {progress.stage === 'loading-engine' && (
                      <p className="mt-2 text-xs leading-relaxed text-blue-800">
                        Die Engine wird einmalig in deinen lokalen Browser-Cache geladen.{' '}
                        <strong>Keine deiner Dateien verlässt dabei das Gerät</strong> — du kannst
                        den Download jederzeit rückstandsfrei abbrechen.
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right font-mono tabular-nums">
                      <span className="block text-sm font-bold text-blue-950">
                        {progress.percent} %
                      </span>
                      {typeof progress.loadedBytes === 'number' &&
                        typeof progress.totalBytes === 'number' &&
                        progress.totalBytes > 0 && (
                          <span className="block text-[11px] text-blue-800">
                            {formatBytes(progress.loadedBytes)} / {formatBytes(progress.totalBytes)}
                          </span>
                        )}
                    </div>
                    <button
                      type="button"
                      onClick={onCancelConvert}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                      <span>Abbrechen</span>
                    </button>
                  </div>
                </div>
                <div className="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-blue-200/80">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-200"
                    style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <div className="text-xs text-slate-500">
                  {activeMatch && (
                    <span>
                      Modul: <strong className="text-slate-700">{activeMatch.module.name}</strong>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!activeMatch}
                  onClick={() => activeMatch && onStartConvert(activeMatch, options)}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>
                    {activeMatch?.module.id === 'image-rotate'
                      ? files.length > 1
                        ? 'Gedrehte Bilder speichern'
                        : 'Gedrehtes Bild speichern'
                      : 'Jetzt lokal konvertieren'}
                  </span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
