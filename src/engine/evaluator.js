// 5- to 7-card hand evaluator. Returns an integer where higher is better:
// (category << 20) | kicker bits (five 4-bit ranks, most significant first).
import { rankOf, suitOf } from './cards.js';

export const CATEGORY = {
  HIGH_CARD: 0,
  PAIR: 1,
  TWO_PAIR: 2,
  TRIPS: 3,
  STRAIGHT: 4,
  FLUSH: 5,
  FULL_HOUSE: 6,
  QUADS: 7,
  STRAIGHT_FLUSH: 8,
};

export const CATEGORY_NAMES = [
  'High card', 'One pair', 'Two pair', 'Three of a kind', 'Straight',
  'Flush', 'Full house', 'Four of a kind', 'Straight flush',
];

// Highest straight in a 13-bit rank mask, or -1. Returns the top rank index.
function straightHigh(mask) {
  for (let top = 12; top >= 4; top--) {
    const need = 0x1f << (top - 4);
    if ((mask & need) === need) return top;
  }
  // Wheel: A-2-3-4-5
  if ((mask & 0x100f) === 0x100f) return 3;
  return -1;
}

function pack(cat, ranks) {
  let v = cat;
  for (let i = 0; i < 5; i++) v = (v << 4) | (ranks[i] ?? 0);
  return v;
}

// Top n set bits of a mask, highest first.
function topBits(mask, n, exclude = 0) {
  const out = [];
  for (let r = 12; r >= 0 && out.length < n; r--) {
    if (mask & (1 << r) && !(exclude & (1 << r))) out.push(r);
  }
  return out;
}

export function evaluate(cards) {
  const counts = new Array(13).fill(0);
  const suitMasks = [0, 0, 0, 0];
  const suitCounts = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cards) {
    const r = rankOf(c), s = suitOf(c);
    counts[r]++;
    suitMasks[s] |= 1 << r;
    suitCounts[s]++;
    mask |= 1 << r;
  }

  // Flush / straight flush
  for (let s = 0; s < 4; s++) {
    if (suitCounts[s] >= 5) {
      const sf = straightHigh(suitMasks[s]);
      if (sf >= 0) return pack(CATEGORY.STRAIGHT_FLUSH, [sf]);
      // Quads and full houses are checked first below, so ordering stays correct.
      break;
    }
  }

  const quads = [], trips = [], pairs = [];
  for (let r = 12; r >= 0; r--) {
    if (counts[r] === 4) quads.push(r);
    else if (counts[r] === 3) trips.push(r);
    else if (counts[r] === 2) pairs.push(r);
  }

  if (quads.length) {
    const q = quads[0];
    return pack(CATEGORY.QUADS, [q, topBits(mask, 1, 1 << q)[0]]);
  }
  if (trips.length >= 2 || (trips.length && pairs.length)) {
    const t = trips[0];
    const p = trips.length >= 2 ? Math.max(trips[1], pairs[0] ?? -1) : pairs[0];
    return pack(CATEGORY.FULL_HOUSE, [t, p]);
  }
  for (let s = 0; s < 4; s++) {
    if (suitCounts[s] >= 5) return pack(CATEGORY.FLUSH, topBits(suitMasks[s], 5));
  }
  const st = straightHigh(mask);
  if (st >= 0) return pack(CATEGORY.STRAIGHT, [st]);
  if (trips.length) {
    const t = trips[0];
    return pack(CATEGORY.TRIPS, [t, ...topBits(mask, 2, 1 << t)]);
  }
  if (pairs.length >= 2) {
    const [p1, p2] = pairs;
    return pack(CATEGORY.TWO_PAIR, [p1, p2, topBits(mask, 1, (1 << p1) | (1 << p2))[0]]);
  }
  if (pairs.length) {
    const p = pairs[0];
    return pack(CATEGORY.PAIR, [p, ...topBits(mask, 3, 1 << p)]);
  }
  return pack(CATEGORY.HIGH_CARD, topBits(mask, 5));
}

export const categoryOf = (value) => value >> 20;
export const describe = (value) => CATEGORY_NAMES[categoryOf(value)];
