// Big blind defense model (fold / call / 3-bet) against a single open raise.
//
// Published solver charts for these spots are paywalled images, so this is a
// MODEL tuned to published frequencies, not solver output:
//  1. The opener's range is the app's RFI range for that position and stack.
//  2. Every BB hand gets its all-in equity vs that range (from the 169x169 matrix),
//     scaled by a realization factor (suited/connected/high-card hands realize more
//     of their equity out of position; offsuit trash realizes less).
//  3. The best hands by realized equity are kept until the published defend
//     frequency is reached.
//  4. 3-bets: ~55% "value" (highest raw equity), rest "bluffs" chosen from suited
//     hands with blockers (A5s-A2s, then Kxs, then suited connectors), until the
//     published 3-bet frequency is reached. At 25bb a 3-bet is an all-in.
// Output: src/data/defense.json
import { readFileSync, writeFileSync } from 'node:fs';
import { RFI_SPOTS } from '../src/data/ranges.js';
import { HAND_CLASSES, parseRange, classInfo, comboCount } from '../src/engine/hands.js';

const eqData = JSON.parse(readFileSync(new URL('../src/data/preflop-equity.json', import.meta.url)));
const N = 169, EQ = eqData.equity, W = eqData.compat;
const OPENERS = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB'];
const TARGETS = {
  25: { defend: [72, 73, 74, 76, 78, 82, 86, 80], threebet: [6, 6.5, 7, 8, 9, 10, 13, 15] },
  40: { defend: [68, 69, 70, 72, 75, 80, 84, 78], threebet: [6, 6.5, 7, 8, 9, 10, 13, 15] },
  60: { defend: [66, 67, 68, 70, 73, 79, 84, 76], threebet: [6, 6.5, 7, 8, 9, 10, 13, 15] },
};

function realization(name) {
  const { hi, lo, type } = classInfo(name);
  if (type === 'pair') return 0.88 + (hi >= 8 ? 0.04 : 0);
  let r = 0.8;
  if (type === 'suited') r += 0.1;
  const gap = hi - lo - 1;
  r += gap === 0 ? 0.06 : gap === 1 ? 0.04 : gap === 2 ? 0.02 : 0;
  if (hi >= 8) r += 0.04;
  if (lo >= 8) r += 0.03;
  if (type === 'offsuit' && hi < 8) r -= 0.06;
  return r;
}

const out = { meta: { model: 'Realized-equity ranking tuned to published defend/3-bet frequencies (see scripts/build-defense.mjs).', encoding: '169 chars in HAND_CLASSES order: f = fold, c = call, r = 3-bet (all-in at 25bb).' }, spots: {} };
for (const depth of [25, 40, 60]) {
  const spot = RFI_SPOTS.find((s) => s.format === 'MTT' && s.depth === depth);
  OPENERS.forEach((opener, i) => {
    const r = spot.ranges.find((x) => x.position === opener);
    const V = parseRange(r.range); // raise portion only
    const inV = HAND_CLASSES.map((n) => (V.has(n) ? 1 : 0));
    const raw = HAND_CLASSES.map((_, a) => {
      let num = 0, den = 0;
      for (let b = 0; b < N; b++) { const w = W[a * N + b] * inV[b]; num += w * EQ[a * N + b]; den += w; }
      return num / den;
    });
    const score = HAND_CLASSES.map((n, a) => raw[a] * realization(n));
    const order = [...HAND_CLASSES.keys()].sort((a, b) => score[b] - score[a]);
    const t = TARGETS[depth];
    const action = new Array(N).fill('f');
    let combos = 0;
    for (const a of order) { if (combos / 1326 * 100 >= t.defend[i]) break; action[a] = 'c'; combos += comboCount(HAND_CLASSES[a]); }
    // 3-bets
    const target3 = t.threebet[i] / 100 * 1326;
    let c3 = 0;
    const valueOrder = [...HAND_CLASSES.keys()].sort((a, b) => raw[b] - raw[a]);
    for (const a of valueOrder) { if (c3 >= target3 * 0.55) break; action[a] = 'r'; c3 += comboCount(HAND_CLASSES[a]); }
    // Bluffs: wheel aces first, then alternate Kxs / suited connectors / other suited aces.
    const cats = [[], [], [], []];
    for (const a of [...HAND_CLASSES.keys()]) {
      if (action[a] !== 'c') continue;
      const { hi, lo, type } = classInfo(HAND_CLASSES[a]);
      if (type !== 'suited') continue;
      if (hi === 12 && lo <= 3) cats[0].push(a);
      else if (hi === 11 && lo >= 3) cats[1].push(a);
      else if (hi - lo <= 2 && hi <= 9) cats[2].push(a);
      else if (hi === 12) cats[3].push(a);
    }
    cats[0].sort((a, b) => classInfo(HAND_CLASSES[b]).lo - classInfo(HAND_CLASSES[a]).lo);
    for (const c of cats.slice(1)) c.sort((a, b) => score[b] - score[a]);
    const bluffOrder = [...cats[0]];
    for (let k = 0; k < 13; k++) for (const c of cats.slice(1)) if (c[k] !== undefined) bluffOrder.push(c[k]);
    for (const a of bluffOrder) { if (c3 >= target3) break; action[a] = 'r'; c3 += comboCount(HAND_CLASSES[a]); }
    const pct = (ch) => +(HAND_CLASSES.reduce((s, n, a) => s + (action[a] === ch ? comboCount(n) : 0), 0) / 13.26).toFixed(1);
    out.spots[`${depth}-${opener}`] = { depth, opener, actions: action.join(''), callPct: pct('c'), threebetPct: pct('r'), foldPct: pct('f'), targetDefend: t.defend[i], target3bet: t.threebet[i] };
    console.log(depth, opener.padEnd(6), 'call', pct('c'), '3bet', pct('r'), 'fold', pct('f'));
  });
}
writeFileSync(new URL('../src/data/defense.json', import.meta.url), JSON.stringify(out));
