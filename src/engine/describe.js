// Human-readable hand names and board texture facts.
import { rankOf, suitOf } from './cards.js';
import { evaluate, categoryOf, CATEGORY } from './evaluator.js';

const NAMES = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'];
const PLURAL = ['Deuces', 'Threes', 'Fours', 'Fives', 'Sixes', 'Sevens', 'Eights', 'Nines', 'Tens', 'Jacks', 'Queens', 'Kings', 'Aces'];
const ranksOf = (v) => [16, 12, 8, 4, 0].map((s) => (v >> s) & 15);

export function describeHand(value) {
  const cat = categoryOf(value);
  const [a, b] = ranksOf(value);
  switch (cat) {
    case CATEGORY.STRAIGHT_FLUSH: return a === 12 ? 'Royal flush' : `${NAMES[a]}-high straight flush`;
    case CATEGORY.QUADS: return `Four ${PLURAL[a]}`;
    case CATEGORY.FULL_HOUSE: return `${PLURAL[a]} full of ${PLURAL[b]}`;
    case CATEGORY.FLUSH: return `${NAMES[a]}-high flush`;
    case CATEGORY.STRAIGHT: return `${NAMES[a]}-high straight`;
    case CATEGORY.TRIPS: return `Three ${PLURAL[a]}`;
    case CATEGORY.TWO_PAIR: return `${PLURAL[a]} and ${PLURAL[b]}`;
    case CATEGORY.PAIR: return `Pair of ${PLURAL[a]}`;
    default: return `${NAMES[a]} high`;
  }
}

// The best possible hand(s) on a board, with the hole cards that make it.
export function nutsOn(board) {
  const used = new Set(board);
  const results = [];
  for (let x = 0; x < 52; x++) {
    if (used.has(x)) continue;
    for (let y = x + 1; y < 52; y++) {
      if (used.has(y)) continue;
      results.push({ hole: [x, y], value: evaluate([x, y, ...board]) });
    }
  }
  results.sort((p, q) => q.value - p.value);
  // Distinct descriptions in strength order.
  const ladder = [];
  const seen = new Set();
  for (const r of results) {
    const d = describeHand(r.value);
    if (!seen.has(d)) { seen.add(d); ladder.push({ description: d, value: r.value, example: r.hole }); }
  }
  return ladder;
}

export function boardTexture(board) {
  const flop = board.slice(0, 3);
  const suits = [0, 0, 0, 0];
  for (const c of flop) suits[suitOf(c)]++;
  const maxSuit = Math.max(...suits);
  const suitTexture = maxSuit === 3 ? 'Monotone' : maxSuit === 2 ? 'Two-tone' : 'Rainbow';
  const ranks = flop.map(rankOf);
  const paired = new Set(ranks).size < ranks.length;
  // Straight possible with two hole cards: some 5-rank window contains 3 distinct board ranks.
  const rs = new Set(ranks.map((r) => r + 1)); // shift so ace-low = 0
  if (ranks.includes(12)) rs.add(0);
  let maxInWindow = 0;
  for (let lo = 0; lo <= 9; lo++) {
    let n = 0;
    for (let r = lo; r < lo + 5; r++) if (rs.has(r)) n++;
    maxInWindow = Math.max(maxInWindow, n);
  }
  const straightPossible = maxInWindow >= 3;
  const connectivity = paired ? 'Paired' : straightPossible ? 'Connected' : 'Disconnected';
  const high = Math.max(...ranks);
  return { suitTexture, paired, straightPossible, connectivity, high, label: `${suitTexture}, ${connectivity.toLowerCase()}` };
}
