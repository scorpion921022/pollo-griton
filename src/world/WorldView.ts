import * as THREE from 'three';
import { toon } from '../entities/Chicken';
import { createSeededRandom } from '../utils/random';
import type { Point, Solid, Spike } from './levels';
import { LiveSolid } from './physics';

const DEPTH = 2.6;

function makeDirtTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#a9673a';
  g.fillRect(0, 0, 128, 128);
  const r = createSeededRandom(7);
  for (let i = 0; i < 26; i += 1) {
    g.fillStyle = r() < 0.5 ? '#8f5530' : '#bb7a48';
    g.beginPath();
    g.ellipse(r() * 128, r() * 128, 4 + r() * 8, 3 + r() * 5, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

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
  eggs: EggView[];
  geometries: THREE.BufferGeometry[];
}

/** Builds and owns all level meshes. Supports streaming pieces for endless mode. */
export class WorldView {
  readonly root = new THREE.Group();
  private readonly pieces = new Map<number, Piece>();
  private readonly dirtTex = makeDirtTexture();
  private readonly checkerTex = makeCheckerTexture();
  private readonly mats = {
    grass: toon('#5ccf3a'),
    grassDark: toon('#3fa82a'),
    dirt: new THREE.MeshToonMaterial({ color: '#ffffff', map: this.dirtTex }),
    float: toon('#c98a4b'),
    spike: toon('#e8edf2'),
    spikeBase: toon('#e0342b'),
    egg: new THREE.MeshToonMaterial({ color: '#ffd23a', emissive: '#8a5a00', emissiveIntensity: 0.35 }),
    pole: toon('#f2f2f2'),
    flagOff: toon('#ff5a4a'),
    flagOn: toon('#45d86a'),
    flower: toon('#ff7ab8'),
    flowerY: toon('#ffe14d'),
    outline: new THREE.MeshBasicMaterial({ color: '#2b1d14', side: THREE.BackSide }),
  };
  private readonly shared = {
    bump: new THREE.SphereGeometry(1, 12, 8),
    cone: new THREE.ConeGeometry(0.16, 0.5, 8),
    egg: new THREE.SphereGeometry(0.28, 16, 12),
    pole: new THREE.CylinderGeometry(0.06, 0.06, 1, 8),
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
    const piece: Piece = { group, live: [], moving: [], spikes: [...spikes], eggs: [], geometries: [] };
    const rng = createSeededRandom(decoSeed * 977);

    for (const s of solids) {
      const live = new LiveSolid(s);
      piece.live.push(live);
      const obj = this.buildSolid(s, piece, rng);
      group.add(obj);
      if (s.move) piece.moving.push({ live, obj });
    }
    for (const sp of spikes) group.add(this.buildSpikes(sp));
    for (const e of eggs) {
      const egg = new THREE.Group();
      const m = new THREE.Mesh(this.shared.egg, this.mats.egg);
      m.scale.set(1, 1.28, 1);
      const o = new THREE.Mesh(this.shared.egg, this.mats.outline);
      o.scale.set(1.12, 1.4, 1.12);
      egg.add(o, m);
      egg.position.set(e.x, e.y, 0);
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

  pieceIds(): number[] {
    return [...this.pieces.keys()];
  }

  addCheckpoints(points: Point[]): void {
    for (const p of points) {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(this.shared.pole, this.mats.pole);
      pole.scale.y = 1.6;
      pole.position.y = 0.8;
      const flagGeo = new THREE.BufferGeometry();
      flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.7, -0.25, 0, 0, -0.5, 0], 3));
      flagGeo.computeVertexNormals();
      const flag = new THREE.Mesh(flagGeo, this.mats.flagOff);
      (flag.material as THREE.Material).side = THREE.DoubleSide;
      flag.position.set(0.05, 1.6, 0);
      g.add(pole, flag);
      g.position.set(p.x, p.y, -0.6);
      this.root.add(g);
      this.checkpoints.push({ pos: p, flag, reached: false });
    }
  }

  markCheckpoint(cp: CheckpointView): void {
    cp.reached = true;
    cp.flag.material = this.mats.flagOn;
  }

  resetCheckpoints(): void {
    for (const cp of this.checkpoints) {
      cp.reached = false;
      cp.flag.material = this.mats.flagOff;
    }
  }

  addFinish(p: Point): void {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(this.shared.pole, this.mats.pole);
    pole.scale.set(1.4, 4, 1.4);
    pole.position.y = 2;
    const ball = new THREE.Mesh(this.shared.bump, this.mats.egg);
    ball.scale.setScalar(0.16);
    ball.position.y = 4.05;
    this.finishGeo = new THREE.PlaneGeometry(2, 1.4, 12, 6);
    this.finishGeo.translate(1, 0, 0);
    this.finishBase = Float32Array.from(this.finishGeo.attributes.position.array as Float32Array);
    const flag = new THREE.Mesh(
      this.finishGeo,
      new THREE.MeshToonMaterial({ map: this.checkerTex, side: THREE.DoubleSide, color: '#ffffff' }),
    );
    flag.position.set(0.08, 3.2, 0);
    flag.castShadow = true;
    g.add(pole, ball, flag);
    g.position.set(p.x, p.y, -0.3);
    this.root.add(g);
    this.finishFlag = flag;
  }

  update(time: number, dt: number): void {
    for (const p of this.pieces.values()) {
      for (const l of p.live) l.update(time);
      for (const m of p.moving) m.obj.position.set(m.live.x - m.live.def.x, m.live.y - m.live.def.y, 0);
      for (const e of p.eggs) {
        if (e.taken) {
          if (e.mesh.visible) {
            e.mesh.scale.multiplyScalar(1 + dt * 6);
            e.mesh.position.y += dt * 4;
            if (e.mesh.scale.x > 2) e.mesh.visible = false;
          }
          continue;
        }
        e.mesh.rotation.y = time * 2;
        e.mesh.position.y = e.pos.y + Math.sin(time * 3 + e.pos.x) * 0.12;
      }
    }
    if (this.finishGeo && this.finishBase) {
      const pos = this.finishGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i += 1) {
        const x = this.finishBase[i * 3];
        pos.setZ(i, Math.sin(x * 2.4 - time * 6) * 0.14 * x);
      }
      pos.needsUpdate = true;
    }
  }

  private buildSolid(s: Solid, piece: Piece, rng: () => number): THREE.Object3D {
    const g = new THREE.Group();
    const isFloat = s.kind === 'float';
    const depth = isFloat ? DEPTH * 0.8 : DEPTH;
    const bodyH = isFloat ? 0.45 : Math.min(s.h, 12);

    const dirtGeo = new THREE.BoxGeometry(s.w, bodyH, depth);
    const uv = dirtGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * (s.w / 2), uv.getY(i) * (bodyH / 2));
    piece.geometries.push(dirtGeo);
    const dirt = new THREE.Mesh(dirtGeo, isFloat ? this.mats.float : this.mats.dirt);
    dirt.position.set(s.x + s.w / 2, s.y - bodyH / 2 - 0.1, 0);
    dirt.receiveShadow = true;
    g.add(dirt);

    const grassGeo = new THREE.BoxGeometry(s.w + 0.12, 0.32, depth + 0.12);
    piece.geometries.push(grassGeo);
    const grass = new THREE.Mesh(grassGeo, this.mats.grass);
    grass.position.set(s.x + s.w / 2, s.y - 0.12, 0);
    grass.receiveShadow = true;
    g.add(grass);

    // Rounded drip bumps on the front edge (cartoon grass lip).
    const bumps = Math.max(2, Math.round(s.w / 0.55));
    for (let i = 0; i < bumps; i += 1) {
      const b = new THREE.Mesh(this.shared.bump, i % 2 ? this.mats.grass : this.mats.grassDark);
      const r = 0.2 + rng() * 0.08;
      b.scale.set(r * 1.3, r, r * 0.6);
      b.position.set(s.x + ((i + 0.5) / bumps) * s.w, s.y - 0.28, depth / 2 + 0.02);
      g.add(b);
    }

    // Flowers on wide ground.
    if (!isFloat && s.w > 3) {
      const n = Math.floor(s.w / 3);
      for (let i = 0; i < n; i += 1) {
        if (rng() < 0.4) continue;
        const f = new THREE.Mesh(this.shared.bump, rng() < 0.5 ? this.mats.flower : this.mats.flowerY);
        f.scale.setScalar(0.09);
        f.position.set(s.x + 0.5 + rng() * (s.w - 1), s.y + 0.1, -0.6 - rng() * 0.6);
        g.add(f);
      }
    }
    return g;
  }

  private buildSpikes(sp: Spike): THREE.Object3D {
    const g = new THREE.Group();
    const n = Math.max(2, Math.round(sp.w / 0.3));
    for (let i = 0; i < n; i += 1) {
      for (const z of [-0.5, 0.4]) {
        const c = new THREE.Mesh(this.shared.cone, this.mats.spike);
        c.position.set(sp.x + ((i + 0.5) / n) * sp.w, sp.y + 0.25, z);
        c.castShadow = true;
        g.add(c);
      }
    }
    const base = new THREE.Mesh(new THREE.BoxGeometry(sp.w, 0.08, 1.4), this.mats.spikeBase);
    base.position.set(sp.x + sp.w / 2, sp.y + 0.04, 0);
    g.add(base);
    return g;
  }
}

/* ------------------------------------------------------------------ */

const SKY_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const SKY_FRAG = /* glsl */ `
uniform vec3 top; uniform vec3 bottom; uniform float time; uniform float rays;
varying vec2 vUv;
void main() {
  vec3 col = mix(bottom, top, smoothstep(0.0, 1.0, vUv.y));
  vec2 p = vUv - vec2(0.22, 0.62);
  p.x *= 1.8;
  float a = atan(p.y, p.x) + time * 0.06;
  float r = length(p);
  float beam = step(0.5, fract(a * 2.5465)); // 16 rays
  col += vec3(1.0, 0.95, 0.75) * beam * rays * 0.16 * smoothstep(1.4, 0.0, r);
  col += vec3(1.0, 0.97, 0.8) * smoothstep(0.22, 0.0, r) * 0.55;
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Scenery {
  readonly root = new THREE.Group();
  private readonly sky: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly clouds: THREE.Group[] = [];
  private readonly hills = new THREE.Group();
  private readonly hillGeo = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  private readonly cloudGeo = new THREE.SphereGeometry(1, 16, 10);
  private readonly hillMats = [toon('#8fdc5e'), toon('#6fc44a'), toon('#a6e57a')];
  private readonly cloudMat = toon('#ffffff');

  constructor(camera: THREE.Camera) {
    this.sky = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        depthWrite: false,
        uniforms: {
          top: { value: new THREE.Color('#ffe9a3') },
          bottom: { value: new THREE.Color('#ffc94d') },
          time: { value: 0 },
          rays: { value: 1 },
        },
      }),
    );
    this.sky.position.z = -90;
    this.sky.scale.set(160, 90, 1);
    this.sky.renderOrder = -10;
    camera.add(this.sky);
    this.root.add(this.hills);
  }

  setSky(colors: [string, string], night = false): void {
    this.sky.material.uniforms.top.value.set(colors[0]);
    this.sky.material.uniforms.bottom.value.set(colors[1]);
    this.sky.material.uniforms.rays.value = night ? 0.25 : 1;
  }

  /** Lay hills and clouds across [x0, x1]. */
  populate(x0: number, x1: number, seed: number): void {
    const r = createSeededRandom(seed);
    for (let x = x0; x < x1; x += 7 + r() * 8) {
      const h = new THREE.Mesh(this.hillGeo, this.hillMats[Math.floor(r() * 3)]);
      const s = 6 + r() * 9;
      h.scale.set(s * 1.4, s * (0.5 + r() * 0.4), s);
      h.position.set(x, -3.5, -22 - r() * 14);
      this.hills.add(h);
    }
    for (let x = x0; x < x1; x += 14 + r() * 14) {
      const c = new THREE.Group();
      const puffs = 3 + Math.floor(r() * 3);
      for (let i = 0; i < puffs; i += 1) {
        const p = new THREE.Mesh(this.cloudGeo, this.cloudMat);
        const s = 1 + r() * 1.1;
        p.scale.set(s * 1.3, s, s);
        p.position.set(i * 1.5 - puffs * 0.7, r() * 0.7, 0);
        c.add(p);
      }
      c.position.set(x, 8 + r() * 6, -30 - r() * 10);
      this.clouds.push(c);
      this.root.add(c);
    }
  }

  clear(): void {
    this.hills.clear();
    for (const c of this.clouds) this.root.remove(c);
    this.clouds.length = 0;
  }

  update(time: number, dt: number): void {
    this.sky.material.uniforms.time.value = time;
    for (const c of this.clouds) c.position.x += dt * 0.3;
  }
}
