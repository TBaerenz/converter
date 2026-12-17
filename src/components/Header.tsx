import React from 'react';
import { ExternalLink, Upload } from 'lucide-react';

interface HeaderProps {
  onPickFiles: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onPickFiles }) => {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-3.5">
        <a
          href="#top"
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          DateiWerk
        </a>

        <nav
          aria-label="Hauptnavigation"
          className="flex items-center gap-5 md:gap-7 text-sm font-medium text-slate-600"
        >
          <a
            href="#konverter"
            className="hidden md:inline-block whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 hover:underline underline-offset-4"
          >
            Konverter
          </a>
          <a
            href="#katalog"
            className="hidden md:inline-block whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 hover:underline underline-offset-4"
          >
            Format-Katalog
          </a>
          <a
            href="#datenschutz"
            className="hidden md:inline-block whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 hover:underline underline-offset-4"
          >
            Datenschutz &amp; Technik
          </a>
          <a
            href="https://tbaerenz.github.io/pdftools/"
            target="_blank"
            rel="noopener noreferrer"
            title="PDF-Bearbeitungs- & Veränderungstools öffnen (pdftools)"
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-blue-700 transition-colors hover:text-blue-900 hover:underline underline-offset-4"
          >
            <span>PDF-Bearbeitung</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onPickFiles}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Dateien wählen</span>
          </button>
        </div>
      </div>
    </header>
  );
};
