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
  private readonly mats = {
    grass: flat('#2fbf4a'),
    grassLight: flat('#5fe36a'),
    pillar: flat('#163b3d'),
    pillarEdge: flat('#0d2729'),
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
    const bottom = isFloat ? s.y - 0.55 : PILLAR_BOTTOM;
    const h = top - bottom;

    // Pillar body with a darker inner edge stripe.
    const bodyGeo = new THREE.PlaneGeometry(s.w, h);
    piece.geometries.push(bodyGeo);
    const body = new THREE.Mesh(bodyGeo, isFloat ? this.mats.float : this.mats.pillar);
    body.position.set(s.x + s.w / 2, bottom + h / 2, 0);
    g.add(body);
    if (!isFloat && s.w > 1.2) {
      const edgeGeo = new THREE.PlaneGeometry(0.18, h);
      piece.geometries.push(edgeGeo);
      for (const ex of [s.x + 0.09, s.x + s.w - 0.09]) {
        const edge = new THREE.Mesh(edgeGeo, this.mats.pillarEdge);
        edge.position.set(ex, bottom + h / 2, 0.005);
        g.add(edge);
      }
    }

    // Grass cap that overhangs the pillar, with rounded drips hanging down.
    const capW = s.w + 0.3;
    const capGeo = new THREE.PlaneGeometry(capW, 0.42);
    piece.geometries.push(capGeo);
    const cap = new THREE.Mesh(capGeo, this.mats.grass);
    cap.position.set(s.x + s.w / 2, top - 0.17, 0.02);
    g.add(cap);
    const hiGeo = new THREE.PlaneGeometry(capW, 0.1);
    piece.geometries.push(hiGeo);
    const hi = new THREE.Mesh(hiGeo, this.mats.grassLight);
    hi.position.set(s.x + s.w / 2, top - 0.03, 0.03);
    g.add(hi);
    const drips = Math.max(2, Math.round(capW / 0.42));
    for (let i = 0; i < drips; i += 1) {
      const d = new THREE.Mesh(this.shared.circle, this.mats.grass);
      const r = 0.15 + rng() * 0.09;
      d.scale.set(r, r * (1 + rng() * 0.8), 1);
      d.position.set(s.x - 0.15 + ((i + 0.5) / drips) * capW, top - 0.38, 0.025);
      g.add(d);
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
