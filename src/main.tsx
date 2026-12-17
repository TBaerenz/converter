import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './index.css';

// Aktiviert Cross-Origin Isolation (COOP/COEP) automatisch auf statischen Hosts wie GitHub Pages,
// wenn die App in einem eigenen Top-Level-Tab geöffnet wird.
if (
  import.meta.env.PROD &&
  typeof window !== 'undefined' &&
  window.self === window.top &&
  !window.crossOriginIsolated &&
  'serviceWorker' in navigator
) {
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}coi-serviceworker.js`)
    .then((reg) => {
      if (reg.active && !navigator.serviceWorker.controller) {
        window.location.reload();
      }
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'activated' && !window.crossOriginIsolated) {
            window.location.reload();
          }
        });
      });
    })
    .catch(() => {
      // Service Worker optional; Fallback-Engines bleiben weiterhin voll nutzbar
    });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
