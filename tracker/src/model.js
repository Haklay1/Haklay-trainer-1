// Session Tracker data model: pure functions, no DOM, so they can be tested in Node.
//
// A session is one sitting: a cash game, a one-day tournament, or one day or flight of a longer one.
// { id, type: 'mtt' | 'cash', status: 'live' | 'done', start, end (ISO strings),
//   venue, name, stakes, bb (cash big blind size), buyIn (default amount for a re-entry or top-up),
//   field, finish (tournaments), notes, breaks: [{ start, end }],
//   tType: 'standard' | 'bounty' | 'mystery',
//   eventId (shared by every day and flight of one tournament), day (label, e.g. '1A' or 'Day 2'),
//   stage: 'flight' | 'day' (a day played on from a bag), outcome: 'busted' | 'bagged' | 'cashed' | null,
//   bagged (chips), eventClosed (true when a bag will not be played on),
//   moodStart, moodEnd (from MOODS), ratings: [from RATINGS],
//   money: [{ id, kind, amount, at, note }],
//   stacks: [{ id, at, chips, bb, level, left (players left), avg (average stack) }],
//   hands: [{ id, at, pos, cards, stackBB, text, result, tags, flag, reviewed, lesson }]   notes on key hands,
//   log: [{ id, at, pos, hand, action, result, amount, villain, note }]                   hand-by-hand log,
//   players: [{ id, at, name, seat, type, styles, note }],
//   table: { size, me, seats: { [seat number]: id of an entry in players } } }

export const COST_KINDS = ['buyin', 'reentry', 'rebuy', 'addon', 'topup'];
export const ENTRY_KINDS = ['buyin', 'reentry', 'rebuy'];
export const RETURN_KINDS = ['prize', 'bounty', 'cashout'];
export const EXPENSE_KINDS = ['expense'];
export const KIND_LABEL = {
  buyin: 'Buy-in', reentry: 'Re-entry', rebuy: 'Rebuy', addon: 'Add-on', topup: 'Top-up',
  prize: 'Prize', bounty: 'Bounty', cashout: 'Cash-out', expense: 'Expense',
};
export const T_TYPES = { standard: 'Standard', bounty: 'Bounty', mystery: 'Mystery bounty' };
export const MOODS = ['Tired', 'Off', 'Neutral', 'Good', 'Focused', 'Pumped', 'Tilted'];
export const RATINGS = ['Played well', 'Played badly', 'Tilted', 'Grinded', 'Ran hot', 'Ran cold', 'Bad beat', 'Cooler', 'Deep run', 'Normal bust', 'Left early'];
export const PLAYER_TYPES = ['Maniac', 'LAG', 'TAG', 'Nit', 'Fish'];
export const PLAYER_STYLES = ['Calling station', 'Passive', 'Aggressive', 'Limps a lot', 'Regular', 'Recreational'];
export const HAND_TAGS = ['Open', 'BB defense', '3-bet pot', 'Shove or fold', 'Call a shove', 'Squeeze', 'Multiway',
  'C-bet', 'River decision', 'Bluff', 'Hero call', 'Bubble / ICM', 'Cooler', 'Bad beat', 'Tilt'];

// Seats in the order they act before the flop, for a table of 2 to 10 players.
const EARLY = ['UTG', 'UTG+1', 'UTG+2', 'UTG+3'];
const LATE = ['LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
export const TABLE_SIZES = [2, 3, 4, 5, 6, 7, 8, 9, 10];
export function positions(size = 9) {
  const k = Math.min(10, Math.max(2, Math.round(+size) || 9));
  return k <= 6 ? LATE.slice(6 - k) : [...EARLY.slice(0, k - 6), ...LATE];
}
// The button moves one seat, so everyone acts one place earlier next hand and UTG becomes the big blind.
export function nextPosition(pos, size) {
  const list = positions(size);
  const i = list.indexOf(pos);
  return i < 0 ? '' : list[(i - 1 + list.length) % list.length];
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const num = (v) => (Number.isFinite(+v) ? +v : 0);
const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
const ms = (iso) => Date.parse(iso);

const blank = () => ({ field: null, finish: null, notes: '', breaks: [], tType: 'standard', eventId: null, day: '', stage: 'flight', outcome: null,
  bagged: null, eventClosed: false, moodStart: '', moodEnd: '', ratings: [], money: [], stacks: [], hands: [], log: [], players: [] });
const tableFor = (type) => ({ size: type === 'cash' ? 8 : 9, me: null, seats: {} });
// Sessions saved by an earlier version lack the newer fields.
export function normalize(s) {
  const out = { ...blank(), end: null, venue: '', name: '', stakes: '', bb: null, buyIn: 0, ...s };
  if (!out.table) out.table = tableFor(out.type);
  return out;
}

export function newSession({ type = 'mtt', venue = '', name = '', stakes = '', bb = null, buyIn = 0, start = new Date().toISOString(), status = 'live',
  entryKind = 'buyin', entry = buyIn, ...rest } = {}) {
  const s = { ...blank(), id: uid(), type, status, start, end: null, venue, name, stakes, bb: bb ? num(bb) : null, buyIn: num(buyIn), table: tableFor(type), ...rest };
  if (num(entry) > 0) s.money.push({ id: uid(), kind: entryKind, amount: num(entry), at: start, note: '' });
  return s;
}

// ---------- one session ----------
const sumKinds = (s, kinds) => sum((s.money || []).filter((t) => kinds.includes(t.kind)), (t) => num(t.amount));
export function totals(s) {
  const cost = sumKinds(s, COST_KINDS), ret = sumKinds(s, RETURN_KINDS), expenses = sumKinds(s, EXPENSE_KINDS);
  const entries = (s.money || []).filter((t) => ENTRY_KINDS.includes(t.kind)).length;
  return { cost, ret, expenses, profit: ret - cost, net: ret - cost - expenses, entries };
}

export function breakHours(s, now = Date.now()) {
  return sum(s.breaks || [], (b) => Math.max(0, (b.end ? ms(b.end) : s.end ? ms(s.end) : now) - ms(b.start))) / 3600000;
}
// Time at the table: start to end, less any breaks.
export function hours(s, now = Date.now()) {
  if (!s.start) return 0;
  const end = s.end ? ms(s.end) : (s.status === 'live' ? now : ms(s.start));
  return Math.max(0, (end - ms(s.start)) / 3600000 - breakHours(s, now));
}
export const onBreak = (s) => (s.breaks || []).find((b) => !b.end) || null;
// Hours since the last break ended, or since the start.
export function sinceBreak(s, now = Date.now()) {
  if (onBreak(s)) return 0;
  const last = Math.max(ms(s.start), ...(s.breaks || []).map((b) => ms(b.end)));
  return Math.max(0, (now - last) / 3600000);
}

// Where a cash session stands now: the last stack logged, plus top-ups since, against what went in.
export function cashNow(s) {
  const last = [...(s.stacks || [])].sort((a, b) => ms(a.at) - ms(b.at)).at(-1);
  if (!last) return null;
  const since = sum((s.money || []).filter((t) => t.kind === 'topup' && ms(t.at) > ms(last.at)), (t) => num(t.amount));
  const t = totals(s);
  return num(last.chips) + since + t.ret - t.cost;
}
// eventCost: what the whole tournament has cost so far, across its flights.
export function limitAlert(s, limits = {}, eventCost = totals(s).cost) {
  if (s.type === 'mtt') return num(limits.mttMax) > 0 && eventCost >= num(limits.mttMax) ? { kind: 'mtt', at: eventCost, limit: num(limits.mttMax) } : null;
  const v = cashNow(s);
  if (v == null) return null;
  if (num(limits.stopLoss) > 0 && v <= -num(limits.stopLoss)) return { kind: 'loss', at: v, limit: num(limits.stopLoss) };
  if (num(limits.stopWin) > 0 && v >= num(limits.stopWin)) return { kind: 'win', at: v, limit: num(limits.stopWin) };
  return null;
}

// ---------- results: a tournament with all its flights and days, or one cash session ----------
export const eventKey = (s) => s.eventId || s.id;
export function results(sessions) {
  const map = new Map();
  for (const s of [...sessions].sort((a, b) => ms(a.start) - ms(b.start))) {
    const k = s.type === 'mtt' ? eventKey(s) : s.id;
    (map.get(k) || map.set(k, []).get(k)).push(s);
  }
  return [...map].map(([id, ss]) => {
    const first = ss[0], last = ss[ss.length - 1];
    const t = ss.map(totals);
    const pick = (f) => ss.map((s) => s[f]).filter((v) => v != null && v !== '').at(-1) ?? null;
    const r = { id, type: first.type, sessions: ss, first, last, start: first.start, date: last.start,
      venue: pick('venue') || '', name: pick('name') || '', stakes: first.stakes, bb: first.bb, tType: first.tType || 'standard',
      cost: sum(t, (x) => x.cost), ret: sum(t, (x) => x.ret), profit: sum(t, (x) => x.profit), expenses: sum(t, (x) => x.expenses), net: sum(t, (x) => x.net),
      entries: sum(t, (x) => x.entries), hours: sum(ss, (s) => hours(s)), field: pick('field'), finish: pick('finish'),
      mood: last.moodStart || '', ratings: [...new Set(ss.flatMap((s) => s.ratings || []))] };
    const entry = ss.flatMap((s) => s.money).find((m) => ENTRY_KINDS.includes(m.kind));
    r.buyIn = num(entry?.amount) || num(first.buyIn);
    r.cashed = r.type === 'mtt' && ss.some((s) => sumKinds(s, ['prize']) > 0);
    r.live = ss.some((s) => s.status === 'live');
    // A bag counts until a later day is played from it.
    const lastDay = ss.filter((s) => s.stage === 'day').at(-1);
    const bags = ss.filter((s) => s.outcome === 'bagged' && (!lastDay || ms(s.start) >= ms(lastDay.start)));
    r.closed = ss.some((s) => s.eventClosed);
    r.bag = r.type === 'mtt' && !r.closed && !r.cashed && bags.length ? Math.max(...bags.map((s) => num(s.bagged))) : null;
    r.open = r.live || r.bag != null;
    return r;
  });
}
export const nextDayLabel = (r) => `Day ${Math.max(2, ...r.sessions.map((s) => +(/day\s*(\d+)/i.exec(s.day)?.[1] || 0) + 1))}`;
export function nextFlightLabel(r) {
  const used = r.sessions.map((s) => /1\s*([a-z])$/i.exec(s.day || '')?.[1]).filter(Boolean).map((c) => c.toUpperCase().charCodeAt(0));
  return `Day 1${String.fromCharCode(Math.min(90, used.length ? Math.max(...used) + 1 : 66))}`;
}
// "Day 2", "Day 3"... are played on from a bag; anything else is a starting flight.
export const stageFor = (day) => (!/flight/i.test(day || '') && /(^|\D)([2-9]|\d\d)/.test(day || '') ? 'day' : 'flight');
// Tournaments you can pick up again: a bag to play on, or a multi-flight event you busted lately.
export function continuable(sessions, now = Date.now()) {
  return results(sessions).filter((r) => r.type === 'mtt' && !r.live && !r.closed && !r.cashed
    && (r.bag != null || (r.first.day && r.last.stage === 'flight' && now - ms(r.last.end || r.last.start) < 14 * 86400000)));
}

// ---------- filtering ----------
export const PERIODS = [
  { value: 'all', label: 'All time' }, { value: 'year', label: 'This year' },
  { value: '90', label: 'Last 90 days' }, { value: '30', label: 'Last 30 days' },
];
export function inPeriod(iso, period, now = new Date()) {
  if (period === 'all') return true;
  const t = ms(iso);
  if (period === 'year') return new Date(t).getFullYear() === now.getFullYear();
  return t >= now.getTime() - num(period) * 86400000;
}
// Finished results only: a tournament still running (live, or with a bag to play) waits until it ends.
export function filterResults(sessions, { type = 'all', period = 'all', venue = '', tType = 'all' } = {}, now = new Date()) {
  return results(sessions).filter((r) => !r.open
    && (type === 'all' || r.type === type)
    && (tType === 'all' || type === 'cash' || (r.type === 'mtt' && r.tType === tType))
    && (!venue || r.venue === venue) && inPeriod(r.date, period, now))
    .sort((a, b) => ms(a.date) - ms(b.date));
}

// ---------- many results ----------
export function summarize(rs) {
  const all = {
    count: rs.length, sessions: sum(rs, (r) => r.sessions.length), hours: sum(rs, (r) => r.hours),
    cost: sum(rs, (r) => r.cost), ret: sum(rs, (r) => r.ret),
    profit: sum(rs, (r) => r.profit), expenses: sum(rs, (r) => r.expenses), net: sum(rs, (r) => r.net),
    winning: rs.filter((r) => r.profit > 0).length,
  };
  all.perHour = all.hours > 0 ? all.profit / all.hours : null;
  all.average = rs.length ? all.profit / rs.length : null;
  all.avgHours = all.sessions ? all.hours / all.sessions : null;
  all.best = rs.reduce((b, r) => (!b || r.profit > b.profit ? r : b), null);
  all.worst = rs.reduce((b, r) => (!b || r.profit < b.profit ? r : b), null);
  // Current streak: consecutive wins or losses, newest first; a break-even result ends it.
  let streak = 0;
  for (const r of [...rs].reverse()) {
    const d = Math.sign(r.profit);
    if (!d || (streak && Math.sign(streak) !== d)) break;
    streak += d;
  }
  all.streak = streak;

  const t = rs.filter((r) => r.type === 'mtt');
  const withField = t.filter((r) => num(r.field) > 0 && num(r.finish) > 0);
  const mtt = {
    count: t.length, entries: sum(t, (r) => Math.max(1, r.entries)),
    cost: sum(t, (r) => r.cost), ret: sum(t, (r) => r.ret), profit: sum(t, (r) => r.profit), hours: sum(t, (r) => r.hours),
    cashes: t.filter((r) => r.cashed).length,
    biggest: t.reduce((best, r) => (r.ret > (best?.ret ?? 0) ? r : best), null),
    avgFinishPct: withField.length ? (100 * sum(withField, (r) => num(r.finish) / num(r.field))) / withField.length : null,
  };
  mtt.roi = mtt.cost > 0 ? (100 * mtt.profit) / mtt.cost : null;
  mtt.itm = mtt.count ? (100 * mtt.cashes) / mtt.count : null;
  mtt.avgCost = mtt.count ? mtt.cost / mtt.count : null;

  const c = rs.filter((r) => r.type === 'cash');
  const withBB = c.filter((r) => num(r.bb) > 0 && r.hours > 0);
  const cash = {
    count: c.length, hours: sum(c, (r) => r.hours), profit: sum(c, (r) => r.profit), cost: sum(c, (r) => r.cost),
    bbWon: sum(withBB, (r) => r.profit / num(r.bb)), bbHours: sum(withBB, (r) => r.hours),
  };
  cash.perHour = cash.hours > 0 ? cash.profit / cash.hours : null;
  cash.bbPerHour = cash.bbHours > 0 ? cash.bbWon / cash.bbHours : null;

  // Running total, for the profit chart, plus the deepest drop from a peak.
  let run = 0, peak = 0, drawdown = 0;
  const curve = rs.map((r) => { run += r.profit; peak = Math.max(peak, run); drawdown = Math.max(drawdown, peak - run); return { t: ms(r.date), v: run, r, d: r.profit }; });
  all.drawdown = drawdown;
  return { all, mtt, cash, curve };
}

// keyFn may return one key or several (a result can carry more than one rating). Empty keys are left out unless a fallback is given.
export function groupBy(rs, keyFn, fallback = null) {
  const map = new Map();
  for (const r of rs) for (const k0 of [keyFn(r)].flat()) {
    const k = k0 || fallback;
    if (!k) continue;
    const g = map.get(k) || { key: k, count: 0, profit: 0, hours: 0, cost: 0 };
    g.count++; g.profit += r.profit; g.cost += r.cost; g.hours += r.hours;
    map.set(k, g);
  }
  return [...map.values()];
}
export function monthKey(r) { const d = new Date(r.date); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
export const levelKey = (r) => (r.type === 'cash' ? (r.stakes ? `Cash ${r.stakes}` : 'Cash') : `Buy-in ${Math.round(r.buyIn || r.cost)}`);

// ---------- hand-by-hand log ----------
export const ACTIONS = ['Fold', 'Check', 'Limp', 'Call', 'Raise', '3-bet', 'All-in'];
const VOLUNTARY = ['Limp', 'Call', 'Raise', '3-bet', 'All-in'];
const RAISES = ['Raise', '3-bet', 'All-in'];
export const played = (x) => VOLUNTARY.includes(x.action);
const share = (list, f) => (list.length ? (100 * list.filter(f).length) / list.length : null);
// The logs of several sessions as one list, each hand with its session and, in cash games, its signed result.
export const logOf = (sessions) => sessions.flatMap((s) => (s.log || []).map((x) => ({ ...x, sid: s.id,
  money: s.type === 'cash' && num(x.amount) > 0 && (x.result === 'Won' || x.result === 'Lost') ? (x.result === 'Lost' ? -1 : 1) * num(x.amount) : null })));
// EP, MP and LP come from PocketTrack.
const POS_ORDER = [...EARLY, 'EP', 'MP', 'LJ', 'HJ', 'LP', 'CO', 'BTN', 'SB', 'BB'];
export function handStats(log) {
  const count = (list, f) => list.filter(f).length;
  const row = (list) => ({ n: list.length, played: count(list, played), folded: count(list, (x) => x.action === 'Fold'),
    vpip: share(list, played), pfr: share(list, (x) => RAISES.includes(x.action)),
    won: count(list, (x) => x.result === 'Won'), lost: count(list, (x) => x.result === 'Lost'),
    money: sum(list, (x) => num(x.money)), moneyOf: count(list, (x) => x.money != null) });
  const split = (key) => { const map = {}; for (const x of log) if (x[key]) (map[x[key]] ||= []).push(x); return Object.entries(map).map(([k, list]) => [k, row(list)]); };
  const calls = count(log, (x) => x.action === 'Call');
  const at = (p) => (POS_ORDER.indexOf(p) + 1) || 99;
  return { ...row(log), threeBet: share(log, (x) => x.action === '3-bet'), af: calls ? count(log, (x) => RAISES.includes(x.action)) / calls : null,
    byPos: split('pos').map(([pos, r]) => ({ pos, ...r })).sort((x, y) => at(x.pos) - at(y.pos)), classes: Object.fromEntries(split('hand')) };
}
const RANKS = 'AKQJT98765432';
// 13 by 13 grid: pairs on the diagonal, suited above it, offsuit below.
export const HAND_GRID = [...RANKS].map((a, r) => [...RANKS].map((b, c) => (r === c ? a + b : r < c ? `${a}${b}s` : `${b}${a}o`)));

// ---------- bankroll ----------
export const newBankroll = () => ({ start: null, since: null, tx: [], goal: null, stopLoss: null, stopWin: null, mttMax: null, ruleCash: 20, ruleMtt: 100 });
// Balance over time. Only sessions that began on or after the starting date count, so older history is not added twice.
export function bankrollCurve(sessions, b) {
  if (b.start == null) return [];
  const since = b.since ? ms(b.since) : 0;
  const moves = [
    ...b.tx.map((t) => ({ t: ms(t.at), d: t.kind === 'withdraw' ? -num(t.amount) : num(t.amount), label: t.note || (t.kind === 'withdraw' ? 'Withdrawal' : 'Deposit') })),
    ...sessions.filter((s) => ms(s.start) >= since).map((s) => ({ t: ms(s.end || s.start), d: totals(s).net, label: s.name || s.venue || (s.type === 'mtt' ? 'Tournament' : 'Cash game') })),
  ].sort((x, y) => x.t - y.t);
  let v = num(b.start);
  return [{ t: since || (moves[0]?.t ?? 0), v, d: 0, label: 'Starting bankroll' }, ...moves.map((m) => ({ ...m, v: (v += m.d) }))];
}
export const balance = (sessions, b) => bankrollCurve(sessions, b).at(-1)?.v ?? null;
// How many buy-ins the bankroll covers at each level you play.
export function cover(sessions, b, bal) {
  const map = new Map();
  for (const r of results(sessions)) {
    if (!(r.buyIn > 0)) continue;
    const k = levelKey(r);
    const g = map.get(k) || { key: k, type: r.type, total: 0, n: 0 };
    g.total += r.buyIn; g.n++; map.set(k, g);
  }
  return [...map.values()].map((g) => {
    const buyIn = g.total / g.n, rule = num(g.type === 'mtt' ? b.ruleMtt : b.ruleCash) || 1, n = Math.floor(Math.max(0, bal) / buyIn);
    return { key: g.key, type: g.type, buyIn, n, rule, level: n >= rule ? 'ok' : n >= rule / 2 ? 'thin' : 'over' };
  }).sort((x, y) => x.type.localeCompare(y.type) || x.buyIn - y.buyIn);
}

// Tags on hand notes, counted across sessions: what keeps coming up.
export function tagCounts(sessions) {
  const map = new Map();
  for (const s of sessions) for (const hnd of s.hands || []) for (const t of hnd.tags || []) {
    const g = map.get(t) || { tag: t, n: 0, flagged: 0, result: 0 };
    g.n++; if (hnd.flag) g.flagged++; g.result += num(hnd.result);
    map.set(t, g);
  }
  return [...map.values()].sort((a, b) => b.n - a.n);
}

// Player notes from every session, grouped by name (case and spacing ignored), newest first.
// imported: players carried over from another app, with no session of their own.
export const playerKey = (name) => (name || '').trim().toLowerCase().replace(/\s+/g, ' ');
export function playerBook(sessions, imported = []) {
  const map = new Map();
  const add = (p, session) => {
    const key = playerKey(p.name);
    if (!key) return;
    const g = map.get(key) || { key, name: p.name.trim(), notes: [], styles: new Set() };
    g.notes.push({ ...p, session });
    (p.styles || []).forEach((x) => g.styles.add(x));
    map.set(key, g);
  };
  for (const s of sessions) for (const p of s.players || []) add(p, s);
  for (const p of imported) add(p, null);
  return [...map.values()].map((g) => {
    const notes = g.notes.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return { ...g, styles: [...g.styles], notes, type: notes.find((x) => x.type)?.type || '' };
  })
    .sort((a, b) => Date.parse(b.notes[0].at) - Date.parse(a.notes[0].at));
}

// Stack in big blinds over a session, for the stack chart.
export function stackSeries(s) {
  return (s.stacks || []).map((x) => {
    const bb = num(x.bb) || num(s.bb);
    return { t: Date.parse(x.at), chips: num(x.chips), bb: bb > 0 ? num(x.chips) / bb : null, level: x.level, left: x.left ?? null, avg: x.avg ?? null };
  }).sort((a, b) => a.t - b.t);
}

// ---------- validation of restored backups ----------
export function validBackup(obj) {
  return !!obj && obj.app === 'session-tracker' && Array.isArray(obj.sessions) && obj.sessions.every((s) => s && s.id && s.start && Array.isArray(s.money));
}
