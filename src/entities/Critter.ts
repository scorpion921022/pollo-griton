import * as THREE from 'three';
import { getCharacter, rasterize, type CharacterDef, type PartSpec } from './art';

export interface CritterPose {
  speed: number;
  vy: number;
  grounded: boolean;
  voice: number;
  dead: boolean;
}

interface TexSet {
  body: THREE.CanvasTexture;
  blink: THREE.CanvasTexture;
  leg: THREE.CanvasTexture;
  wing: THREE.CanvasTexture;
  mouth: THREE.CanvasTexture;
  tail?: THREE.CanvasTexture;
  jaw?: THREE.CanvasTexture;
  beak?: THREE.CanvasTexture;
}

const cache = new Map<string, TexSet>();
function tex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function textures(def: CharacterDef): TexSet {
  let t = cache.get(def.id);
  if (t) return t;
  t = {
    body: tex(rasterize(def.body)),
    blink: tex(rasterize(def.body, true)),
    leg: tex(rasterize(def.leg)),
    wing: tex(rasterize(def.wing)),
    mouth: tex(rasterize(def.mouth)),
    tail: def.tail ? tex(rasterize(def.tail)) : undefined,
    jaw: def.jaw ? tex(rasterize(def.jaw)) : undefined,
    beak: def.beak ? tex(rasterize(def.beak)) : undefined,
  };
  cache.set(def.id, t);
  return t;
}

/** A 2D cartoon animal built from rasterised vector parts on a simple bone rig. */
export class Critter {
  readonly group = new THREE.Group();
  readonly def: CharacterDef;
  private readonly squash = new THREE.Group();
  private readonly bodyMat: THREE.MeshBasicMaterial;
  private readonly legs: THREE.Group[] = [];
  private readonly wing: THREE.Group;
  private readonly mouth: THREE.Group;
  private readonly tail: THREE.Group | null = null;
  private readonly jaw: THREE.Group | null = null;
  private readonly tex: TexSet;
  private readonly owned: (THREE.Material | THREE.BufferGeometry | THREE.Texture)[] = [];
  private stride = 0;
  private landSquash = 0;
  private blinkT = 1.5;
  private label: THREE.Sprite | null = null;

  constructor(charId: string, opts: { name?: string; color?: string } = {}) {
    this.def = getCharacter(charId);
    this.tex = textures(this.def);
    this.group.add(this.squash);

    const add = (spec: PartSpec, map: THREE.Texture, dx = 0, zBias = 0): { pivot: THREE.Group; mat: THREE.MeshBasicMaterial } => {
      const [x0, y0, x1, y1] = spec.rect;
      const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
      const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
      this.owned.push(geo, mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set((x0 + x1) / 2 - spec.pivot[0], (y0 + y1) / 2 - spec.pivot[1], 0);
      const pivot = new THREE.Group();
      pivot.position.set(spec.pivot[0] + dx, spec.pivot[1], spec.z * 0.01 + zBias);
      pivot.add(mesh);
      this.squash.add(pivot);
      return { pivot, mat };
    };

    const d = this.def;
    this.legs.push(add(d.leg, this.tex.leg, d.legX[0], -0.002).pivot, add(d.leg, this.tex.leg, d.legX[1]).pivot);
    if (d.tail && this.tex.tail) this.tail = add(d.tail, this.tex.tail).pivot;
    const body = add(d.body, this.tex.body);
    this.bodyMat = body.mat;
    this.mouth = add(d.mouth, this.tex.mouth).pivot;
    if (d.jaw && this.tex.jaw) this.jaw = add(d.jaw, this.tex.jaw).pivot;
    if (d.beak && this.tex.beak) add(d.beak, this.tex.beak);
    this.wing = add(d.wing, this.tex.wing).pivot;

    if (opts.name) this.setLabel(opts.name, opts.color ?? d.color);
  }

  setLabel(name: string, color: string): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.font = 'bold 34px "Trebuchet MS", system-ui, sans-serif';
    const text = name.slice(0, 14);
    const w = Math.min(248, ctx.measureText(text).width + 40);
    ctx.fillStyle = 'rgba(20,20,20,0.75)';
    ctx.beginPath();
    ctx.roundRect((256 - w) / 2, 8, w, 48, 24);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc((256 - w) / 2 + 22, 32, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128 + 10, 33);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true });
    this.owned.push(t, mat);
    this.label = new THREE.Sprite(mat);
    this.label.scale.set(2, 0.5, 1);
    this.label.position.set(0, 1.75, 0.2);
    this.label.renderOrder = 10;
    this.group.add(this.label);
  }

  triggerLand(strength: number): void {
    this.landSquash = Math.min(1, strength);
  }

  update(dt: number, elapsed: number, pose: CritterPose): void {
    const speedT = Math.min(1, pose.speed / 6);
    const [legA, legB] = this.legs;
    if (pose.grounded && pose.speed > 0.2) {
      this.stride += dt * (9 + pose.speed * 2.4);
      const swing = Math.sin(this.stride) * 0.75 * speedT;
      legA.rotation.z = swing;
      legB.rotation.z = -swing;
    } else if (!pose.grounded) {
      legA.rotation.z = THREE.MathUtils.lerp(legA.rotation.z, 0.55, dt * 10);
      legB.rotation.z = THREE.MathUtils.lerp(legB.rotation.z, -0.35, dt * 10);
    } else {
      legA.rotation.z *= 1 - Math.min(1, dt * 10);
      legB.rotation.z *= 1 - Math.min(1, dt * 10);
    }

    const flapAmount = pose.grounded ? 0.15 + pose.voice * 0.8 : 1;
    const flapSpeed = pose.grounded ? 12 : this.def.bird ? 28 : 16;
    this.wing.rotation.z = Math.sin(elapsed * flapSpeed) * 0.6 * flapAmount + (pose.grounded ? 0 : 0.5);
    if (this.tail) this.tail.rotation.z = Math.sin(elapsed * (6 + speedT * 6)) * 0.14;

    // Voice opens the mouth (and the jaw for birds).
    const v = pose.voice;
    this.mouth.visible = v > 0.04;
    this.mouth.scale.set(0.75 + v * 0.45, 0.2 + v * 1.0, 1);
    if (this.jaw) this.jaw.rotation.z = -Math.min(0.85, v * 1.05);

    // Squash and stretch from the feet.
    this.landSquash = Math.max(0, this.landSquash - dt * 5);
    const stretch = pose.grounded ? 0 : THREE.MathUtils.clamp(pose.vy / 14, -0.4, 1) * 0.16;
    const bob = pose.grounded ? Math.abs(Math.sin(this.stride)) * 0.05 * speedT : 0;
    const scream = v * 0.07;
    this.squash.scale.set(1 - stretch * 0.5 + this.landSquash * 0.22 - scream * 0.4, 1 + stretch - this.landSquash * 0.26 + scream, 1);
    this.squash.position.y = bob;
    this.squash.rotation.z = pose.dead ? Math.PI * 0.85 : pose.grounded ? -speedT * 0.07 : THREE.MathUtils.clamp(pose.vy * 0.022, -0.3, 0.26);

    // Blink (also squint while screaming hard).
    this.blinkT -= dt;
    if (this.blinkT < -0.12) this.blinkT = 2 + ((elapsed * 7.3) % 2.5);
    const closed = this.blinkT < 0 || v > 0.9;
    const map = closed ? this.tex.blink : this.tex.body;
    if (this.bodyMat.map !== map) {
      this.bodyMat.map = map;
      this.bodyMat.needsUpdate = true;
    }
  }

  setVisible(v: boolean): void {
    this.group.visible = v;
  }

  dispose(): void {
    for (const o of this.owned) o.dispose();
  }
}
