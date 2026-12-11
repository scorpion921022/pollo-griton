import { createSeededRandom } from '../utils/random';

export interface Motion {
  dx: number;
  dy: number;
  period: number;
  phase: number;
}

export interface Solid {
  x: number; // left edge
  y: number; // top surface
  w: number;
  h: number; // depth downward from top
  kind: 'ground' | 'block' | 'float';
  move?: Motion;
}

export interface Spike {
  x: number;
  y: number;
  w: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface LevelDef {
  id: number;
  name: string;
  hint: string;
  spawn: Point;
  solids: Solid[];
  spikes: Spike[];
  eggs: Point[];
  checkpoints: Point[];
  finish: Point;
  sky: [string, string];
}

/* ------------------------------------------------------------------ */
/* Tiny authoring DSL: a cursor walks right placing ground and gaps.  */
/* ------------------------------------------------------------------ */

class Builder {
  x = 0;
  readonly solids: Solid[] = [];
  readonly spikes: Spike[] = [];
  readonly eggs: Point[] = [];
  readonly checkpoints: Point[] = [];

  /** Ground column from cursor, width w, top at y. */
  ground(w: number, y = 0): this {
    this.solids.push({ x: this.x, y, w, h: y + 8, kind: 'ground' });
    this.x += w;
    return this;
  }
  gap(w: number): this {
    this.x += w;
    return this;
  }
  /** Floating platform, does not advance the cursor unless advance=true. */
  float(dx: number, y: number, w: number, move?: Partial<Motion>, advance = false): this {
    const solid: Solid = { x: this.x + dx, y, w, h: 0.6, kind: 'float' };
    if (move) solid.move = { dx: move.dx ?? 0, dy: move.dy ?? 0, period: move.period ?? 3, phase: move.phase ?? 0 };
    this.solids.push(solid);
    if (advance) this.x += dx + w;
    return this;
  }
  block(dx: number, y: number, w: number, h: number): this {
    this.solids.push({ x: this.x + dx, y, w, h, kind: 'block' });
    return this;
  }
  /** Spikes relative to cursor (negative dx = on ground already placed). */
  spike(dx: number, y: number, w = 1): this {
    this.spikes.push({ x: this.x + dx, y, w });
    return this;
  }
  egg(dx: number, y: number): this {
    this.eggs.push({ x: this.x + dx, y });
    return this;
  }
  checkpoint(dx: number, y: number): this {
    this.checkpoints.push({ x: this.x + dx, y });
    return this;
  }
}

function finishLevel(
  id: number,
  name: string,
  hint: string,
  b: Builder,
  finishY: number,
  sky: [string, string],
): LevelDef {
  b.ground(14, finishY);
  return {
    id,
    name,
    hint,
    spawn: { x: 2, y: 0 },
    solids: b.solids,
    spikes: b.spikes,
    eggs: b.eggs,
    checkpoints: b.checkpoints,
    finish: { x: b.x - 9, y: finishY },
    sky,
  };
}

const SKY_DAY: [string, string] = ['#ffc94d', '#fff0b8'];
const SKY_NOON: [string, string] = ['#6fbef5', '#d8f1ff'];
const SKY_DUSK: [string, string] = ['#ff8f6b', '#ffe0b8'];
const SKY_NIGHT: [string, string] = ['#2f2a6b', '#8a7fe0'];

function level1(): LevelDef {
  const b = new Builder();
  b.ground(14).ground(6, 1).ground(6, 2).egg(3, 3.4).ground(8, 0.5).gap(1.6).ground(8, 0.5)
    .checkpoint(2, 0.5).gap(2).ground(6, 0.5).egg(-3, 2.6).gap(2.2).ground(6, 1.5).ground(5, 0.5)
    .gap(2.4).egg(-1.2, 2.8).ground(8, 0.5);
  return finishLevel(1, 'Primer cacareo', 'Habla para caminar, grita para saltar', b, 0.5, SKY_DAY);
}

function level2(): LevelDef {
  const b = new Builder();
  b.ground(12).gap(2).ground(5, 0).gap(2.6).ground(5, 1).egg(2.5, 2.4).gap(2.8).ground(6, 0)
    .checkpoint(2, 0).ground(4, 1.5).ground(4, 3).egg(2, 4.6).gap(3).ground(6, 1).gap(3.2)
    .ground(5, 0.5).checkpoint(2, 0.5).gap(1.5).ground(3, 2).gap(1.5).ground(3, 3.5).egg(1.5, 5.2)
    .gap(3).ground(8, 1);
  return finishLevel(2, 'Saltos de corral', 'Mide tu grito: los huecos crecen', b, 1, SKY_DAY);
}

function level3(): LevelDef {
  const b = new Builder();
  b.ground(10).ground(4, 1.2).ground(4, 2.4).gap(3).ground(4, 2.4).gap(2).ground(3, 0.5)
    .egg(1.5, 1.9).gap(2).ground(3, 2.2).gap(3.2).ground(6, 1).checkpoint(2, 1)
    .float(1.5, 2.5, 2.4).float(5.5, 3.6, 2.4).egg(6.7, 5.2).gap(9.5).ground(5, 2.2).gap(3.4)
    .ground(4, 0.8).checkpoint(1.5, 0.8).gap(3.4).ground(3, 2.6).gap(3.4).ground(3, 1.2).egg(1.5, 2.8)
    .gap(3.6).ground(6, 1);
  return finishLevel(3, 'Escalera de heno', 'Saltos cortos y largos', b, 1, SKY_NOON);
}

function level4(): LevelDef {
  const b = new Builder();
  b.ground(12).ground(10, 0).spike(-6, 0, 1.2).ground(6, 1).spike(-3, 1, 1).gap(2.4)
    .ground(10, 1).spike(-7, 1, 1).spike(-3.5, 1, 1).egg(-5.2, 3.6).checkpoint(-9, 1).gap(2.6)
    .ground(4, 2).gap(2.6).ground(9, 1).spike(-5, 1, 2.2).egg(-3.9, 4.2).ground(6, 0)
    .checkpoint(-4, 0).gap(3).ground(10, 0.5).spike(-7, 0.5, 1).spike(-4, 0.5, 1).spike(-1.6, 0.5, 0.8)
    .egg(-5.5, 3).gap(2.8).ground(5, 1.6);
  return finishLevel(4, 'Pinchos picantes', 'Los pinchos rojos duelen: salta por encima', b, 1.6, SKY_NOON);
}

function level5(): LevelDef {
  const b = new Builder();
  b.ground(12).gap(1).float(0, 0.6, 3, { dx: 2.5, period: 4 }).gap(8.5).ground(6, 0.6)
    .checkpoint(2, 0.6).float(1.5, 2, 2.6, { dy: 1.6, period: 3.4 }).egg(2.8, 5.2)
    .float(6, 2.4, 2.6, { dx: 2, period: 3, phase: 1.5 }).gap(12).ground(6, 1).checkpoint(2, 1)
    .gap(1).float(0, 1, 2.4, { dx: 3, period: 4.2 }).float(8, 2, 2.4, { dy: 2, period: 3.6, phase: 2 })
    .egg(9.2, 6).gap(12.5).ground(5, 1.4).spike(-2.5, 1.4, 1).gap(2.6).ground(4, 1).egg(2, 2.8)
    .gap(1).float(0, 1.4, 2.6, { dx: 3, period: 3.6 }).gap(8.6).ground(4, 1.4);
  return finishLevel(5, 'Plataformas locas', 'Espera el momento y grita', b, 1.4, SKY_DUSK);
}

function level6(): LevelDef {
  const b = new Builder();
  b.ground(10).ground(3, 1.4).ground(3, 2.8).ground(3, 4.2).gap(3).ground(4, 3).spike(-2.2, 3, 0.8)
    .gap(3.4).ground(4, 1.6).checkpoint(2, 1.6).gap(2.2).ground(2.5, 3.4).gap(2.2).ground(2.5, 5.2)
    .egg(1.2, 6.8).gap(3.6).ground(6, 3).spike(-3, 3, 1).gap(3.8).ground(5, 1).checkpoint(2.5, 1)
    .float(1.5, 3, 2.2).float(5, 4.8, 2.2, { dx: 1.5, period: 3 }).egg(6, 6.6).gap(9).ground(4, 2.4)
    .gap(3.8).ground(4, 1).spike(-1.8, 1, 0.8).gap(3.2).ground(3, 2.6).egg(1.5, 4.4).gap(3.6).ground(6, 1.2);
  return finishLevel(6, 'Torre de huevos', 'Escala con gritos potentes', b, 1.2, SKY_DUSK);
}

function level7(): LevelDef {
  const b = new Builder();
  b.ground(10).gap(3.0).ground(3, 1).gap(3.1).ground(3, 2.2).spike(-1.5, 2.2, 0.6).gap(3.1)
    .ground(5, 0.6).checkpoint(2, 0.6).float(1, 1.8, 2.2, { dx: 2.6, period: 3.2 }).gap(7.6)
    .ground(3, 2.6).egg(1.5, 4.4).gap(3.3).ground(8, 1).spike(-5.6, 1, 1).spike(-2.6, 1, 1)
    .checkpoint(-7.5, 1).gap(3.3).ground(2.5, 2.6).gap(3.0).ground(2.5, 4).gap(3.3).ground(6, 2)
    .egg(-3, 6.4).float(1.5, 3.4, 2, { dy: 1.8, period: 3, phase: 1 }).gap(5.4).ground(5, 2.6)
    .checkpoint(2, 2.6).gap(3.4).ground(3, 1.2).spike(-0.9, 1.2, 0.6).egg(-2, 3.2).gap(3.4).ground(6, 1.8);
  return finishLevel(7, 'Granja salvaje', 'Todo junto: huecos, pinchos y movimiento', b, 1.8, SKY_NIGHT);
}

function level8(): LevelDef {
  const b = new Builder();
  b.ground(10).gap(4).ground(2.6, 1.6).gap(4).ground(2.6, 3).spike(-0.8, 3, 0.6).gap(4)
    .ground(6, 1).spike(-3.4, 1, 1.4).checkpoint(-5.4, 1).float(1, 2.6, 2, { dx: 3, period: 3 })
    .float(7, 4.2, 2, { dy: 2, period: 2.6, phase: 1 }).egg(8, 7.8).gap(10.6).ground(3, 3.2)
    .gap(4).ground(8, 1.6).spike(-6, 1.6, 1).spike(-3.6, 1.6, 1).spike(-1.4, 1.6, 0.8)
    .checkpoint(-7.6, 1.6).gap(4.2).ground(2.2, 3.4).gap(4.2).ground(2.2, 4.8).egg(1.1, 6.6)
    .gap(4.2).ground(4, 2.4).checkpoint(2, 2.4).float(1, 2.4, 2, { dx: 3.4, period: 2.8 })
    .float(8.6, 3.8, 1.8, { dx: 2.4, period: 2.4, phase: 2 }).gap(14.4).ground(3, 2.6)
    .egg(1.5, 4.6).gap(4.2).ground(8, 1.4).spike(-4.8, 1.4, 1.2);
  return finishLevel(8, 'El gallinero final', 'Solo para gargantas de acero', b, 1.4, SKY_NIGHT);
}

export const LEVELS: LevelDef[] = [level1(), level2(), level3(), level4(), level5(), level6(), level7(), level8()];

/* ------------------------------------------------------------------ */
/* Endless generator: deterministic chunks from a shared seed.        */
/* ------------------------------------------------------------------ */

export interface Chunk {
  index: number;
  startX: number;
  endX: number;
  solids: Solid[];
  spikes: Spike[];
  eggs: Point[];
}

export class EndlessGenerator {
  private readonly rng: () => number;
  private x = 0;
  private y = 0;
  private index = 0;

  constructor(seed: number) {
    this.rng = createSeededRandom(seed);
  }

  /** Units per meter for scoring. */
  static readonly METER = 1;

  next(): Chunk {
    const r = this.rng;
    const startX = this.x;
    const solids: Solid[] = [];
    const spikes: Spike[] = [];
    const eggs: Point[] = [];

    if (this.index === 0) {
      solids.push({ x: -10, y: 0, w: 26, h: 8, kind: 'ground' });
      this.x = 16;
      this.y = 0;
    } else {
      // Difficulty ramps 0 → 1 over ~600 units.
      const d = Math.min(1, startX / 600);
      const pieces = 3 + Math.floor(r() * 3);
      for (let i = 0; i < pieces; i += 1) {
        let gap = 1.3 + r() * (1.0 + d * 1.5);
        const dy = (r() - 0.45) * (1 + d * 2);
        const nextY = Math.max(-0.5, Math.min(4.5, this.y + dy));
        // Climbing jumps must be shorter so every piece stays reachable.
        if (nextY > this.y + 0.6) gap = Math.min(gap, 3.2 - (nextY - this.y) * 0.4);
        const roll = r();
        this.x += gap;
        if (roll < 0.14 + d * 0.16 && i > 0) {
          // Moving platform bridge.
          const w = 2.6 - d * 0.6;
          const horizontal = r() < 0.6;
          solids.push({
            x: this.x,
            y: nextY + 0.6,
            w,
            h: 0.6,
            kind: 'float',
            move: horizontal
              ? { dx: 1.4 + d * 1.2, dy: 0, period: 3.4 - d, phase: r() * 6 }
              : { dx: 0, dy: 1.2 + d, period: 3.2 - d * 0.8, phase: r() * 6 },
          });
          if (r() < 0.5) eggs.push({ x: this.x + w / 2, y: nextY + 2.8 });
          this.x += w + (horizontal ? 1.6 : 0.4);
          this.y = nextY;
          continue;
        }
        const w = Math.max(2.2, 3 + r() * 6 - d * 2.5);
        solids.push({ x: this.x, y: nextY, w, h: nextY + 8, kind: 'ground' });
        if (w > 4 && r() < 0.25 + d * 0.4) {
          const sw = 0.6 + r() * (0.4 + d * 0.6);
          spikes.push({ x: this.x + w / 2 - sw / 2, y: nextY, w: sw });
        }
        if (r() < 0.35) eggs.push({ x: this.x + w / 2, y: nextY + 2.2 + r() * 1.4 });
        this.x += w;
        this.y = nextY;
      }
    }

    const chunk: Chunk = { index: this.index, startX, endX: this.x, solids, spikes, eggs };
    this.index += 1;
    return chunk;
  }
}
