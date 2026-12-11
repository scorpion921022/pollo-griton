// Beam-search bot over the real physics: proves every level can be finished.
import { LEVELS } from '../../src/world/levels';
import { ChickenBody, LiveSolid, STEP, type SimEvent } from '../../src/world/physics';

const ACTIONS = [0, 0.3, 0.45, 0.53, 0.62, 0.75, 0.88, 1];
const HOLD = 12; // steps per decision (0.2 s)
const BEAM = 260;

function clone(b: ChickenBody): ChickenBody {
  return Object.assign(Object.create(Object.getPrototypeOf(b)), b);
}

let allOk = true;
for (const def of LEVELS) {
  const solids = def.solids.map((s) => new LiveSolid(s));
  const start = new ChickenBody();
  start.reset(def.spawn.x, def.spawn.y + 0.5);
  let beam = [start];
  let t = 0;
  let won = -1;
  let furthest = 0;
  const ev: SimEvent[] = [];
  for (let d = 0; d < 900 && won < 0; d += 1) {
    const next: ChickenBody[] = [];
    for (const b of beam) {
      for (const a of ACTIONS) {
        const c = clone(b);
        let tt = t;
        for (let i = 0; i < HOLD; i += 1) {
          tt += STEP;
          for (const s of solids) s.update(tt);
          c.step(STEP, a, solids, def.spikes, ev);
          if (c.dead) break;
        }
        // restore solids to time t for next sibling
        for (const s of solids) s.update(t);
        if (c.dead) continue;
        if (c.x >= def.finish.x && c.grounded) won = tt;
        next.push(c);
      }
    }
    t += HOLD * STEP;
    for (const s of solids) s.update(t);
    // dedupe by coarse cell, keep furthest
    const seen = new Map<string, ChickenBody>();
    for (const c of next) {
      const k = `${Math.round(c.x * 4)}|${Math.round(c.y * 4)}|${Math.round(c.vy)}|${c.grounded}`;
      if (!seen.has(k)) seen.set(k, c);
    }
    // Stratify by x so states that wait for a moving platform are not pruned.
    const perCell = new Map<number, number>();
    beam = [];
    for (const c of [...seen.values()].sort((a, b) => b.x - a.x)) {
      const cell = Math.floor(c.x);
      const n = perCell.get(cell) ?? 0;
      if (n >= 8) continue;
      perCell.set(cell, n + 1);
      beam.push(c);
      if (beam.length >= BEAM) break;
    }
    if (beam.length) furthest = Math.max(furthest, beam[0].x);
    if (!beam.length) break;
  }
  const best = furthest;
  const ok = won >= 0;
  allOk &&= ok;
  console.log(`L${def.id} ${def.name.padEnd(20)} ${ok ? 'OK  ' + won.toFixed(1) + 's' : 'FAIL best x=' + best.toFixed(1)} / finish x=${def.finish.x.toFixed(1)}`);
}
process.exit(allOk ? 0 : 1);
