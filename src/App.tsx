import React, { useCallback, useEffect, useRef, useState } from 'react';
import { registerAllConverters } from './registry/registerAll';
import {
  type ConversionOptions,
  type ConversionOutput,
  type ConversionProgress,
  type DetectedFile,
} from './types/converter';
import type { TargetMatch } from './registry/ConverterRegistry';
import { analyzeFile } from './utils/magicBytes';
import { revokeAllManagedObjectUrls } from './utils/download';
import { Header } from './components/Header';
import { SmartDropzone } from './components/SmartDropzone';
import { ConversionWorkspace } from './components/ConversionWorkspace';
import { ResultsList } from './components/ResultsList';
import { CatalogView } from './components/CatalogView';
import { ArchitectureInfo } from './components/ArchitectureInfo';
import { PrivacyStatusBar } from './components/PrivacyStatusBar';
import { PrivacyModal } from './components/PrivacyModal';

// Registry einmalig synchron beim App-Start befüllen
registerAllConverters();

export const App: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [files, setFiles] = useState<DetectedFile[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [progress, setProgress] = useState<ConversionProgress | null>(null);
  const [outputs, setOutputs] = useState<ConversionOutput[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);

  // Beim Verlassen der Seite alle ObjectURLs freigeben
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      revokeAllManagedObjectUrls();
    };
  }, []);

  const handleFilesAdded = useCallback(async (rawFiles: File[]) => {
    if (rawFiles.length === 0) return;
    setIsAnalyzing(true);
    setErrorMessage(null);
    try {
      const analyzed = await Promise.all(rawFiles.map((f) => analyzeFile(f)));
      setFiles((prev) => [...prev, ...analyzed]);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Die ausgewählten Dateien konnten nicht analysiert werden.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  }, []);

  const handleTriggerFilePicker = useCallback(() => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }, []);

  const handleRemoveFile = useCallback((id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
    setErrorMessage(null);
  }, []);

  const handleClearFiles = useCallback(() => {
    setFiles([]);
    setErrorMessage(null);
  }, []);

  const handleClearOutputs = useCallback(() => {
    revokeAllManagedObjectUrls();
    setOutputs([]);
  }, []);

  const handleStartConvert = useCallback(
    async (match: TargetMatch, options: ConversionOptions) => {
      if (files.length === 0) return;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsConverting(true);
      setErrorMessage(null);
      setProgress({
        percent: 4,
        stage: 'initializing',
        message: 'Starte lokale Konvertierung…',
      });

      try {
        const result = await match.module.convert(
          files,
          match.format.id,
          options,
          (p) => setProgress(p),
          controller.signal
        );
        revokeAllManagedObjectUrls();
        setOutputs(result);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setErrorMessage(
            'Der Vorgang wurde sofort abgebrochen und hinterlässt keine Teil-Daten im Cache. Tipp: Alle Sofort-Konverter (Rasterbilder, SVG, ICO, Base64, CSV/XLSX/JSON/YAML/XML/TOML, Markdown/HTML, PDF-Text & Bilder→PDF) funktionieren direkt und ganz ohne WASM-Download.'
          );
        } else if (err instanceof RangeError) {
          setErrorMessage(
            'Nicht genügend Arbeitsspeicher im Browser für diese Dateigröße verfügbar.'
          );
        } else {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Bei der lokalen Konvertierung ist ein unerwarteter Fehler aufgetreten.'
          );
        }
      } finally {
        setIsConverting(false);
        setProgress(null);
        abortControllerRef.current = null;
      }
    },
    [files]
  );

  const handleCancelConvert = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  return (
    <div id="top" className="min-h-screen bg-slate-50 pb-16 text-slate-900">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          if (picked.length > 0) handleFilesAdded(picked);
        }}
      />

      <Header onPickFiles={handleTriggerFilePicker} />

      <main className="mx-auto max-w-6xl space-y-12 px-6 py-10">
        {/* Hero & Smarte Dropzone */}
        <section id="konverter" className="space-y-6">
          <div className="max-w-3xl">
            <div className="flex items-center gap-4">
              <img
                src="./favicon.svg"
                alt=""
                aria-hidden="true"
                className="h-12 w-12 shrink-0 sm:h-14 sm:w-14"
              />
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                Dateien konvertieren
                <span className="block">zu 100 % lokal in deinem Browser</span>
              </h1>
            </div>
            <p className="mt-3 text-base leading-relaxed text-slate-600">
              Keine Server-Uploads, keine Warteschlangen, voller Datenschutz. Ziehe Bilder, PDFs,
              Office-Dokumente, Tabellen, Medien oder Schriften in das Feld — die Erkennung erfolgt
              sofort über Magic Bytes.
            </p>
          </div>

          <SmartDropzone
            onFilesAdded={handleFilesAdded}
            isAnalyzing={isAnalyzing}
            compact={files.length > 0}
            onTriggerFilePicker={handleTriggerFilePicker}
          />

          <ConversionWorkspace
            files={files}
            onRemoveFile={handleRemoveFile}
            onClearFiles={handleClearFiles}
            onStartConvert={handleStartConvert}
            onCancelConvert={handleCancelConvert}
            isConverting={isConverting}
            progress={progress}
            errorMessage={errorMessage}
            onDismissError={() => setErrorMessage(null)}
          />

          <ResultsList outputs={outputs} onClearOutputs={handleClearOutputs} />
        </section>

        <CatalogView onFilesSelectedFromCatalog={handleFilesAdded} />

        <ArchitectureInfo />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-xs text-slate-500">
          <span>DateiWerk — Privacy-First Dateikonverter</span>
          <span>Alle Berechnungen erfolgen lokal über Web Worker &amp; WebAssembly</span>
        </div>
      </footer>

      <PrivacyStatusBar
        isWorking={isConverting}
        isLoadingEngine={isConverting && progress?.stage === 'loading-engine'}
        onOpenPrivacyModal={() => setPrivacyModalOpen(true)}
      />

      <PrivacyModal
        open={privacyModalOpen}
        onClose={() => setPrivacyModalOpen(false)}
        isConverting={isConverting}
      />
    </div>
  );
};

export default App;
