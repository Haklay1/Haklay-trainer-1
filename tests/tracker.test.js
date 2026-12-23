import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSession, normalize, totals, hours, results, summarize, filterResults, continuable, groupBy, levelKey, tagCounts, playerBook, stackSeries, validBackup, uid,
  positions, nextPosition, handStats, logOf, HAND_GRID, newBankroll, balance, cover, limitAlert, cashNow, stageFor, nextDayLabel, nextFlightLabel } from '../tracker/src/model.js';
import { isPocketTrack, fromPocketTrack } from '../tracker/src/import.js';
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
  const { all, mtt: m, cash: c, curve } = summarize(results(ss));
  assert.equal(m.count, 3); assert.equal(m.cost, 400); assert.equal(m.ret, 400); assert.equal(m.roi, 0);
  assert.equal(m.cashes, 1); assert.equal(Math.round(m.itm), 33); assert.equal(Math.round(m.avgCost), 133);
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
  assert.equal(filterResults(ss, {}).length, 2);
  assert.equal(filterResults(ss, { type: 'cash' }).length, 1);
  assert.equal(filterResults(ss, { venue: 'Club A' }).length, 1);
  assert.equal(filterResults(ss, { type: 'mtt', tType: 'bounty' }).length, 0);
  assert.equal(filterResults(ss, { period: '30' }, new Date(Date.UTC(2027, 5, 1))).length, 0);
  assert.equal(filterResults(ss, { period: 'year' }, new Date(Date.UTC(2026, 11, 20))).length, 2);
});

test('groups, tags, player book and stack series', () => {
  const a = mtt(1), b = cash(2, { out: 250 });
  assert.deepEqual(groupBy(results([a, b]), levelKey).map((g) => g.key).sort(), ['Buy-in 100', 'Cash 1/2']);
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
  const filter = { type: 'all', period: 'all' }, rs = results([a, b]);
  assert.match(summaryText(rs, filter, '$'), /Net result: \+\$250 over 1 tournament, 1 cash session/);
  const html = summaryHtml(rs, filter, '$');
  assert.ok(html.startsWith('<!DOCTYPE html>') && html.includes('ROI') && html.includes('<svg'));
  const back = JSON.parse(backupJson({ sessions: [a, b], settings: { currency: '$' } }));
  assert.ok(validBackup(back)); assert.ok(!validBackup({ sessions: [] }));
  assert.equal(money(-1234.5, '€'), '−€1,235'); assert.equal(money(12.5, '$', { sign: true }), '+$12.5');
});

// A main event: bust 1A, re-enter and bag 1B, play on.
function mainEvent() {
  const mk = (day, label, extra) => Object.assign(newSession({ type: 'mtt', name: 'Main', venue: 'Casino', buyIn: 1000, start: at(day, 12), status: 'done', day: label, stage: stageFor(label), eventId: 'ev', ...extra }), { end: at(day, 22) });
  const a = mk(1, 'Day 1A', { outcome: 'busted' });
  const b = mk(2, 'Day 1B', { outcome: 'bagged', bagged: 145000, entryKind: 'reentry' });
  const c = mk(4, 'Day 2', { outcome: 'cashed', entry: 0, finish: 41, field: 1850 });
  c.money.push({ id: uid(), kind: 'prize', amount: 6000, at: at(4, 22) });
  return [a, b, c];
}

test('a multi-day tournament counts once and waits for its last day', () => {
  const [a, b, c] = mainEvent();
  const now = Date.parse(at(3));
  assert.equal(continuable([a], now).length, 1, 'busted flight can be re-entered');
  const [open] = continuable([a, b], now);
  assert.equal(open.bag, 145000); assert.equal(open.cost, 2000);
  assert.equal(nextDayLabel(open), 'Day 2'); assert.equal(nextFlightLabel(open), 'Day 1C');
  assert.equal(filterResults([a, b]).length, 0, 'left out while a bag is waiting');
  assert.equal(filterResults([a, { ...b, eventClosed: true }]).length, 1);
  const rs = filterResults([c, a, b]);
  assert.equal(rs.length, 1); assert.equal(continuable([a, b, c], now).length, 0);
  const { mtt: m, all } = summarize(rs);
  assert.equal(m.count, 1); assert.equal(m.entries, 2); assert.equal(m.roi, 200); assert.equal(m.itm, 100); assert.equal(all.sessions, 3); assert.equal(all.hours, 30);
  assert.equal(rs[0].finish, 41);
  const lost = { ...c, outcome: 'busted', money: [] };
  assert.equal(filterResults([a, b, lost])[0].profit, -2000, 'busting day 2 uses up the bag');
  assert.deepEqual(['Day 1A', '1B', 'Day 1', '', 'Flight 2', 'Day 2', '3'].map(stageFor), ['flight', 'flight', 'flight', 'flight', 'flight', 'day', 'day']);
});

test('streak, breaks, and sessions saved by the first version', () => {
  assert.equal(summarize(results([cash(1, { out: 500 }), cash(2), cash(3)])).all.streak, -2);
  const s = cash(1); s.breaks.push({ start: at(1, 19), end: at(1, 20) });
  assert.equal(hours(s), 3);
  const { log, breaks, table, ratings, tType, ...old } = mtt(1);
  assert.equal(summarize(results([normalize(old)])).all.profit, -100); assert.equal(normalize(old).table.size, 9);
});

test('positions and the hand log', () => {
  assert.deepEqual(positions(8), ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
  for (let k = 2; k <= 10; k++) assert.equal(positions(k).length, k);
  assert.equal(nextPosition('BB', 8), 'SB'); assert.equal(nextPosition('BTN', 8), 'CO'); assert.equal(nextPosition('UTG', 8), 'BB');
  assert.equal(new Set(HAND_GRID.flat()).size, 169); assert.equal(HAND_GRID[0][1], 'AKs'); assert.equal(HAND_GRID[1][0], 'AKo');
  const st = handStats([{ pos: 'BTN', hand: 'AKs', action: 'Raise', result: 'Won' }, { pos: 'BTN', hand: null, action: 'Fold' }, { pos: 'BB', hand: '72o', action: 'Check' }, { pos: 'BB', hand: 'AKs', action: 'Call' }]);
  assert.equal(st.vpip, 50); assert.equal(st.pfr, 25); assert.equal(st.won, 1); assert.equal(st.byPos.find((p) => p.pos === 'BTN').vpip, 50); assert.equal(st.classes.AKs.n, 2); assert.equal(st.classes.AKs.played, 2); assert.equal(st.folded, 1); assert.equal(st.af, 1);
  assert.deepEqual(handStats([{ pos: 'MP', action: 'Fold' }, { pos: 'BB', action: 'Fold' }, { pos: 'UTG', action: 'Fold' }]).byPos.map((p) => p.pos), ['UTG', 'MP', 'BB']);
});

test('logged hand money counts in cash games only', () => {
  const c = cash(1), t = mtt(2);
  c.log = [{ id: '1', pos: 'BTN', hand: 'KK', action: 'Raise', result: 'Won', amount: 120 }, { id: '2', pos: 'BTN', hand: 'KK', action: 'Call', result: 'Lost', amount: 200 }, { id: '3', pos: 'BB', hand: 'KK', action: 'Call', result: 'Won', amount: null }];
  t.log = [{ id: '4', pos: 'BTN', hand: 'KK', action: 'All-in', result: 'Won', amount: 50000 }];
  const st = handStats(logOf([c, t]));
  assert.equal(st.money, -80); assert.equal(st.moneyOf, 2); assert.equal(st.classes.KK.won, 3); assert.equal(st.byPos.find((p) => p.pos === 'BB').moneyOf, 0);
});

test('bankroll, cover and limits', () => {
  const b = { ...newBankroll(), start: 5000, since: at(2, 0), stopLoss: 300, stopWin: 400, mttMax: 300 };
  b.tx.push({ id: 'd', at: at(2, 5), kind: 'deposit', amount: 500 }, { id: 'w', at: at(2, 6), kind: 'withdraw', amount: 200 });
  assert.equal(balance([mtt(1), cash(3, { out: 300 })], b), 5400, 'sessions before the start date are left out');
  assert.equal(balance([], newBankroll()), null);
  const cov = cover([mtt(1), cash(3)], b, 5400);
  assert.equal(cov.find((c) => c.type === 'mtt').n, 54); assert.equal(cov.find((c) => c.type === 'mtt').level, 'thin'); assert.equal(cov.find((c) => c.type === 'cash').level, 'ok');
  const s = newSession({ type: 'cash', bb: 3, buyIn: 300, start: at(5, 18) });
  assert.equal(limitAlert(s, b), null, 'no stack logged yet');
  s.stacks.push({ id: 's', at: at(5, 19), chips: 50, bb: 3 }); s.money.push({ id: 't', kind: 'topup', amount: 300, at: at(5, 20) });
  assert.equal(cashNow(s), -250); assert.equal(limitAlert(s, b), null);
  s.stacks.push({ id: 's2', at: at(5, 21), chips: 200, bb: 3 }); assert.equal(limitAlert(s, b).kind, 'loss');
  s.stacks.push({ id: 's3', at: at(5, 22), chips: 1100, bb: 3 }); assert.equal(limitAlert(s, b).kind, 'win');
  assert.equal(limitAlert(mtt(1, { rebuys: 2 }), b).kind, 'mtt');
});

test('PocketTrack import', () => {
  const file = { version: 'v9', sessions: [
    { id: 1, date: '2026-10-03', startTime: at(3, 18), endTime: at(3, 2), type: 'tournament', tournamentType: 'mystery', tournamentName: 'Mystery 400', location: 'Casino', buyIn: 400, startingChips: 40000,
      breakSnapshots: [{ time: at(3, 20), stack: 52000, remainingPlayers: 610, totalEntries: 850, avgStack: 55000 }, { time: at(3, 22), stack: 30000 }],
      addOns: [{ amount: 400, time: at(3, 20), reason: 'Bad Beat' }], cashOut: 1500, bountyWinnings: 250, placement: 12, entrants: 900, tiltStart: 5, tiltEnd: 7, selfRating: ['played-well', 'itm'], tags: ['Cooler', 'Vegas trip'],
      hands: [{ id: 1790000000000, hand: 'AKs', position: 'BTN', action: 'All-In', result: 'Won', amount: 5, villainHand: 'QQ', notes: 'flip' }, { id: 1790000000001, hand: '72o', position: 'MP', action: 'Fold to Raise', result: null, amount: 0 }],
      seats: { 3: { name: 'Hoodie', type: 'lag', notes: '3-bets light', history: [{ name: 'Old Joe', type: 'nit' }] } } },
    { id: 2, date: '2026-10-04', startTime: at(4, 18), endTime: at(4, 22), type: 'cash', location: 'Club', buyIn: 300, addOns: [], cashOut: 0, hands: [], tags: [], selfRating: null }],
  currentSession: null, playerRolodex: [{ name: 'Hoodie', type: 'lag' }, { name: 'Maria', type: 'fish', notes: 'calls wide', lastSeen: at(1) }] };
  assert.ok(isPocketTrack(file)); assert.ok(!isPocketTrack(JSON.parse(backupJson({ sessions: [mtt(1)] }))));
  const { sessions: [t, c], players } = fromPocketTrack(file);
  assert.equal(totals(t).profit, 950); assert.equal(hours(t), 8); assert.equal(t.tType, 'mystery'); assert.equal(t.finish, 12);
  assert.equal(t.moodStart, 'Focused'); assert.equal(t.moodEnd, 'Tilted'); assert.deepEqual(t.ratings, ['Played well', 'Cooler']); assert.match(t.notes, /Vegas trip/);
  assert.deepEqual(t.stacks.map((x) => x.chips), [40000, 52000, 30000]); assert.equal(t.stacks[1].left, 610); assert.equal(t.stacks[1].avg, 55000);
  assert.equal(t.log[0].action, 'All-in'); assert.equal(t.log[1].action, 'Fold'); assert.equal(t.players.length, 2); assert.equal(t.players[0].type, 'LAG');
  assert.equal(totals(c).profit, -300); assert.deepEqual(players.map((p) => p.name), ['Maria']);
  assert.equal(playerBook([t], players).length, 3);
  assert.equal(summarize(results([t, c])).mtt.itm, 100);
  assert.ok(sessionsCsv([t, c]).includes('Mystery bounty')); assert.ok(detailCsv([t]).includes('All-in,Won,QQ'));
});
