// The 169 starting-hand classes and range notation ("22+, A2s+, KTo+, 76s").
import { RANKS, makeCard } from './cards.js';

// Class index layout matches the usual 13x13 grid: row i, col j with rank index
// 12 - i (ace first). Diagonal = pairs, upper-right = suited, lower-left = offsuit.
export const GRID_SIZE = 13;

export function classAt(row, col) {
  const hi = 12 - Math.min(row, col);
  const lo = 12 - Math.max(row, col);
  if (row === col) return RANKS[hi] + RANKS[hi];
  return RANKS[hi] + RANKS[lo] + (row < col ? 's' : 'o');
}

export const HAND_CLASSES = [];
for (let r = 0; r < 13; r++) for (let c = 0; c < 13; c++) HAND_CLASSES.push(classAt(r, c));
export const CLASS_INDEX = Object.fromEntries(HAND_CLASSES.map((h, i) => [h, i]));

export function classInfo(name) {
  const hi = RANKS.indexOf(name[0]);
  const lo = RANKS.indexOf(name[1]);
  const type = hi === lo ? 'pair' : name[2] === 's' ? 'suited' : 'offsuit';
  return { hi, lo, type };
}

export const comboCount = (name) => {
  const { type } = classInfo(name);
  return type === 'pair' ? 6 : type === 'suited' ? 4 : 12;
};

// All concrete two-card combos for a class.
export function combosOf(name) {
  const { hi, lo, type } = classInfo(name);
  const out = [];
  if (type === 'pair') {
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) out.push([makeCard(hi, a), makeCard(hi, b)]);
  } else if (type === 'suited') {
    for (let s = 0; s < 4; s++) out.push([makeCard(hi, s), makeCard(lo, s)]);
  } else {
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b) out.push([makeCard(hi, a), makeCard(lo, b)]);
  }
  return out;
}

// Class name for two concrete cards.
export function classOfCards(c1, c2) {
  let r1 = c1 >> 2, r2 = c2 >> 2;
  if (r1 < r2) [r1, r2] = [r2, r1];
  if (r1 === r2) return RANKS[r1] + RANKS[r1];
  return RANKS[r1] + RANKS[r2] + ((c1 & 3) === (c2 & 3) ? 's' : 'o');
}

// Parse range notation into a Set of class names.
// Supports: "AA", "AKs", "AKo", "AK" (both), "22+", "A2s+", "KTo+", "77-55", "A5s-A2s".
export function parseRange(text) {
  const set = new Set();
  for (const raw of text.split(',')) {
    const tok = raw.trim();
    if (!tok) continue;
    if (tok.includes('-')) {
      const [a, b] = tok.split('-').map((t) => t.trim());
      const A = classInfo(a), B = classInfo(b);
      const suffix = a.length > 2 ? a[2] : '';
      if (A.type === 'pair') {
        for (let r = B.hi; r <= A.hi; r++) set.add(RANKS[r] + RANKS[r]);
      } else {
        for (let r = B.lo; r <= A.lo; r++) addNonPair(set, A.hi, r, suffix);
      }
    } else if (tok.endsWith('+')) {
      const base = tok.slice(0, -1);
      const I = classInfo(base);
      const suffix = base.length > 2 ? base[2] : '';
      if (I.type === 'pair') {
        for (let r = I.hi; r <= 12; r++) set.add(RANKS[r] + RANKS[r]);
      } else {
        for (let r = I.lo; r < I.hi; r++) addNonPair(set, I.hi, r, suffix);
      }
    } else {
      const I = classInfo(tok);
      if (I.type === 'pair') set.add(tok.slice(0, 2));
      else addNonPair(set, I.hi, I.lo, tok.length > 2 ? tok[2] : '');
    }
  }
  return set;
}

function addNonPair(set, hi, lo, suffix) {
  const base = RANKS[hi] + RANKS[lo];
  if (suffix !== 'o') set.add(base + 's');
  if (suffix !== 's') set.add(base + 'o');
}

// Percentage of all 1326 combos covered by a set (or map name -> frequency 0..1).
export function rangePercent(range) {
  let combos = 0;
  if (range instanceof Set) for (const h of range) combos += comboCount(h);
  else for (const [h, f] of Object.entries(range)) combos += comboCount(h) * f;
  return (combos / 1326) * 100;
}

// Compact notation from a set of classes (for display / data files).
export function formatRange(set) {
  const parts = [];
  // Pairs
  let run = [];
  const flushPairs = () => {
    if (!run.length) return;
    const top = run[0], bot = run[run.length - 1];
    if (top === 12 && run.length > 1) parts.push(RANKS[bot] + RANKS[bot] + '+');
    else if (run.length > 1) parts.push(RANKS[top] + RANKS[top] + '-' + RANKS[bot] + RANKS[bot]);
    else parts.push(RANKS[top] + RANKS[top]);
    run = [];
  };
  for (let r = 12; r >= 0; r--) {
    if (set.has(RANKS[r] + RANKS[r])) run.push(r);
    else flushPairs();
  }
  flushPairs();
  for (const sfx of ['s', 'o']) {
    for (let hi = 12; hi >= 1; hi--) {
      let lrun = [];
      const flush = () => {
        if (!lrun.length) return;
        const top = lrun[0], bot = lrun[lrun.length - 1];
        const n = (lo) => RANKS[hi] + RANKS[lo] + sfx;
        if (top === hi - 1 && lrun.length > 1) parts.push(n(bot) + '+');
        else if (lrun.length > 1) parts.push(n(top) + '-' + n(bot));
        else parts.push(n(top));
        lrun = [];
      };
      for (let lo = hi - 1; lo >= 0; lo--) {
        if (set.has(RANKS[hi] + RANKS[lo] + sfx)) lrun.push(lo);
        else flush();
      }
      flush();
    }
  }
  return parts.join(', ');
}
