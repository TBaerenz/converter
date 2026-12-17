import type { ConversionOutput } from '../types/converter';

const activeObjectUrls = new Set<string>();

export function createManagedObjectUrl(blob: Blob): string {
  const url = URL.createObjectURL(blob);
  activeObjectUrls.add(url);
  return url;
}

export function revokeManagedObjectUrl(url: string): void {
  if (activeObjectUrls.has(url)) {
    URL.revokeObjectURL(url);
    activeObjectUrls.delete(url);
  }
}

export function revokeAllManagedObjectUrls(): void {
  for (const url of activeObjectUrls) {
    URL.revokeObjectURL(url);
  }
  activeObjectUrls.clear();
}

export function downloadSingleOutput(output: ConversionOutput): void {
  const url = URL.createObjectURL(output.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = output.fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

interface FileSystemDirectoryHandleLike {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    createWritable(): Promise<{
      write(data: Blob): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

export async function downloadAllOutputs(
  outputs: ConversionOutput[],
  preferDirectoryPicker = false
): Promise<{ savedCount: number; method: 'directory-picker' | 'browser-downloads' }> {
  if (preferDirectoryPicker && supportsDirectoryPicker()) {
    const picker = (window as unknown as {
      showDirectoryPicker: (opts?: { mode?: 'readwrite' | 'read' }) => Promise<FileSystemDirectoryHandleLike>;
    }).showDirectoryPicker;
    const dirHandle = await picker({ mode: 'readwrite' });

    for (const out of outputs) {
      const fileHandle = await dirHandle.getFileHandle(out.fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(out.blob);
      await writable.close();
    }
    return { savedCount: outputs.length, method: 'directory-picker' };
  }

  for (let i = 0; i < outputs.length; i++) {
    downloadSingleOutput(outputs[i]);
    if (i < outputs.length - 1) {
      await new Promise((r) => setTimeout(r, 180));
    }
  }
  return { savedCount: outputs.length, method: 'browser-downloads' };
}
