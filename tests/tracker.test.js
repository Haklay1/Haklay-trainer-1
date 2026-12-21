import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSession, totals, hours, summarize, filterSessions, groupBy, levelKey, tagCounts, playerBook, stackSeries, validBackup, uid } from '../tracker/src/model.js';
import { sessionsCsv, detailCsv, summaryText, summaryHtml, backupJson, money } from '../tracker/src/export.js';

const at = (d, h = 19) => new Date(Date.UTC(2026, 11, d, h)).toISOString();
function mtt(day, { buyIn = 100, rebuys = 0, prize = 0, bounty = 0, field = 100, finish = 50 } = {}) {
  const s = newSession({ type: 'mtt', venue: 'Club A', name: 'Deepstack', buyIn, start: at(day), status: 'done' });
  for (let i = 0; i < rebuys; i++) s.money.push({ id: uid(), kind: 'rebuy', amount: buyIn, at: at(day, 20) });
  if (prize) s.money.push({ id: uid(), kind: 'prize', amount: prize, at: at(day, 23) });
  if (bounty) s.money.push({ id: uid(), kind: 'bounty', amount: bounty, at: at(day, 21) });
  Object.assign(s, { end: at(day, 23), field, finish });
  return s;
}
function cash(day, { buyIn = 200, topup = 0, out = 0, bb = 2, venue = 'Club B' } = {}) {
  const s = newSession({ type: 'cash', venue, stakes: '1/2', bb, buyIn, start: at(day, 18), status: 'done' });
  if (topup) s.money.push({ id: uid(), kind: 'topup', amount: topup, at: at(day, 19) });
  s.money.push({ id: uid(), kind: 'cashout', amount: out, at: at(day, 22) });
  s.end = at(day, 22);
  return s;
}

test('session totals: costs, returns, expenses', () => {
  const s = mtt(1, { rebuys: 2, prize: 500, bounty: 50 });
  s.money.push({ id: uid(), kind: 'addon', amount: 40, at: at(1, 21) }, { id: uid(), kind: 'expense', amount: 30, at: at(1, 21) });
  const t = totals(s);
  assert.equal(t.cost, 340); assert.equal(t.ret, 550); assert.equal(t.profit, 210); assert.equal(t.expenses, 30); assert.equal(t.net, 180); assert.equal(t.entries, 3);
  assert.equal(hours(s), 4);
});

test('summary: ROI, ITM, cash win rates, drawdown', () => {
  const ss = [mtt(1, { prize: 400, field: 80, finish: 5 }), mtt(2), mtt(3, { rebuys: 1 }), cash(4, { out: 300 }), cash(5, { topup: 100, out: 0 })];
  const { all, mtt: m, cash: c, curve } = summarize(ss);
  assert.equal(m.count, 3); assert.equal(m.cost, 400); assert.equal(m.ret, 400); assert.equal(m.roi, 0);
  assert.equal(m.cashes, 1); assert.equal(Math.round(m.itm), 33); assert.equal(m.avgBuyIn, 100);
  assert.equal(m.biggest.ret, 400);
  assert.equal(c.count, 2); assert.equal(c.profit, 100 - 300); assert.equal(c.hours, 8); assert.equal(c.perHour, -25);
  assert.equal(c.bbPerHour, -12.5);
  assert.equal(all.profit, -200); assert.equal(curve.at(-1).v, -200);
  // Running: +300, +200, 0, +100, -200 -> deepest drop from the +300 peak is 500.
  assert.equal(all.drawdown, 500);
});

test('filters skip live sessions and respect type, venue and period', () => {
  const live = newSession({ type: 'mtt', buyIn: 50 });
  const ss = [mtt(1), cash(2), live];
  assert.equal(filterSessions(ss, {}).length, 2);
  assert.equal(filterSessions(ss, { type: 'cash' }).length, 1);
  assert.equal(filterSessions(ss, { venue: 'Club A' }).length, 1);
  assert.equal(filterSessions(ss, { period: '30' }, new Date(Date.UTC(2027, 5, 1))).length, 0);
  assert.equal(filterSessions(ss, { period: 'year' }, new Date(Date.UTC(2026, 11, 20))).length, 2);
});

test('groups, tags, player book and stack series', () => {
  const a = mtt(1), b = cash(2, { out: 250 });
  assert.deepEqual(groupBy([a, b], levelKey).map((g) => g.key).sort(), ['Buy-in 100', 'Cash 1/2']);
  a.hands.push({ id: 'h1', at: at(1, 20), tags: ['BB defense', 'Bubble / ICM'], flag: true, result: -20 });
  b.hands.push({ id: 'h2', at: at(2, 20), tags: ['BB defense'], flag: false, result: 30 });
  const tc = tagCounts([a, b]);
  assert.equal(tc[0].tag, 'BB defense'); assert.equal(tc[0].n, 2); assert.equal(tc[0].flagged, 1);
  a.players.push({ id: 'p1', at: at(1, 20), name: 'Moshe', styles: ['Loose'], note: 'limps' });
  b.players.push({ id: 'p2', at: at(2, 20), name: ' moshe ', styles: ['Passive'], note: 'calls down' });
  const pb = playerBook([a, b]);
  assert.equal(pb.length, 1); assert.equal(pb[0].notes.length, 2); assert.deepEqual(pb[0].styles.sort(), ['Loose', 'Passive']);
  a.stacks.push({ id: 's1', at: at(1, 20), chips: 30000, bb: 1000 }, { id: 's2', at: at(1, 21), chips: 20000, bb: 2000 });
  assert.deepEqual(stackSeries(a).map((x) => x.bb), [30, 10]);
});

test('exports: CSV columns, formula-safe text, summary and backup', () => {
  const a = mtt(1, { prize: 400 }), b = cash(2, { out: 150 });
  a.notes = '=HYPERLINK("x")';
  const csv = sessionsCsv([b, a]).trim().split('\r\n');
  assert.equal(csv.length, 3);
  assert.ok(csv[0].startsWith('date,start,end,hours,type'));
  assert.ok(csv[1].includes('tournament'), 'sorted by date');
  assert.ok(csv[1].endsWith(`"'=HYPERLINK(""x"")"`), csv[1]);
  assert.match(csv[2], /,-50,0,-50,/);
  a.hands.push({ id: 'h', at: at(1, 20), pos: 'BTN', cards: 'AKo', text: 'jam, called', tags: ['Shove or fold'], flag: true });
  assert.ok(detailCsv([a, b]).includes('BTN,AKo'));
  const filter = { type: 'all', period: 'all' };
  assert.match(summaryText([a, b], filter, '$'), /Net result: \+\$250 over 2 sessions/);
  const html = summaryHtml([a, b], filter, '$');
  assert.ok(html.startsWith('<!DOCTYPE html>') && html.includes('ROI') && html.includes('<svg'));
  const back = JSON.parse(backupJson({ sessions: [a, b], settings: { currency: '$' } }));
  assert.ok(validBackup(back)); assert.ok(!validBackup({ sessions: [] }));
  assert.equal(money(-1234.5, '€'), '−€1,235'); assert.equal(money(12.5, '$', { sign: true }), '+$12.5');
});
