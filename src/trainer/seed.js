// Reproducible questions: run a drill generator with Math.random swapped for a seeded RNG,
// so a stored seed rebuilds exactly the same hand for review and replay.
import { seededRng } from '../engine/cards.js';
export const newSeed = () => (Math.random() * 4294967296) >>> 0;
export function withSeed(seed, fn) {
  const orig = Math.random;
  Math.random = seededRng(seed);
  try { return fn(); } finally { Math.random = orig; }
}
