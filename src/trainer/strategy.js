// Strategy lookups shared by charts and drills.
import { RFI_SPOTS } from '../data/ranges.js';
import { HAND_CLASSES, parseRange } from '../engine/hands.js';

export const TABLE_POSITIONS = {
  9: ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  8: ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  6: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
};
// With a big blind ante, a spot depends only on how many players are left behind,
// so smaller tables reuse the 9-handed seat with the same number behind.
export function nineMaxSeat(table, position) {
  const seats = TABLE_POSITIONS[table];
  const behind = seats.length - 1 - seats.indexOf(position);
  const nine = TABLE_POSITIONS[9];
  return nine[nine.length - 1 - behind];
}

let nash = null, defense = null, multiway = null;
export async function loadData() {
  const base = new URL('../data/', import.meta.url);
  [nash, defense, multiway] = await Promise.all([
    fetch(new URL('pushfold-nash.json', base)).then((r) => r.json()),
    fetch(new URL('defense.json', base)).then((r) => r.json()),
    fetch(new URL('multiway.json', base)).then((r) => r.json()),
  ]);
  return { nash, defense, multiway };
}
export const getNash = () => nash;
export const getMultiway = () => multiway;

const decodeNash = (str) => Object.fromEntries(HAND_CLASSES.map((n, i) => [n, str[i] === 'a' ? 1 : Number(str[i]) / 10]));

export function pushFold({ table, depth, ante = 'bb-ante', position }) {
  const sol = nash.solutions[`${table}-${ante}-${depth}`];
  return decodeNash(sol.push[position]);
}
export function callShove({ table, depth, ante = 'bb-ante', shover, caller }) {
  const sol = nash.solutions[`${table}-${ante}-${depth}`];
  return decodeNash(sol.call[`${caller} vs ${shover}`]);
}

// Opening strategy for a seat: returns { action: name -> 'raise'|'jam'|'fold', meta }.
export function openStrategy({ format = 'MTT', table, depth, position }) {
  const out = {};
  if (format === 'MTT' && depth <= 20) {
    const freq = pushFold({ table, depth, position });
    for (const n of HAND_CLASSES) out[n] = freq[n] >= 0.5 ? 'jam' : 'fold';
    return { action: out, freq, source: 'selfNash', openSize: 'All-in', label: `${depth}bb push/fold Nash` };
  }
  const spot = RFI_SPOTS.find((s) => s.format === format && s.depth === depth);
  const seat = format === 'MTT' ? nineMaxSeat(table, position) : position;
  const r = spot.ranges.find((x) => x.position === seat);
  const raise = parseRange(r.range), jam = parseRange(r.jam || '');
  for (const n of HAND_CLASSES) out[n] = raise.has(n) ? 'raise' : jam.has(n) ? 'jam' : 'fold';
  return { action: out, spot, range: r, openSize: spot.openSize, label: spot.label, seat };
}

// Big blind defense vs an open: name -> 'fold'|'call'|'3bet'.
export function defenseStrategy({ table, depth, opener }) {
  const seat = nineMaxSeat(table, opener);
  const d = defense.spots[`${depth}-${seat}`];
  const map = { f: 'fold', c: 'call', r: '3bet' };
  return { action: Object.fromEntries(HAND_CLASSES.map((n, i) => [n, map[d.actions[i]]])), stats: d, seat };
}

// Big blind vs an open and a cold call. Returns name -> 'fold'|'call'|'squeeze'.
export function squeezeSpots() { return Object.values(multiway.spots); }
export function squeezeStrategy({ depth, opener, caller }) {
  const d = multiway.spots[`${depth}-${opener}-${caller}`];
  const map = { f: 'fold', c: 'call', r: 'squeeze' };
  return { action: Object.fromEntries(HAND_CLASSES.map((n, i) => [n, map[d.actions[i]]])), eq: Object.fromEntries(HAND_CLASSES.map((n, i) => [n, d.eq[i]])), stats: d };
}
