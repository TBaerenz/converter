import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Vite-Konfiguration für DateiWerk (100 % lokaler Browser-Konverter).
 *
 * Hinweis zu Cross-Origin Isolation (COOP/COEP):
 * Multi-Threaded WebAssembly (SharedArrayBuffer, z. B. für @ffmpeg/core-mt oder ZetaJS LibreOffice WASM)
 * benötigt die folgenden HTTP-Header:
 *   Cross-Origin-Opener-Policy: same-origin
 *   Cross-Origin-Embedder-Policy: require-corp
 *
 * Falls der Hosting-Kontext (z. B. eingebettete iFrames) diese Header nicht zulässt,
 * erkennt die Anwendung `window.crossOriginIsolated === false` und schaltet automatisch
 * auf den Single-Thread-Fallback für ffmpeg.wasm um.
 */
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  optimizeDeps: {
    exclude: [
      '@ffmpeg/ffmpeg',
      '@ffmpeg/util',
      '@ffmpeg/core',
      '@ffmpeg/core-mt',
      '@jsquash/avif',
      '@jsquash/webp',
      '@jsquash/jpeg',
      '@jsquash/png',
      'wawoff2',
      'zetajs',
    ],
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});
