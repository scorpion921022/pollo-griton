/** Front camera as a mirrored, full-screen background behind the transparent game canvas. */
export class CameraBg {
  readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  active = false;
  error = '';
  wanted: boolean;

  constructor() {
    this.video = document.querySelector<HTMLVideoElement>('#camera-bg')!;
    this.wanted = localStorage.getItem('cs.camera') !== '0';
  }

  static get supported(): boolean {
    return !!navigator.mediaDevices?.getUserMedia;
  }

  async start(): Promise<boolean> {
    if (this.active) return true;
    if (!CameraBg.supported) {
      this.error = window.isSecureContext ? 'Este navegador no permite usar la cámara.' : 'La cámara necesita HTTPS (abre la dirección https://).';
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      this.video.srcObject = this.stream;
      await this.video.play().catch(() => undefined);
      this.active = true;
      this.error = '';
      document.body.classList.add('camera-on');
      return true;
    } catch (e) {
      this.error = 'No se pudo abrir la cámara: ' + (e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.active = false;
    document.body.classList.remove('camera-on');
  }

  setWanted(v: boolean): void {
    this.wanted = v;
    localStorage.setItem('cs.camera', v ? '1' : '0');
  }
}
