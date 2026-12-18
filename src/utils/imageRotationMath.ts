export type RotationCropMode = 'fit' | 'crop';
export type RotationBackground = 'transparent' | 'white' | 'black';

export function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let wrapped = ((deg + 180) % 360 + 360) % 360 - 180;
  if (wrapped === -180 && deg > 0) wrapped = 180;
  return Math.round(wrapped * 10) / 10;
}

export function getExactCosSin(deg: number): { cos: number; sin: number; rad: number } {
  const normalized = ((deg % 360) + 360) % 360;
  if (Math.abs(normalized - 0) < 1e-6 || Math.abs(normalized - 360) < 1e-6) {
    return { cos: 1, sin: 0, rad: 0 };
  }
  if (Math.abs(normalized - 90) < 1e-6) {
    return { cos: 0, sin: 1, rad: Math.PI / 2 };
  }
  if (Math.abs(normalized - 180) < 1e-6) {
    return { cos: -1, sin: 0, rad: Math.PI };
  }
  if (Math.abs(normalized - 270) < 1e-6) {
    return { cos: 0, sin: -1, rad: (3 * Math.PI) / 2 };
  }
  const rad = (deg * Math.PI) / 180;
  return { cos: Math.cos(rad), sin: Math.sin(rad), rad };
}

export function computeRotatedDimensions(
  width: number,
  height: number,
  angleDeg: number,
  cropMode: RotationCropMode
): { outWidth: number; outHeight: number } {
  if (width <= 0 || height <= 0) {
    return { outWidth: 1, outHeight: 1 };
  }

  const { cos, sin } = getExactCosSin(angleDeg);

  if (cropMode === 'fit') {
    const outWidth = Math.max(1, Math.round(Math.abs(width * cos) + Math.abs(height * sin)));
    const outHeight = Math.max(1, Math.round(Math.abs(width * sin) + Math.abs(height * cos)));
    return { outWidth, outHeight };
  }

  // 'crop' (Begradigen ohne leere Ränder): größtes achsenparalleles Rechteck im gedrehten Bild
  const normMod180 = ((angleDeg % 180) + 180) % 180;
  const near90 = normMod180 > 45 && normMod180 < 135;
  const baseW = near90 ? height : width;
  const baseH = near90 ? width : height;
  const tiltDeg = near90
    ? Math.abs(90 - normMod180)
    : normMod180 <= 45
    ? normMod180
    : 180 - normMod180;

  if (tiltDeg < 1e-4) {
    return { outWidth: Math.round(baseW), outHeight: Math.round(baseH) };
  }

  const alpha = (tiltDeg * Math.PI) / 180;
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);
  const aspectRatio = Math.max(baseW / baseH, baseH / baseW);
  const scale = 1 / (cosA + aspectRatio * sinA);

  return {
    outWidth: Math.max(1, Math.round(baseW * scale)),
    outHeight: Math.max(1, Math.round(baseH * scale)),
  };
}
