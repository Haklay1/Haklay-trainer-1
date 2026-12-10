// Card representation: integer 0..51. rank = c >> 2 (0 = deuce .. 12 = ace), suit = c & 3.
export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs';
export const SUIT_SYMBOLS = { c: '♣', d: '♦', h: '♥', s: '♠' };

export const rankOf = (c) => c >> 2;
export const suitOf = (c) => c & 3;
export const makeCard = (rank, suit) => (rank << 2) | suit;

export function parseCard(str) {
  const r = RANKS.indexOf(str[0].toUpperCase());
  const s = SUITS.indexOf(str[1].toLowerCase());
  if (r < 0 || s < 0) throw new Error(`Bad card: ${str}`);
  return makeCard(r, s);
}

export function parseCards(str) {
  const clean = str.replace(/[\s,]/g, '');
  const out = [];
  for (let i = 0; i < clean.length; i += 2) out.push(parseCard(clean.slice(i, i + 2)));
  return out;
}

export const cardToString = (c) => RANKS[rankOf(c)] + SUITS[suitOf(c)];

export function fullDeck() {
  return Array.from({ length: 52 }, (_, i) => i);
}

// Fisher-Yates shuffle with an injectable RNG for reproducible tests.
export function shuffle(arr, rng = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Small seeded PRNG (mulberry32).
export function seededRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
