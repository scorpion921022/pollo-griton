import * as THREE from 'three';
import { Loop } from '../core/Loop';
import { createRenderer } from '../core/Renderer';
import { Critter } from '../entities/Critter';
import type { PeerState } from '../net/Net';
import { EndlessGenerator, LEVELS, type LevelDef, type Point } from '../world/levels';
import { Particles } from '../world/Particles';
import { ChickenBody, STEP, TUNING, type SimEvent } from '../world/physics';
import { Backdrop, WATER_Y, Water, WorldView } from '../world/WorldView';
import type { Sfx } from '../audio/Sfx';

export type Mode = 'menu' | 'level' | 'endless';

export interface HudState {
  mode: Mode;
  title: string;
  eggs: number;
  eggsTotal: number;
  time: number;
  distance: number;
  deaths: number;
  progress: { id: string; color: string; t: number; me: boolean; out: boolean }[];
  spectating: boolean;
}

export interface RunResult {
  mode: Mode;
  levelId: number;
  time: number;
  eggs: number;
  eggsTotal: number;
  distance: number;
  deaths: number;
  cause: 'fall' | 'spike';
}

interface Remote {
  chicken: Critter;
  color: string;
  name: string;
  lane: number;
  a: PeerState | null;
  b: PeerState | null;
  recvA: number;
  recvB: number;
  x: number;
  y: number;
  out: boolean;
  finished: boolean;
}

export interface GameCallbacks {
  getVoice(): number;
  onHud(h: HudState): void;
  onFinish(r: RunResult): void;
  onGameOver(r: RunResult): void;
  onNetState?(s: Omit<PeerState, 'id'>, distance: number): void;
}


export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-8, 8, 5, -5, 0.1, 100);
  private viewW = 16;
  private viewH = 10;
  private readonly loop = new Loop((d, e) => this.update(d, e), () => this.render());
  private readonly world = new WorldView();
  private readonly backdrop: Backdrop;
  private readonly water = new Water();
  private readonly particles = new Particles();
  private chicken: Critter;
  private readonly body = new ChickenBody();
  private readonly remotes = new Map<string, Remote>();
  private readonly events: SimEvent[] = [];
  private readonly camTarget = new THREE.Vector3();
  private trauma = 0;
  private accumulator = 0;
  private simTime = 0;
  private visualTime = 0;
  private frame = 0;

  mode: Mode = 'menu';
  private level: LevelDef | null = null;
  private endless: EndlessGenerator | null = null;
  private chunkEnds = new Map<number, number>();
  private frozen = true;
  private ended = false;
  private respawnTimer = 0;
  private checkpoint: Point = { x: 2, y: 0 };
  private runTime = 0;
  private eggs = 0;
  private deaths = 0;
  private mp = false;
  private spectating = false;
  private netTimer = 0;
  private voice = 0;
  private noteTimer = 0;
  private menuWalk = 0;
  paused = false;
  myColor = '#2f8cff';
  myChar = 'pollo';
  private pausedForScreenshot = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly cb: GameCallbacks,
    private readonly sfx: Sfx,
  ) {
    this.renderer = createRenderer(canvas);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = false;
    this.renderer.setClearColor(0x000000, 0);
    this.backdrop = new Backdrop(this.camera);
    this.particles.root.position.z = 1.6;
    this.water.root.position.z = 2.5;
    this.scene.add(this.camera, this.backdrop.root, this.world.root, this.water.root, this.particles.root);

    this.chicken = new Critter(this.myChar);
    this.chicken.group.scale.setScalar(1.08);
    this.scene.add(this.chicken.group);
    this.loadMenu();
    this.resize();
    this.installTestHooks();
  }

  start(): void {
    this.loop.start();
  }

  setMyColor(color: string): void {
    this.myColor = color;
  }

  setMyCharacter(id: string): void {
    if (id === this.myChar) return;
    this.myChar = id;
    this.scene.remove(this.chicken.group);
    this.chicken.dispose();
    this.chicken = new Critter(id);
    this.chicken.group.scale.setScalar(1.08);
    this.scene.add(this.chicken.group);
  }

  /* ----------------------------- loading ----------------------------- */

  private resetCommon(): void {
    this.world.clear();
    this.chunkEnds.clear();
    this.endless = null;
    this.level = null;
    this.ended = false;
    this.frozen = true;
    this.respawnTimer = 0;
    this.runTime = 0;
    this.eggs = 0;
    this.deaths = 0;
    this.spectating = false;
    this.accumulator = 0;
    this.simTime = 0;
    this.chicken.setVisible(true);
  }

  loadMenu(): void {
    this.resetCommon();
    this.clearRemotes();
    this.mode = 'menu';
    this.mp = false;
    this.world.addPiece(0, [{ x: -30, y: 0, w: 400, h: 8, kind: 'ground' }], [], []);
    this.body.reset(0, 0);
    this.menuWalk = 0;
    this.snapCamera();
  }

  loadLevel(def: LevelDef, mp = false): void {
    this.resetCommon();
    this.mode = 'level';
    this.mp = mp;
    this.level = def;
    this.world.addPiece(0, def.solids, def.spikes, def.eggs, def.id);
    this.world.addCheckpoints(def.checkpoints);
    this.world.addFinish(def.finish);
    this.checkpoint = { ...def.spawn };
    this.body.reset(def.spawn.x, def.spawn.y + 0.5);
    this.snapCamera();
  }

  loadEndless(seed: number, mp = false): void {
    this.resetCommon();
    this.mode = 'endless';
    this.mp = mp;
    this.endless = new EndlessGenerator(seed);
    this.streamChunks();
    this.body.reset(0, 0.5);
    this.snapCamera();
  }

  /** Release the countdown freeze. */
  go(): void {
    this.frozen = false;
  }

  freeze(): void {
    this.frozen = true;
  }

  get eggsTotal(): number {
    return this.level ? this.level.eggs.length : 0;
  }

  /* ----------------------------- remotes ----------------------------- */

  addRemote(id: string, name: string, color: string, char = 'pollo'): void {
    if (this.remotes.has(id)) return;
    const chicken = new Critter(char, { name, color });
    const lane = this.remotes.size + 1;
    this.scene.add(chicken.group);
    const spawn = this.level?.spawn ?? { x: 0, y: 0 };
    chicken.group.position.set(spawn.x, spawn.y, 1.45 - lane * 0.01);
    this.remotes.set(id, { chicken, color, name, lane, a: null, b: null, recvA: 0, recvB: 0, x: spawn.x, y: spawn.y, out: false, finished: false });
  }

  removeRemote(id: string): void {
    const r = this.remotes.get(id);
    if (!r) return;
    this.scene.remove(r.chicken.group);
    r.chicken.dispose();
    this.remotes.delete(id);
  }

  clearRemotes(): void {
    for (const id of [...this.remotes.keys()]) this.removeRemote(id);
  }

  applyPeer(s: PeerState): void {
    const r = this.remotes.get(s.id);
    if (!r) return;
    r.a = r.b;
    r.recvA = r.recvB;
    r.b = s;
    r.recvB = performance.now();
    if (s.d && this.mode === 'endless') r.out = true;
    if (s.f) r.finished = true;
  }

  markRemoteOut(id: string): void {
    const r = this.remotes.get(id);
    if (r) r.out = true;
  }

  /* ----------------------------- loop ----------------------------- */

  private update(delta: number, elapsed: number): void {
    this.frame += 1;
    this.resize();
    if (this.pausedForScreenshot) return;
    const dt = this.paused ? 0 : delta;
    this.visualTime += dt;
    this.voice = this.cb.getVoice();

    if (this.mode === 'menu') this.updateMenu(dt);
    else if (!this.paused) this.updatePlay(dt);

    this.world.update(this.mode === 'menu' ? this.visualTime : this.simTime, dt);
    this.particles.update(dt);
    this.updateChickenVisual(dt, elapsed);
    this.updateRemotes(dt, elapsed);
    this.updateCamera(dt);
    this.water.update(this.visualTime, this.camTarget.x, this.viewW);
    this.backdrop.update(this.camTarget.x);
    if (this.mode !== 'menu') this.emitHud();
  }

  private updateMenu(dt: number): void {
    // Attract mode: the chicken reacts to your voice on an endless meadow.
    const lvl = Math.max(this.voice, 0);
    this.accumulator += dt;
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP;
      this.simTime += STEP;
      this.body.step(STEP, lvl, this.world.liveSolids, [], this.events);
    }
    if (this.body.x > 360) this.body.reset(0, 0);
    this.menuWalk += dt;
    this.handleEvents();
  }

  private updatePlay(dt: number): void {
    if (this.frozen || this.ended) return;
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= STEP && steps < 6) {
      this.accumulator -= STEP;
      steps += 1;
      this.simTime += STEP;
      if (this.respawnTimer > 0) {
        this.respawnTimer -= STEP;
        if (this.respawnTimer <= 0) this.respawn();
        continue;
      }
      if (this.spectating) continue;
      this.runTime += STEP;
      this.world.update(this.simTime, 0);
      this.body.step(STEP, this.voice, this.world.liveSolids, this.world.spikes, this.events);
      this.checkPickups();
    }
    this.handleEvents();
    if (this.mode === 'endless') this.streamChunks();

    if (this.mp && this.cb.onNetState) {
      this.netTimer -= dt;
      if (this.netTimer <= 0) {
        this.netTimer = 1 / 15;
        this.cb.onNetState(
          {
            x: +this.body.x.toFixed(3),
            y: +this.body.y.toFixed(3),
            vx: +this.body.vx.toFixed(2),
            vy: +this.body.vy.toFixed(2),
            g: this.body.grounded ? 1 : 0,
            v: +this.voice.toFixed(2),
            d: this.body.dead || this.spectating ? 1 : 0,
            f: this.ended ? 1 : 0,
            t: Date.now(),
          },
          this.distance,
        );
      }
    }
  }

  get distance(): number {
    return Math.max(0, Math.floor(this.body.maxX / EndlessGenerator.METER));
  }

  private checkPickups(): void {
    const b = this.body;
    for (const e of this.world.eggs) {
      if (e.taken) continue;
      const dx = e.mesh.position.x - b.x;
      const dy = e.mesh.position.y - (b.y + 0.5);
      if (dx * dx + dy * dy < 0.6) {
        e.taken = true;
        this.eggs += 1;
        this.sfx.egg();
        this.trauma = Math.min(1, this.trauma + 0.12);
        for (let i = 0; i < 8; i += 1) {
          const a = (i / 8) * Math.PI * 2;
          this.particles.emit('spark', e.mesh.position.x, e.mesh.position.y, 0.4, { vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, life: 0.5, size: 0.35, spin: 4 });
        }
      }
    }
    for (const cp of this.world.checkpoints) {
      if (!cp.reached && b.x > cp.pos.x - 0.2) {
        this.world.markCheckpoint(cp);
        this.checkpoint = { x: cp.pos.x, y: cp.pos.y };
        this.sfx.checkpoint();
      }
    }
    if (this.level && !this.ended && b.x >= this.level.finish.x && b.grounded) {
      this.ended = true;
      this.sfx.win();
      for (let i = 0; i < 24; i += 1) {
        this.particles.emit('spark', this.level.finish.x + 1, this.level.finish.y + 3, 0.5, {
          vx: (Math.random() - 0.5) * 8,
          vy: 2 + Math.random() * 6,
          gravity: 9,
          life: 1.2,
          size: 0.35,
          color: ['#ff5a4a', '#ffd23a', '#45d86a', '#2f8cff'][i % 4],
        });
      }
      this.cb.onFinish(this.result());
    }
  }

  private result(): RunResult {
    return {
      mode: this.mode,
      levelId: this.level?.id ?? 0,
      time: this.runTime,
      eggs: this.eggs,
      eggsTotal: this.eggsTotal,
      distance: this.distance,
      deaths: this.deaths,
      cause: this.body.deathCause,
    };
  }

  private handleEvents(): void {
    for (const ev of this.events) {
      const b = this.body;
      if (ev === 'jump') {
        if (this.mode !== 'menu' || this.voice > 0.3) this.sfx.jump(this.voice);
        for (let i = 0; i < 4; i += 1) this.particles.emit('dust', b.x - 0.2, b.y + 0.1, 0.3, { vx: -1 - Math.random(), vy: 0.4, life: 0.4, size: 0.4, grow: 1 });
      } else if (ev === 'land') {
        this.chicken.triggerLand(0.7);
        this.sfx.land();
        for (let i = 0; i < 5; i += 1) this.particles.emit('dust', b.x + (i - 2) * 0.15, b.y + 0.05, 0.3, { vx: (i - 2) * 0.8, vy: 0.3, life: 0.35, size: 0.35, grow: 1.4 });
      } else if (ev === 'die') {
        this.onDie();
      }
    }
    this.events.length = 0;
  }

  private onDie(): void {
    const b = this.body;
    this.sfx.die();
    this.trauma = Math.min(1, this.trauma + 0.55);
    for (let i = 0; i < 12; i += 1) {
      this.particles.emit('feather', b.x, Math.max(b.y, -4) + 0.6, 0.5, {
        vx: (Math.random() - 0.5) * 5,
        vy: 1 + Math.random() * 4,
        gravity: 4,
        life: 1.4,
        size: 0.32,
        spin: (Math.random() - 0.5) * 8,
      });
    }
    if (b.deathCause === 'fall') {
      for (let i = 0; i < 14; i += 1) {
        this.particles.emit('dust', b.x + (Math.random() - 0.5) * 0.8, WATER_Y + 0.2, 1, {
          vx: (Math.random() - 0.5) * 3,
          vy: 3 + Math.random() * 4,
          gravity: 14,
          life: 0.8,
          size: 0.35,
          color: '#bfe6ff',
        });
      }
    }
    if (this.mode === 'menu') {
      this.body.reset(0, 0);
      return;
    }
    this.deaths += 1;
    if (this.mode === 'level') {
      this.respawnTimer = 0.8;
    } else {
      // Endless: run is over.
      this.ended = true;
      this.chicken.setVisible(b.y > TUNING.killY + 0.5);
      if (this.mp) this.spectating = true;
      this.cb.onGameOver(this.result());
    }
  }

  private respawn(): void {
    this.body.reset(this.checkpoint.x, this.checkpoint.y + 0.6);
    this.body.maxX = Math.max(this.body.maxX, this.checkpoint.x);
    this.chicken.setVisible(true);
  }

  private streamChunks(): void {
    if (!this.endless) return;
    let furthest = -Infinity;
    for (const v of this.chunkEnds.values()) furthest = Math.max(furthest, v);
    const ahead = this.body.x + 45;
    while (furthest < ahead) {
      const c = this.endless.next();
      this.world.addPiece(c.index, c.solids, c.spikes, c.eggs, c.index + 11);
      this.chunkEnds.set(c.index, c.endX);
      furthest = c.endX;
    }
    const behind = this.minFollowX() - 30;
    for (const [id, end] of this.chunkEnds) {
      if (end < behind) {
        this.world.removePiece(id);
        this.chunkEnds.delete(id);
      }
    }
  }

  private minFollowX(): number {
    let x = this.body.x;
    for (const r of this.remotes.values()) if (!r.out) x = Math.min(x, r.x);
    return x;
  }

  /* ----------------------------- visuals ----------------------------- */

  private updateChickenVisual(dt: number, elapsed: number): void {
    const b = this.body;
    this.chicken.group.position.set(b.x, b.y, 1.5);
    this.chicken.update(dt, elapsed, { speed: b.vx, vy: b.vy, grounded: b.grounded, voice: this.voice, dead: b.dead });
    // Music notes from the beak when screaming (like the cartoon).
    this.noteTimer -= dt;
    if (this.voice > TUNING.walkThreshold + 0.05 && this.noteTimer <= 0 && !b.dead && this.chicken.group.visible) {
      this.noteTimer = 0.18 - this.voice * 0.1;
      this.particles.emit('note', b.x + 0.75, b.y + 1.25, 0.4, {
        vx: 1.2 + Math.random(),
        vy: 1.4 + this.voice * 2,
        life: 0.9,
        size: 0.32 + this.voice * 0.3,
        spin: (Math.random() - 0.5) * 2,
      });
    }
  }

  private updateRemotes(dt: number, elapsed: number): void {
    const now = performance.now() - 110;
    for (const r of this.remotes.values()) {
      if (!r.b) continue;
      let x = r.b.x;
      let y = r.b.y;
      if (r.a && r.recvB > r.recvA) {
        const t = Math.min(1.5, Math.max(0, (now - r.recvA) / (r.recvB - r.recvA)));
        x = r.a.x + (r.b.x - r.a.x) * t;
        y = r.a.y + (r.b.y - r.a.y) * t;
      }
      r.x = THREE.MathUtils.lerp(r.x, x, Math.min(1, dt * 18));
      r.y = THREE.MathUtils.lerp(r.y, y, Math.min(1, dt * 18));
      r.chicken.group.position.set(r.x, r.y, 1.45 - r.lane * 0.01);
      r.chicken.group.visible = !(r.out && r.y < TUNING.killY + 1);
      r.chicken.update(dt, elapsed, { speed: r.b.vx, vy: r.b.vy, grounded: !!r.b.g, voice: r.b.v, dead: !!r.b.d && this.mode === 'endless' });
    }
  }

  /** Camera feed behind a transparent canvas: hide the painted backdrop. */
  setCameraMode(on: boolean): void {
    this.backdrop.setVisible(!on);
  }

  /** Orthographic view: ~10 units tall in landscape, at least 8.5 units wide in portrait. */
  private resize(): void {
    const canvas = this.renderer.domElement;
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
    }
    const aspect = w / h;
    this.viewH = Math.max(8.6, 8 / aspect);
    this.viewW = this.viewH * aspect;
    this.camera.left = -this.viewW / 2;
    this.camera.right = this.viewW / 2;
    this.camera.top = this.viewH / 2;
    this.camera.bottom = -this.viewH / 2;
    this.camera.updateProjectionMatrix();
  }

  private targetFor(fx: number, fy: number): { x: number; y: number } {
    // Chicken sits ~30% from the left; water stays at the bottom unless we climb high.
    const x = fx + this.viewW * 0.2;
    const minY = WATER_Y - 0.9 + this.viewH / 2;
    const y = Math.max(minY, fy + 1 - this.viewH * 0.12);
    return { x, y };
  }

  private snapCamera(): void {
    const t = this.targetFor(this.body.x, this.body.y);
    this.camTarget.set(t.x, t.y, 0);
    this.camera.position.set(t.x, t.y, 20);
  }

  private updateCamera(dt: number): void {
    let fx = this.body.x;
    let fy = this.body.y;
    if (this.spectating) {
      let best: Remote | null = null;
      for (const r of this.remotes.values()) if (!r.out && (!best || r.x > best.x)) best = r;
      if (best) {
        fx = best.x;
        fy = best.y;
      }
    }
    if (this.body.dead && !this.spectating) fy = Math.max(fy, this.checkpoint.y);
    const t = this.targetFor(fx, fy);
    this.camTarget.x += (t.x - this.camTarget.x) * (1 - Math.exp(-dt * 5));
    this.camTarget.y += (t.y - this.camTarget.y) * (1 - Math.exp(-dt * 3));
    this.camera.position.set(this.camTarget.x, this.camTarget.y, 20);
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const shake = this.trauma * this.trauma + Math.max(0, this.voice - 0.75) * 0.08;
    if (shake > 0) {
      const tt = this.visualTime * 40;
      this.camera.position.x += Math.sin(tt * 1.3) * 0.4 * shake;
      this.camera.position.y += Math.sin(tt * 1.7 + 2) * 0.4 * shake;
    }
  }

  private emitHud(): void {
    if (this.frame % 3 !== 0) return;
    const progress: HudState['progress'] = [];
    if (this.mp) {
      const len = this.level ? this.level.finish.x : Math.max(100, this.body.maxX, ...[...this.remotes.values()].map((r) => r.x));
      progress.push({ id: 'me', color: this.myColor, t: Math.min(1, this.body.x / len), me: true, out: this.spectating });
      for (const [id, r] of this.remotes) progress.push({ id, color: r.color, t: Math.min(1, Math.max(0, r.x / len)), me: false, out: r.out });
    }
    this.cb.onHud({
      mode: this.mode,
      title: this.level ? `${this.level.id}. ${this.level.name}` : 'Modo infinito',
      eggs: this.eggs,
      eggsTotal: this.eggsTotal,
      time: this.runTime,
      distance: this.distance,
      deaths: this.deaths,
      progress,
      spectating: this.spectating,
    });
  }

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  /* ----------------------------- tests ----------------------------- */

  private installTestHooks(): void {
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: () => undefined,
      setState: (name: string) => {
        if (name === 'menu') this.loadMenu();
        else if (name.startsWith('level-')) {
          const def = LEVELS[Number(name.slice(6)) - 1];
          if (!def) throw new Error(`Unknown test state: ${name}`);
          this.loadLevel(def);
          this.go();
        } else if (name === 'endless') {
          this.loadEndless(1234);
          this.go();
        } else throw new Error(`Unknown test state: ${name}`);
        return { state: name };
      },
      setPausedForScreenshot: (p: boolean) => {
        this.pausedForScreenshot = p;
      },
      setReducedMotion: () => undefined,
      hideDebugUi: () => undefined,
    };
    const publish = () => {
      const info = this.renderer.info;
      window.__THREE_GAME_DIAGNOSTICS__ = {
        frame: this.frame,
        elapsed: this.runTime,
        score: this.eggs,
        targetScore: this.eggsTotal,
        complete: this.ended,
        player: { position: { x: this.body.x, y: this.body.y, z: 0 }, speed: this.body.vx },
        renderer: { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures },
        canvas: {
          clientWidth: this.canvas.clientWidth,
          clientHeight: this.canvas.clientHeight,
          width: this.canvas.width,
          height: this.canvas.height,
          dpr: Math.min(window.devicePixelRatio || 1, 2),
        },
      };
      requestAnimationFrame(publish);
    };
    publish();
  }
}
