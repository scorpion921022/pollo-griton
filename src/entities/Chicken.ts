import * as THREE from 'three';

let toonRamp: THREE.DataTexture | null = null;
export function getToonRamp(): THREE.DataTexture {
  if (toonRamp) return toonRamp;
  const data = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  toonRamp = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  toonRamp.minFilter = THREE.NearestFilter;
  toonRamp.magFilter = THREE.NearestFilter;
  toonRamp.needsUpdate = true;
  return toonRamp;
}

/** Flat unlit cartoon material (the outline hull does the shading work). */
export function toon(color: THREE.ColorRepresentation): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color });
}

const OUTLINE = new THREE.MeshBasicMaterial({ color: '#141414', side: THREE.BackSide });

function withOutline(mesh: THREE.Mesh, thickness = 1.07): THREE.Group {
  const g = new THREE.Group();
  const outline = new THREE.Mesh(mesh.geometry, OUTLINE);
  outline.scale.copy(mesh.scale).multiplyScalar(thickness);
  outline.rotation.copy(mesh.rotation);
  outline.position.copy(mesh.position);
  mesh.castShadow = true;
  g.add(outline, mesh);
  return g;
}

export interface ChickenPose {
  speed: number; // horizontal speed
  vy: number;
  grounded: boolean;
  voice: number; // 0..1
  dead: boolean;
}

export class Chicken {
  readonly group = new THREE.Group();
  private readonly squash = new THREE.Group();
  private readonly headPivot = new THREE.Group();
  private readonly beakLower = new THREE.Group();
  private readonly wingL = new THREE.Group();
  private readonly wingR = new THREE.Group();
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly eyeL: THREE.Mesh;
  private readonly eyeR: THREE.Mesh;
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private stride = 0;
  private landSquash = 0;
  private blink = 0;
  private label: THREE.Sprite | null = null;

  constructor(accent: string = '#2f8cff', opts: { name?: string; ghost?: boolean } = {}) {
    const white = toon('#ffffff');
    const red = toon('#ff3b30');
    const beakMat = toon('#ffb21e');
    const legMat = toon('#ff8a1e');
    const dark = new THREE.MeshBasicMaterial({ color: '#1b120c' });
    const shine = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const accentMat = toon(accent);
    this.materials.push(white, red, beakMat, legMat, dark, shine, accentMat);

    const sphere = new THREE.SphereGeometry(1, 24, 16);
    const cone = new THREE.ConeGeometry(1, 1, 12);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
    const torus = new THREE.TorusGeometry(0.36, 0.07, 8, 24);
    this.geometries.push(sphere, cone, cyl, torus);

    this.group.add(this.squash);

    // Body
    const body = new THREE.Mesh(sphere, white);
    body.scale.set(0.5, 0.44, 0.4);
    const bodyG = withOutline(body, 1.08);
    bodyG.position.y = 0.55;
    this.squash.add(bodyG);

    // Tail feathers
    for (let i = 0; i < 3; i += 1) {
      const f = new THREE.Mesh(sphere, white);
      f.scale.set(0.13, 0.2, 0.1);
      const fg = withOutline(f, 1.15);
      fg.position.set(-0.48, 0.78 + i * 0.06, (i - 1) * 0.1);
      fg.rotation.z = 0.6 - i * 0.1;
      this.squash.add(fg);
    }

    // Scarf (player accent)
    const scarf = new THREE.Mesh(torus, accentMat);
    scarf.rotation.set(Math.PI / 2, 0.35, 0);
    scarf.position.set(0.2, 0.86, 0);
    scarf.scale.set(0.85, 1, 0.85);
    this.squash.add(scarf);

    // Head
    this.headPivot.position.set(0.26, 0.98, 0);
    this.squash.add(this.headPivot);
    const head = new THREE.Mesh(sphere, white);
    head.scale.setScalar(0.3);
    const headG = withOutline(head, 1.09);
    headG.position.set(0.06, 0.12, 0);
    this.headPivot.add(headG);

    // Comb
    for (let i = 0; i < 3; i += 1) {
      const c = new THREE.Mesh(sphere, red);
      c.scale.setScalar(0.1 - i * 0.012);
      const cg = withOutline(c, 1.2);
      cg.position.set(0.12 - i * 0.12, 0.44 - i * 0.02, 0);
      this.headPivot.add(cg);
    }

    // Beak (upper fixed, lower opens with voice)
    const beakUpper = new THREE.Mesh(cone, beakMat);
    beakUpper.scale.set(0.11, 0.24, 0.11);
    beakUpper.rotation.z = -Math.PI / 2;
    const bu = withOutline(beakUpper, 1.2);
    bu.position.set(0.4, 0.13, 0);
    this.headPivot.add(bu);
    this.beakLower.position.set(0.3, 0.07, 0);
    const beakL = new THREE.Mesh(cone, beakMat);
    beakL.scale.set(0.08, 0.18, 0.09);
    beakL.rotation.z = -Math.PI / 2;
    const bl = withOutline(beakL, 1.2);
    bl.position.set(0.07, -0.02, 0);
    this.beakLower.add(bl);
    this.headPivot.add(this.beakLower);

    // Wattle
    const wattle = new THREE.Mesh(sphere, red);
    wattle.scale.set(0.06, 0.09, 0.06);
    wattle.position.set(0.33, -0.06, 0);
    this.headPivot.add(wattle);

    // Eyes
    this.eyeL = new THREE.Mesh(sphere, dark);
    this.eyeL.scale.set(0.055, 0.075, 0.04);
    this.eyeL.position.set(0.2, 0.22, 0.24);
    this.eyeR = this.eyeL.clone();
    this.eyeR.position.z = -0.24;
    const glint = new THREE.Mesh(sphere, shine);
    glint.scale.setScalar(0.02);
    glint.position.set(0.225, 0.25, 0.27);
    this.headPivot.add(this.eyeL, this.eyeR, glint);

    // Wings
    for (const [wing, side] of [
      [this.wingL, 1],
      [this.wingR, -1],
    ] as const) {
      wing.position.set(0.02, 0.68, 0.36 * side);
      const w = new THREE.Mesh(sphere, white);
      w.scale.set(0.26, 0.16, 0.07);
      const wg = withOutline(w, 1.14);
      wg.position.set(-0.12, -0.04, 0);
      wg.rotation.z = -0.35;
      wing.add(wg);
      this.squash.add(wing);
    }

    // Legs
    for (const [leg, side] of [
      [this.legL, 1],
      [this.legR, -1],
    ] as const) {
      leg.position.set(0.04, 0.26, 0.15 * side);
      const shin = new THREE.Mesh(cyl, legMat);
      shin.scale.set(0.035, 0.26, 0.035);
      shin.position.y = -0.13;
      const foot = new THREE.Mesh(cone, legMat);
      foot.scale.set(0.07, 0.16, 0.05);
      foot.rotation.z = -Math.PI / 2;
      foot.position.set(0.06, -0.25, 0);
      leg.add(shin, foot);
      this.group.add(leg);
    }

    if (opts.ghost) {
      for (const m of this.materials) {
        m.transparent = true;
        (m as THREE.MeshBasicMaterial).opacity = 0.85;
      }
    }
    if (opts.name) this.setLabel(opts.name, accent);
  }

  setLabel(name: string, color: string): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.font = 'bold 34px "Trebuchet MS", system-ui, sans-serif';
    const text = name.slice(0, 14);
    const w = Math.min(248, ctx.measureText(text).width + 32);
    ctx.fillStyle = 'rgba(30,20,10,0.72)';
    ctx.beginPath();
    ctx.roundRect((256 - w) / 2, 8, w, 48, 24);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect((256 - w) / 2 + 14, 26, 12, 12);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128 + 10, 33);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
    this.materials.push(mat);
    this.label = new THREE.Sprite(mat);
    this.label.scale.set(2, 0.5, 1);
    this.label.position.set(0, 1.9, 0);
    this.label.renderOrder = 10;
    this.group.add(this.label);
  }

  triggerLand(strength: number): void {
    this.landSquash = Math.min(1, strength);
  }

  update(dt: number, elapsed: number, pose: ChickenPose): void {
    const speedT = Math.min(1, pose.speed / 6);
    // Legs
    if (pose.grounded && pose.speed > 0.2) {
      this.stride += dt * (8 + pose.speed * 2.2);
      const swing = Math.sin(this.stride) * 0.8 * speedT;
      this.legL.rotation.z = swing;
      this.legR.rotation.z = -swing;
    } else if (!pose.grounded) {
      this.legL.rotation.z = THREE.MathUtils.lerp(this.legL.rotation.z, -0.6, dt * 10);
      this.legR.rotation.z = THREE.MathUtils.lerp(this.legR.rotation.z, 0.4, dt * 10);
    } else {
      this.legL.rotation.z *= 1 - Math.min(1, dt * 10);
      this.legR.rotation.z *= 1 - Math.min(1, dt * 10);
    }

    // Wings flap in the air and when screaming.
    const flapAmount = pose.grounded ? pose.voice * 0.6 : 1;
    const flap = Math.sin(elapsed * (pose.grounded ? 14 : 26)) * 0.7 * flapAmount;
    this.wingL.rotation.x = -flap - (pose.grounded ? 0 : 0.4);
    this.wingR.rotation.x = flap + (pose.grounded ? 0 : 0.4);

    // Beak opens with the voice.
    this.beakLower.rotation.z = -Math.min(0.75, pose.voice * 0.95);
    this.headPivot.rotation.z = pose.voice * 0.28 + (pose.grounded ? Math.sin(this.stride * 2) * 0.05 * speedT : 0.1);

    // Squash and stretch.
    this.landSquash = Math.max(0, this.landSquash - dt * 5);
    const stretch = pose.grounded ? 0 : THREE.MathUtils.clamp(pose.vy / 14, -0.4, 1) * 0.18;
    const bob = pose.grounded ? Math.abs(Math.sin(this.stride)) * 0.05 * speedT : 0;
    const sy = 1 + stretch - this.landSquash * 0.3 + pose.voice * 0.05;
    const sx = 1 - stretch * 0.6 + this.landSquash * 0.25;
    this.squash.scale.set(sx, sy, sx);
    this.squash.position.y = bob;
    this.squash.rotation.z = pose.grounded ? -speedT * 0.08 : THREE.MathUtils.clamp(pose.vy * 0.025, -0.35, 0.3);

    // Blink
    this.blink -= dt;
    if (this.blink < -0.12) this.blink = 2 + ((elapsed * 7.3) % 2.5);
    this.eyeL.scale.y = this.blink < 0 ? 0.01 : 0.075;
    this.eyeR.scale.y = this.eyeL.scale.y;

    if (pose.dead) {
      this.squash.rotation.z = Math.PI * 0.9;
    }
  }

  setVisible(v: boolean): void {
    this.group.visible = v;
  }

  dispose(): void {
    for (const m of this.materials) {
      const map = (m as THREE.SpriteMaterial).map;
      if (map) map.dispose();
      m.dispose();
    }
    for (const g of this.geometries) g.dispose();
  }
}
