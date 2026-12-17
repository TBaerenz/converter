import React, { useState, useCallback } from 'react';
import { UploadCloud, ShieldCheck, Loader2 } from 'lucide-react';

interface SmartDropzoneProps {
  onFilesAdded: (files: File[]) => void;
  isAnalyzing: boolean;
  compact?: boolean;
  onTriggerFilePicker: () => void;
}

export const SmartDropzone: React.FC<SmartDropzoneProps> = ({
  onFilesAdded,
  isAnalyzing,
  compact = false,
  onTriggerFilePicker,
}) => {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      const dropped = Array.from(e.dataTransfer.files || []);
      if (dropped.length > 0) {
        onFilesAdded(dropped);
      }
    },
    [onFilesAdded]
  );

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Dateien per Drag and Drop ablegen oder zur Auswahl klicken"
      onClick={onTriggerFilePicker}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onTriggerFilePicker();
        }
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`group relative cursor-pointer rounded-xl border-2 border-dashed transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
        compact ? 'px-6 py-6' : 'px-8 py-12'
      } ${
        isDragging
          ? 'border-blue-600 bg-blue-50/70'
          : 'border-slate-300 bg-white hover:border-slate-400 hover:bg-slate-50/60'
      }`}
    >
      <div className="mx-auto flex max-w-xl flex-col items-center text-center">
        <div
          className={`mb-4 flex h-12 w-12 items-center justify-center rounded-xl border transition-colors ${
            isDragging
              ? 'border-blue-200 bg-blue-100 text-blue-700'
              : 'border-slate-200 bg-slate-50 text-slate-700 group-hover:bg-slate-100'
          }`}
        >
          {isAnalyzing ? (
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" aria-hidden="true" />
          ) : (
            <UploadCloud className="h-6 w-6" aria-hidden="true" />
          )}
        </div>

        <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
          {isAnalyzing
            ? 'Analysiere Magic Bytes…'
            : compact
            ? 'Weitere Dateien hinzufügen (Drag & Drop oder klicken)'
            : 'Dateien hier ablegen oder auswählen'}
        </h2>

        <p className="mt-1.5 text-sm text-slate-600">
          Automatische Formaterkennung anhand der echten Datei-Signatur (Magic Bytes) —
          Mehrfachauswahl unterstützt.
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            100 % lokal im Browser-RAM
          </span>
          <span aria-hidden="true">·</span>
          <span>Kein Server-Upload</span>
          <span aria-hidden="true">·</span>
          <span>Offlinefähig nach dem Laden</span>
        </div>
      </div>
    </div>
  );
};
