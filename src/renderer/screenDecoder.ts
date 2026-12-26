/** `avc1.PPCCLL` from the sequence parameter set at the start of a key frame. */
const codecOf = (data: Uint8Array): string | null => {
  for (let i = 0; i + 6 < data.length; i++) {
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1 && (data[i + 3] & 0x1f) === 7) {
      const hex = [data[i + 4], data[i + 5], data[i + 6]].map((b) => b.toString(16).padStart(2, '0'));
      return `avc1.${hex.join('')}`;
    }
  }
  return null;
};

/** Decodes the device's H.264 stream in hardware and draws the newest frame on a canvas. */
export class ScreenDecoder {
  private decoder: VideoDecoder | null = null;
  private codec: string | null = null;
  private pending: VideoFrame | null = null;
  private raf = 0;
  private timestamp = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onFirstFrame: () => void
  ) {}

  push(message: ArrayBuffer) {
    const bytes = new Uint8Array(message);
    const isKey = bytes[0] === 1;
    const data = bytes.subarray(1);

    if (isKey) {
      const codec = codecOf(data);
      if (codec && (codec !== this.codec || !this.decoder)) this.configure(codec);
    }
    // After an error, wait for the next key frame.
    if (!this.decoder) return;

    try {
      this.decoder.decode(new EncodedVideoChunk({ type: isKey ? 'key' : 'delta', timestamp: this.timestamp++, data }));
    } catch (e) {
      this.fail(e);
    }
  }

  close() {
    cancelAnimationFrame(this.raf);
    this.pending?.close();
    this.pending = null;
    this.reset();
  }

  private configure(codec: string) {
    this.reset();
    const decoder = new VideoDecoder({
      output: (frame) => this.show(frame),
      error: (e) => {
        if (this.decoder === decoder) this.fail(e);
      }
    });
    decoder.configure({ codec, optimizeForLatency: true });
    this.decoder = decoder;
    this.codec = codec;
  }

  private reset() {
    const decoder = this.decoder;
    this.decoder = null;
    this.codec = null;
    if (decoder && decoder.state !== 'closed') decoder.close();
  }

  private fail(e: unknown) {
    console.error('Screen decoder:', e);
    this.reset();
  }

  /** Frames that arrive faster than the display refreshes are dropped, not queued. */
  private show(frame: VideoFrame) {
    if (this.pending) {
      this.pending.close();
      this.pending = frame;
      return;
    }
    this.pending = frame;
    this.raf = requestAnimationFrame(() => {
      const next = this.pending;
      this.pending = null;
      if (!next) return;
      const { canvas } = this;
      if (canvas.width !== next.displayWidth || canvas.height !== next.displayHeight) {
        canvas.width = next.displayWidth;
        canvas.height = next.displayHeight;
      }
      canvas.getContext('2d', { alpha: false })?.drawImage(next, 0, 0);
      next.close();
      this.onFirstFrame();
    });
  }
}
