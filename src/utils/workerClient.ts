export function runWorkerTask<TReq extends { id: string }, TRes extends { id: string; ok: boolean; error?: string }>(
  createWorker: () => Worker,
  request: TReq,
  transferables: Transferable[],
  abortSignal: AbortSignal
): Promise<Extract<TRes, { ok: true }>> {
  return new Promise((resolve, reject) => {
    if (abortSignal.aborted) {
      reject(new DOMException('Vorgang durch Nutzer abgebrochen.', 'AbortError'));
      return;
    }

    const worker = createWorker();
    let settled = false;

    const cleanup = () => {
      abortSignal.removeEventListener('abort', onAbort);
      worker.terminate();
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Vorgang durch Nutzer abgebrochen.', 'AbortError'));
    };

    abortSignal.addEventListener('abort', onAbort, { once: true });

    worker.onmessage = (e: MessageEvent<TRes>) => {
      if (settled) return;
      if (e.data.id !== request.id) return;
      settled = true;
      cleanup();
      if (e.data.ok) {
        resolve(e.data as Extract<TRes, { ok: true }>);
      } else {
        reject(new Error(e.data.error || 'Worker-Verarbeitung fehlgeschlagen.'));
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(err.message || 'Ein unerwarteter Worker-Fehler ist aufgetreten.'));
    };

    worker.postMessage(request, transferables);
  });
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException('Vorgang durch Nutzer abgebrochen.', 'AbortError');
  }
}
