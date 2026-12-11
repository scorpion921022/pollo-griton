/** Tiny synthesized SFX bank: no files, works offline. Short and soft to avoid mic feedback. */
export class Sfx {
  readonly ctx: AudioContext;
  private readonly master: GainNode;
  private voices = 0;
  muted = false;

  constructor() {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.22;
    this.master.connect(this.ctx.destination);
    this.muted = localStorage.getItem('cs.mute') === '1';
  }

  unlock(): void {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    localStorage.setItem('cs.mute', m ? '1' : '0');
  }

  private tone(freq: number, to: number, dur: number, type: OscillatorType = 'square', vol = 0.5, delay = 0): void {
    if (this.muted || this.voices > 12) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    this.voices += 1;
    o.onended = () => {
      this.voices -= 1;
      o.disconnect();
      g.disconnect();
    };
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  jump(power: number): void {
    const v = 0.85 + Math.random() * 0.3;
    this.tone(320 * v, 700 * v + power * 400, 0.14, 'square', 0.25);
  }
  land(): void {
    this.tone(160, 70, 0.07, 'triangle', 0.3);
  }
  egg(): void {
    [880, 1175, 1568].forEach((f, i) => this.tone(f, f * 1.01, 0.12, 'triangle', 0.35, i * 0.06));
  }
  checkpoint(): void {
    [523, 784].forEach((f, i) => this.tone(f, f, 0.14, 'square', 0.25, i * 0.08));
  }
  die(): void {
    this.tone(700, 90, 0.45, 'sawtooth', 0.3);
  }
  win(): void {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, f, 0.16, 'square', 0.3, i * 0.11));
  }
  beep(high = false): void {
    this.tone(high ? 988 : 494, high ? 988 : 494, high ? 0.35 : 0.15, 'square', 0.3);
  }
  click(): void {
    this.tone(600, 900, 0.05, 'triangle', 0.25);
  }
}
