import type { Solid, Spike } from './levels';

export const TUNING = {
  walkThreshold: 0.14,
  jumpThreshold: 0.5,
  minSpeed: 2.4,
  maxSpeed: 6.4,
  accel: 24,
  decel: 18,
  minJump: 7.2,
  maxJump: 13.6,
  chargeWindow: 0.16,
  gravityUp: 30,
  gravityDown: 44,
  maxFall: 24,
  coyote: 0.1,
  relandCooldown: 0.1,
  halfWidth: 0.34,
  height: 0.95,
  killY: -2.6,
};

export const STEP = 1 / 60;

/** Runtime solid: moving platforms resolve their current position per step. */
export class LiveSolid {
  x: number;
  y: number;
  dx = 0;
  dy = 0;
  constructor(readonly def: Solid) {
    this.x = def.x;
    this.y = def.y;
  }
  get oneWay(): boolean {
    return this.def.kind === 'float';
  }
  update(time: number): void {
    const m = this.def.move;
    if (!m) return;
    const s = Math.sin((time / m.period) * Math.PI * 2 + m.phase);
    const nx = this.def.x + m.dx * s;
    const ny = this.def.y + m.dy * s;
    this.dx = nx - this.x;
    this.dy = ny - this.y;
    this.x = nx;
    this.y = ny;
  }
}

export type SimEvent = 'jump' | 'land' | 'die';

export class ChickenBody {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  grounded = false;
  dead = false;
  deathCause: 'fall' | 'spike' = 'fall';
  ground: LiveSolid | null = null;
  private coyote = 0;
  private jumping = false;
  private jumpTime = 0;
  private jumpPeak = 0;
  private landCooldown = 0;
  airTime = 0;
  /** Highest x reached; used for endless distance. */
  maxX = 0;

  reset(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.grounded = false;
    this.dead = false;
    this.ground = null;
    this.coyote = 0;
    this.jumping = false;
    this.landCooldown = 0;
    this.airTime = 0;
    this.maxX = x;
  }

  static jumpVelocity(level: number): number {
    const t = Math.min(1, Math.max(0, (level - TUNING.jumpThreshold) / (1 - TUNING.jumpThreshold)));
    return TUNING.minJump + (TUNING.maxJump - TUNING.minJump) * Math.sqrt(t);
  }

  step(dt: number, level: number, solids: LiveSolid[], spikes: Spike[], events: SimEvent[]): void {
    if (this.dead) return;

    // Ride moving platforms.
    if (this.grounded && this.ground) {
      this.x += this.ground.dx;
      this.y += this.ground.dy;
    }

    // Horizontal intent from voice.
    let target = 0;
    if (level > TUNING.walkThreshold) {
      const t = Math.min(1, (level - TUNING.walkThreshold) / (TUNING.jumpThreshold - TUNING.walkThreshold));
      target = TUNING.minSpeed + (TUNING.maxSpeed - TUNING.minSpeed) * t;
    }
    const rate = target > this.vx ? TUNING.accel : TUNING.decel * (this.grounded ? 1 : 0.35);
    if (this.vx < target) this.vx = Math.min(target, this.vx + rate * dt);
    else this.vx = Math.max(target, this.vx - rate * dt);

    // Jump trigger + charge window: a scream that keeps rising boosts the jump.
    this.landCooldown = Math.max(0, this.landCooldown - dt);
    if (this.grounded) this.coyote = TUNING.coyote;
    else this.coyote = Math.max(0, this.coyote - dt);

    if (level >= TUNING.jumpThreshold && this.coyote > 0 && !this.jumping && this.landCooldown <= 0) {
      this.jumpPeak = ChickenBody.jumpVelocity(level);
      this.vy = this.jumpPeak;
      this.jumping = true;
      this.jumpTime = 0;
      this.grounded = false;
      this.ground = null;
      this.coyote = 0;
      events.push('jump');
    } else if (this.jumping && this.jumpTime < TUNING.chargeWindow && this.vy > 0) {
      const v = ChickenBody.jumpVelocity(level);
      if (level >= TUNING.jumpThreshold && v > this.jumpPeak) {
        this.vy += v - this.jumpPeak;
        this.jumpPeak = v;
      }
    }
    if (this.jumping) this.jumpTime += dt;

    const g = this.vy > 0 && level > TUNING.walkThreshold ? TUNING.gravityUp : TUNING.gravityDown;
    this.vy = Math.max(-TUNING.maxFall, this.vy - g * dt);

    // Integrate X.
    this.x += this.vx * dt;
    this.resolveX(solids);
    // Integrate Y.
    const prevY = this.y;
    this.y += this.vy * dt;
    const wasGrounded = this.grounded;
    this.grounded = false;
    this.ground = null;
    this.resolveY(solids, prevY);
    if (this.grounded) {
      this.airTime = 0;
      if (!wasGrounded) {
        this.jumping = false;
        this.landCooldown = TUNING.relandCooldown;
        events.push('land');
      }
    } else {
      this.airTime += dt;
    }

    if (this.x < -9) {
      this.x = -9;
      this.vx = 0;
    }
    this.maxX = Math.max(this.maxX, this.x);

    // Hazards.
    const spiked = this.hitsSpike(spikes);
    if (this.y < TUNING.killY || spiked) {
      this.deathCause = spiked ? 'spike' : 'fall';
      this.dead = true;
      events.push('die');
    }
  }

  private overlapsY(s: LiveSolid): boolean {
    return this.y < s.y - 0.001 && this.y + TUNING.height > s.y - s.def.h + 0.001;
  }

  private resolveX(solids: LiveSolid[]): void {
    const hw = TUNING.halfWidth;
    for (const s of solids) {
      if (s.oneWay) continue;
      if (!this.overlapsY(s)) continue;
      const left = s.x;
      const right = s.x + s.def.w;
      if (this.x + hw > left && this.x - hw < right) {
        // Push out toward the side we came from (we only move right mostly).
        if (this.x < (left + right) / 2) {
          this.x = left - hw;
          if (this.vx > 0) this.vx = 0;
        } else {
          this.x = right + hw;
          if (this.vx < 0) this.vx = 0;
        }
      }
    }
  }

  private resolveY(solids: LiveSolid[], prevY: number): void {
    const hw = TUNING.halfWidth - 0.04;
    for (const s of solids) {
      const left = s.x;
      const right = s.x + s.def.w;
      if (this.x + hw <= left || this.x - hw >= right) continue;
      const top = s.y;
      const bottom = s.y - s.def.h;
      if (this.vy <= 0) {
        // Landing: feet crossed the top this step (account for platform motion).
        const prevTop = top - s.dy;
        if (prevY >= prevTop - 0.05 && this.y <= top) {
          this.y = top;
          this.vy = 0;
          this.grounded = true;
          this.ground = s;
        }
      } else if (!s.oneWay) {
        const head = this.y + TUNING.height;
        const prevHead = prevY + TUNING.height;
        if (prevHead <= bottom + 0.05 && head > bottom) {
          this.y = bottom - TUNING.height;
          this.vy = 0;
        }
      }
    }
  }

  private hitsSpike(spikes: Spike[]): boolean {
    const hw = TUNING.halfWidth - 0.08;
    for (const sp of spikes) {
      if (this.x + hw > sp.x + 0.08 && this.x - hw < sp.x + sp.w - 0.08 && this.y < sp.y + 0.78 && this.y + TUNING.height > sp.y) {
        return true;
      }
    }
    return false;
  }
}
