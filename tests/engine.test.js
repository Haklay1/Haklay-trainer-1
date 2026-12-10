import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards, seededRng } from '../src/engine/cards.js';
import { evaluate, categoryOf, CATEGORY } from '../src/engine/evaluator.js';
import { parseRange, rangePercent, formatRange, HAND_CLASSES, combosOf } from '../src/engine/hands.js';
import { equityVsHands, equityVsRange, requiredEquity, countOuts } from '../src/engine/equity.js';
import { icm } from '../src/engine/icm.js';

const ev = (s) => evaluate(parseCards(s));
const cat = (s) => categoryOf(ev(s));

test('categories', () => {
  assert.equal(cat('AsKsQsJsTs2c3d'), CATEGORY.STRAIGHT_FLUSH);
  assert.equal(cat('As2s3s4s5s9c9d'), CATEGORY.STRAIGHT_FLUSH);
  assert.equal(cat('AsAcAdAh2c3d4h'), CATEGORY.QUADS);
  assert.equal(cat('AsAcAdKhKc3d4h'), CATEGORY.FULL_HOUSE);
  assert.equal(cat('AsAcAdKhKcKd4h'), CATEGORY.FULL_HOUSE);
  assert.equal(cat('As9s5s3s2sKdQh'), CATEGORY.FLUSH);
  assert.equal(cat('Ad2c3h4s5c9dKh'), CATEGORY.STRAIGHT);
  assert.equal(cat('7d7c7h2s5cJdKh'), CATEGORY.TRIPS);
  assert.equal(cat('7d7c2h2s5c5dKh'), CATEGORY.TWO_PAIR);
  assert.equal(cat('7d7c2h3s5cJdKh'), CATEGORY.PAIR);
  assert.equal(cat('7d8c2h3s5cJdKh'), CATEGORY.HIGH_CARD);
});

test('ordering and kickers', () => {
  assert.ok(ev('AsKs2d3c7h') > ev('AsQs2d3c7h'));
  assert.ok(ev('6s5s4d3c2h') > ev('As2s3d4c5h'), '6-high straight beats wheel');
  assert.ok(ev('KdKc7h7s2c') > ev('KhKs7d7c2s') === false);
  assert.equal(ev('KdKc7h7s2c'), ev('KhKs7d7c2s'));
  // Two pair with three pairs: best two pairs + best kicker.
  assert.ok(ev('AsAd9c9d4c4d8h') > ev('AsAd9c9d4c4d3h'));
  assert.ok(ev('AsAd9c9d4c4d8h') === ev('AsAd9c9dQc4d8h') === false);
});

test('range parsing', () => {
  assert.equal(HAND_CLASSES.length, 169);
  assert.equal(parseRange('22+').size, 13);
  assert.deepEqual([...parseRange('ATs+')].sort(), ['AJs', 'AKs', 'AQs', 'ATs']);
  assert.equal(parseRange('AK').size, 2);
  assert.deepEqual([...parseRange('77-55')].sort(), ['55', '66', '77']);
  assert.deepEqual([...parseRange('A5s-A2s')].sort(), ['A2s', 'A3s', 'A4s', 'A5s']);
  assert.ok(Math.abs(rangePercent(parseRange('22+')) - (78 / 1326) * 100) < 1e-9);
  const r = parseRange('22+, A2s+, KTo+, 76s');
  assert.deepEqual(parseRange(formatRange(r)), r);
  assert.equal(combosOf('AKo').length, 12);
});

test('exact equities', () => {
  // AA vs KK preflop ~ 81.9% (well-known). Monte Carlo with seed.
  const r = equityVsHands([parseCards('AsAh'), parseCards('KsKh')], [], { iterations: 60000, rng: seededRng(1) });
  assert.ok(Math.abs(r.equities[0] - 0.82) < 0.01, r.equities[0]);
  // Flop: exact enumeration.
  const f = equityVsHands([parseCards('AhKh'), parseCards('QcQd')], parseCards('2h7h9s'));
  assert.ok(f.exact);
  assert.ok(Math.abs(f.equities.reduce((a, b) => a + b) - 1) < 1e-9);
  // Coin flip AKo vs QQ ~ 43%
  const cf = equityVsHands([parseCards('AsKd'), parseCards('QhQc')], [], { iterations: 60000, rng: seededRng(2) });
  assert.ok(Math.abs(cf.equities[0] - 0.43) < 0.01, cf.equities[0]);
});

test('range equity and pot odds', () => {
  const e = equityVsRange(parseCards('AsAd'), parseRange('22+, AK'), [], { iterations: 20000, rng: seededRng(3) });
  assert.ok(e.equity > 0.75 && e.equity < 0.9, e.equity);
  assert.equal(requiredEquity(50, 100), 1 / 3);
  // Flush draw has 9 outs vs overpair (excluding none that pair the board for villain-full).
  const outs = countOuts(parseCards('AhKh'), parseCards('QcQd'), parseCards('2h7h9s5c'));
  assert.equal(outs.length, 15); // 9 hearts + 3 aces + 3 kings
});

test('ICM', () => {
  const eq = icm([5000, 3000, 2000], [50, 30, 20]);
  assert.ok(Math.abs(eq.reduce((a, b) => a + b) - 100) < 1e-9);
  assert.ok(eq[0] < 50 && eq[0] > 38);
  const same = icm([1, 1, 1], [60, 40]);
  for (const x of same) assert.ok(Math.abs(x - 100 / 3) < 1e-9);
});

test('stats summary', async () => {
  const { summarize, seatOf } = await import('../src/trainer/stats.js');
  assert.equal(seatOf('open', '40bb UTG+1'), 'UTG+1');
  assert.equal(seatOf('pushfold', 'call SB vs BTN'), 'SB');
  assert.equal(seatOf('pushfold', 'shove CO'), 'CO');
  assert.equal(seatOf('defend', '40bb vs CO'), 'BB');
  assert.equal(seatOf('squeeze', '40bb HJ+BTN'), 'BB');
  assert.equal(seatOf('potodds', '50% pot bet'), null);
  const now = new Date(2026, 11, 9, 12);
  const t = (d) => new Date(2026, 11, d, 10).getTime();
  const hist = [
    { t: t(7), drill: 'open', correct: true, tags: ['40bb UTG'] },
    { t: t(8), drill: 'open', correct: false, tags: ['15bb BTN'] },
    { t: t(9), drill: 'potodds', correct: true, tags: ['33% pot bet'] },
  ];
  const s = summarize(hist, now);
  assert.equal(s.streak, 3);
  assert.equal(s.days.at(-1).n, 1);
  assert.deepEqual(s.bySeat.map((x) => x.key), ['UTG', 'BTN']);
  assert.deepEqual(s.byStack.map((x) => x.key), ['15bb or less', '40bb']);
});
