// Equity calculation: exact enumeration when the remaining board is small,
// Monte Carlo otherwise. Supports any number of players with known hands,
// and hand-vs-range via combo sampling.
import { evaluate } from './evaluator.js';
import { combosOf } from './hands.js';

function remainingDeck(dead) {
  const used = new Uint8Array(52);
  for (const c of dead) used[c] = 1;
  const out = [];
  for (let c = 0; c < 52; c++) if (!used[c]) out.push(c);
  return out;
}

// Score one runout. Returns per-player share of the pot (ties split).
function scoreBoard(hands, board, shares) {
  let best = -1, winners = 0;
  const vals = new Array(hands.length);
  for (let i = 0; i < hands.length; i++) {
    const v = evaluate([hands[i][0], hands[i][1], ...board]);
    vals[i] = v;
    if (v > best) { best = v; winners = 1; } else if (v === best) winners++;
  }
  for (let i = 0; i < hands.length; i++) if (vals[i] === best) shares[i] += 1 / winners;
}

// hands: array of [c1, c2]; board: 0..5 cards.
// Returns { equities: number[], samples, exact }.
export function equityVsHands(hands, board = [], { iterations = 20000, rng = Math.random } = {}) {
  const deck = remainingDeck([...hands.flat(), ...board]);
  const need = 5 - board.length;
  const shares = new Array(hands.length).fill(0);
  let samples = 0;

  // Exact enumeration up to 2 missing cards (turn+river: ~990 runouts).
  if (need <= 2) {
    if (need === 0) { scoreBoard(hands, board, shares); samples = 1; }
    else if (need === 1) {
      for (const c of deck) { scoreBoard(hands, [...board, c], shares); samples++; }
    } else {
      for (let i = 0; i < deck.length; i++)
        for (let j = i + 1; j < deck.length; j++) { scoreBoard(hands, [...board, deck[i], deck[j]], shares); samples++; }
    }
    return { equities: shares.map((s) => s / samples), samples, exact: true };
  }

  const d = deck.slice();
  for (let it = 0; it < iterations; it++) {
    // Partial Fisher-Yates: draw `need` cards.
    for (let k = 0; k < need; k++) {
      const j = k + Math.floor(rng() * (d.length - k));
      const t = d[k]; d[k] = d[j]; d[j] = t;
    }
    scoreBoard(hands, board.concat(d.slice(0, need)), shares);
    samples++;
  }
  return { equities: shares.map((s) => s / samples), samples, exact: false };
}

// Hero hand vs a villain range (Set or array of class names, or {class: weight}).
export function equityVsRange(hero, range, board = [], { iterations = 20000, rng = Math.random } = {}) {
  const dead = new Set([...hero, ...board]);
  const weighted = [];
  const entries = range instanceof Set || Array.isArray(range)
    ? [...range].map((h) => [h, 1])
    : Object.entries(range);
  for (const [cls, w] of entries) {
    if (w <= 0) continue;
    for (const combo of combosOf(cls)) {
      if (!dead.has(combo[0]) && !dead.has(combo[1])) weighted.push([combo, w]);
    }
  }
  if (!weighted.length) return { equity: NaN, samples: 0 };
  const total = weighted.reduce((a, [, w]) => a + w, 0);
  const deckAll = remainingDeck([...hero, ...board]);
  const need = 5 - board.length;
  let share = 0, samples = 0;
  for (let it = 0; it < iterations; it++) {
    // Pick villain combo by weight.
    let x = rng() * total, k = 0;
    while (x > weighted[k][1] && k < weighted.length - 1) { x -= weighted[k][1]; k++; }
    const vill = weighted[k][0];
    const d = deckAll.filter((c) => c !== vill[0] && c !== vill[1]);
    for (let m = 0; m < need; m++) {
      const j = m + Math.floor(rng() * (d.length - m));
      const t = d[m]; d[m] = d[j]; d[j] = t;
    }
    const full = board.concat(d.slice(0, need));
    const h = evaluate([hero[0], hero[1], ...full]);
    const v = evaluate([vill[0], vill[1], ...full]);
    share += h > v ? 1 : h === v ? 0.5 : 0;
    samples++;
  }
  return { equity: share / samples, samples };
}

// Pot odds helpers.
export const requiredEquity = (toCall, potBeforeCall) => toCall / (potBeforeCall + toCall);
// Count outs that improve hero to beat a known villain hand on the next card.
export function countOuts(hero, villain, board) {
  const deck = remainingDeck([...hero, ...villain, ...board]);
  const outs = [];
  for (const c of deck) {
    const b = [...board, c];
    const h = evaluate([...hero, ...b]);
    const v = evaluate([...villain, ...b]);
    if (h > v) outs.push(c);
  }
  return outs;
}
