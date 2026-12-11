import * as THREE from 'three';

type Kind = 'note' | 'feather' | 'dust' | 'spark';

function makeTexture(draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface P {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  life: number;
  max: number;
  spin: number;
  grow: number;
  gravity: number;
  active: boolean;
  mats: Record<Kind, THREE.SpriteMaterial>;
}

/** Pooled sprite particles: music notes from the beak, feathers on death, dust on landing. */
export class Particles {
  readonly root = new THREE.Group();
  private readonly pool: P[] = [];
  private readonly mats: Record<Kind, THREE.SpriteMaterial>;
  private cursor = 0;

  constructor(size = 140) {
    const note = makeTexture((g) => {
      g.fillStyle = '#ffffff';
      g.strokeStyle = '#3a2a1a';
      g.lineWidth = 5;
      g.font = 'bold 52px serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.strokeText('♪', 32, 34);
      g.fillText('♪', 32, 34);
    });
    const feather = makeTexture((g) => {
      g.fillStyle = '#ffffff';
      g.strokeStyle = '#c9b9a6';
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(32, 32, 10, 24, 0.5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    });
    const dust = makeTexture((g) => {
      const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      grd.addColorStop(0, 'rgba(255,245,225,0.9)');
      grd.addColorStop(1, 'rgba(255,245,225,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
    });
    const spark = makeTexture((g) => {
      g.fillStyle = '#fff6b0';
      g.beginPath();
      for (let i = 0; i < 10; i += 1) {
        const r = i % 2 ? 10 : 28;
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
      }
      g.fill();
    });
    const mk = (map: THREE.Texture) => new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false });
    this.mats = { note: mk(note), feather: mk(feather), dust: mk(dust), spark: mk(spark) };
    for (let i = 0; i < size; i += 1) {
      const sprite = new THREE.Sprite(this.mats.dust);
      sprite.visible = false;
      this.root.add(sprite);
      const mats = {
        note: this.mats.note.clone(),
        feather: this.mats.feather.clone(),
        dust: this.mats.dust.clone(),
        spark: this.mats.spark.clone(),
      };
      this.pool.push({ sprite, vx: 0, vy: 0, life: 0, max: 1, spin: 0, grow: 0, gravity: 0, active: false, mats });
    }
  }

  emit(kind: Kind, x: number, y: number, z: number, opts: Partial<{ vx: number; vy: number; life: number; size: number; spin: number; grow: number; gravity: number; color: string }> = {}): void {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    const mat = p.mats[kind];
    mat.color.set(opts.color ?? '#ffffff');
    mat.rotation = 0;
    p.sprite.material = mat;
    p.sprite.position.set(x, y, z);
    const s = opts.size ?? 0.4;
    p.sprite.scale.set(s, s, 1);
    p.sprite.visible = true;
    p.vx = opts.vx ?? 0;
    p.vy = opts.vy ?? 0;
    p.max = p.life = opts.life ?? 0.8;
    p.spin = opts.spin ?? 0;
    p.grow = opts.grow ?? 0;
    p.gravity = opts.gravity ?? 0;
    p.active = true;
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.material.rotation += p.spin * dt;
      const sc = p.sprite.scale.x + p.grow * dt;
      p.sprite.scale.set(sc, sc, 1);
      p.sprite.material.opacity = Math.min(1, (p.life / p.max) * 2);
    }
  }
}
