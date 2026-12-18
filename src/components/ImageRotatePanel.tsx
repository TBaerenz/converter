import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Grid3X3,
  Loader2,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import type { ConversionOptions, DetectedFile } from '../types/converter';
import { decodeImageFileForPreview } from '../engines/imageConverter';
import {
  computeRotatedDimensions,
  getExactCosSin,
  normalizeAngleDeg,
  type RotationBackground,
  type RotationCropMode,
} from '../utils/imageRotationMath';

interface ImageRotatePanelProps {
  files: DetectedFile[];
  options: ConversionOptions;
  onChangeOptions: (updater: (prev: ConversionOptions) => ConversionOptions) => void;
  disabled?: boolean;
  /** 'standalone' für das eigene Dreh-Modul, 'inline-option' als Option in anderen Bild-Konvertierungen */
  mode?: 'standalone' | 'inline-option';
  /** Zielformat der laufenden Konvertierung (z. B. 'jpg', 'png', 'webp', 'pdf') für exakte Hintergrund-Vorschau */
  targetOutputFormat?: string;
}

interface DecodedPreview {
  canvas: HTMLCanvasElement;
  naturalWidth: number;
  naturalHeight: number;
}

const OUTPUT_FORMAT_OPTIONS = [
  { value: 'keep', label: 'Originalformat beibehalten' },
  { value: 'png', label: 'PNG (verlustfrei, mit Transparenz)' },
  { value: 'jpg', label: 'JPG (kompakt, ohne Transparenz)' },
  { value: 'webp', label: 'WebP (modern, mit Transparenz)' },
  { value: 'avif', label: 'AVIF (sehr kompakt)' },
  { value: 'bmp', label: 'BMP (unkomprimiert)' },
] as const;

export const ImageRotatePanel: React.FC<ImageRotatePanelProps> = ({
  files,
  options,
  onChangeOptions,
  disabled = false,
  mode = 'standalone',
  targetOutputFormat,
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [decodedPreview, setDecodedPreview] = useState<DecodedPreview | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(true);

  const isInline = mode === 'inline-option';
  const rotateEnabled = isInline ? Boolean(options.rotateEnabled) : true;

  const safeIndex = Math.min(activeFileIndex, Math.max(0, files.length - 1));
  const activeFile = files[safeIndex] ?? null;

  const angleDeg = normalizeAngleDeg(Number(options.rotateAngle ?? 0));
  const cropMode: RotationCropMode = options.rotateCropMode === 'crop' ? 'crop' : 'fit';
  const background: RotationBackground =
    options.rotateBackground === 'white' || options.rotateBackground === 'black'
      ? options.rotateBackground
      : 'transparent';
  const outputFormat = String(options.rotateOutputFormat ?? 'keep');
  const quality = Number(options.quality ?? 90);

  // Effektives Zielformat für die Vorschau (z. B. JPG erzwingt weißen Hintergrund statt Transparenz)
  const effectivePreviewFormat = useMemo(() => {
    if (isInline && targetOutputFormat) return targetOutputFormat;
    if (outputFormat !== 'keep') return outputFormat;
    if (!activeFile) return 'png';
    if (['png', 'jpg', 'webp', 'avif', 'bmp'].includes(activeFile.detectedFormat)) {
      return activeFile.detectedFormat;
    }
    return 'png';
  }, [isInline, targetOutputFormat, outputFormat, activeFile]);

  const effectiveBackground: RotationBackground =
    effectivePreviewFormat === 'jpg' && background === 'transparent' ? 'white' : background;

  const showQualitySlider = useMemo(() => {
    if (isInline) return false;
    if (['jpg', 'webp', 'avif'].includes(outputFormat)) return true;
    if (outputFormat === 'keep') {
      return files.some((f) => ['jpg', 'webp', 'avif'].includes(f.detectedFormat));
    }
    return false;
  }, [isInline, outputFormat, files]);

  // Bild für Live-Vorschau lokal dekodieren (im Inline-Modus erst, wenn aktiviert)
  useEffect(() => {
    if (!activeFile || !rotateEnabled) {
      setDecodedPreview(null);
      setPreviewError(null);
      return;
    }

    let cancelled = false;
    setIsLoadingPreview(true);
    setPreviewError(null);

    decodeImageFileForPreview(activeFile, 900)
      .then((res) => {
        if (!cancelled) {
          setDecodedPreview(res);
          setIsLoadingPreview(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDecodedPreview(null);
          setPreviewError(
            err instanceof Error
              ? err.message
              : 'Vorschau konnte für dieses Bild nicht geladen werden.'
          );
          setIsLoadingPreview(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeFile?.id]);

  // Live-Canvas-Rendering der Vorschau bei jeder Parameteränderung
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !decodedPreview) return;

    const src = decodedPreview.canvas;
    const { outWidth, outHeight } = computeRotatedDimensions(
      src.width,
      src.height,
      angleDeg,
      cropMode
    );
    const { rad } = getExactCosSin(angleDeg);

    canvas.width = outWidth;
    canvas.height = outHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, outWidth, outHeight);

    if (effectiveBackground === 'white') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, outWidth, outHeight);
    } else if (effectiveBackground === 'black') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, outWidth, outHeight);
    } else {
      // Schachbrettmuster nur für Transparenz-Vorschau (wird beim Export nicht mitgespeichert)
      const tile = Math.max(10, Math.round(Math.max(outWidth, outHeight) / 48));
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(0, 0, outWidth, outHeight);
      ctx.fillStyle = '#E2E8F0';
      for (let y = 0; y < outHeight; y += tile) {
        const rowShift = Math.floor(y / tile) % 2 === 0 ? 0 : tile;
        for (let x = rowShift; x < outWidth; x += tile * 2) {
          ctx.fillRect(x, y, tile, tile);
        }
      }
    }

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(outWidth / 2, outHeight / 2);
    ctx.rotate(rad);
    ctx.drawImage(src, -src.width / 2, -src.height / 2);
    ctx.restore();

    if (showGrid) {
      ctx.save();
      const strokeW = Math.max(1, Math.min(outWidth, outHeight) / 450);
      ctx.lineWidth = strokeW;

      // Drittel-Raster & Horizont-Mittellinie zur exakten Ausrichtung
      const thirdsX = [outWidth / 3, (outWidth * 2) / 3];
      const thirdsY = [outHeight / 3, (outHeight * 2) / 3];

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.setLineDash([strokeW * 4, strokeW * 4]);
      for (const x of thirdsX) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, outHeight);
        ctx.stroke();
      }
      for (const y of thirdsY) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(outWidth, y);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(37, 99, 235, 0.72)';
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(0, outHeight / 2);
      ctx.lineTo(outWidth, outHeight / 2);
      ctx.moveTo(outWidth / 2, 0);
      ctx.lineTo(outWidth / 2, outHeight);
      ctx.stroke();
      ctx.restore();
    }
  }, [decodedPreview, angleDeg, cropMode, effectiveBackground, showGrid]);

  const targetPixelDims = useMemo(() => {
    if (!decodedPreview) return null;
    return computeRotatedDimensions(
      decodedPreview.naturalWidth,
      decodedPreview.naturalHeight,
      angleDeg,
      cropMode
    );
  }, [decodedPreview, angleDeg, cropMode]);

  const setAngle = (nextAngle: number) => {
    const normalized = normalizeAngleDeg(nextAngle);
    onChangeOptions((prev) => ({ ...prev, rotateAngle: normalized }));
  };

  const formattedAngle = `${angleDeg > 0 ? '+' : ''}${angleDeg.toLocaleString('de-DE', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}°`;

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-4">
      {isInline ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label
            htmlFor="inline-rotate-toggle"
            className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            <input
              id="inline-rotate-toggle"
              type="checkbox"
              disabled={disabled}
              checked={rotateEnabled}
              onChange={(e) =>
                onChangeOptions((prev) => ({
                  ...prev,
                  rotateEnabled: e.target.checked,
                }))
              }
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 cursor-pointer"
            />
            <RotateCw className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            <span>Bild drehen (gradgenau mit Live-Vorschau)</span>
            {rotateEnabled && Math.abs(angleDeg) >= 0.05 && (
              <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-blue-800">
                {formattedAngle}
              </span>
            )}
          </label>

          {rotateEnabled && (
            <button
              type="button"
              onClick={() => setShowGrid((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                showGrid
                  ? 'border-blue-300 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ausrichtungsraster</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold tracking-wide text-slate-800">
              Gradgenaue Bilddrehung &amp; Live-Vorschau
            </p>
            <p className="text-[11px] text-slate-500">
              Richte schiefe Fotos auf 0,1° genau aus oder drehe in 90°-Schritten — beim Speichern wird in voller Originalauflösung gerendert.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowGrid((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              showGrid
                ? 'border-blue-300 bg-blue-50 text-blue-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ausrichtungsraster</span>
          </button>
        </div>
      )}

      {rotateEnabled && (
        <>

      {/* Dateiauswahl-Tabs bei mehreren Bildern */}
      {files.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500 mr-1">Vorschau:</span>
          {files.map((f, idx) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setActiveFileIndex(idx)}
              className={`max-w-[180px] truncate rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                idx === safeIndex
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              title={f.name}
            >
              {f.name}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Linke Spalte: Live-Canvas-Vorschau */}
        <div className="lg:col-span-7 flex flex-col">
          <div className="relative flex min-h-[260px] max-h-[380px] flex-1 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100 p-3">
            {isLoadingPreview ? (
              <div className="flex flex-col items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-blue-600" aria-hidden="true" />
                <span>Lade Bildvorschau…</span>
              </div>
            ) : previewError ? (
              <p className="max-w-sm text-center text-xs text-red-700">{previewError}</p>
            ) : decodedPreview ? (
              <canvas
                ref={previewCanvasRef}
                aria-label="Live-Vorschau des gedrehten Bildes"
                className="max-h-[350px] max-w-full rounded border border-slate-200/80 object-contain"
              />
            ) : null}
          </div>

          {/* Live-Metadatenleiste */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span className="font-medium text-slate-700">Aktueller Winkel:</span>
              <span className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono font-semibold tabular-nums text-slate-900">
                {formattedAngle}
              </span>
            </div>

            {decodedPreview && targetPixelDims && (
              <div className="font-mono text-[11px] tabular-nums text-slate-500">
                <span>
                  Original: {decodedPreview.naturalWidth} × {decodedPreview.naturalHeight} px
                </span>
                <span className="mx-1.5 text-slate-400">→</span>
                <span className="font-semibold text-slate-800">
                  Neu: {targetPixelDims.outWidth} × {targetPixelDims.outHeight} px
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Rechte Spalte: Dreh- & Speichersteuerung */}
        <div className="lg:col-span-5 space-y-4">
          {/* Schnellwahl-Buttons */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-700">Schnelldrehung</span>
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => setAngle(angleDeg - 90)}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                title="Um 90° gegen den Uhrzeigersinn drehen"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>90°</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setAngle(angleDeg + 90)}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                title="Um 90° im Uhrzeigersinn drehen"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>90°</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setAngle(angleDeg + 180)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                title="Um 180° drehen"
              >
                180°
              </button>
              <button
                type="button"
                disabled={disabled || angleDeg === 0}
                onClick={() => setAngle(0)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                title="Winkel auf 0° zurücksetzen"
              >
                0° Reset
              </button>
            </div>
          </div>

          {/* Gradgenauer Schieberegler + Zahlenfeld */}
          <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="rotate-angle-input" className="text-xs font-medium text-slate-700">
                Winkel (gradgenau)
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setAngle(angleDeg - 1)}
                  className="rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  aria-label="1 Grad gegen den Uhrzeigersinn"
                >
                  −1°
                </button>
                <input
                  id="rotate-angle-input"
                  type="number"
                  min={-180}
                  max={180}
                  step={0.1}
                  disabled={disabled}
                  value={angleDeg}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    if (!Number.isNaN(parsed)) {
                      setAngle(Math.max(-180, Math.min(180, parsed)));
                    }
                  }}
                  className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <span className="text-xs text-slate-500">°</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setAngle(angleDeg + 1)}
                  className="rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  aria-label="1 Grad im Uhrzeigersinn"
                >
                  +1°
                </button>
              </div>
            </div>

            <input
              aria-label="Drehwinkel in Grad"
              type="range"
              min={-180}
              max={180}
              step={0.5}
              disabled={disabled}
              value={angleDeg}
              onChange={(e) => setAngle(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
            <div className="flex justify-between font-mono text-[10px] text-slate-400 tabular-nums">
              <span>−180°</span>
              <span>−90°</span>
              <span>0°</span>
              <span>+90°</span>
              <span>+180°</span>
            </div>
          </div>

          {/* Zuschnitt-Modus */}
          <div className="space-y-1.5">
            <label htmlFor="rotate-crop-mode" className="block text-xs font-medium text-slate-700">
              Bildränder bei freien Winkeln
            </label>
            <select
              id="rotate-crop-mode"
              disabled={disabled}
              value={cropMode}
              onChange={(e) =>
                onChangeOptions((prev) => ({
                  ...prev,
                  rotateCropMode: e.target.value === 'crop' ? 'crop' : 'fit',
                }))
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
            >
              <option value="fit">Vollständiges Bild einpassen (Canvas erweitern)</option>
              <option value="crop">Begradigen &amp; zuschneiden (keine leeren Ecken)</option>
            </select>
          </div>

          {/* Hintergrundfarbe (nur relevant bei freien Winkeln im Einpassen-Modus) */}
          {cropMode === 'fit' && (
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700">
                Hintergrund in gedrehten Ecken
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'transparent', label: 'Transparent' },
                    { id: 'white', label: 'Weiß' },
                    { id: 'black', label: 'Schwarz' },
                  ] as const
                ).map((bgOpt) => {
                  const isSelected = background === bgOpt.id;
                  return (
                    <button
                      key={bgOpt.id}
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        onChangeOptions((prev) => ({ ...prev, rotateBackground: bgOpt.id }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {bgOpt.label}
                    </button>
                  );
                })}
              </div>
              {effectivePreviewFormat === 'jpg' && background === 'transparent' && (
                <p className="text-[11px] text-slate-500">
                  Hinweis: JPG unterstützt keine Transparenz — leere Ecken werden weiß gespeichert.
                </p>
              )}
            </div>
          )}

          {/* Ausgabeformat (nur im eigenständigen Dreh-Modus) */}
          {!isInline && (
            <div className="space-y-1.5">
              <label
                htmlFor="rotate-output-format"
                className="block text-xs font-medium text-slate-700"
              >
                Speichern als
              </label>
              <select
                id="rotate-output-format"
                disabled={disabled}
                value={outputFormat}
                onChange={(e) =>
                  onChangeOptions((prev) => ({ ...prev, rotateOutputFormat: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                {OUTPUT_FORMAT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Qualitätsregler bei JPG/WebP/AVIF (nur im eigenständigen Dreh-Modus) */}
          {showQualitySlider && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="rotate-quality" className="font-medium text-slate-700">
                  Bildqualität
                </label>
                <span className="font-mono font-medium tabular-nums text-slate-900">
                  {quality} %
                </span>
              </div>
              <input
                id="rotate-quality"
                type="range"
                min={10}
                max={100}
                step={5}
                disabled={disabled}
                value={quality}
                onChange={(e) =>
                  onChangeOptions((prev) => ({ ...prev, quality: Number(e.target.value) }))
                }
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
};
