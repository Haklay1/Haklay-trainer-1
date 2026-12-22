import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseCards as C } from '../src/engine/cards.js';

globalThis.fetch = async (url) => ({ json: async () => JSON.parse(await readFile(fileURLToPath(url), 'utf8')) });
const { loadData } = await import('../src/trainer/strategy.js');
const { analyzeHand, handFlow, streetStatus, drawsOf, preflopPot } = await import('../src/trainer/analyze.js');
await loadData();

test('preflop verdicts follow the charts', () => {
  const r = analyzeHand({ table: 9, stack: 25, heroPos: 'BTN', hero: C('Ah5h'), pre: { kind: 'folded', action: 'allin', response: 'fold' } });
  assert.equal(r.decisions[0].verdict, 'good');
  const bad = analyzeHand({ table: 9, stack: 40, heroPos: 'UTG', hero: C('7c2d'), pre: { kind: 'folded', action: 'raise', size: 2.3, response: 'fold' } });
  assert.equal(bad.decisions[0].verdict, 'mistake');
  const aa = analyzeHand({ table: 9, stack: 40, heroPos: 'UTG', hero: C('AsAd'), pre: { kind: 'folded', action: 'fold' } });
  assert.equal(aa.decisions[0].verdict, 'mistake');
});

test('calling an all-in uses the Nash calling chart', () => {
  const r = analyzeHand({ table: 6, stack: 12, heroPos: 'BB', hero: C('KcTd'), pre: { kind: 'allin', opener: 'BTN', action: 'call' },
    streets: [{ board: C('2c7d9h') }, { board: C('Js') }, { board: C('4c') }], shown: { BTN: C('As3s') } });
  assert.equal(r.decisions[0].verdict, 'good');
  assert.match(r.result, /lost at showdown/);
});

test('postflop: folding with the price to call is flagged, and pot tracking is right', () => {
  const hand = { table: 9, stack: 40, heroPos: 'CO', hero: C('KhQh'), pre: { kind: 'folded', action: 'raise', size: 2.2, response: 'call', responder: 'BB' },
    streets: [{ board: C('Qd7c2h'), actions: [{ who: 'BB', act: 'check' }, { who: 'CO', act: 'bet', to: 3 }, { who: 'BB', act: 'call' }] },
      { board: C('9s'), actions: [{ who: 'BB', act: 'bet', to: 6 }, { who: 'CO', act: 'call' }] },
      { board: C('3h'), actions: [{ who: 'BB', act: 'bet', to: 18 }, { who: 'CO', act: 'fold' }] }] };
  const r = analyzeHand(hand);
  assert.equal(preflopPot(9, { CO: 2.2, BB: 2.2 }), 5.9);
  const river = r.decisions.at(-1);
  assert.equal(river.played, 'fold');
  assert.equal(river.verdict, 'mistake');
  assert.ok(Math.abs(river.need - 18 / (5.9 + 6 + 12 + 18 + 18)) < 1e-9);
  assert.equal(r.result, 'You folded.');
});

test('street status finds who acts and when betting closes', () => {
  const P = ['BB', 'CO'];
  assert.equal(streetStatus(P, []).next, 'BB');
  assert.equal(streetStatus(P, [{ who: 'BB', act: 'check' }]).next, 'CO');
  assert.ok(streetStatus(P, [{ who: 'BB', act: 'check' }, { who: 'CO', act: 'check' }]).closed);
  const s = streetStatus(P, [{ who: 'BB', act: 'check' }, { who: 'CO', act: 'bet', to: 3 }]);
  assert.equal(s.next, 'BB'); assert.equal(s.toCall, 3);
  assert.equal(streetStatus(P, [{ who: 'BB', act: 'check' }, { who: 'CO', act: 'bet', to: 3 }, { who: 'BB', act: 'raise', to: 9 }]).next, 'CO');
  const three = ['BB', 'LJ', 'BTN'];
  assert.equal(streetStatus(three, [{ who: 'BB', act: 'check' }, { who: 'LJ', act: 'bet', to: 3 }, { who: 'BTN', act: 'call' }]).next, 'BB');
  assert.ok(streetStatus(P, [{ who: 'BB', act: 'allin' }, { who: 'CO', act: 'call' }], { BB: 30, CO: 30 }).closed);
});

test('hand flow detects an all-in runout', () => {
  const f = handFlow({ table: 9, stack: 40, heroPos: 'CO', hero: C('KhQh'), pre: { kind: 'folded', action: 'raise', size: 2.2, response: 'call', responder: 'BB' },
    streets: [{ board: C('Qd7c2h'), actions: [{ who: 'BB', act: 'check' }, { who: 'CO', act: 'bet', to: 2 }, { who: 'BB', act: 'allin' }, { who: 'CO', act: 'call' }] }] });
  assert.ok(f.runout); assert.equal(f.runoutFrom, 1);
  assert.ok(Math.abs(f.pot - 81.5) < 1e-9);
});

test('every preflop scenario analyzes without errors', () => {
  const hands = [
    { table: 9, stack: 60, heroPos: 'BB', hero: C('9h8h'), pre: { kind: 'raise', opener: 'HJ', openSize: 2.2, action: 'call' } },
    { table: 9, stack: 40, heroPos: 'HJ', hero: C('AsJd'), pre: { kind: 'raise', opener: 'UTG', openSize: 2.3, action: '3bet', size: 8, response: 'call', responder: 'UTG' } },
    { table: 9, stack: 40, heroPos: 'BB', hero: C('7s7d'), pre: { kind: 'raisecall', opener: 'LJ', caller: 'BTN', openSize: 2.3, action: 'call' } },
    { table: 6, stack: 25, heroPos: 'SB', hero: C('QsJs'), pre: { kind: 'raisecall', opener: 'HJ', caller: 'BTN', openSize: 2, action: 'squeeze', size: 9, response: 'call', responder: 'BTN' } },
    { table: 8, stack: 15, heroPos: 'SB', hero: C('Kd4d'), pre: { kind: 'folded', action: 'limp', response: 'call', responder: 'BB' } },
    { table: 9, stack: 100, heroPos: 'BTN', hero: C('6s5s'), pre: { kind: 'folded', action: 'raise', size: 2.5, response: 'call', responder: 'SB' } },
  ];
  for (const h of hands) {
    h.streets = [{ board: C('Kc8d3h'), actions: [] }];
    const r = analyzeHand(h, { iterations: 1500 });
    assert.ok(r.decisions.length >= 1);
    assert.ok(['good', 'ok', 'mistake'].includes(r.decisions[0].verdict));
    assert.ok(r.streets.every((s) => s.equity == null || (s.equity >= 0 && s.equity <= 1)));
  }
});

test('draw detection', () => {
  assert.equal(drawsOf(C('9h8h'), C('Th7h2c')).outs, 15);
  assert.equal(drawsOf(C('As5d'), C('4c3h9s')).label, 'gutshot straight draw');
  assert.equal(drawsOf(C('KdQd'), C('JsTc2h')).label, 'open-ended straight draw');
  assert.equal(drawsOf(C('KdQd'), C('JsTc2h9c8h')).outs, 0);
});

test('postflop board plans follow the published patterns', async () => {
  const { flopPlan, bucketOf } = await import('../src/trainer/postflop.js');
  const { openStrategy, defenseStrategy } = await import('../src/trainer/strategy.js');
  const { HAND_CLASSES } = await import('../src/engine/hands.js');
  const o = openStrategy({ table: 9, depth: 40, position: 'CO' }), d = defenseStrategy({ table: 9, depth: 40, opener: 'CO' });
  const OR = HAND_CLASSES.filter((n) => o.action[n] === 'raise'), CR = HAND_CLASSES.filter((n) => d.action[n] === 'call');
  const plan = (b) => flopPlan(OR, CR, C(b));
  assert.equal(plan('Kc7d2s').plan, 'small-often');
  assert.equal(plan('Ah8d3c').size, 'small');
  assert.equal(plan('KhJh7d').plan, 'big-polar');
  assert.equal(plan('6d5c4h').plan, 'check-more');
  assert.equal(plan('Kh9h5h').plan, 'check-more');
  assert.equal(plan('4d2c2s').size, 'small');
  assert.equal(bucketOf(C('AsAd'), C('Kc7d2s')).b, 'strong');
  assert.equal(bucketOf(C('7s7d'), C('Kc7d2s')).b, 'nutted');
  assert.equal(bucketOf(C('9h8h'), C('Th7h2c')).b, 'draw');
  assert.equal(bucketOf(C('Kd5c'), C('Kc7d2s')).b, 'medium');
  assert.equal(bucketOf(C('4s3s'), C('Kc9d7h')).b, 'air');
});

test('exploit mode changes answers the expected way', async () => {
  const { DRILLS } = await import('../src/trainer/drills.js');
  const { withSeed } = await import('../src/trainer/seed.js');
  const run = (id, opponent, n = 25) => Array.from({ length: n }, (_, i) => withSeed(1000 + i, () => DRILLS[id].make({ table: 9, stacks: [40], opponent })))
    .map((q) => q.grade(q.options[0].id).correctIds);
  // Never bluff a calling station on the river.
  assert.ok(run('river', 'station').every((ids) => !(ids.length === 1 && ids[0] === 'bluff')));
  // Against a nit, c-betting is almost always right.
  const nit = run('cbet', 'nit');
  assert.ok(nit.filter((ids) => ids.includes('bet')).length >= nit.length * 0.9);
  // Mixed mode tags each question with a player type.
  const q = withSeed(7, () => DRILLS.facecbet.make({ table: 9, stacks: [40], opponent: 'mixed' }));
  assert.ok(['balanced', 'station', 'nit', 'aggro'].includes(q.tags.at(-1)));
});
