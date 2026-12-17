# DateiWerk — Privacy-First Lokaler Browser-Dateikonverter

Eine schlanke, vollständig im Browser laufende Web-App zur Dateikonvertierung ohne Server-Uploads, Backend-APIs oder externe Tracking-/CDN-Abhängigkeiten.

## Projektstruktur

- `src/registry/` — Plugin-fähige `ConverterRegistry` & Modulregistrierung (`registerAll.ts`)
- `src/types/` — Zentrale TypeScript-Interfaces (`ConverterModule`, `DetectedFile`, `ConversionOutput`)
- `src/utils/` — Magic-Byte-Erkennung (`magicBytes.ts`), Byte-/Delta-Formatierung (`formatBytes.ts`), Worker-Client & Dateisystem-Downloads (`download.ts`)
- `src/workers/` — Web Worker für Bilder/ICO/TIFF (`imageWorker.ts`), HEIC (`heicWorker.ts`), Tabellen/Daten (`dataWorker.ts`), PDF-Aufbau (`pdfWorker.ts`) und Schriften (`fontWorker.ts`)
- `src/engines/` — Konverter-Adapter für Bilder, PDF (`pdfjs-dist` / `pdf-lib`), Office (`ZetaJS` / `mammoth`), Daten/Tabellen, Audio/Video (`ffmpeg.wasm`) und Schriften
- `src/components/` — Deutsche Benutzeroberfläche (Dropzone, Arbeitsbereich, Einzel-Ergebnisliste ohne ZIP, Kategorie-Katalog, Diagnose)

## Cross-Origin Isolation (COOP/COEP) & Multi-Threaded WASM

Für Multi-Threaded WebAssembly (`SharedArrayBuffer`), insbesondere für **ZetaJS (LibreOffice WASM)** und den Multi-Thread-Modus von **ffmpeg.wasm**, muss der Webserver folgende HTTP-Header ausliefern (bereits in `vite.config.ts` für Entwicklung/Preview konfiguriert):

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
```

*(Alternativ `Cross-Origin-Embedder-Policy: require-corp`, sofern alle geladenen Subressourcen CORP/CORS setzen.)*

### Automatischer Single-Thread-Fallback

Falls `window.crossOriginIsolated === false` ist (z. B. innerhalb restriktiver iFrames oder ohne COOP/COEP-Header), schaltet der `mediaConverter` automatisch auf den Single-Thread-Core (`@ffmpeg/core`) um, sodass Audio- und Videokonvertierungen weiterhin funktionieren.

## Entwicklung & Build

```bash
npm install
npm run dev     # Startet Vite auf Port 3000 (0.0.0.0)
npm run lint    # TypeScript-Typprüfung (tsc --noEmit)
npm run build   # Produktions-Build
```
