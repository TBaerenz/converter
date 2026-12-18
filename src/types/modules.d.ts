declare module 'zetajs/zetaHelper.js' {
  export class ZetaHelperMain {
    static wasmUrls: Record<string, string>;
    thrPort: {
      postMessage: (msg: unknown) => void;
      onmessage: ((ev: MessageEvent) => void) | null;
    };
    constructor(
      threadJs: string | null,
      options?: {
        threadJsType?: 'classic' | 'module';
        wasmPkg?: string;
        blockPageScroll?: boolean;
      }
    );
    start(appInit: () => void): void;
  }
}

declare module 'wawoff2/compress' {
  export default function compress(buffer: Uint8Array | ArrayBuffer): Promise<Uint8Array>;
}

declare module 'wawoff2/decompress' {
  export default function decompress(buffer: Uint8Array | ArrayBuffer): Promise<Uint8Array>;
}

declare module 'pdfjs-dist/build/pdf.worker.min.mjs?url' {
  const url: string;
  export default url;
}

declare module '@ffmpeg/core?url' {
  const url: string;
  export default url;
}

declare module '@ffmpeg/core/wasm?url' {
  const url: string;
  export default url;
}

declare module '@ffmpeg/core-mt?url' {
  const url: string;
  export default url;
}

declare module '@ffmpeg/core-mt/wasm?url' {
  const url: string;
  export default url;
}

declare module '@ffmpeg/core-mt/worker?url' {
  const url: string;
  export default url;
}
