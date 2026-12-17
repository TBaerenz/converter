export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const value = bytes / Math.pow(k, i);
  return `${value.toLocaleString('de-DE', {
    minimumFractionDigits: i === 0 ? 0 : dm,
    maximumFractionDigits: i === 0 ? 0 : dm,
  })} ${sizes[i]}`;
}

export function formatSizeDelta(sourceBytes: number, targetBytes: number): {
  label: string;
  isSmaller: boolean;
  percentDiff: number;
} {
  if (sourceBytes <= 0) {
    return { label: '—', isSmaller: false, percentDiff: 0 };
  }
  const diff = ((targetBytes - sourceBytes) / sourceBytes) * 100;
  const abs = Math.abs(diff);
  const formatted = abs.toLocaleString('de-DE', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  if (Math.abs(diff) < 0.2) {
    return { label: '±0 %', isSmaller: false, percentDiff: 0 };
  }
  if (diff < 0) {
    return { label: `−${formatted} % kleiner`, isSmaller: true, percentDiff: diff };
  }
  return { label: `+${formatted} % größer`, isSmaller: false, percentDiff: diff };
}

export function replaceFileExtension(fileName: string, newExt: string): string {
  const cleanExt = newExt.replace(/^\./, '');
  const lastDot = fileName.lastIndexOf('.');
  const base = lastDot > 0 ? fileName.slice(0, lastDot) : fileName;
  return `${base}.${cleanExt}`;
}

export function formatBytesHex(bytes: Uint8Array, count = 8): string {
  return Array.from(bytes.slice(0, count))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}
