// Range builder quiz: paint a range on a blank grid, scored against the chart.
import { HAND_CLASSES, comboCount, rangePercent } from '../engine/hands.js';
import { TABLE_POSITIONS, openStrategy, defenseStrategy } from './strategy.js';

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Returns { target: Set, mixed: Set, title, prompt, tags }.
export function builderSpot(settings) {
  const table = settings.table;
  const seats = TABLE_POSITIONS[table];
  const deep = settings.stacks.filter((d) => d >= 25);
  const kind = deep.length && Math.random() < 0.3 ? 'defend' : 'open';
  if (kind === 'defend') {
    const depth = pick(deep);
    const opener = pick(seats.slice(0, -1));
    const st = defenseStrategy({ table, depth, opener });
    const target = new Set(HAND_CLASSES.filter((n) => st.action[n] !== 'fold'));
    return {
      kind, depth, target, mixed: new Set(), actions: st.action,
      title: `BB defense vs ${opener} · ${depth}bb`,
      prompt: `Paint every hand the big blind continues with (call or ${depth <= 25 ? 'all-in' : '3-bet'}) against a ${opener} open at ${depth}bb.`,
      tags: [`defend ${depth}bb vs ${opener}`],
    };
  }
  const depth = pick(settings.stacks);
  const position = pick(seats.slice(0, -1));
  const st = openStrategy({ table, depth, position });
  const target = new Set(HAND_CLASSES.filter((n) => st.action[n] !== 'fold'));
  const mixed = new Set(st.freq ? HAND_CLASSES.filter((n) => st.freq[n] > 0.1 && st.freq[n] < 0.9) : []);
  const verb = depth <= 20 ? 'shoves all-in' : 'opens';
  return {
    kind, depth, target, mixed, actions: st.action, freq: st.freq,
    title: `${position} ${depth <= 20 ? 'shove' : 'open'} · ${depth}bb`,
    prompt: `Folded to you in the ${position} at ${depth}bb. Paint every hand that ${verb}.`,
    tags: [`${depth}bb ${position}`],
  };
}

// Combo-weighted score. Mixed hands count as right either way.
export function scoreBuild(spot, painted) {
  let hit = 0, miss = 0, extra = 0;
  const missed = [], extras = [];
  for (const n of HAND_CLASSES) {
    if (spot.mixed.has(n)) continue;
    const w = comboCount(n), inT = spot.target.has(n), inP = painted.has(n);
    if (inT && inP) hit += w;
    else if (inT) { miss += w; missed.push(n); }
    else if (inP) { extra += w; extras.push(n); }
  }
  const union = hit + miss + extra;
  const score = union ? hit / union : 1;
  return {
    score, missed, extras, correct: score >= 0.85,
    targetPct: rangePercent(spot.target), paintedPct: rangePercent(painted),
  };
}
