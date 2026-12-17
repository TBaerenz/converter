const WASM_CACHE_NAME = 'dateiwerk-wasm-cache-v1';

export interface WasmCacheStatus {
  enginesLoaded: string[];
  cachedEntries: number;
  cachedBytes: number;
}

const activeLoadedEngines = new Set<string>();
const cacheListeners = new Set<() => void>();

export function subscribeWasmCacheStatus(listener: () => void): () => void {
  cacheListeners.add(listener);
  return () => cacheListeners.delete(listener);
}

function notifyCacheListeners(): void {
  for (const fn of cacheListeners) {
    fn();
  }
}

export function markWasmEngineLoaded(name: string): void {
  activeLoadedEngines.add(name);
  notifyCacheListeners();
}

export async function getWasmCacheStatus(): Promise<WasmCacheStatus> {
  let cachedEntries = 0;
  let cachedBytes = 0;

  if (typeof caches !== 'undefined') {
    try {
      const hasCache = await caches.has(WASM_CACHE_NAME);
      if (hasCache) {
        const cache = await caches.open(WASM_CACHE_NAME);
        const keys = await cache.keys();
        cachedEntries = keys.length;
        for (const req of keys) {
          const resp = await cache.match(req);
          if (resp) {
            const len = Number(resp.headers.get('content-length') || 0);
            if (len > 0) {
              cachedBytes += len;
            } else {
              const buf = await resp.clone().arrayBuffer();
              cachedBytes += buf.byteLength;
            }
          }
        }
      }
    } catch {
      // CacheStorage in eingeschränkten Kontexten ignorieren
    }
  }

  return {
    enginesLoaded: Array.from(activeLoadedEngines),
    cachedEntries,
    cachedBytes,
  };
}

export async function clearWasmCache(onResetEngines?: () => void): Promise<void> {
  activeLoadedEngines.clear();
  if (onResetEngines) {
    onResetEngines();
  }
  if (typeof caches !== 'undefined') {
    try {
      await caches.delete(WASM_CACHE_NAME);
    } catch {
      // ignore
    }
  }
  notifyCacheListeners();
}

/**
 * Lädt eine WASM-/Core-Ressource mit echtem Byte-Fortschritt (MB & %)
 * und speichert sie nach vollständigem Abschluss einmalig im lokalen CacheStorage.
 * Bei Abbruch via AbortController bleiben keine Teil-Daten im Cache zurück.
 */
export async function fetchWasmAssetWithProgress(
  url: string,
  mimeType: string,
  abortSignal: AbortSignal,
  onByteProgress: (loadedBytes: number, totalBytes: number) => void,
  fallbackTotalBytes = 0
): Promise<string> {
  if (abortSignal.aborted) {
    throw new DOMException('Download durch Nutzer abgebrochen.', 'AbortError');
  }

  let cache: Cache | null = null;
  if (typeof caches !== 'undefined') {
    try {
      cache = await caches.open(WASM_CACHE_NAME);
      const cachedResp = await cache.match(url);
      if (cachedResp) {
        const blob = await cachedResp.blob();
        onByteProgress(blob.size, blob.size);
        return URL.createObjectURL(blob);
      }
    } catch {
      cache = null;
    }
  }

  const response = await fetch(url, { signal: abortSignal });
  if (!response.ok) {
    throw new Error(`Fehler beim Laden der lokalen Engine (${response.status}).`);
  }

  const contentLength = Number(response.headers.get('content-length') || fallbackTotalBytes || 0);

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (abortSignal.aborted) {
      throw new DOMException('Download durch Nutzer abgebrochen.', 'AbortError');
    }
    const blob = new Blob([buffer], { type: mimeType });
    if (cache) {
      try {
        await cache.put(
          url,
          new Response(blob, {
            headers: {
              'Content-Type': mimeType,
              'Content-Length': String(blob.size),
            },
          })
        );
      } catch {
        // ignore quota errors
      }
    }
    onByteProgress(blob.size, blob.size);
    return URL.createObjectURL(blob);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  try {
    while (true) {
      if (abortSignal.aborted) {
        await reader.cancel();
        throw new DOMException('Download durch Nutzer abgebrochen.', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        onByteProgress(loaded, Math.max(contentLength, loaded));
      }
    }
  } catch (err) {
    // Sicherstellen, dass bei Abbruch keine Datenreste im Cache landen
    if (cache) {
      try {
        await cache.delete(url);
      } catch {
        // ignore
      }
    }
    throw err;
  }

  if (abortSignal.aborted) {
    throw new DOMException('Download durch Nutzer abgebrochen.', 'AbortError');
  }

  const blob = new Blob(chunks as BlobPart[], { type: mimeType });
  if (cache) {
    try {
      await cache.put(
        url,
        new Response(blob, {
          headers: {
            'Content-Type': mimeType,
            'Content-Length': String(blob.size),
          },
        })
      );
      notifyCacheListeners();
    } catch {
      // ignore quota errors
    }
  }

  onByteProgress(blob.size, blob.size);
  return URL.createObjectURL(blob);
}
