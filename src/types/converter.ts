export type ConverterCategory =
  | 'images'
  | 'documents'
  | 'data'
  | 'media'
  | 'fonts';

export type EngineType = 'native' | 'js' | 'wasm';

export interface FormatDefinition {
  id: string;
  label: string;
  extension: string;
  mimeType: string;
  description?: string;
}

export type OptionFieldType = 'range' | 'select' | 'boolean' | 'number';

export interface OptionField {
  key: string;
  label: string;
  type: OptionFieldType;
  defaultValue: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: Array<{ value: string | number; label: string }>;
  /** Nur anzeigen, wenn eines dieser Zielformate gewählt ist */
  forOutputFormats?: string[];
  /** Nur anzeigen, wenn eines dieser Quellformate vorliegt */
  forInputFormats?: string[];
  helperText?: string;
}

export type ConversionOptions = Record<string, string | number | boolean>;

export interface ConversionProgress {
  percent: number;
  stage: 'initializing' | 'loading-engine' | 'processing' | 'finalizing';
  message: string;
  loadedBytes?: number;
  totalBytes?: number;
  engineName?: string;
}

export interface ConversionOutput {
  id: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
  size: number;
  sourceFileName: string;
  sourceSize: number;
  /** Optionaler Text-Inhalt für schnelle Zwischenablage-Kopie (z. B. Base64, Markdown, JSON) */
  textPreview?: string;
  /** Optionaler Hinweis oder Metadaten (z. B. "Seite 1 von 4", "16–256 px Multi-ICO") */
  detail?: string;
}

export interface DetectedFile {
  id: string;
  file: File;
  name: string;
  size: number;
  /** Echter erkannter Format-Key (z. B. 'png', 'heic', 'docx', 'csv', 'mp4', 'ttf') */
  detectedFormat: string;
  detectedMime: string;
  detectedLabel: string;
  /** Wie wurde der Typ erkannt? */
  detectionMethod: 'magic-bytes' | 'content-heuristic' | 'extension-fallback';
  /** Kurzer Hex-/Header-Nachweis für Transparenz */
  signatureHint: string;
  /** War die Dateiendung abweichend vom echten Inhalt? */
  extensionMismatch: boolean;
}

export interface ConverterModule {
  id: string;
  name: string;
  category: ConverterCategory;
  /** Kurze Technik-Erklärung für den ?-Info-Tooltip */
  description: string;
  /** Detail-Hinweis zur verwendeten Engine/Bibliothek */
  techInfo: string;
  engineType: EngineType;
  /** Erkannte Eingabeformate (Format-Keys wie 'png', 'jpg', 'docx', 'csv') */
  inputFormats: string[];
  inputMimes: string[];
  inputExtensions: string[];
  outputFormats: FormatDefinition[];
  /** Ob mehrere Dateien gemeinsam in EIN Ergebnis zusammengeführt werden können (z. B. Bilder -> PDF) */
  supportsMultiFileMerge?: boolean;
  /** Ob das Modul auch Ausgaben im selben Format wie die Eingabedatei zulässt (z. B. Bild drehen) */
  allowSameFormat?: boolean;
  /** Optionale Konfigurationsfelder */
  options?: OptionField[];
  /** Hinweis z. B. bei großen Videodateien */
  warningHint?: string;
  convert: (
    files: DetectedFile[],
    targetFormat: string,
    options: ConversionOptions,
    onProgress: (progress: ConversionProgress) => void,
    abortSignal: AbortSignal
  ) => Promise<ConversionOutput[]>;
}

export const CATEGORY_LABELS: Record<ConverterCategory, string> = {
  images: 'Bilder',
  documents: 'Dokumente & PDF',
  data: 'Tabellen & Daten',
  media: 'Audio & Video',
  fonts: 'Schriften',
};

export const ENGINE_BADGE_LABELS: Record<EngineType, { label: string; hint: string }> = {
  native: {
    label: 'Sofort (Lokal JS)',
    hint: 'Läuft direkt über native Browser-APIs ohne Nachladen.',
  },
  js: {
    label: 'Sofort (Lokal JS)',
    hint: 'Läuft direkt lokal in JavaScript / Web Worker.',
  },
  wasm: {
    label: 'WASM-Engine (lädt bei Bedarf)',
    hint: 'Schwere WebAssembly-Engine wird erst beim ersten Start einmalig geladen.',
  },
};
