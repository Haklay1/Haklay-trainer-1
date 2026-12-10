// Range-level postflop analysis: range vs range equity and made-hand breakdowns.
import { evaluate, categoryOf, CATEGORY } from './evaluator.js';
import { combosOf } from './hands.js';
import { rankOf } from './cards.js';

export function liveCombos(range, dead) {
  const d = new Set(dead);
  const out = [];
  for (const cls of range) for (const c of combosOf(cls)) if (!d.has(c[0]) && !d.has(c[1])) out.push(c);
  return out;
}

// Monte Carlo equity of range A vs range B on a board (runs out remaining cards).
export function rangeVsRange(rangeA, rangeB, board, { iterations = 3000, rng = Math.random } = {}) {
  const A = liveCombos(rangeA, board), B = liveCombos(rangeB, board);
  const need = 5 - board.length;
  let share = 0, n = 0;
  for (let it = 0; it < iterations * 3 && n < iterations; it++) {
    const a = A[Math.floor(rng() * A.length)], b = B[Math.floor(rng() * B.length)];
    if (a[0] === b[0] || a[0] === b[1] || a[1] === b[0] || a[1] === b[1]) continue;
    const used = new Set([...board, ...a, ...b]);
    const runout = [];
    while (runout.length < need) { const c = Math.floor(rng() * 52); if (!used.has(c)) { used.add(c); runout.push(c); } }
    const full = board.concat(runout);
    const va = evaluate([...a, ...full]), vb = evaluate([...b, ...full]);
    share += va > vb ? 1 : va === vb ? 0.5 : 0;
    n++;
  }
  return share / n;
}

// Classify a combo's made hand on an unpaired board into buckets.
export function madeHandClass(hole, board) {
  const v = evaluate([...hole, ...board]);
  const cat = categoryOf(v);
  const boardRanks = board.map(rankOf).sort((x, y) => y - x);
  const top = boardRanks[0];
  if (cat >= CATEGORY.TWO_PAIR) return 'strong'; // two pair or better (unpaired board => uses hole cards)
  if (cat === CATEGORY.PAIR) {
    const pairRank = (v >> 16) & 15;
    if (pairRank > top) return 'overpair';
    if (pairRank === top) return 'toppair';
    return 'weakpair';
  }
  return 'nothing';
}

export function rangeBreakdown(range, board) {
  const combos = liveCombos(range, board);
  const counts = { strong: 0, overpair: 0, toppair: 0, weakpair: 0, nothing: 0 };
  for (const c of combos) counts[madeHandClass(c, board)]++;
  const total = combos.length;
  const share = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / total]));
  return { counts, share, total, topPairPlus: share.strong + share.overpair + share.toppair };
}
