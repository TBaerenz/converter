import React from 'react';
import { HardDrive, Lock, ShieldCheck, Cpu } from 'lucide-react';
import { supportsDirectoryPicker } from '../utils/download';

export const ArchitectureInfo: React.FC = () => {
  const isCrossOriginIsolated =
    typeof window !== 'undefined' && window.crossOriginIsolated === true;
  const hasOffscreenCanvas = typeof OffscreenCanvas !== 'undefined';
  const hasDirectoryPicker = supportsDirectoryPicker();
  const hasWorkers = typeof Worker !== 'undefined';

  return (
    <section
      id="datenschutz"
      aria-labelledby="datenschutz-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
    >
      <div className="grid gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <h2 id="datenschutz-heading" className="text-xl font-bold tracking-tight text-slate-900">
            Datenschutz &amp; lokale Browser-Architektur
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
            Alle Dateien werden ausschließlich im Arbeitsspeicher deines Browsers verarbeitet.
            Es gibt keinen Upload-Server, keine Telemetrie-Skripte und keinerlei Verbindungen zu
            externen Servern oder Schriftarten-/WASM-CDNs. Erstellte Objekt-URLs werden nach dem
            Download oder Verwerfen sofort wieder freigegeben.
          </p>

          <div className="mt-6 grid gap-5 sm:grid-cols-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Lock className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <span>Kein Server-Upload</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Sensible Verträge, Scans oder Finanztabellen verlassen zu keinem Zeitpunkt dein Gerät.
              </p>
            </div>

            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-blue-600" aria-hidden="true" />
                <span>Magic-Byte-Prüfung</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Dateitypen werden über Binär-Header erkannt — auch bei fehlender oder falscher Endung.
              </p>
            </div>

            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Cpu className="h-4 w-4 text-slate-700" aria-hidden="true" />
                <span>Web Worker &amp; Lazy WASM</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Schwere Engines (FFmpeg, LibreOffice, Font-WASM) laden erst bei tatsächlicher Nutzung.
              </p>
            </div>
          </div>
        </div>

        {/* Echte Browser-Diagnose */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <HardDrive className="h-4 w-4 text-slate-600" aria-hidden="true" />
            <span>Browser-Umgebung</span>
          </div>
          <dl className="mt-4 divide-y divide-slate-200 text-xs">
            <div className="flex items-center justify-between py-2">
              <dt className="text-slate-600">Cross-Origin Isolated</dt>
              <dd
                className={`font-mono font-medium ${
                  isCrossOriginIsolated ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {isCrossOriginIsolated ? 'Aktiv (Multi-Thread)' : 'Fallback (Single-Thread)'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-slate-600">Web Worker</dt>
              <dd className="font-mono font-medium text-slate-900">
                {hasWorkers ? 'Verfügbar' : 'Nicht verfügbar'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-slate-600">OffscreenCanvas</dt>
              <dd className="font-mono font-medium text-slate-900">
                {hasOffscreenCanvas ? 'Verfügbar' : 'Nicht verfügbar'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-slate-600">Ordner-Speicherung API</dt>
              <dd className="font-mono font-medium text-slate-900">
                {hasDirectoryPicker ? 'Unterstützt' : 'Einzel-Download'}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
};
