import React, { useEffect } from 'react';
import {
  Cpu,
  Eye,
  Plane,
  ShieldCheck,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';

interface PrivacyModalProps {
  open: boolean;
  onClose: () => void;
  isConverting: boolean;
}

export const PrivacyModal: React.FC<PrivacyModalProps> = ({
  open,
  onClose,
  isConverting,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Datenschutz &amp; „Unter der Haube“</span>
            </div>
            <h2
              id="privacy-modal-title"
              className="mt-1 text-xl font-bold tracking-tight text-slate-900"
            >
              Was gerade wirklich mit deinen Daten passiert
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Datenschutz-Erklärung schließen"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {isConverting && (
          <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900">
            Deine Konvertierung läuft währenddessen ungestört im Hintergrund-Worker weiter. Wenn du
            dieses Fenster schließt, kannst du direkt dein Ergebnis herunterladen.
          </div>
        )}

        <div className="mt-5 space-y-6 text-sm leading-relaxed text-slate-700">
          {/* 1. Lokal vs Cloud */}
          <div>
            <h3 className="font-semibold text-slate-900">
              1. Warum verlässt keine einzige Datei dein Gerät?
            </h3>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-600">
              Herkömmliche Online-Konverter laden deine Dateien per HTTP-Upload auf einen fremden
              Server, verarbeiten sie dort und schicken das Ergebnis zurück.{' '}
              <strong className="text-slate-900">DateiWerk</strong> kehrt dieses Prinzip um: Die
              gesamte Programm-Logik läuft direkt in der Sandbox deines Browsers (Web Worker).
              Es werden <strong className="text-slate-900">0 Bytes Dateidaten</strong> an einen
              Server gesendet — es existiert nicht einmal ein Upload-Backend.
            </p>
          </div>

          {/* 2. Sofort-JS vs WASM */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <Zap className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <span>Sofort-Algorithmen (Lokal JS)</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Rasterbilder (Canvas/OffscreenCanvas), SVG, Multi-Size-ICO, Base64, CSV/XLSX/JSON,
                Markdown und einfache PDF-Texte werden mit klassischen Pixel- und Text-Algorithmen
                sofort und ohne Nachladen berechnet.
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <Cpu className="h-4 w-4 text-blue-600" aria-hidden="true" />
                <span>WebAssembly-Engines (WASM)</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Komplexe Codecs wie <strong>FFmpeg</strong> (Audio/Video),{' '}
                <strong>libheif</strong> (Apple HEIC), <strong>WOFF2</strong> oder{' '}
                <strong>LibreOffice WASM</strong> werden einmalig als Maschinencode in deinen
                Browser-Cache geladen und rechnen danach komplett lokal.
              </p>
            </div>
          </div>

          {/* 3. Selbst überprüfen: Flugmodus & F12 */}
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Plane className="h-4 w-4 text-blue-600" aria-hidden="true" />
              <span>Mach den Selbsttest: Flugmodus &amp; Entwicklertools (F12)</span>
            </div>
            <ul className="mt-2.5 space-y-2 text-xs text-slate-600">
              <li className="flex items-start gap-2">
                <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                <span>
                  <strong>Flugmodus-Test:</strong> Lade diese Seite einmal, trenne danach WLAN/LAN
                  oder aktiviere den Flugmodus — alle bereits geladenen Konverter funktionieren
                  weiterhin ohne Fehlermeldung.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Eye className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                <span>
                  <strong>Netzwerk-Tab (F12):</strong> Öffne im Browser die Entwicklertools mit{' '}
                  <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                    F12
                  </kbd>{' '}
                  → Tab <strong>Netzwerk</strong>. Konvertiere eine Datei: Du siehst genau, dass kein
                  einziger Upload-Request mit deinen Dokumenten oder Bildern stattfindet.
                </span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 flex justify-end border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 cursor-pointer"
          >
            {isConverting ? 'Zurück zur laufenden Konvertierung' : 'Verstanden & schließen'}
          </button>
        </div>
      </div>
    </div>
  );
};
