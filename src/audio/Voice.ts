/**
 * Microphone → normalized loudness (0..1).
 * Calibrated against the room's noise floor; sensitivity is user-tunable.
 */
export interface VoiceSettings {
  sensitivity: number; // 0.5 .. 2
  floorDb: number; // measured noise floor in dBFS
}

const STORE = 'cs.voice';

export class Voice {
  level = 0;
  db = -100;
  enabled = false;
  error = '';
  settings: VoiceSettings = { sensitivity: 1, floorDb: -58 };
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private buf: Float32Array<ArrayBuffer> | null = null;

  constructor() {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) this.settings = { ...this.settings, ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
  }

  save(): void {
    try {
      localStorage.setItem(STORE, JSON.stringify(this.settings));
    } catch {
      /* ignore */
    }
  }

  static get supported(): boolean {
    return !!navigator.mediaDevices?.getUserMedia;
  }

  async enable(ctx: AudioContext): Promise<boolean> {
    if (this.enabled) return true;
    if (!Voice.supported) {
      this.error = window.isSecureContext
        ? 'Este navegador no permite usar el micrófono.'
        : 'El micrófono necesita HTTPS o localhost. Abre la dirección https:// que muestra el servidor.';
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      });
      const src = ctx.createMediaStreamSource(this.stream);
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0;
      src.connect(this.analyser);
      this.buf = new Float32Array(this.analyser.fftSize);
      this.enabled = true;
      this.error = '';
      return true;
    } catch (e) {
      this.error = 'No se pudo acceder al micrófono: ' + (e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  /** Sample the mic; call once per frame. */
  update(dt: number): number {
    if (!this.analyser || !this.buf) {
      this.level = Math.max(0, this.level - dt * 4);
      return this.level;
    }
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i += 1) sum += this.buf[i] * this.buf[i];
    const rms = Math.sqrt(sum / this.buf.length);
    this.db = 20 * Math.log10(rms + 1e-9);
    const range = 42 / this.settings.sensitivity;
    const start = this.settings.floorDb + 6;
    const raw = Math.min(1, Math.max(0, (this.db - start) / range));
    // Fast attack, smooth release.
    if (raw > this.level) this.level = raw;
    else this.level = Math.max(raw, this.level - dt * 2.6);
    return this.level;
  }

  /** Measure ambient noise for ~1.2 s. */
  async calibrate(): Promise<number> {
    if (!this.analyser) return this.settings.floorDb;
    const samples: number[] = [];
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const tick = () => {
        this.update(1 / 60);
        samples.push(this.db);
        if (performance.now() - t0 > 1200) resolve();
        else requestAnimationFrame(tick);
      };
      tick();
    });
    samples.sort((a, b) => a - b);
    const p80 = samples[Math.floor(samples.length * 0.8)] ?? -60;
    this.settings.floorDb = Math.max(-80, Math.min(-25, p80));
    this.save();
    return this.settings.floorDb;
  }

  dispose(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.enabled = false;
  }
}
