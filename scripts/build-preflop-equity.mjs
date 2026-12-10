// Builds the 169x169 preflop all-in equity matrix (Monte Carlo, card removal exact
// at the combo level) plus compatible-combo counts. Output: src/data/preflop-equity.json
import { writeFileSync } from 'node:fs';
import { HAND_CLASSES, combosOf } from '../src/engine/hands.js';
import { evaluate } from '../src/engine/evaluator.js';
import { seededRng } from '../src/engine/cards.js';

const ITER = Number(process.argv[2] || 10000);
const rng = seededRng(12345);
const N = 169;
const eq = new Float64Array(N * N);
const compat = new Uint8Array(N * N);
const combos = HAND_CLASSES.map(combosOf);
const t0 = Date.now();
for (let a = 0; a < N; a++) {
  for (let b = a; b < N; b++) {
    const pairs = [];
    for (const x of combos[a]) for (const y of combos[b]) {
      if (x[0] !== y[0] && x[0] !== y[1] && x[1] !== y[0] && x[1] !== y[1]) pairs.push([x, y]);
    }
    compat[a * N + b] = compat[b * N + a] = pairs.length;
    if (!pairs.length) { eq[a * N + b] = eq[b * N + a] = 0.5; continue; }
    let share = 0;
    for (let it = 0; it < ITER; it++) {
      const [x, y] = pairs[it % pairs.length];
      const used = new Uint8Array(52); used[x[0]] = used[x[1]] = used[y[0]] = used[y[1]] = 1;
      const board = [];
      while (board.length < 5) { const c = Math.floor(rng() * 52); if (!used[c]) { used[c] = 1; board.push(c); } }
      const hx = evaluate([x[0], x[1], ...board]), hy = evaluate([y[0], y[1], ...board]);
      share += hx > hy ? 1 : hx === hy ? 0.5 : 0;
    }
    eq[a * N + b] = share / ITER;
    eq[b * N + a] = 1 - share / ITER;
  }
  if (a % 20 === 0) console.log(`row ${a}/169 ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
writeFileSync('src/data/preflop-equity.json', JSON.stringify({
  note: `Preflop all-in equity, row hand vs column hand, Monte Carlo ${ITER} runouts per matchup (seeded). Index order = HAND_CLASSES.`,
  classes: HAND_CLASSES,
  equity: Array.from(eq, (v) => Math.round(v * 10000) / 10000),
  compat: Array.from(compat),
}));
console.log('done', (Date.now() - t0) / 1000, 's');
