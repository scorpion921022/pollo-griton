/**
 * Microphone → normalized loudness (0..1).
 * Calibrated against the room's noise floor; sensitivity is user-tunable.
 */
export interface VoiceSettings {
  sensitivity: number; // 0.5 .. 2
  gate: number; // 0..0.7: raw loudness below this is ignored (background noise)
  floorDb: number; // measured noise floor in dBFS
}

const STORE = 'cs.voice';

export class Voice {
  level = 0;
  db = -100;
  enabled = false;
  error = '';
  settings: VoiceSettings = { sensitivity: 1, floorDb: -58, gate: 0.12 };
  /** Loudness before the noise gate (0..1), for the calibration meter. */
  raw = 0;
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
      this.raw = Math.max(0, this.raw - dt * 4);
      this.level = this.gated(this.raw);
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
    if (raw > this.raw) this.raw = raw;
    else this.raw = Math.max(raw, this.raw - dt * 2.6);
    this.level = this.gated(this.raw);
    return this.level;
  }

  /** Noise gate: everything under the threshold is silence; the rest is rescaled to 0..1. */
  gated(raw: number): number {
    const g = Math.min(0.9, Math.max(0, this.settings.gate));
    return raw <= g ? 0 : (raw - g) / (1 - g);
  }

  setGate(g: number): void {
    this.settings.gate = Math.round(Math.min(0.7, Math.max(0, g)) * 100) / 100;
    this.save();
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
    // Put the noise gate just above the loudest ambient peaks we heard.
    const p98 = samples[Math.floor(samples.length * 0.98)] ?? p80;
    const range = 42 / this.settings.sensitivity;
    const peakRaw = Math.min(1, Math.max(0, (p98 - (this.settings.floorDb + 6)) / range));
    this.setGate(Math.max(0.06, Math.min(0.5, peakRaw + 0.05)));
    this.save();
    return this.settings.floorDb;
  }

  dispose(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.enabled = false;
  }
}
