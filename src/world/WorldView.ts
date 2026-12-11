import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';
import type { Point, Solid, Spike } from './levels';
import { LiveSolid } from './physics';

/** Flat, unlit look: everything reads like a 2D cartoon drawn over the camera feed. */
const flat = (color: THREE.ColorRepresentation, extra: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ color, ...extra });

export const WATER_Y = -2.3;
const PILLAR_BOTTOM = -6;

function makeCheckerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const g = c.getContext('2d')!;
  const s = 16;
  for (let y = 0; y < 96 / s; y += 1) {
    for (let x = 0; x < 128 / s; x += 1) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#fafafa';
      g.fillRect(x * s, y * s, s, s);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Spiky ball silhouette (star with many short points). */
function spikyShape(points = 14, outer = 0.46, inner = 0.33): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i <= points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}

/* ----------------------------- painted terrain textures ----------------------------- */

const OL = '#10221f';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeatY = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = repeatY ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  return t;
}

/** Stone/earth body: 2×2 units per tile, seamless. */
function makeRockTexture(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    g.fillStyle = '#1d4a4b';
    g.fillRect(0, 0, 256, 256);
    const r = createSeededRandom(21);
    // Rounded stones, drawn 9 times shifted so the tile wraps seamlessly.
    const stones: [number, number, number, number, string][] = [];
    for (let i = 0; i < 26; i += 1) {
      const shade = ['#24595a', '#1a4243', '#2a6363', '#205051'][Math.floor(r() * 4)];
      stones.push([r() * 256, r() * 256, 14 + r() * 22, 10 + r() * 14, shade]);
    }
    for (const [x, y, rx, ry, c] of stones) {
      for (const ox of [-256, 0, 256])
        for (const oy of [-256, 0, 256]) {
          g.beginPath();
          g.ellipse(x + ox, y + oy, rx, ry, 0, 0, Math.PI * 2);
          g.fillStyle = c;
          g.fill();
          g.lineWidth = 3;
          g.strokeStyle = '#143536';
          g.stroke();
          g.beginPath();
          g.ellipse(x + ox - rx * 0.25, y + oy - ry * 0.35, rx * 0.45, ry * 0.25, 0, 0, Math.PI * 2);
          g.fillStyle = 'rgba(255,255,255,0.07)';
          g.fill();
        }
    }
    // Tiny specks
    for (let i = 0; i < 140; i += 1) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.06)';
      g.fillRect(r() * 256, r() * 256, 3, 3);
    }
  }, true);
}

/** Grass cap strip: 2 units wide × 1.25 units tall (blades on top, glossy drips below). */
const CAP_H = 1.25;
const CAP_TOP_PX = 38; // where the walkable surface sits in the 160px-tall texture
function makeGrassTexture(): THREE.CanvasTexture {
  return canvasTex(256, 160, (g) => {
    const W = 256;
    const band0 = CAP_TOP_PX;
    const band1 = 84;
    const r = createSeededRandom(8);
    const drips: [number, number, number][] = [];
    for (let i = 0; i < 6; i += 1) {
      const w = 13 + r() * 8;
      drips.push([(i + 0.5) * (W / 6) + (r() - 0.5) * 10, w, band1 + 10 + r() * 40]);
    }
    const blades: [number, number, number][] = [];
    for (let i = 0; i < 12; i += 1) blades.push([((i + 0.5) / 12) * W + (r() - 0.5) * 8, 9 + r() * 6, band0 - 12 - r() * 16]);
    const shape = () => {
      g.beginPath();
      g.moveTo(-12, band0 + 2);
      for (const [x, w, tip] of blades) {
        g.lineTo(x - w, band0 + 1);
        g.bezierCurveTo(x - w * 0.4, band0 - 6, x - w * 0.1, tip + 6, x + w * 0.25, tip);
        g.bezierCurveTo(x + w * 0.35, tip + 8, x + w * 0.5, band0 - 4, x + w, band0 + 1);
      }
      g.lineTo(W + 12, band0 + 2);
      g.lineTo(W + 12, band1);
      for (let i = drips.length - 1; i >= 0; i -= 1) {
        const [x, rr, bottom] = drips[i];
        g.quadraticCurveTo(x + rr * 1.6, band1, x + rr, band1 + rr * 0.8);
        g.lineTo(x + rr, bottom - rr);
        g.arc(x, bottom - rr, rr, 0, Math.PI);
        g.lineTo(x - rr, band1 + rr * 0.8);
        g.quadraticCurveTo(x - rr * 1.6, band1, x - rr * 2.4, band1);
      }
      g.lineTo(-12, band1);
      g.closePath();
    };
    g.lineJoin = 'round';
    for (const ox of [-W, 0, W]) {
      g.save();
      g.translate(ox, 0);
      shape();
      g.lineWidth = 9;
      g.strokeStyle = OL;
      g.stroke();
      g.restore();
    }
    const grd = g.createLinearGradient(0, 0, 0, 160);
    grd.addColorStop(0, '#a8f57a');
    grd.addColorStop(0.28, '#62d941');
    grd.addColorStop(0.55, '#3ab531');
    grd.addColorStop(1, '#23862a');
    for (const ox of [-W, 0, W]) {
      g.save();
      g.translate(ox, 0);
      shape();
      g.fillStyle = grd;
      g.fill();
      // Darker lower lip for depth
      g.save();
      shape();
      g.clip();
      g.fillStyle = 'rgba(10,70,25,0.25)';
      g.fillRect(-20, band1 - 10, W + 40, 120);
      g.restore();
      g.restore();
    }
    // Glossy highlights
    g.fillStyle = 'rgba(255,255,255,0.32)';
    g.beginPath();
    g.roundRect(0, band0 + 7, W, 7, 4);
    g.fill();
    for (const [x, rr, bottom] of drips) {
      for (const ox of [-W, 0, W]) {
        g.beginPath();
        g.ellipse(x + ox - rr * 0.38, bottom - rr * 1.25, rr * 0.22, rr * 0.42, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

function makeShadowTexture(): THREE.CanvasTexture {
  return canvasTex(8, 64, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, 64);
    grd.addColorStop(0, 'rgba(0,0,0,0.55)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 8, 64);
  });
}

type Deco = 'flower' | 'flower2' | 'mushroom' | 'tuft';
function makeDecoTexture(kind: Deco): THREE.CanvasTexture {
  const t = canvasTex(64, 64, (g) => {
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.strokeStyle = OL;
    if (kind === 'tuft') {
      g.beginPath();
      g.moveTo(10, 62);
      g.quadraticCurveTo(14, 30, 8, 18);
      g.quadraticCurveTo(24, 36, 30, 62);
      g.quadraticCurveTo(32, 20, 36, 8);
      g.quadraticCurveTo(42, 36, 42, 62);
      g.quadraticCurveTo(50, 34, 58, 22);
      g.quadraticCurveTo(56, 44, 54, 62);
      g.closePath();
      g.lineWidth = 5;
      g.stroke();
      g.fillStyle = '#4cc83a';
      g.fill();
      return;
    }
    if (kind === 'mushroom') {
      g.beginPath();
      g.roundRect(26, 34, 12, 28, 5);
      g.fillStyle = '#fff4e0';
      g.fill();
      g.lineWidth = 4;
      g.stroke();
      g.beginPath();
      g.ellipse(32, 34, 24, 16, 0, Math.PI, 0);
      g.closePath();
      g.fillStyle = '#ff4b3a';
      g.fill();
      g.stroke();
      g.fillStyle = '#ffffff';
      for (const [x, y, r] of [
        [22, 28, 4],
        [36, 24, 5],
        [46, 30, 3],
      ]) {
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
      return;
    }
    // flower
    g.beginPath();
    g.moveTo(32, 62);
    g.lineTo(32, 30);
    g.lineWidth = 6;
    g.stroke();
    g.strokeStyle = '#3fae2f';
    g.lineWidth = 3;
    g.stroke();
    g.strokeStyle = OL;
    const petal = kind === 'flower' ? '#ff7ab8' : '#ffffff';
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      g.beginPath();
      g.arc(32 + Math.cos(a) * 10, 24 + Math.sin(a) * 10, 8, 0, Math.PI * 2);
      g.fillStyle = petal;
      g.fill();
      g.lineWidth = 3;
      g.stroke();
    }
    g.beginPath();
    g.arc(32, 24, 7, 0, Math.PI * 2);
    g.fillStyle = '#ffd23a';
    g.fill();
    g.stroke();
  });
  t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}

export interface EggView {
  pos: Point;
  mesh: THREE.Object3D;
  taken: boolean;
  piece: number;
}

export interface CheckpointView {
  pos: Point;
  flag: THREE.Mesh;
  reached: boolean;
}

interface Piece {
  group: THREE.Group;
  live: LiveSolid[];
  moving: { live: LiveSolid; obj: THREE.Object3D }[];
  spikes: Spike[];
  balls: THREE.Object3D[];
  eggs: EggView[];
  geometries: THREE.BufferGeometry[];
}

/** Builds and owns all level meshes. Supports streaming pieces for endless mode. */
export class WorldView {
  readonly root = new THREE.Group();
  private readonly pieces = new Map<number, Piece>();
  private readonly checkerTex = makeCheckerTexture();
  private readonly grassTex = makeGrassTexture();
  private readonly rockTex = makeRockTexture();
  private readonly decoMats = (['flower', 'flower2', 'mushroom', 'tuft'] as Deco[]).map(
    (k) => new THREE.MeshBasicMaterial({ map: makeDecoTexture(k), transparent: true, depthWrite: false }),
  );
  private readonly mats = {
    rock: new THREE.MeshBasicMaterial({ map: this.rockTex }),
    cap: new THREE.MeshBasicMaterial({ map: this.grassTex, transparent: true, depthWrite: false }),
    shadow: new THREE.MeshBasicMaterial({ map: makeShadowTexture(), transparent: true, depthWrite: false }),
    grass: flat('#4cc83a'),
    grassLight: flat('#5fe36a'),
    pillar: flat('#163b3d'),
    pillarEdge: flat('#10221f'),
    float: flat('#163b3d'),
    ball: flat('#141414'),
    ballShine: flat('#5a5a5a'),
    egg: flat('#ffcf2e'),
    eggShine: flat('#fff3b0'),
    outline: flat('#141414'),
    pole: flat('#f2f2f2'),
    flagOff: flat('#ff5a4a', { side: THREE.DoubleSide }),
    flagOn: flat('#45d86a', { side: THREE.DoubleSide }),
  };
  private readonly shared = {
    circle: new THREE.CircleGeometry(1, 20),
    ball: new THREE.ShapeGeometry(spikyShape()),
    ballOutline: new THREE.ShapeGeometry(spikyShape(14, 0.52, 0.38)),
    pole: new THREE.PlaneGeometry(0.12, 1),
    deco: new THREE.PlaneGeometry(1, 1),
  };
  checkpoints: CheckpointView[] = [];
  finishFlag: THREE.Mesh | null = null;
  private finishGeo: THREE.PlaneGeometry | null = null;
  private finishBase: Float32Array | null = null;

  get liveSolids(): LiveSolid[] {
    const out: LiveSolid[] = [];
    for (const p of this.pieces.values()) out.push(...p.live);
    return out;
  }

  get spikes(): Spike[] {
    const out: Spike[] = [];
    for (const p of this.pieces.values()) out.push(...p.spikes);
    return out;
  }

  get eggs(): EggView[] {
    const out: EggView[] = [];
    for (const p of this.pieces.values()) out.push(...p.eggs);
    return out;
  }

  clear(): void {
    for (const id of [...this.pieces.keys()]) this.removePiece(id);
    this.root.clear();
    this.checkpoints = [];
    this.finishFlag = null;
    this.finishGeo?.dispose();
    this.finishGeo = null;
  }

  addPiece(id: number, solids: Solid[], spikes: Spike[], eggs: Point[], decoSeed = id + 1): void {
    const group = new THREE.Group();
    const piece: Piece = { group, live: [], moving: [], spikes: [...spikes], balls: [], eggs: [], geometries: [] };
    const rng = createSeededRandom(decoSeed * 977);

    for (const s of solids) {
      const live = new LiveSolid(s);
      piece.live.push(live);
      const obj = this.buildSolid(s, piece, rng);
      group.add(obj);
      if (s.move) piece.moving.push({ live, obj });
    }
    for (const sp of spikes) {
      const balls = this.buildBalls(sp);
      piece.balls.push(...balls.children);
      group.add(balls);
    }
    for (const e of eggs) {
      const egg = new THREE.Group();
      const o = new THREE.Mesh(this.shared.circle, this.mats.outline);
      o.scale.set(0.3, 0.38, 1);
      const m = new THREE.Mesh(this.shared.circle, this.mats.egg);
      m.scale.set(0.25, 0.32, 1);
      m.position.z = 0.01;
      const sh = new THREE.Mesh(this.shared.circle, this.mats.eggShine);
      sh.scale.set(0.06, 0.1, 1);
      sh.position.set(-0.09, 0.1, 0.02);
      egg.add(o, m, sh);
      egg.position.set(e.x, e.y, 0.2);
      group.add(egg);
      piece.eggs.push({ pos: e, mesh: egg, taken: false, piece: id });
    }

    this.pieces.set(id, piece);
    this.root.add(group);
  }

  removePiece(id: number): void {
    const p = this.pieces.get(id);
    if (!p) return;
    this.root.remove(p.group);
    for (const g of p.geometries) g.dispose();
    this.pieces.delete(id);
  }

  addCheckpoints(points: Point[]): void {
    for (const p of points) {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(this.shared.pole, this.mats.pole);
      pole.scale.y = 1.6;
      pole.position.y = 0.8;
      const flagGeo = new THREE.BufferGeometry();
      flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.7, -0.25, 0, 0, -0.5, 0], 3));
      const flag = new THREE.Mesh(flagGeo, this.mats.flagOff);
      flag.position.set(0.05, 1.6, 0.01);
      g.add(pole, flag);
      g.position.set(p.x, p.y, -0.3);
      this.root.add(g);
      this.checkpoints.push({ pos: p, flag, reached: false });
    }
  }

  markCheckpoint(cp: CheckpointView): void {
    cp.reached = true;
    cp.flag.material = this.mats.flagOn;
  }

  addFinish(p: Point): void {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(this.shared.pole, this.mats.pole);
    pole.scale.set(1.2, 4, 1);
    pole.position.y = 2;
    const ball = new THREE.Mesh(this.shared.circle, this.mats.egg);
    ball.scale.setScalar(0.16);
    ball.position.set(0, 4.05, 0.01);
    this.finishGeo = new THREE.PlaneGeometry(2, 1.4, 12, 6);
    this.finishGeo.translate(1, 0, 0);
    this.finishBase = Float32Array.from(this.finishGeo.attributes.position.array as Float32Array);
    const flag = new THREE.Mesh(this.finishGeo, new THREE.MeshBasicMaterial({ map: this.checkerTex, side: THREE.DoubleSide }));
    flag.position.set(0.06, 3.2, 0);
    g.add(pole, ball, flag);
    g.position.set(p.x, p.y, -0.3);
    this.root.add(g);
    this.finishFlag = flag;
  }

  update(time: number, dt: number): void {
    for (const p of this.pieces.values()) {
      for (const l of p.live) l.update(time);
      for (const m of p.moving) m.obj.position.set(m.live.x - m.live.def.x, m.live.y - m.live.def.y, 0);
      for (const b of p.balls) b.rotation.z = -time * 1.5;
      for (const e of p.eggs) {
        if (e.taken) {
          if (e.mesh.visible) {
            e.mesh.scale.multiplyScalar(1 + dt * 6);
            e.mesh.position.y += dt * 4;
            if (e.mesh.scale.x > 2) e.mesh.visible = false;
          }
          continue;
        }
        e.mesh.rotation.z = Math.sin(time * 3 + e.pos.x) * 0.2;
        e.mesh.position.y = e.pos.y + Math.sin(time * 3 + e.pos.x) * 0.12;
      }
    }
    if (this.finishGeo && this.finishBase) {
      const pos = this.finishGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i += 1) {
        const x = this.finishBase[i * 3];
        pos.setY(i, this.finishBase[i * 3 + 1] + Math.sin(x * 2.4 - time * 6) * 0.08 * x);
      }
      pos.needsUpdate = true;
    }
  }

  private buildSolid(s: Solid, piece: Piece, rng: () => number): THREE.Object3D {
    const g = new THREE.Group();
    const isFloat = s.kind === 'float';
    const top = s.y;
    const bottom = isFloat ? s.y - 0.6 : PILLAR_BOTTOM;
    const h = top - bottom;

    // Stone body with world-space UVs (texture tile = 2 units) and dark side rims.
    const bodyGeo = new THREE.PlaneGeometry(s.w, h);
    const uv = bodyGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, (s.x + uv.getX(i) * s.w) / 2, (bottom + uv.getY(i) * h) / 2);
    piece.geometries.push(bodyGeo);
    const body = new THREE.Mesh(bodyGeo, this.mats.rock);
    body.position.set(s.x + s.w / 2, bottom + h / 2, 0);
    g.add(body);
    const rimGeo = new THREE.PlaneGeometry(0.08, h);
    piece.geometries.push(rimGeo);
    for (const ex of [s.x + 0.04, s.x + s.w - 0.04]) {
      const rim = new THREE.Mesh(rimGeo, this.mats.pillarEdge);
      rim.position.set(ex, bottom + h / 2, 0.004);
      g.add(rim);
    }
    if (isFloat) {
      const under = new THREE.Mesh(rimGeo, this.mats.pillarEdge);
      under.scale.set((s.w / 0.08), 0.08 / h, 1);
      under.position.set(s.x + s.w / 2, bottom + 0.04, 0.004);
      g.add(under);
    }
    // Soft shadow under the grass.
    const shGeo = new THREE.PlaneGeometry(s.w, 0.55);
    piece.geometries.push(shGeo);
    const sh = new THREE.Mesh(shGeo, this.mats.shadow);
    sh.position.set(s.x + s.w / 2, top - 0.75, 0.006);
    g.add(sh);

    // Painted grass cap: blades above the surface, glossy drips below. 1 unit tall strip.
    const capW = s.w + 0.28;
    const capGeo = new THREE.PlaneGeometry(capW, CAP_H);
    const cuv = capGeo.attributes.uv as THREE.BufferAttribute;
    const phase = rng();
    for (let i = 0; i < cuv.count; i += 1) cuv.setX(i, phase + (cuv.getX(i) * capW) / 2);
    piece.geometries.push(capGeo);
    const cap = new THREE.Mesh(capGeo, this.mats.cap);
    // Texture: band0 at 30/128 from top. Surface (top) aligns with band top + a bit.
    cap.position.set(s.x + s.w / 2, top + (CAP_TOP_PX / 160) * CAP_H - CAP_H / 2, 0.02);
    g.add(cap);
    // Rounded cap ends
    for (const ex of [s.x - 0.14, s.x + s.w + 0.14]) {
      const o = new THREE.Mesh(this.shared.circle, this.mats.pillarEdge);
      o.scale.set(0.23, 0.23, 1);
      o.position.set(ex, top - 0.2, 0.015);
      const e = new THREE.Mesh(this.shared.circle, this.mats.grass);
      e.scale.set(0.19, 0.19, 1);
      e.position.set(ex, top - 0.2, 0.016);
      g.add(o, e);
    }

    // Decorations along wide ground.
    if (!isFloat && s.w > 2.2) {
      const n = Math.floor(s.w / 1.6);
      for (let i = 0; i < n; i += 1) {
        if (rng() < 0.45) continue;
        const k = Math.floor(rng() * this.decoMats.length);
        const d = new THREE.Mesh(this.shared.deco, this.decoMats[k]);
        const sc = k === 3 ? 0.45 : 0.38 + rng() * 0.12;
        d.scale.set(sc, sc, 1);
        d.position.set(s.x + 0.4 + rng() * (s.w - 0.8), top + sc / 2 - 0.04, -0.2);
        g.add(d);
      }
    }
    return g;
  }

  private buildBalls(sp: Spike): THREE.Group {
    const g = new THREE.Group();
    const n = Math.max(1, Math.round(sp.w / 0.95));
    for (let i = 0; i < n; i += 1) {
      const b = new THREE.Group();
      const o = new THREE.Mesh(this.shared.ballOutline, this.mats.outline);
      const m = new THREE.Mesh(this.shared.ball, this.mats.ball);
      m.position.z = 0.01;
      const shine = new THREE.Mesh(this.shared.circle, this.mats.ballShine);
      shine.scale.setScalar(0.08);
      shine.position.set(-0.12, 0.12, 0.02);
      b.add(o, m, shine);
      b.position.set(sp.x + ((i + 0.5) / n) * sp.w, sp.y + 0.42, 0.1);
      g.add(b);
    }
    return g;
  }
}

/* ------------------------------------------------------------------ */
/* Water (always) and a flat dusk backdrop (only without camera).      */
/* ------------------------------------------------------------------ */

export class Water {
  readonly root = new THREE.Group();
  private readonly geo = new THREE.PlaneGeometry(1, 1, 80, 1);
  private readonly base: Float32Array;
  private readonly front: THREE.Mesh;
  private readonly back: THREE.Mesh;
  private readonly foam: THREE.Mesh;

  constructor() {
    this.geo.translate(0, -0.5, 0);
    this.base = Float32Array.from(this.geo.attributes.position.array as Float32Array);
    this.back = new THREE.Mesh(this.geo.clone(), flat('#4aa9e8', { transparent: true, opacity: 0.85 }));
    this.foam = new THREE.Mesh(this.geo, flat('#ffffff'));
    this.front = new THREE.Mesh(this.geo.clone(), flat('#2f7fd0'));
    this.back.position.z = -0.5;
    this.foam.position.z = 0.6;
    this.front.position.z = 0.62;
    this.root.add(this.back, this.foam, this.front);
  }

  update(time: number, centerX: number, width: number): void {
    const w = width + 6;
    for (const [mesh, yOff, amp, speed, freq] of [
      [this.back, 0.15, 0.12, 1.4, 1.6],
      [this.foam, 0, 0.14, 2.2, 2.2],
      [this.front, -0.16, 0.12, 2.2, 2.2],
    ] as const) {
      const pos = (mesh.geometry as THREE.PlaneGeometry).attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i += 1) {
        const bx = this.base[i * 3];
        const by = this.base[i * 3 + 1];
        const wx = centerX + bx * w;
        pos.setX(i, wx);
        pos.setY(i, by > -0.01 ? WATER_Y + yOff + Math.sin(wx * freq - time * speed) * amp : WATER_Y - 6);
      }
      pos.needsUpdate = true;
    }
  }
}

export class Backdrop {
  readonly root = new THREE.Group();
  private readonly sky: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly far = new THREE.Group();

  constructor(camera: THREE.Camera) {
    this.sky = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        depthWrite: false,
        uniforms: { top: { value: new THREE.Color('#2d2a6e') }, bottom: { value: new THREE.Color('#ff9a6b') } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.999, 1.0); }',
        fragmentShader:
          'uniform vec3 top; uniform vec3 bottom; varying vec2 vUv; void main(){ gl_FragColor = vec4(mix(bottom, top, smoothstep(0.1, 1.0, vUv.y)), 1.0); }',
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    camera.add(this.sky);
    this.root.add(this.far);
    // Flat mountain silhouettes and a sun.
    const r = createSeededRandom(5);
    const mats = [flat('#3d3a86'), flat('#4f4aa0'), flat('#6158b5')];
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    for (let layer = 0; layer < 3; layer += 1) {
      for (let x = -40; x < 1200; x += 6 + r() * 8) {
        const m = new THREE.Mesh(tri, mats[layer]);
        const s = 4 + r() * 5 - layer;
        m.scale.set(s * 0.9, s * (1.1 + r() * 0.6), 1);
        m.position.set(x, WATER_Y - 0.5, -8 + layer * 1.5);
        m.userData.parallax = 0.75 - layer * 0.25;
        m.userData.baseX = x;
        this.far.add(m);
      }
    }
    const sun = new THREE.Mesh(new THREE.CircleGeometry(1, 32), flat('#ffe9a8'));
    sun.position.set(0, 4.6, -9);
    sun.userData.parallax = 1;
    sun.userData.baseX = 5;
    this.far.add(sun);
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
    this.sky.visible = v;
  }

  update(cameraX: number): void {
    // Parallax: far layers follow the camera partially.
    for (const m of this.far.children) {
      const span = 1240;
      const rel = ((((m.userData.baseX - cameraX * (1 - m.userData.parallax) + span / 2) % span) + span) % span) - span / 2;
      m.position.x = cameraX + rel;
    }
  }
}
