// Checks endless chunks stay beatable as difficulty ramps (several seeds).
import { EndlessGenerator, type Solid, type Spike } from '../../src/world/levels';
import { ChickenBody, LiveSolid, STEP, type SimEvent } from '../../src/world/physics';
const ACTIONS = [0, 0.3, 0.45, 0.53, 0.62, 0.75, 0.88, 1];
const clone = (b: ChickenBody): ChickenBody => Object.assign(Object.create(Object.getPrototypeOf(b)), b);
let ok = true;
for (const seed of [1, 7, 42, 99, 2024]) {
  const g = new EndlessGenerator(seed);
  const solidsDef: Solid[] = [];
  const spikes: Spike[] = [];
  while (true) { const c = g.next(); solidsDef.push(...c.solids); spikes.push(...c.spikes); if (c.endX > 900) break; }
  const solids = solidsDef.map((s) => new LiveSolid(s));
  const st = new ChickenBody(); st.reset(0, 0.5);
  let beam = [st]; let t = 0; let far = 0; const ev: SimEvent[] = [];
  for (let d = 0; d < 1500 && far < 850; d++) {
    const next: ChickenBody[] = [];
    for (const b of beam) for (const a of ACTIONS) {
      const c = clone(b); let tt = t;
      for (let i = 0; i < 12; i++) { tt += STEP; for (const s of solids) if (s.def.move) s.update(tt); c.step(STEP, a, solids, spikes, ev); if (c.dead) break; }
      for (const s of solids) if (s.def.move) s.update(t);
      if (!c.dead) next.push(c);
    }
    t += 12 * STEP; for (const s of solids) if (s.def.move) s.update(t);
    const seen = new Map<string, ChickenBody>();
    for (const c of next) { const k = `${Math.round(c.x*4)}|${Math.round(c.y*4)}|${Math.round(c.vy)}|${c.grounded}`; if (!seen.has(k)) seen.set(k, c); }
    const per = new Map<number, number>(); beam = [];
    for (const c of [...seen.values()].sort((a, b) => b.x - a.x)) { const k = Math.floor(c.x); const n = per.get(k) ?? 0; if (n >= 8) continue; per.set(k, n + 1); beam.push(c); if (beam.length >= 200) break; }
    if (!beam.length) break; far = Math.max(far, beam[0].x);
  }
  console.log(`seed ${seed}: reached x=${far.toFixed(0)}`); if (far < 850) ok = false;
}
process.exit(ok ? 0 : 1);
