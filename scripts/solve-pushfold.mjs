// Push/fold Nash equilibrium solver (chip EV), computed from scratch.
//
// Model: N-handed table, everyone starts with the same stack S (in big blinds).
// Action folds to a player who either shoves all-in or folds. Each later player
// may call or fold. Simplification: once one player calls, everyone behind folds
// (no three-way all-ins). This "single caller" model is standard for push/fold
// tables and differs very little from full multiway solutions, since overcalling
// ranges are tiny. Card removal is exact between shover and caller and ignored
// for players who folded in between.
//
// Method: fictitious play (each iteration every decision point best-responds to
// the opponents' average strategies, then averages are updated).
//
// Output: src/data/pushfold-nash.json
import { readFileSync, writeFileSync } from 'node:fs';

const data = JSON.parse(readFileSync(new URL('../src/data/preflop-equity.json', import.meta.url)));
const N = 169;
const EQ = Float64Array.from(data.equity);
const W = Float64Array.from(data.compat);
const WSUM = new Float64Array(N); // total compatible combos for each hand
for (let a = 0; a < N; a++) { let s = 0; for (let b = 0; b < N; b++) s += W[a * N + b]; WSUM[a] = s; }
const COMBOS = data.classes.map((h) => (h.length === 2 ? 6 : h[2] === 's' ? 4 : 12));

const POSITION_NAMES = {
  9: ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  8: ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  6: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  2: ['SB', 'BB'], // heads-up: SB is the button
};

// ante: { type: 'none' | 'bb' | 'each', amount } in big blinds.
function setup(players, stack, ante) {
  const blinds = new Array(players).fill(0);
  const antes = new Array(players).fill(0);
  blinds[players - 2] = 0.5;
  blinds[players - 1] = 1;
  if (ante.type === 'bb') antes[players - 1] = ante.amount;
  if (ante.type === 'each') antes.fill(ante.amount);
  const live = antes.map((a) => stack - a); // antes are dead and leave the stack
  const deadAntes = antes.reduce((x, y) => x + y, 0);
  const posted = deadAntes + blinds.reduce((x, y) => x + y, 0);
  return { blinds, live, deadAntes, posted };
}

export function solve({ players, stack, ante, iterations = 400 }) {
  const { blinds, live, deadAntes, posted } = setup(players, stack, ante);
  const shovers = [...Array(players - 1).keys()]; // BB can't be first-in
  // Strategy arrays (average) and running sums.
  const push = shovers.map(() => new Float64Array(N).fill(0.5));
  const call = {}; // key `${p}-${c}`
  for (const p of shovers) for (let c = p + 1; c < players; c++) call[`${p}-${c}`] = new Float64Array(N).fill(0.3);

  const potIf = (p, c) => {
    const m = Math.min(live[p], live[c]);
    let others = 0;
    for (let j = 0; j < players; j++) if (j !== p && j !== c) others += blinds[j];
    return { m, pot: deadAntes + others + 2 * m };
  };

  // Probability caller c (with hand range `cs`) calls given shover holds hand a.
  const callProbGiven = (cs, a) => {
    let s = 0;
    for (let b = 0; b < N; b++) s += W[a * N + b] * cs[b];
    return s / WSUM[a];
  };

  const brPush = (p) => {
    const out = new Float64Array(N);
    const ev = new Float64Array(N);
    for (let a = 0; a < N; a++) {
      let reachNoCall = 1, total = 0;
      for (let c = p + 1; c < players; c++) {
        const cs = call[`${p}-${c}`];
        const q = callProbGiven(cs, a);
        if (q > 0) {
          // Equity vs c's calling range, card-removal weighted.
          let num = 0, den = 0;
          for (let b = 0; b < N; b++) {
            const w = W[a * N + b] * cs[b];
            num += w * EQ[a * N + b]; den += w;
          }
          const e = num / den;
          const { m, pot } = potIf(p, c);
          const gain = e * pot + (live[p] - m) - (live[p] - blinds[p]);
          total += reachNoCall * q * gain;
        }
        reachNoCall *= 1 - q;
      }
      total += reachNoCall * posted; // everyone folds: win all posted money
      ev[a] = total; // relative to folding (0)
      out[a] = total > 0 ? 1 : 0;
    }
    return { br: out, ev };
  };

  const brCall = (p, c) => {
    // Facing a shove from p, everyone between folded. Shover range weighted by
    // push[p] times the chance players between folded (ignored: card removal there).
    const ps = push[pIndex(p)];
    const out = new Float64Array(N);
    const { m, pot } = potIf(p, c);
    for (let b = 0; b < N; b++) {
      let num = 0, den = 0;
      for (let a = 0; a < N; a++) {
        const w = W[a * N + b] * ps[a];
        num += w * (1 - EQ[a * N + b]); den += w;
      }
      if (den === 0) { out[b] = 0; continue; }
      const e = num / den;
      const gain = e * pot + (live[c] - m) - (live[c] - blinds[c]);
      out[b] = gain > 0 ? 1 : 0;
    }
    return out;
  };
  const pIndex = (p) => p; // shovers are 0..players-2

  for (let it = 1; it <= iterations; it++) {
    const lr = 1 / (it + 1);
    const newPush = shovers.map((p) => brPush(p).br);
    const newCall = {};
    for (const key of Object.keys(call)) {
      const [p, c] = key.split('-').map(Number);
      newCall[key] = brCall(p, c);
    }
    shovers.forEach((p, i) => { for (let a = 0; a < N; a++) push[i][a] += lr * (newPush[i][a] - push[i][a]); });
    for (const key of Object.keys(call)) for (let a = 0; a < N; a++) call[key][a] += lr * (newCall[key][a] - call[key][a]);
  }

  // Final: report averaged strategies, plus EV of shoving per hand.
  const names = POSITION_NAMES[players];
  const result = { push: {}, call: {}, pushEV: {} };
  shovers.forEach((p, i) => {
    result.push[names[p]] = push[i];
    result.pushEV[names[p]] = brPush(p).ev;
  });
  for (const key of Object.keys(call)) {
    const [p, c] = key.split('-').map(Number);
    result.call[`${names[c]} vs ${names[p]}`] = call[key];
  }
  return result;
}

const pct = (strat) => {
  let s = 0;
  for (let a = 0; a < N; a++) s += strat[a] * COMBOS[a];
  return (100 * s) / 1326;
};
// Encode a strategy as 169 chars, 0-9 = frequency in tenths, 'a' = 100%.
const encode = (strat) => Array.from(strat, (f) => (f > 0.95 ? 'a' : String(Math.round(f * 10) === 10 ? 9 : Math.round(f * 10)))).join('');

if (import.meta.url === `file://${process.argv[1]}`) {
  const tables = [9, 8, 6, 2];
  const antes = { 'bb-ante': { type: 'bb', amount: 1 }, 'no-ante': { type: 'none', amount: 0 } };
  const depths = [];
  for (let s = 2; s <= 20; s++) depths.push(s);
  depths.push(25);
  const out = {
    meta: {
      model: 'Chip-EV push/fold Nash equilibrium, equal stacks, single-caller approximation, fictitious play (400 iterations).',
      generated: new Date().toISOString(),
      encoding: '169 chars in HAND_CLASSES order; digit = frequency in tenths, a = always.',
      depths, tables,
    },
    solutions: {},
  };
  const t0 = Date.now();
  for (const players of tables) for (const [anteKey, ante] of Object.entries(antes)) for (const stack of depths) {
    const r = solve({ players, stack, ante });
    const entry = { push: {}, call: {}, pushPct: {}, callPct: {} };
    for (const [k, v] of Object.entries(r.push)) { entry.push[k] = encode(v); entry.pushPct[k] = +pct(v).toFixed(1); }
    for (const [k, v] of Object.entries(r.call)) { entry.call[k] = encode(v); entry.callPct[k] = +pct(v).toFixed(1); }
    out.solutions[`${players}-${anteKey}-${stack}`] = entry;
    console.log(`${players}-max ${anteKey} ${stack}bb  push%`, JSON.stringify(entry.pushPct), `${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  writeFileSync(new URL('../src/data/pushfold-nash.json', import.meta.url), JSON.stringify(out));
}
