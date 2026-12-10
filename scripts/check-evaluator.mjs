// Sanity check: 7-card category frequencies vs known exact probabilities.
import { evaluate, categoryOf, CATEGORY_NAMES } from '../src/engine/evaluator.js';
import { seededRng } from '../src/engine/cards.js';
const known = [17.4119, 43.8225, 23.4955, 4.8299, 4.6194, 3.0255, 2.5961, 0.1681, 0.0311];
const rng = seededRng(7), N = 2_000_000, counts = new Array(9).fill(0);
const d = Array.from({ length: 52 }, (_, i) => i);
const t = Date.now();
for (let i = 0; i < N; i++) {
  for (let k = 0; k < 7; k++) { const j = k + Math.floor(rng() * (52 - k)); [d[k], d[j]] = [d[j], d[k]]; }
  counts[categoryOf(evaluate(d.slice(0, 7)))]++;
}
console.log(`${N} hands in ${Date.now() - t}ms`);
counts.forEach((c, i) => console.log(CATEGORY_NAMES[i].padEnd(16), (100 * c / N).toFixed(4), 'known', known[i]));
