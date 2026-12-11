import { Sfx } from '../audio/Sfx';
import { Voice } from '../audio/Voice';
import { CameraBg } from './CameraBg';
import { CHARACTERS, getCharacter, portrait } from '../entities/art';
import { Game, type HudState, type RunResult } from '../game/Game';
import { Net, type PeerState, type ResultRow, type RoomInfo, type RoomSummary } from '../net/Net';
import { LEVELS } from '../world/levels';
import { TUNING } from '../world/physics';

const COLORS = ['#2f8cff', '#ff4b3a', '#4fc232', '#8a5cf6', '#ff8a1e', '#ff5fb0', '#16c6c6', '#2b1d14'];

interface Progress {
  unlocked: number;
  levels: Record<number, { eggs: number; time: number }>;
  best: number;
}

type Screen = 'menu' | 'mic' | 'levels' | 'endless' | 'mp' | 'lobby' | 'play';

const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error('missing ' + sel);
  return el;
};

function fmtTime(s: number): string {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  const c = Math.floor((s * 10) % 10);
  return `${m}:${String(r).padStart(2, '0')}.${c}`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export class App {
  private readonly sfx = new Sfx();
  private readonly voice = new Voice();
  private readonly net = new Net();
  private readonly cam = new CameraBg();
  private readonly game: Game;
  private screen: Screen = 'menu';
  private progress: Progress;
  private name: string;
  private color: string;
  private char: string;
  private currentLevel = 1;
  private keyWalk = false;
  private keyJumpHeld = 0; // seconds held, <0 when released
  private touchWalk = false;
  private room: RoomInfo | null = null;
  private inMatch = false;
  private createMode: 'race' | 'endless' = 'race';
  private toastTimer = 0;
  private lastFrame = performance.now();

  constructor() {
    this.progress = this.loadProgress();
    this.name = localStorage.getItem('cs.name') || '';
    this.color = localStorage.getItem('cs.color') || COLORS[Math.floor(Math.random() * COLORS.length)];
    this.char = getCharacter(localStorage.getItem('cs.char') || 'pollo').id;

    document.documentElement.style.setProperty('--walk', `${TUNING.walkThreshold * 100}%`);
    document.documentElement.style.setProperty('--jump', `${TUNING.jumpThreshold * 100}%`);

    this.game = new Game($<HTMLCanvasElement>('#game-canvas'), {
      getVoice: () => this.inputLevel(),
      onHud: (h) => this.renderHud(h),
      onFinish: (r) => this.onFinish(r),
      onGameOver: (r) => this.onGameOver(r),
      onNetState: (s, dist) => this.net.send('state', { s, dist }),
    }, this.sfx);
    this.game.setMyColor(this.color);
    this.game.setMyCharacter(this.char);

    this.bindMenu();
    this.bindMic();
    this.bindOverlays();
    this.bindInput();
    this.bindNet();
    this.fillLevelSelects();
    this.show('menu');
    this.game.start();
    requestAnimationFrame(this.uiTick);

    if (!window.isSecureContext) {
      const w = $('#secure-warn');
      w.hidden = false;
      w.innerHTML =
        '⚠️ Estás en una conexión <b>http</b> desde otro dispositivo: el navegador bloquea el micrófono. Abre la dirección <b>https://…:3443</b> que muestra el servidor (acepta el aviso del certificado), o juega con teclado/botones.';
    }
    // Re-acquire the mic silently if the user granted it before.
    void navigator.permissions?.query({ name: 'camera' as PermissionName }).then((p) => {
      if (p.state === 'granted' && this.cam.wanted) void this.ensureCamera(false);
    }).catch(() => undefined);
    void navigator.permissions?.query({ name: 'microphone' as PermissionName }).then((p) => {
      if (p.state === 'granted') void this.enableMic(false);
    }).catch(() => undefined);
  }

  /* ----------------------------- state ----------------------------- */

  private loadProgress(): Progress {
    try {
      const p = JSON.parse(localStorage.getItem('cs.progress') || '');
      if (p && typeof p.unlocked === 'number') return { best: 0, levels: {}, ...p };
    } catch {
      /* ignore */
    }
    return { unlocked: 1, levels: {}, best: 0 };
  }

  private saveProgress(): void {
    localStorage.setItem('cs.progress', JSON.stringify(this.progress));
  }

  private keyLevel(): number {
    let k = 0;
    if (this.keyWalk || this.touchWalk) k = 0.32;
    if (this.keyJumpHeld >= 0) k = 0.9;
    return k;
  }

  private renderGate(): void {
    const g = this.voice.settings.gate;
    const toRaw = (t: number) => `${((g + t * (1 - g)) * 100).toFixed(1)}%`;
    document.querySelectorAll<HTMLElement>('.meter.gated').forEach((m) => {
      m.style.setProperty('--gate', `${g * 100}%`);
      m.style.setProperty('--walk', toRaw(TUNING.walkThreshold));
      m.style.setProperty('--jump', toRaw(TUNING.jumpThreshold));
    });
    document.querySelectorAll<HTMLInputElement>('.gate-range').forEach((r) => (r.value = String(g)));
    document.querySelectorAll<HTMLElement>('.gate-value').forEach((v) => (v.textContent = `${Math.round(g * 100)}%`));
  }

  private inputLevel(): number {
    let k = 0;
    if (this.keyWalk || this.touchWalk) k = 0.32;
    if (this.keyJumpHeld >= 0) {
      // Tap = small hop, hold = big jump (ramps inside the physics charge window).
      k = Math.max(k, TUNING.jumpThreshold + 0.02 + Math.min(1, this.keyJumpHeld / 0.16) * (0.98 - TUNING.jumpThreshold));
    }
    return Math.max(this.voice.level, k);
  }

  private readonly uiTick = (now: number) => {
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.voice.update(dt);
    if (this.keyJumpHeld >= 0) this.keyJumpHeld += dt;
    const lv = this.inputLevel();
    const pct = `${Math.round(lv * 100)}%`;
    if (this.screen === 'mic' || !$('#ov-pause').hidden) {
      // Calibration meters show the RAW volume so you can put the threshold above room noise.
      const rawPct = `${Math.round(Math.max(this.voice.raw, this.keyLevel()) * 100)}%`;
      ($('#mic-meter .meter-fill')).style.width = rawPct;
      ($('#pause-meter .meter-fill')).style.width = rawPct;
    }
    if (this.screen === 'play') ($('#hud-meter .meter-fill')).style.width = pct;
    requestAnimationFrame(this.uiTick);
  };

  /* ----------------------------- screens ----------------------------- */

  private show(s: Screen): void {
    this.screen = s;
    document.querySelectorAll<HTMLElement>('.screen').forEach((el) => {
      el.hidden = el.dataset.screen !== s;
    });
    $('#hud').hidden = s !== 'play';
    $('#touch').hidden = !(s === 'play' && (matchMedia('(pointer: coarse)').matches || !this.voice.enabled));
    for (const id of ['#ov-pause', '#ov-win', '#ov-over', '#ov-results']) $(id).hidden = true;
    if (s === 'levels') this.renderLevels();
    if (s === 'endless') this.renderEndless();
    if (s === 'mp') this.enterMp();
    if (s === 'menu' && this.game.mode !== 'menu') this.game.loadMenu();
    const focus = document.querySelector<HTMLElement>(`[data-screen="${s}"] .btn, [data-screen="${s}"] button`);
    focus?.focus({ preventScroll: true });
  }

  private toast(msg: string, ms = 2600): void {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (t.hidden = true), ms);
  }

  private bindMenu(): void {
    const nameInput = $<HTMLInputElement>('#name-input');
    nameInput.value = this.name;
    nameInput.addEventListener('input', () => {
      this.name = nameInput.value.trim();
      localStorage.setItem('cs.name', this.name);
    });
    const sw = $('#swatches');
    for (const c of COLORS) {
      const b = document.createElement('button');
      b.className = 'swatch' + (c === this.color ? ' on' : '');
      b.style.background = c;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', c);
      b.addEventListener('click', () => {
        this.color = c;
        localStorage.setItem('cs.color', c);
        sw.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x === b));
        this.game.setMyColor(c);
        this.sfx.click();
      });
      sw.appendChild(b);
    }
    const strip = $('#char-strip');
    for (const def of CHARACTERS) {
      const b = document.createElement('button');
      b.className = 'char-btn' + (def.id === this.char ? ' on' : '');
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', def.name);
      b.title = def.name;
      b.innerHTML = `<img alt="" src="${portrait(def, 120)}" />`;
      b.addEventListener('click', () => {
        this.char = def.id;
        localStorage.setItem('cs.char', def.id);
        strip.querySelectorAll('.char-btn').forEach((x) => x.classList.toggle('on', x === b));
        $('#char-name').textContent = def.name;
        this.game.setMyCharacter(def.id);
        this.sfx.click();
      });
      strip.appendChild(b);
    }
    $('#char-name').textContent = getCharacter(this.char).name;
    strip.querySelector<HTMLElement>('.char-btn.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    document.querySelectorAll<HTMLElement>('[data-go]').forEach((el) =>
      el.addEventListener('click', () => {
        this.sfx.unlock();
        this.sfx.click();
        if (el.dataset.go === 'menu' && this.room) this.net.send('leaveRoom');
        this.show(el.dataset.go as Screen);
      }),
    );
    const camBtn = $('#cam-btn');
    const renderCam = () => {
      camBtn.textContent = this.cam.wanted ? '📷 Cámara: sí' : '📷 Cámara: no';
      camBtn.classList.toggle('ok', this.cam.active);
    };
    renderCam();
    camBtn.addEventListener('click', async () => {
      this.cam.setWanted(!this.cam.wanted);
      if (this.cam.wanted) await this.ensureCamera(true);
      else {
        this.cam.stop();
        this.game.setCameraMode(false);
      }
      renderCam();
    });
    const mute = $('#mute-btn');
    const renderMute = () => (mute.textContent = this.sfx.muted ? '🔇 Sin sonido' : '🔊 Sonido');
    renderMute();
    mute.addEventListener('click', () => {
      this.sfx.setMuted(!this.sfx.muted);
      renderMute();
    });
    $('#endless-play').addEventListener('click', () => this.startEndless());
  }

  private bindMic(): void {
    const sens = $<HTMLInputElement>('#sens');
    sens.value = String(this.voice.settings.sensitivity);
    const renderSens = () => ($('#sens-value').textContent = `${Math.round(this.voice.settings.sensitivity * 100)}%`);
    renderSens();
    sens.addEventListener('input', () => {
      this.voice.settings.sensitivity = Number(sens.value);
      this.voice.save();
      renderSens();
    });
    document.querySelectorAll<HTMLInputElement>('.gate-range').forEach((r) =>
      r.addEventListener('input', () => {
        this.voice.setGate(Number(r.value));
        this.renderGate();
      }),
    );
    // Tap or drag directly on the meter to place the threshold line.
    document.querySelectorAll<HTMLElement>('.meter.gated').forEach((m) => {
      const set = (e: PointerEvent) => {
        const rect = m.getBoundingClientRect();
        this.voice.setGate((e.clientX - rect.left) / rect.width);
        this.renderGate();
      };
      m.addEventListener('pointerdown', (e) => {
        m.setPointerCapture(e.pointerId);
        set(e);
      });
      m.addEventListener('pointermove', (e) => {
        if (m.hasPointerCapture(e.pointerId)) set(e);
      });
    });
    this.renderGate();
    $('#mic-enable').addEventListener('click', () => void this.enableMic(true));
    $('#mic-calibrate').addEventListener('click', async () => {
      if (!(await this.enableMic(true))) return;
      const b = $<HTMLButtonElement>('#mic-calibrate');
      b.disabled = true;
      b.textContent = '🤫 Silencio…';
      await this.voice.calibrate();
      b.disabled = false;
      b.textContent = '🤫 Calibrar silencio';
      this.renderGate();
      this.toast(`¡Listo! Umbral fijado en ${Math.round(this.voice.settings.gate * 100)}%. Ajústalo si hace falta.`);
    });
  }

  private async enableMic(showErrors: boolean): Promise<boolean> {
    this.sfx.unlock();
    const ok = await this.voice.enable(this.sfx.ctx);
    const err = $('#mic-error');
    if (!ok && showErrors) {
      err.hidden = false;
      err.textContent = this.voice.error;
    } else err.hidden = true;
    $('#mic-status').textContent = ok ? 'Micrófono listo' : 'Configurar micrófono';
    $('#mic-chip').classList.toggle('ok', ok);
    $('#mic-enable').textContent = ok ? '✅ Micrófono activo' : '🎤 Activar micrófono';
    return ok;
  }

  private async ensureCamera(showErrors: boolean): Promise<void> {
    if (!this.cam.wanted) return;
    const ok = await this.cam.start();
    this.game.setCameraMode(ok);
    $('#cam-btn').classList.toggle('ok', ok);
    if (!ok && showErrors) this.toast(this.cam.error, 4000);
  }

  private async prepareDevices(): Promise<void> {
    this.sfx.unlock();
    await Promise.all([this.voice.enabled ? Promise.resolve(true) : this.enableMic(false), this.ensureCamera(false)]);
  }

  /* ----------------------------- levels ----------------------------- */

  private renderLevels(): void {
    const grid = $('#level-grid');
    grid.innerHTML = '';
    let total = 0;
    for (const def of LEVELS) {
      const rec = this.progress.levels[def.id];
      total += rec?.eggs ?? 0;
      const locked = def.id > this.progress.unlocked;
      const b = document.createElement('button');
      b.className = 'level-card' + (locked ? ' locked' : '') + (rec ? ' done' : '');
      const eggs = Array.from({ length: def.eggs.length }, (_, i) => `<span class="${i < (rec?.eggs ?? 0) ? '' : 'egg-off'}">🥚</span>`).join('');
      b.innerHTML = `<span class="num">${locked ? '🔒' : def.id}</span><span class="name">${esc(def.name)}</span><span class="eggs">${eggs}</span><span class="best">${rec ? '⏱ ' + fmtTime(rec.time) : esc(def.hint)}</span>`;
      b.disabled = locked;
      b.addEventListener('click', () => this.startLevel(def.id));
      grid.appendChild(b);
    }
    $('#egg-total').textContent = `🥚 ${total}/${LEVELS.reduce((a, l) => a + l.eggs.length, 0)}`;
  }

  private async startLevel(id: number): Promise<void> {
    this.sfx.unlock();
    this.sfx.click();
    await this.prepareDevices();
    this.currentLevel = id;
    this.inMatch = false;
    this.game.clearRemotes();
    this.game.loadLevel(LEVELS[id - 1]);
    this.show('play');
    this.countdown(3, () => this.game.go());
  }

  private onFinish(r: RunResult): void {
    if (this.inMatch) {
      this.net.send('finish', { time: r.time, eggs: r.eggs, distance: r.distance });
      this.toast('🏁 ¡Llegaste a la meta! Esperando al resto…', 4000);
      return;
    }
    const prev = this.progress.levels[r.levelId];
    this.progress.levels[r.levelId] = {
      eggs: Math.max(prev?.eggs ?? 0, r.eggs),
      time: prev ? Math.min(prev.time, r.time) : r.time,
    };
    this.progress.unlocked = Math.max(this.progress.unlocked, Math.min(LEVELS.length, r.levelId + 1));
    this.saveProgress();
    window.setTimeout(() => {
      $('#win-eggs').innerHTML = Array.from({ length: r.eggsTotal }, (_, i) => `<span class="${i < r.eggs ? '' : 'egg-off'}">🥚</span>`).join('');
      $('#win-stats').innerHTML = `<span>⏱ ${fmtTime(r.time)}</span><span>💀 ${r.deaths}</span>${prev && r.time < prev.time ? '<span>⭐ ¡Mejor tiempo!</span>' : ''}`;
      const next = $<HTMLButtonElement>('#win-next');
      next.hidden = r.levelId >= LEVELS.length;
      $('#ov-win').hidden = false;
      next.hidden ? $<HTMLButtonElement>('#ov-win .btn.alt').focus() : next.focus();
    }, 900);
  }

  /* ----------------------------- endless ----------------------------- */

  private async renderEndless(): Promise<void> {
    $('#endless-best').textContent = `${this.progress.best} m`;
    const list = $('#records-list');
    try {
      const res = await fetch('/api/records');
      const rows = (await res.json()) as { name: string; distance: number; eggs: number }[];
      this.renderRecords(rows);
    } catch {
      list.innerHTML = '<li class="muted">Sin servidor de récords (modo sin conexión).</li>';
    }
  }

  private renderRecords(rows: { name: string; distance: number; eggs: number }[]): void {
    const list = $('#records-list');
    list.innerHTML = rows.length
      ? rows.slice(0, 10).map((r) => `<li><span class="n">${esc(r.name)}</span><span>${r.distance} m</span></li>`).join('')
      : '<li class="muted">Aún no hay récords. ¡Sé el primero!</li>';
  }

  private async startEndless(): Promise<void> {
    this.sfx.unlock();
    this.sfx.click();
    await this.prepareDevices();
    this.inMatch = false;
    this.game.clearRemotes();
    this.game.loadEndless(Math.floor(Math.random() * 1e9));
    this.show('play');
    this.countdown(3, () => this.game.go());
  }

  private async onGameOver(r: RunResult): Promise<void> {
    if (this.inMatch) {
      this.net.send('out', { distance: r.distance, eggs: r.eggs });
      $('#spectate').hidden = false;
      return;
    }
    const isBest = r.distance > this.progress.best;
    if (isBest) {
      this.progress.best = r.distance;
      this.saveProgress();
    }
    let msg = isBest ? '⭐ ¡Nuevo récord personal!' : `Tu récord: ${this.progress.best} m`;
    try {
      const res = await fetch('/api/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: this.displayName(), distance: r.distance, eggs: r.eggs }),
      });
      const data = (await res.json()) as { rank: number };
      if (data.rank > 0 && data.rank <= 10) msg += ` · 🏆 Puesto #${data.rank} del servidor`;
    } catch {
      /* offline */
    }
    window.setTimeout(() => {
      $('#over-title').textContent = isBest ? '¡Récord!' : r.cause === 'fall' ? '¡Muy callado... moriste!' : '¡Auch, pinchado!';
      $('#over-sub').textContent = r.cause === 'fall' ? '¡Haz más ruido para sobrevivir!' : '¡Salta por encima de las bolas!';
      $('#over-dist').textContent = `${r.distance} m`;
      $('#over-msg').textContent = msg + (r.eggs ? ` · 🥚 ${r.eggs}` : '');
      $('#ov-over').hidden = false;
      $<HTMLButtonElement>('#ov-over .btn').focus();
    }, 700);
  }

  private displayName(): string {
    return this.name || 'Pollito';
  }

  /* ----------------------------- overlays ----------------------------- */

  private bindOverlays(): void {
    $('#pause-btn').addEventListener('click', () => this.togglePause());
    document.querySelectorAll<HTMLElement>('[data-act]').forEach((el) =>
      el.addEventListener('click', () => {
        this.sfx.click();
        const act = el.dataset.act;
        if (act === 'resume') this.togglePause(false);
        if (act === 'restart') {
          this.game.paused = false;
          if (this.game.mode === 'endless') void this.startEndless();
          else void this.startLevel(this.currentLevel);
        }
        if (act === 'next') void this.startLevel(Math.min(LEVELS.length, this.currentLevel + 1));
        if (act === 'levels') {
          this.game.paused = false;
          this.show('levels');
        }
        if (act === 'quit') {
          this.game.paused = false;
          if (this.inMatch) this.leaveMatch();
          else this.show(this.game.mode === 'endless' ? 'endless' : 'menu');
        }
      }),
    );
    $('#results-lobby').addEventListener('click', () => {
      if (this.room && this.room.hostId === this.net.id) this.net.send('backToLobby');
      this.inMatch = false;
      this.game.clearRemotes();
      this.show('lobby');
      if (this.room) this.renderLobby(this.room);
    });
    $('#results-leave').addEventListener('click', () => this.leaveMatch());
  }

  private togglePause(force?: boolean): void {
    if (this.screen !== 'play') return;
    if (this.inMatch) {
      // Multiplayer never pauses the world; offer quit only.
      $('#ov-pause').hidden = !$('#ov-pause').hidden;
      ($('#ov-pause [data-act="restart"]')).hidden = true;
      return;
    }
    ($('#ov-pause [data-act="restart"]')).hidden = false;
    const p = force ?? !this.game.paused;
    this.game.paused = p;
    $('#ov-pause').hidden = !p;
    if (p) $<HTMLButtonElement>('#ov-pause .btn').focus();
  }

  private countdown(n: number, done: () => void): void {
    const el = $('#countdown');
    el.hidden = false;
    const tick = (i: number) => {
      if (i === 0) {
        el.innerHTML = '<span>¡YA!</span>';
        this.sfx.beep(true);
        done();
        window.setTimeout(() => (el.hidden = true), 800);
        return;
      }
      el.innerHTML = `<span>${i}</span>`;
      this.sfx.beep();
      window.setTimeout(() => tick(i - 1), 1000);
    };
    tick(n);
  }

  /* ----------------------------- HUD ----------------------------- */

  private lastEggs = -1;
  private renderHud(h: HudState): void {
    $('#hud-title').textContent = h.title;
    const eggs = $('#hud-eggs');
    eggs.hidden = h.mode === 'endless' ? h.eggs === 0 : false;
    eggs.textContent = h.mode === 'endless' ? `🥚 ${h.eggs}` : `🥚 ${h.eggs}/${h.eggsTotal}`;
    if (h.eggs !== this.lastEggs) {
      if (this.lastEggs >= 0 && h.eggs > this.lastEggs) {
        eggs.classList.remove('flash');
        void eggs.offsetWidth;
        eggs.classList.add('flash');
      }
      this.lastEggs = h.eggs;
    }
    $('#hud-time').hidden = h.mode === 'endless';
    $('#hud-time').textContent = `⏱ ${fmtTime(h.time)}`;
    $('#hud-dist').hidden = true;
    const big = $('#hud-big');
    big.hidden = h.mode !== 'endless';
    big.textContent = String(h.distance);
    $('#hud-dist').textContent = `📏 ${h.distance} m`;
    $('#spectate').hidden = !h.spectating;
    const bar = $('#race-bar');
    bar.hidden = h.progress.length === 0;
    if (!bar.hidden) {
      const track = bar.querySelector('.race-track')!;
      for (const p of h.progress) {
        let dot = track.querySelector<HTMLElement>(`[data-id="${p.id}"]`);
        if (!dot) {
          dot = document.createElement('div');
          dot.dataset.id = p.id;
          dot.className = 'racer' + (p.me ? ' me' : '');
          dot.style.background = p.color;
          track.appendChild(dot);
        }
        dot.style.left = `${p.t * 100}%`;
        dot.classList.toggle('out', p.out);
      }
      track.querySelectorAll<HTMLElement>('.racer').forEach((d) => {
        if (!h.progress.some((p) => p.id === d.dataset.id)) d.remove();
      });
    }
  }

  /* ----------------------------- input ----------------------------- */

  private bindInput(): void {
    const walkKeys = new Set(['ArrowRight', 'KeyD', 'ShiftLeft', 'ShiftRight']);
    const jumpKeys = new Set(['Space', 'ArrowUp', 'KeyW']);
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (walkKeys.has(e.code)) this.keyWalk = true;
      if (jumpKeys.has(e.code) && this.screen === 'play') {
        e.preventDefault();
        if (this.keyJumpHeld < 0 || Number.isNaN(this.keyJumpHeld)) this.keyJumpHeld = 0;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') this.togglePause();
    });
    window.addEventListener('keyup', (e) => {
      if (walkKeys.has(e.code)) this.keyWalk = false;
      if (jumpKeys.has(e.code)) this.keyJumpHeld = -1;
    });
    window.addEventListener('blur', () => {
      this.keyWalk = false;
      this.keyJumpHeld = -1;
      if (this.screen === 'play' && !this.inMatch && !this.game.paused && this.game.mode !== 'menu') this.togglePause(true);
    });
    this.keyJumpHeld = -1;

    const hold = (el: HTMLElement, on: (v: boolean) => void) => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        el.classList.add('held');
        this.sfx.unlock();
        on(true);
      });
      const up = () => {
        el.classList.remove('held');
        on(false);
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    hold($('#touch-walk'), (v) => (this.touchWalk = v));
    hold($('#touch-jump'), (v) => {
      this.keyJumpHeld = v ? 0 : -1;
    });
  }

  /* ----------------------------- multiplayer ----------------------------- */

  private fillLevelSelects(): void {
    for (const sel of ['#create-level', '#lobby-level']) {
      const s = $<HTMLSelectElement>(sel);
      s.innerHTML = LEVELS.map((l) => `<option value="${l.id}">${l.id}. ${esc(l.name)}</option>`).join('');
    }
  }

  private async enterMp(): Promise<void> {
    try {
      await this.net.connect();
      this.net.send('hello', { name: this.displayName(), color: this.color, char: this.char });
      $('#net-dot').classList.add('on');
    } catch {
      $('#net-dot').classList.remove('on');
      $('#room-list').innerHTML = '<li class="muted">No hay conexión con el servidor del juego. Asegúrate de abrirlo desde la dirección del servidor (npm start).</li>';
    }
  }

  private bindNet(): void {
    const seg = $('#create-mode');
    seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
      b.addEventListener('click', () => {
        this.createMode = b.dataset.mode as 'race' | 'endless';
        seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        $('#create-level-field').hidden = this.createMode !== 'race';
      }),
    );
    $('#create-room').addEventListener('click', async () => {
      this.sfx.click();
      await this.enterMp();
      this.net.send('createRoom', { mode: this.createMode, level: Number($<HTMLSelectElement>('#create-level').value) });
    });
    const join = async () => {
      const code = $<HTMLInputElement>('#join-code').value.trim().toUpperCase();
      if (code.length !== 4) return this.toast('El código tiene 4 letras.');
      await this.enterMp();
      this.net.send('joinRoom', { code });
    };
    $('#join-btn').addEventListener('click', join);
    $('#join-code').addEventListener('keydown', (e) => e.key === 'Enter' && join());
    $('#refresh-rooms').addEventListener('click', () => this.net.send('listRooms'));
    $('#lobby-leave').addEventListener('click', () => this.leaveMatch());
    $('#lobby-start').addEventListener('click', async () => {
      await this.prepareDevices();
      this.net.send('start');
    });
    $('#lobby-mode-seg').querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
      b.addEventListener('click', () => this.net.send('config', { mode: b.dataset.mode })),
    );
    $('#lobby-level').addEventListener('change', () => this.net.send('config', { level: Number($<HTMLSelectElement>('#lobby-level').value) }));

    this.net.on('rooms', (m: { rooms: RoomSummary[] }) => this.renderRooms(m.rooms));
    this.net.on('error', (m: { message: string }) => this.toast(m.message));
    this.net.on('room', (m: { room: RoomInfo }) => {
      const first = !this.room;
      this.room = m.room;
      if (this.inMatch) {
        for (const p of m.room.players) if (p.id !== this.net.id) this.game.addRemote(p.id, p.name, p.color, p.char);
        return;
      }
      if (first || this.screen === 'mp' || this.screen === 'lobby') {
        this.show('lobby');
        this.renderLobby(m.room);
      }
    });
    this.net.on('start', (m: { room: RoomInfo; countdown: number }) => this.startMatch(m.room, m.countdown));
    this.net.on('peer', (m: { s: PeerState }) => this.game.applyPeer(m.s));
    this.net.on('peerLeft', (m: { id: string }) => this.game.removeRemote(m.id));
    this.net.on('peerOut', (m: { id: string }) => this.game.markRemoteOut(m.id));
    this.net.on('peerFinished', (m: { id: string; place: number }) => {
      const p = this.room?.players.find((x) => x.id === m.id);
      if (p && m.id !== this.net.id) this.toast(`🏁 ${p.name} llegó en el puesto ${m.place}`);
    });
    this.net.on('results', (m: { rows: ResultRow[] }) => this.showResults(m.rows));
    this.net.on('disconnect', () => {
      $('#net-dot').classList.remove('on');
      if (this.room) {
        this.toast('Se perdió la conexión con el servidor.');
        this.room = null;
        if (this.inMatch || this.screen === 'lobby') {
          this.inMatch = false;
          this.game.clearRemotes();
          this.show('menu');
        }
      }
    });
  }

  private renderRooms(rooms: RoomSummary[]): void {
    const list = $('#room-list');
    if (!rooms.length) {
      list.innerHTML = '<li class="muted">No hay salas. ¡Crea una y pasa el código!</li>';
      return;
    }
    list.innerHTML = '';
    for (const r of rooms) {
      const li = document.createElement('li');
      const playing = r.state !== 'lobby' && r.state !== 'results';
      li.innerHTML = `<button ${playing ? 'disabled' : ''}><span class="code">${r.code}</span><span class="meta">${r.mode === 'race' ? '🏁 Carrera · nivel ' + r.level : '♾️ Infinito'}<br><small>${esc(r.host)} · ${r.players}/8 ${playing ? '· jugando' : ''}</small></span>➜</button>`;
      li.querySelector('button')!.addEventListener('click', () => this.net.send('joinRoom', { code: r.code }));
      list.appendChild(li);
    }
  }

  private renderLobby(room: RoomInfo): void {
    $('#lobby-code').textContent = room.code;
    $('#lobby-mode').textContent =
      room.mode === 'race' ? `🏁 Carrera en el nivel ${room.level}: ${LEVELS[room.level - 1].name}` : '♾️ Infinito: gana quien llegue más lejos';
    const isHost = room.hostId === this.net.id;
    $('#lobby-host').hidden = !isHost;
    $('#lobby-wait').hidden = isHost;
    $('#lobby-players').innerHTML = room.players
      .map((p) => `<li><span class="dot" style="background:${p.color}"></span>${esc(p.name)}${p.id === this.net.id ? ' (tú)' : ''}${p.id === room.hostId ? '<span class="host">anfitrión</span>' : ''}</li>`)
      .join('');
    $('#lobby-mode-seg').querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === room.mode));
    $('#lobby-level-field').hidden = room.mode !== 'race';
    $<HTMLSelectElement>('#lobby-level').value = String(room.level);
    $<HTMLButtonElement>('#lobby-start').disabled = room.state !== 'lobby' && room.state !== 'results';
  }

  private startMatch(room: RoomInfo, countdown: number): void {
    this.room = room;
    this.inMatch = true;
    void this.ensureCamera(false);
    this.game.clearRemotes();
    if (room.mode === 'race') {
      this.currentLevel = room.level;
      this.game.loadLevel(LEVELS[room.level - 1], true);
    } else {
      this.game.loadEndless(room.seed, true);
    }
    for (const p of room.players) if (p.id !== this.net.id) this.game.addRemote(p.id, p.name, p.color, p.char);
    this.show('play');
    this.countdown(countdown, () => this.game.go());
  }

  private showResults(rows: ResultRow[]): void {
    this.game.freeze();
    const list = $('#results-list');
    const medals = ['🥇', '🥈', '🥉'];
    list.innerHTML = rows
      .map((r, i) => {
        const val = this.room?.mode === 'race' ? (r.finished && r.time != null ? fmtTime(r.time) : `${r.distance} m`) : `${r.distance} m`;
        return `<li><span class="dot" style="background:${r.color}"></span><span class="n">${medals[i] ?? ''} ${esc(r.name)}${r.id === this.net.id ? ' (tú)' : ''}</span><span>${val}</span></li>`;
      })
      .join('');
    const isHost = this.room?.hostId === this.net.id;
    $('#results-lobby').textContent = isHost ? 'Volver a la sala' : 'Ir a la sala';
    $('#ov-results').hidden = false;
    $('#spectate').hidden = true;
    if (rows[0]?.id === this.net.id) this.sfx.win();
  }

  private leaveMatch(): void {
    this.net.send('leaveRoom');
    this.room = null;
    this.inMatch = false;
    this.game.clearRemotes();
    this.show('mp');
  }
}
