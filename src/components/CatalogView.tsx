import React, { useMemo, useRef, useState } from 'react';
import { Cpu, FolderOpen, Search, Zap } from 'lucide-react';
import {
  CATEGORY_LABELS,
  ENGINE_BADGE_LABELS,
  type ConverterCategory,
  type ConverterModule,
} from '../types/converter';
import { converterRegistry } from '../registry/ConverterRegistry';
import { Tooltip } from './Tooltip';

interface CatalogViewProps {
  onFilesSelectedFromCatalog: (files: File[]) => void;
}

type CategoryFilter = 'all' | ConverterCategory;

const CATEGORIES: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'Alle Formate' },
  { id: 'images', label: CATEGORY_LABELS.images },
  { id: 'documents', label: CATEGORY_LABELS.documents },
  { id: 'data', label: CATEGORY_LABELS.data },
  { id: 'media', label: CATEGORY_LABELS.media },
  { id: 'fonts', label: CATEGORY_LABELS.fonts },
];

export const CatalogView: React.FC<CatalogViewProps> = ({
  onFilesSelectedFromCatalog,
}) => {
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');
  const [query, setQuery] = useState('');
  const [pendingAccept, setPendingAccept] = useState<string>('');
  const catalogInputRef = useRef<HTMLInputElement>(null);

  const allModules = useMemo(() => converterRegistry.getAll(), []);

  const filteredModules = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allModules.filter((mod) => {
      if (activeCategory !== 'all' && mod.category !== activeCategory) return false;
      if (!q) return true;
      const hay = [
        mod.name,
        mod.description,
        ...mod.inputExtensions,
        ...mod.outputFormats.map((o) => o.label),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allModules, activeCategory, query]);

  const handleTriggerModulePick = (mod: ConverterModule) => {
    const accept = mod.inputExtensions.map((ext) => `.${ext}`).join(',');
    setPendingAccept(accept);
    requestAnimationFrame(() => {
      if (catalogInputRef.current) {
        catalogInputRef.current.value = '';
        catalogInputRef.current.click();
      }
    });
  };

  return (
    <section id="katalog" aria-labelledby="katalog-heading" className="space-y-6">
      <input
        ref={catalogInputRef}
        type="file"
        multiple
        accept={pendingAccept}
        className="hidden"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          if (picked.length > 0) {
            onFilesSelectedFromCatalog(picked);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }}
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="katalog-heading" className="text-xl font-bold tracking-tight text-slate-900">
            Unterstützte Konverter nach Kategorien
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Jedes Modul arbeitet vollständig lokal — wähle eine Kategorie oder starte direkt mit einer Datei.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Format suchen (z. B. AVIF, DOCX)…"
            aria-label="Konverter nach Format durchsuchen"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Kategorie-Filterleiste */}
      <div
        role="tablist"
        aria-label="Kategorien"
        className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/80 p-1"
      >
        {CATEGORIES.map((cat) => {
          const isActive = cat.id === activeCategory;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveCategory(cat.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Modul-Karten */}
      {filteredModules.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-500">
          Keine passenden Konverter für „{query}“ gefunden.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredModules.map((mod) => {
            const engineMeta = ENGINE_BADGE_LABELS[mod.engineType];
            return (
              <article
                key={mod.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">
                      {CATEGORY_LABELS[mod.category]}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 whitespace-nowrap">
                        {mod.engineType === 'wasm' ? (
                          <Cpu className="h-3 w-3 text-blue-600" aria-hidden="true" />
                        ) : (
                          <Zap className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                        )}
                        {engineMeta.label}
                      </span>
                      <Tooltip text={mod.techInfo} label={`Technik-Info zu ${mod.name}`} />
                    </div>
                  </div>

                  <h3 className="mt-2.5 text-sm font-semibold text-slate-900">{mod.name}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {mod.description}
                  </p>
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3.5">
                  <div className="space-y-1 text-[11px] text-slate-500">
                    <div className="flex items-baseline gap-1.5">
                      <span className="shrink-0 font-medium text-slate-700">Eingabe:</span>
                      <span className="truncate font-mono uppercase">
                        {mod.inputFormats.join(', ')}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="shrink-0 font-medium text-slate-700">Ausgabe:</span>
                      <span className="truncate font-mono uppercase">
                        {mod.outputFormats.map((f) => f.extension).join(', ')}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTriggerModulePick(mod)}
                    className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Datei dafür wählen</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
