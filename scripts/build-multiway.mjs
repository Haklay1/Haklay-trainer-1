// Multiway preflop model: big blind facing an open and one cold call.
//
// MODEL (not solver output; published charts for these spots are paywalled images):
//  - Opener range = app's RFI raise range at that depth. Cold-caller range = a flat
//    range typical of in-position callers (mid/small pairs, suited broadways and
//    connectors, a few offsuit broadways), tighter at 25bb.
//  - For each BB hand: three-way all-in equity vs both ranges (Monte Carlo, card removal
//    by rejection), scaled by a multiway out-of-position realization factor.
//  - Call when realized equity beats the pot odds the BB is getting.
//  - Squeeze (3-bet; all-in at 25bb): strongest hands by raw equity (~4.5% of hands)
//    plus wheel-ace bluffs up to ~6%.
// Output: src/data/multiway.json
import { readFileSync, writeFileSync } from 'node:fs';
import { RFI_SPOTS } from '../src/data/ranges.js';
import { HAND_CLASSES, parseRange, combosOf, classInfo, comboCount } from '../src/engine/hands.js';
import { evaluate } from '../src/engine/evaluator.js';
import { seededRng } from '../src/engine/cards.js';

export const FLAT = {
  25: '88-22, AJs-A9s, KQs-KJs, QJs, JTs, T9s, 98s, AQo-AJo',
  40: '99-22, AQs-A9s, KQs-KTs, QJs-QTs, JTs, T9s, 98s, 87s, 76s, AQo-AJo, KQo',
  60: '99-22, AQs-A8s, KQs-KTs, QJs-QTs, JTs-J9s, T9s, 98s, 87s, 76s, 65s, AQo-AJo, KQo',
};
const OPEN_SIZE = { 25: 2, 40: 2.3, 60: 2.2 };
const SPOTS = [['UTG', 'CO'], ['UTG', 'BTN'], ['LJ', 'CO'], ['LJ', 'BTN'], ['HJ', 'CO'], ['HJ', 'BTN'], ['CO', 'BTN']];
const SAMPLES = Number(process.argv[2] || 1500);

function realization(name, depth) {
  const { hi, lo, type } = classInfo(name);
  if (type === 'pair') return 0.85 + (depth >= 40 ? 0.08 : 0); // set value grows with depth
  let r = depth <= 25 ? 0.66 : 0.72; // shallow stacks: less room to realize equity
  if (type === 'suited') r += 0.12 + (depth >= 40 ? 0.03 : 0);
  const gap = hi - lo - 1;
  r += gap === 0 ? 0.05 : gap === 1 ? 0.03 : 0;
  if (lo >= 8) r += 0.04;
  if (type === 'offsuit' && lo < 8) r -= 0.08; // dominated offsuit hands do badly multiway
  return r;
}

const rng = seededRng(99);
const out = { meta: { model: 'BB vs open + cold call. 3-way equity x multiway realization vs pot odds; squeeze = top equity + wheel-ace bluffs. See scripts/build-multiway.mjs.', encoding: 'f/c/r per HAND_CLASSES', flat: FLAT, openSize: OPEN_SIZE }, spots: {} };
const t0 = Date.now();
for (const depth of [25, 40, 60]) {
  const rfi = RFI_SPOTS.find((s) => s.format === 'MTT' && s.depth === depth);
  const flat = [...parseRange(FLAT[depth])];
  for (const [opener, caller] of SPOTS) {
    const openR = [...parseRange(rfi.ranges.find((r) => r.position === opener).range)];
    // caller can't flat hands it would never play from that seat: intersect with its RFI range
    const callerRFI = parseRange(rfi.ranges.find((r) => r.position === caller).range);
    const callR = flat.filter((x) => callerRFI.has(x));
    const A = openR.flatMap(combosOf), B = callR.flatMap(combosOf);
    const eq = HAND_CLASSES.map((cls) => {
      const H = combosOf(cls);
      let share = 0, n = 0, guard = 0;
      while (n < SAMPLES && guard++ < SAMPLES * 20) {
        const h = H[Math.floor(rng() * H.length)], a = A[Math.floor(rng() * A.length)], b = B[Math.floor(rng() * B.length)];
        const used = new Set([...h, ...a, ...b]);
        if (used.size < 6) continue;
        const board = [];
        while (board.length < 5) { const c = Math.floor(rng() * 52); if (!used.has(c)) { used.add(c); board.push(c); } }
        const vh = evaluate([...h, ...board]), va = evaluate([...a, ...board]), vb = evaluate([...b, ...board]);
        const best = Math.max(vh, va, vb);
        if (vh === best) share += 1 / [vh, va, vb].filter((v) => v === best).length;
        n++;
      }
      return share / n;
    });
    const s = OPEN_SIZE[depth];
    const pot = s + s + 0.5 + 1 + 1; // open + call + SB + BB + BB ante
    const toCall = s - 1;
    const need = toCall / (pot + toCall);
    const action = HAND_CLASSES.map((cls, i) => (eq[i] * realization(cls, depth) >= need ? 'c' : 'f'));
    // squeeze value
    const order = [...HAND_CLASSES.keys()].sort((a, b) => eq[b] - eq[a]);
    let c3 = 0;
    for (const a of order) { if (c3 >= 0.045 * 1326) break; action[a] = 'r'; c3 += comboCount(HAND_CLASSES[a]); }
    for (const bl of ['A5s', 'A4s', 'A3s', 'A2s']) { if (c3 >= 0.06 * 1326) break; const i = HAND_CLASSES.indexOf(bl); if (action[i] !== 'r') { action[i] = 'r'; c3 += 4; } }
    const pct = (ch) => +(HAND_CLASSES.reduce((t, nm, a) => t + (action[a] === ch ? comboCount(nm) : 0), 0) / 13.26).toFixed(1);
    out.spots[`${depth}-${opener}-${caller}`] = { depth, opener, caller, openSize: s, pot, toCall, need: +need.toFixed(4), actions: action.join(''), eq: eq.map((x) => +x.toFixed(3)), callerRange: callR, callPct: pct('c'), squeezePct: pct('r'), foldPct: pct('f') };
    console.log(depth, opener, caller, 'need', (need * 100).toFixed(1), 'call', pct('c'), 'squeeze', pct('r'), 'fold', pct('f'), `${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
}
writeFileSync(new URL('../src/data/multiway.json', import.meta.url), JSON.stringify(out));
