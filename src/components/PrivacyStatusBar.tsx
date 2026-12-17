import React, { useEffect, useState } from 'react';
import {
  ExternalLink,
  HardDrive,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { formatBytes } from '../utils/formatBytes';
import {
  clearWasmCache,
  getWasmCacheStatus,
  subscribeWasmCacheStatus,
  type WasmCacheStatus,
} from '../utils/wasmLoader';
import { resetFFmpegInstance } from '../engines/mediaConverter';
import { resetZetaOfficeInstance } from '../engines/officeConverter';

interface PrivacyStatusBarProps {
  isWorking: boolean;
  isLoadingEngine: boolean;
  onOpenPrivacyModal: () => void;
}

const GITHUB_REPO_URL = 'https://github.com/TBaerenz/converter';
const IMPULSE_STORAGE_KEY = 'dateiwerk-privacy-impulse-count';
const MAX_IMPULSES_PER_SESSION = 2;

export const PrivacyStatusBar: React.FC<PrivacyStatusBarProps> = ({
  isWorking,
  isLoadingEngine,
  onOpenPrivacyModal,
}) => {
  const [cacheStatus, setCacheStatus] = useState<WasmCacheStatus>({
    enginesLoaded: [],
    cachedEntries: 0,
    cachedBytes: 0,
  });
  const [cacheClearedNotice, setCacheClearedNotice] = useState(false);
  const [showBubble, setShowBubble] = useState(false);
  const [glowActive, setGlowActive] = useState(false);

  const refreshCache = async () => {
    const status = await getWasmCacheStatus();
    setCacheStatus(status);
  };

  useEffect(() => {
    refreshCache();
    return subscribeWasmCacheStatus(() => {
      refreshCache();
    });
  }, []);

  // Aufmerksamkeits-Impuls bei Wartephasen (> 1 Sekunde oder WASM-Download) mit Frequenzbegrenzung
  useEffect(() => {
    if (!isWorking && !isLoadingEngine) {
      setGlowActive(false);
      return;
    }

    let count = 0;
    try {
      count = Number(sessionStorage.getItem(IMPULSE_STORAGE_KEY) || '0');
    } catch {
      count = 0;
    }
    if (count >= MAX_IMPULSES_PER_SESSION) return;

    const delayMs = isLoadingEngine ? 250 : 1000;
    const timer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(IMPULSE_STORAGE_KEY, String(count + 1));
      } catch {
        // ignore
      }
      setGlowActive(true);
      setShowBubble(true);

      const stopGlowTimer = window.setTimeout(() => setGlowActive(false), 3200);
      return () => window.clearTimeout(stopGlowTimer);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [isWorking, isLoadingEngine]);

  const handleClearCache = async () => {
    await clearWasmCache(() => {
      resetFFmpegInstance();
      resetZetaOfficeInstance();
    });
    setCacheClearedNotice(true);
    setTimeout(() => setCacheClearedNotice(false), 3000);
  };

  const hasCachedWasm =
    cacheStatus.cachedEntries > 0 || cacheStatus.enginesLoaded.length > 0;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40">
      {/* Didaktische Sprechblase bei > 1s Wartezeit */}
      {showBubble && (
        <div className="mx-auto flex max-w-6xl justify-end px-4 pb-2 sm:px-6">
          <div
            role="status"
            className="relative flex max-w-md items-center gap-2.5 rounded-xl border border-blue-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 shadow-lg"
          >
            <Sparkles className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
            <button
              type="button"
              onClick={() => {
                setShowBubble(false);
                onOpenPrivacyModal();
              }}
              className="text-left font-medium hover:text-blue-700 cursor-pointer"
            >
              Wartezeit? Schau dir kurz an, was gerade wirklich mit deinen Daten passiert ↓
            </button>
            <button
              type="button"
              onClick={() => setShowBubble(false)}
              aria-label="Hinweis schließen"
              className="ml-1 shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Permanente Status- & Datenschutzleiste */}
      <div
        className={`border-t bg-white/95 backdrop-blur-sm transition-shadow duration-700 ${
          glowActive
            ? 'border-blue-400 shadow-[0_-4px_20px_rgba(37,99,235,0.22)] ring-2 ring-blue-400/40'
            : 'border-slate-200 shadow-[0_-1px_8px_rgba(15,23,42,0.04)]'
        }`}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-2 text-xs sm:px-6">
          {/* Status: 100% lokal | 0 Bytes */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>100 % lokal im Browser</span>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              |
            </span>
            <span className="font-mono tabular-nums text-slate-700">
              0 Bytes Dateidaten gesendet
            </span>
          </div>

          {/* WASM-Cache-Zustand + Aktionen */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="hidden md:inline-flex items-center gap-1.5 text-slate-500">
              <HardDrive className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>
                {cacheClearedNotice
                  ? 'WASM-Cache geleert'
                  : hasCachedWasm
                  ? `WASM-Cache aktiv (${
                      cacheStatus.cachedBytes > 0
                        ? formatBytes(cacheStatus.cachedBytes)
                        : `${cacheStatus.enginesLoaded.length} Engine`
                    })`
                  : 'WASM-Cache: bereit (lädt nur bei Bedarf)'}
              </span>
            </span>

            {hasCachedWasm && (
              <button
                type="button"
                onClick={handleClearCache}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Cache leeren</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowBubble(false);
                onOpenPrivacyModal();
              }}
              className="font-semibold text-blue-700 hover:text-blue-900 hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
            >
              Datenschutzerklärung &amp; Technik
            </button>

            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 hover:underline underline-offset-2 whitespace-nowrap"
            >
              <span>GitHub</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
