import type {
  ConversionOptions,
  ConversionOutput,
  ConversionProgress,
  ConverterModule,
} from '../types/converter';
import { formatSizeDelta, replaceFileExtension } from '../utils/formatBytes';
import { throwIfAborted } from '../utils/workerClient';
import { fetchWasmAssetWithProgress, markWasmEngineLoaded } from '../utils/wasmLoader';

type FFmpegType = import('@ffmpeg/ffmpeg').FFmpeg;

let ffmpegInstance: FFmpegType | null = null;
let ffmpegLoadedMode: 'mt' | 'st' | null = null;

export function resetFFmpegInstance(): void {
  if (ffmpegInstance) {
    try {
      ffmpegInstance.terminate();
    } catch {
      // ignore
    }
  }
  ffmpegInstance = null;
  ffmpegLoadedMode = null;
}

function makeOutputId(prefix: string, idx: number): string {
  return `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
}

async function getFFmpeg(
  onProgress: (p: ConversionProgress) => void,
  abortSignal: AbortSignal
): Promise<{ ffmpeg: FFmpegType; mode: 'mt' | 'st' }> {
  throwIfAborted(abortSignal);

  if (ffmpegInstance && ffmpegInstance.loaded && ffmpegLoadedMode) {
    return { ffmpeg: ffmpegInstance, mode: ffmpegLoadedMode };
  }

  onProgress({
    percent: 2,
    stage: 'loading-engine',
    engineName: 'FFmpeg WebAssembly',
    loadedBytes: 0,
    totalBytes: 31 * 1024 * 1024,
    message: 'FFmpeg-WASM-Engine wird einmalig in den lokalen Browser-Cache geladen…',
  });

  const { FFmpeg } = await import('@ffmpeg/ffmpeg');
  throwIfAborted(abortSignal);

  const ffmpeg = new FFmpeg();
  const canMultiThread = typeof window !== 'undefined' && window.crossOriginIsolated === true;

  if (canMultiThread) {
    try {
      const [coreAsset, wasmAsset, workerAsset] = await Promise.all([
        import('@ffmpeg/core-mt?url'),
        import('@ffmpeg/core-mt/wasm?url'),
        import('@ffmpeg/core-mt/worker?url'),
      ]);
      const coreURL = await fetchWasmAssetWithProgress(
        coreAsset.default,
        'text/javascript',
        abortSignal,
        () => {},
        120 * 1024
      );
      const wasmURL = await fetchWasmAssetWithProgress(
        wasmAsset.default,
        'application/wasm',
        abortSignal,
        (loadedBytes, totalBytes) => {
          const pct = totalBytes > 0 ? Math.round((loadedBytes / totalBytes) * 100) : 50;
          onProgress({
            percent: pct,
            stage: 'loading-engine',
            engineName: 'FFmpeg WebAssembly (Multi-Thread)',
            loadedBytes,
            totalBytes,
            message: 'Lade lokalen FFmpeg Multi-Thread WASM-Kern in den Browser-Cache…',
          });
        },
        31 * 1024 * 1024
      );
      const workerURL = await fetchWasmAssetWithProgress(
        workerAsset.default,
        'text/javascript',
        abortSignal,
        () => {},
        30 * 1024
      );

      await ffmpeg.load({ coreURL, wasmURL, workerURL }, { signal: abortSignal });
      ffmpegInstance = ffmpeg;
      ffmpegLoadedMode = 'mt';
      markWasmEngineLoaded('FFmpeg WASM (Multi-Thread)');
      return { ffmpeg, mode: 'mt' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      // Fallback auf Single-Thread-Modus
    }
  }

  try {
    const [coreAsset, wasmAsset] = await Promise.all([
      import('@ffmpeg/core?url'),
      import('@ffmpeg/core/wasm?url'),
    ]);
    const coreURL = await fetchWasmAssetWithProgress(
      coreAsset.default,
      'text/javascript',
      abortSignal,
      () => {},
      120 * 1024
    );
    const wasmURL = await fetchWasmAssetWithProgress(
      wasmAsset.default,
      'application/wasm',
      abortSignal,
      (loadedBytes, totalBytes) => {
        const pct = totalBytes > 0 ? Math.round((loadedBytes / totalBytes) * 100) : 50;
        onProgress({
          percent: pct,
          stage: 'loading-engine',
          engineName: 'FFmpeg WebAssembly (Single-Thread)',
          loadedBytes,
          totalBytes,
          message: 'Lade lokalen FFmpeg WASM-Kern in den Browser-Cache…',
        });
      },
      31 * 1024 * 1024
    );

    await ffmpeg.load({ coreURL, wasmURL }, { signal: abortSignal });
    ffmpegInstance = ffmpeg;
    ffmpegLoadedMode = 'st';
    markWasmEngineLoaded('FFmpeg WASM (Single-Thread)');
    return { ffmpeg, mode: 'st' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new Error(
      'Der lokale FFmpeg WASM-Core konnte nicht geladen werden.'
    );
  }
}

function resetFFmpegAfterAbort(ffmpeg: FFmpegType): void {
  try {
    ffmpeg.terminate();
  } catch {
    // ignore
  }
  ffmpegInstance = null;
  ffmpegLoadedMode = null;
}

function buildFfmpegArgs(
  inputName: string,
  outputName: string,
  targetFormat: string,
  options: ConversionOptions
): string[] {
  const fps = Number(options.gifFps ?? 12);
  const maxWidth = Number(options.gifWidth ?? 480);

  if (targetFormat === 'gif') {
    const scaleFilter =
      maxWidth > 0 ? `,scale=${maxWidth}:-1:flags=lanczos` : '';
    return [
      '-i',
      inputName,
      '-vf',
      `fps=${fps}${scaleFilter},split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer`,
      '-loop',
      '0',
      outputName,
    ];
  }

  if (targetFormat === 'webp-anim') {
    const scaleFilter =
      maxWidth > 0 ? `,scale=${maxWidth}:-1:flags=lanczos` : '';
    return [
      '-i',
      inputName,
      '-vf',
      `fps=${fps}${scaleFilter}`,
      '-vcodec',
      'libwebp',
      '-lossless',
      '0',
      '-q:v',
      '75',
      '-loop',
      '0',
      '-an',
      outputName,
    ];
  }

  // Audio-Ausgabe (sowohl Video->Audio als auch Audio->Audio)
  if (targetFormat === 'mp3') {
    return ['-i', inputName, '-vn', '-c:a', 'libmp3lame', '-q:a', '2', outputName];
  }
  if (targetFormat === 'wav') {
    return ['-i', inputName, '-vn', '-c:a', 'pcm_s16le', outputName];
  }
  if (targetFormat === 'ogg') {
    return ['-i', inputName, '-vn', '-c:a', 'libvorbis', '-q:a', '5', outputName];
  }
  if (targetFormat === 'flac') {
    return ['-i', inputName, '-vn', '-c:a', 'flac', outputName];
  }
  if (targetFormat === 'aac') {
    return ['-i', inputName, '-vn', '-c:a', 'aac', '-b:a', '192k', outputName];
  }
  if (targetFormat === 'm4a') {
    return ['-i', inputName, '-vn', '-c:a', 'aac', '-b:a', '192k', outputName];
  }

  // Video -> Video
  if (targetFormat === 'webm') {
    return ['-i', inputName, '-c:v', 'libvpx', '-crf', '28', '-b:v', '1M', '-c:a', 'libvorbis', outputName];
  }
  if (targetFormat === 'mp4') {
    return ['-i', inputName, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-movflags', '+faststart', outputName];
  }
  if (targetFormat === 'mov') {
    return ['-i', inputName, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', outputName];
  }
  if (targetFormat === 'mkv') {
    return ['-i', inputName, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', outputName];
  }

  return ['-i', inputName, outputName];
}

const TARGET_MIME_MAP: Record<string, { ext: string; mime: string }> = {
  mp4: { ext: 'mp4', mime: 'video/mp4' },
  webm: { ext: 'webm', mime: 'video/webm' },
  mov: { ext: 'mov', mime: 'video/quicktime' },
  mkv: { ext: 'mkv', mime: 'video/x-matroska' },
  gif: { ext: 'gif', mime: 'image/gif' },
  'webp-anim': { ext: 'webp', mime: 'image/webp' },
  mp3: { ext: 'mp3', mime: 'audio/mpeg' },
  wav: { ext: 'wav', mime: 'audio/wav' },
  aac: { ext: 'aac', mime: 'audio/aac' },
  flac: { ext: 'flac', mime: 'audio/flac' },
  ogg: { ext: 'ogg', mime: 'audio/ogg' },
  m4a: { ext: 'm4a', mime: 'audio/mp4' },
};

async function runMediaJob(
  files: Parameters<ConverterModule['convert']>[0],
  targetFormat: string,
  options: ConversionOptions,
  onProgress: (p: ConversionProgress) => void,
  abortSignal: AbortSignal
): Promise<ConversionOutput[]> {
  const { ffmpeg, mode } = await getFFmpeg(onProgress, abortSignal);
  const { fetchFile } = await import('@ffmpeg/util');
  const results: ConversionOutput[] = [];
  const meta = TARGET_MIME_MAP[targetFormat] ?? {
    ext: targetFormat,
    mime: 'application/octet-stream',
  };

  for (let i = 0; i < files.length; i++) {
    throwIfAborted(abortSignal);
    const item = files[i];
    const inName = `in_${i}_${Date.now()}.${item.detectedFormat}`;
    const outName = `out_${i}_${Date.now()}.${meta.ext}`;

    const onFfmpegProgress = ({ progress }: { progress: number }) => {
      const clamped = Math.max(0, Math.min(1, progress || 0));
      const totalPct = Math.round(15 + ((i + clamped) / files.length) * 82);
      onProgress({
        percent: totalPct,
        stage: 'processing',
        message: `Konvertiere ${item.name} (${Math.round(clamped * 100)} % · ${
          mode === 'mt' ? 'Multi-Thread' : 'Single-Thread Fallback'
        })…`,
      });
    };

    ffmpeg.on('progress', onFfmpegProgress);
    const onAbort = () => resetFFmpegAfterAbort(ffmpeg);
    abortSignal.addEventListener('abort', onAbort, { once: true });

    try {
      onProgress({
        percent: Math.round(12 + (i / files.length) * 80),
        stage: 'processing',
        message: `Lade ${item.name} in FFmpeg-Speicher…`,
      });

      const fileData = await fetchFile(item.file);
      await ffmpeg.writeFile(inName, fileData, { signal: abortSignal });

      const args = buildFfmpegArgs(inName, outName, targetFormat, options);
      const exitCode = await ffmpeg.exec(args, undefined, { signal: abortSignal });
      if (exitCode !== 0) {
        throw new Error(
          `FFmpeg konnte "${item.name}" nicht in ${meta.ext.toUpperCase()} umwandeln (Code ${exitCode}). Möglicherweise ist die Datei beschädigt oder nutzt einen nicht unterstützten Codec.`
        );
      }

      const outData = await ffmpeg.readFile(outName, undefined, { signal: abortSignal });
      const uint8 =
        outData instanceof Uint8Array
          ? new Uint8Array(outData)
          : new TextEncoder().encode(String(outData));
      const blob = new Blob([uint8], { type: meta.mime });
      const delta = formatSizeDelta(item.size, blob.size);

      results.push({
        id: makeOutputId('media', i),
        fileName: replaceFileExtension(item.name, meta.ext),
        mimeType: meta.mime,
        blob,
        size: blob.size,
        sourceFileName: item.name,
        sourceSize: item.size,
        detail: `${mode === 'mt' ? 'Multi-Thread WASM' : 'Single-Thread WASM'} · ${delta.label}`,
      });
    } catch (err) {
      if (abortSignal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new DOMException('Vorgang durch Nutzer abgebrochen.', 'AbortError');
      }
      throw err;
    } finally {
      ffmpeg.off('progress', onFfmpegProgress);
      abortSignal.removeEventListener('abort', onAbort);
      try {
        await ffmpeg.deleteFile(inName);
      } catch {
        // ignore
      }
      try {
        await ffmpeg.deleteFile(outName);
      } catch {
        // ignore
      }
    }
  }

  onProgress({ percent: 100, stage: 'finalizing', message: 'Medienkonvertierung abgeschlossen.' });
  return results;
}

export const mediaConverterModules: ConverterModule[] = [
  {
    id: 'media-video-convert',
    name: 'Video → Video (MP4 ↔ WebM ↔ MOV ↔ MKV)',
    category: 'media',
    description:
      'Wandelt Videodateien vollständig im Browser um, inklusive automatischem Single-Thread-Fallback ohne COOP/COEP.',
    techInfo:
      'Lazy-loaded @ffmpeg/ffmpeg WebAssembly (~31 MB Core erst beim ersten Klick). Unterstützt Fortschrittsanzeige und Abbruch.',
    engineType: 'wasm',
    inputFormats: ['mp4', 'webm', 'mov', 'mkv'],
    inputMimes: ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska'],
    inputExtensions: ['mp4', 'webm', 'mov', 'mkv'],
    outputFormats: [
      { id: 'mp4', label: 'MP4 (H.264/AAC)', extension: 'mp4', mimeType: 'video/mp4' },
      { id: 'webm', label: 'WebM (VP8/Vorbis)', extension: 'webm', mimeType: 'video/webm' },
      { id: 'mov', label: 'MOV (QuickTime)', extension: 'mov', mimeType: 'video/quicktime' },
      { id: 'mkv', label: 'MKV (Matroska)', extension: 'mkv', mimeType: 'video/x-matroska' },
    ],
    warningHint:
      'Hinweis zum Browser-RAM: Dateien über 300 MB können je nach Endgerät zu Speicherengpässen führen.',
    convert: runMediaJob,
  },
  {
    id: 'media-video-animation',
    name: 'Video → Animation (GIF / Animiertes WebP)',
    category: 'media',
    description:
      'Erstellt aus MP4-, MOV- oder WebM-Clips optimierte GIF-Animationen (mit Farbpalette) oder animierte WebP-Dateien.',
    techInfo: 'Nutzt FFmpeg WASM mit Lanczos-Skalierung und 2-Pass-Palettegen für scharfe GIFs.',
    engineType: 'wasm',
    inputFormats: ['mp4', 'mov', 'webm'],
    inputMimes: ['video/mp4', 'video/quicktime', 'video/webm'],
    inputExtensions: ['mp4', 'mov', 'webm'],
    outputFormats: [
      { id: 'gif', label: 'GIF (Animiert)', extension: 'gif', mimeType: 'image/gif' },
      { id: 'webp-anim', label: 'Animiertes WebP', extension: 'webp', mimeType: 'image/webp' },
    ],
    options: [
      {
        key: 'gifFps',
        label: 'Bildrate (FPS)',
        type: 'select',
        defaultValue: 12,
        options: [
          { value: 8, label: '8 FPS (kleine Datei)' },
          { value: 12, label: '12 FPS (ausgewogen)' },
          { value: 15, label: '15 FPS (flüssig)' },
          { value: 24, label: '24 FPS (sehr flüssig)' },
        ],
      },
      {
        key: 'gifWidth',
        label: 'Maximale Breite',
        type: 'select',
        defaultValue: 480,
        options: [
          { value: 320, label: '320 px (Messenger / Kompakt)' },
          { value: 480, label: '480 px (Standard)' },
          { value: 720, label: '720 px (HD)' },
          { value: 0, label: 'Originalbreite beibehalten' },
        ],
      },
    ],
    warningHint:
      'Lange Videos als GIF werden sehr groß — für längere Clips empfiehlt sich „Animiertes WebP“ oder eine geringere Breite.',
    convert: runMediaJob,
  },
  {
    id: 'media-video-to-audio',
    name: 'Video → Audio (Tonspur extrahieren)',
    category: 'media',
    description:
      'Extrahiert die Audiospur aus MP4-, MOV-, WebM- oder MKV-Videos als MP3, WAV, AAC oder FLAC.',
    techInfo: 'FFmpeg WASM ohne Video-Neukodierung (-vn) für schnelle Audio-Extraktion.',
    engineType: 'wasm',
    inputFormats: ['mp4', 'mov', 'webm', 'mkv'],
    inputMimes: ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska'],
    inputExtensions: ['mp4', 'mov', 'webm', 'mkv'],
    outputFormats: [
      { id: 'mp3', label: 'MP3', extension: 'mp3', mimeType: 'audio/mpeg' },
      { id: 'wav', label: 'WAV (Unkomprimiert)', extension: 'wav', mimeType: 'audio/wav' },
      { id: 'aac', label: 'AAC', extension: 'aac', mimeType: 'audio/aac' },
      { id: 'flac', label: 'FLAC (Verlustfrei)', extension: 'flac', mimeType: 'audio/flac' },
    ],
    convert: runMediaJob,
  },
  {
    id: 'media-audio-convert',
    name: 'Audio ↔ Audio (WAV ↔ MP3 ↔ OGG ↔ FLAC ↔ M4A / AAC)',
    category: 'media',
    description:
      'Konvertiert Audiodateien direkt im Browser zwischen verlustfreien und komprimierten Formaten.',
    techInfo: 'FFmpeg WASM mit libmp3lame, libvorbis, flac, pcm_s16le und aac.',
    engineType: 'wasm',
    inputFormats: ['wav', 'mp3', 'ogg', 'flac', 'm4a', 'aac'],
    inputMimes: ['audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/flac', 'audio/mp4', 'audio/aac'],
    inputExtensions: ['wav', 'mp3', 'ogg', 'flac', 'm4a', 'aac'],
    outputFormats: [
      { id: 'mp3', label: 'MP3', extension: 'mp3', mimeType: 'audio/mpeg' },
      { id: 'wav', label: 'WAV', extension: 'wav', mimeType: 'audio/wav' },
      { id: 'ogg', label: 'OGG Vorbis', extension: 'ogg', mimeType: 'audio/ogg' },
      { id: 'flac', label: 'FLAC', extension: 'flac', mimeType: 'audio/flac' },
      { id: 'm4a', label: 'M4A (AAC)', extension: 'm4a', mimeType: 'audio/mp4' },
      { id: 'aac', label: 'AAC', extension: 'aac', mimeType: 'audio/aac' },
    ],
    convert: runMediaJob,
  },
];
