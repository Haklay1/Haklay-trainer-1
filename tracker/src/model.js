// Session Tracker data model: pure functions, no DOM, so they can be tested in Node.
//
// A session is one tournament entry or one cash game sitting:
// { id, type: 'mtt' | 'cash', status: 'live' | 'done', start, end (ISO strings),
//   venue, name, stakes, bb (cash big blind size), buyIn (default amount for a rebuy or top-up),
//   field, finish (tournaments), notes,
//   money: [{ id, kind, amount, at, note }],
//   stacks: [{ id, at, chips, bb, level }],
//   hands: [{ id, at, pos, cards, stackBB, text, result, tags, flag, reviewed, lesson }],
//   players: [{ id, at, name, seat, styles, note }] }

export const COST_KINDS = ['buyin', 'rebuy', 'addon', 'topup'];
export const RETURN_KINDS = ['prize', 'bounty', 'cashout'];
export const EXPENSE_KINDS = ['expense'];
export const KIND_LABEL = {
  buyin: 'Buy-in', rebuy: 'Rebuy', addon: 'Add-on', topup: 'Top-up',
  prize: 'Prize', bounty: 'Bounty', cashout: 'Cash-out', expense: 'Expense',
};
export const POSITIONS = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
export const HAND_TAGS = ['Open', 'BB defense', '3-bet pot', 'Shove or fold', 'Call a shove', 'Squeeze', 'Multiway',
  'C-bet', 'River decision', 'Bluff', 'Hero call', 'Bubble / ICM', 'Cooler', 'Bad beat', 'Tilt'];
export const PLAYER_STYLES = ['Tight', 'Loose', 'Aggressive', 'Passive', 'Calling station', 'Nit', 'Maniac', 'Regular', 'Recreational'];

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const num = (v) => (Number.isFinite(+v) ? +v : 0);
const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);

export function newSession({ type = 'mtt', venue = '', name = '', stakes = '', bb = null, buyIn = 0, start = new Date().toISOString(), status = 'live' } = {}) {
  const s = { id: uid(), type, status, start, end: null, venue, name, stakes, bb: bb ? num(bb) : null, buyIn: num(buyIn),
    field: null, finish: null, notes: '', money: [], stacks: [], hands: [], players: [] };
  if (num(buyIn) > 0) s.money.push({ id: uid(), kind: 'buyin', amount: num(buyIn), at: start, note: '' });
  return s;
}

// ---------- one session ----------
export function totals(s) {
  const m = s.money || [];
  const cost = sum(m.filter((t) => COST_KINDS.includes(t.kind)), (t) => num(t.amount));
  const ret = sum(m.filter((t) => RETURN_KINDS.includes(t.kind)), (t) => num(t.amount));
  const expenses = sum(m.filter((t) => EXPENSE_KINDS.includes(t.kind)), (t) => num(t.amount));
  const entries = m.filter((t) => t.kind === 'buyin' || t.kind === 'rebuy').length;
  return { cost, ret, expenses, profit: ret - cost, net: ret - cost - expenses, entries };
}

export function hours(s, now = Date.now()) {
  if (!s.start) return 0;
  const end = s.end ? Date.parse(s.end) : (s.status === 'live' ? now : Date.parse(s.start));
  return Math.max(0, (end - Date.parse(s.start)) / 3600000);
}

export const cashed = (s) => s.type === 'mtt' && sum((s.money || []).filter((t) => t.kind === 'prize'), (t) => num(t.amount)) > 0;

// ---------- filtering ----------
export const PERIODS = [
  { value: 'all', label: 'All time' }, { value: 'year', label: 'This year' },
  { value: '90', label: 'Last 90 days' }, { value: '30', label: 'Last 30 days' },
];
export function inPeriod(s, period, now = new Date()) {
  if (period === 'all') return true;
  const t = Date.parse(s.start);
  if (period === 'year') return new Date(t).getFullYear() === now.getFullYear();
  return t >= now.getTime() - num(period) * 86400000;
}
export function filterSessions(sessions, { type = 'all', period = 'all', venue = '' } = {}, now = new Date()) {
  return sessions
    .filter((s) => s.status === 'done')
    .filter((s) => type === 'all' || s.type === type)
    .filter((s) => !venue || s.venue === venue)
    .filter((s) => inPeriod(s, period, now))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

// ---------- many sessions ----------
export function summarize(sessions) {
  const rows = sessions.map((s) => ({ s, ...totals(s), h: hours(s) }));
  const all = {
    sessions: rows.length,
    hours: sum(rows, (r) => r.h),
    cost: sum(rows, (r) => r.cost), ret: sum(rows, (r) => r.ret),
    profit: sum(rows, (r) => r.profit), expenses: sum(rows, (r) => r.expenses), net: sum(rows, (r) => r.net),
    winning: rows.filter((r) => r.profit > 0).length,
  };
  all.perHour = all.hours > 0 ? all.profit / all.hours : null;

  const t = rows.filter((r) => r.s.type === 'mtt');
  const withField = t.filter((r) => num(r.s.field) > 0 && num(r.s.finish) > 0);
  const mtt = {
    count: t.length, entries: sum(t, (r) => Math.max(1, r.entries)),
    cost: sum(t, (r) => r.cost), ret: sum(t, (r) => r.ret), profit: sum(t, (r) => r.profit), hours: sum(t, (r) => r.h),
    cashes: t.filter((r) => cashed(r.s)).length,
    biggest: t.reduce((best, r) => (r.ret > (best?.ret ?? 0) ? r : best), null),
    bestFinish: withField.reduce((best, r) => (!best || num(r.s.finish) / num(r.s.field) < num(best.s.finish) / num(best.s.field) ? r : best), null),
    avgFinishPct: withField.length ? (100 * sum(withField, (r) => num(r.s.finish) / num(r.s.field))) / withField.length : null,
  };
  mtt.roi = mtt.cost > 0 ? (100 * mtt.profit) / mtt.cost : null;
  mtt.itm = mtt.count ? (100 * mtt.cashes) / mtt.count : null;
  mtt.avgBuyIn = mtt.count ? mtt.cost / mtt.entries : null;

  const c = rows.filter((r) => r.s.type === 'cash');
  const withBB = c.filter((r) => num(r.s.bb) > 0 && r.h > 0);
  const cash = {
    count: c.length, hours: sum(c, (r) => r.h), profit: sum(c, (r) => r.profit), cost: sum(c, (r) => r.cost),
    bbWon: sum(withBB, (r) => r.profit / num(r.s.bb)), bbHours: sum(withBB, (r) => r.h),
  };
  cash.perHour = cash.hours > 0 ? cash.profit / cash.hours : null;
  cash.bbPerHour = cash.bbHours > 0 ? cash.bbWon / cash.bbHours : null;

  // Running total, for the profit chart, plus the deepest drop from a peak.
  let run = 0, peak = 0, drawdown = 0;
  const curve = rows.map((r) => { run += r.profit; peak = Math.max(peak, run); drawdown = Math.max(drawdown, peak - run); return { t: Date.parse(r.s.start), v: run, s: r.s, d: r.profit }; });
  all.drawdown = drawdown;

  return { all, mtt, cash, curve, rows };
}

export function groupBy(sessions, keyFn) {
  const map = new Map();
  for (const s of sessions) {
    const k = keyFn(s) || 'Not set';
    const g = map.get(k) || { key: k, sessions: 0, profit: 0, hours: 0, cost: 0 };
    const t = totals(s);
    g.sessions++; g.profit += t.profit; g.cost += t.cost; g.hours += hours(s);
    map.set(k, g);
  }
  return [...map.values()];
}
export const monthKey = (s) => s.start.slice(0, 7);
export const levelKey = (s) => (s.type === 'cash' ? (s.stakes ? `Cash ${s.stakes}` : 'Cash') : `Buy-in ${Math.round(num(s.buyIn) || totals(s).cost)}`);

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

// Player notes from every session, grouped by name (case and spacing ignored).
export function playerBook(sessions) {
  const map = new Map();
  for (const s of sessions) for (const p of s.players || []) {
    const key = (p.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!key) continue;
    const g = map.get(key) || { name: p.name.trim(), notes: [], styles: new Set() };
    g.notes.push({ ...p, session: s });
    (p.styles || []).forEach((x) => g.styles.add(x));
    map.set(key, g);
  }
  return [...map.values()].map((g) => ({ ...g, styles: [...g.styles], notes: g.notes.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) }))
    .sort((a, b) => Date.parse(b.notes[0].at) - Date.parse(a.notes[0].at));
}

// Stack in big blinds over a session, for the stack chart.
export function stackSeries(s) {
  return (s.stacks || []).map((x) => {
    const bb = num(x.bb) || num(s.bb);
    return { t: Date.parse(x.at), chips: num(x.chips), bb: bb > 0 ? num(x.chips) / bb : null, level: x.level };
  }).sort((a, b) => a.t - b.t);
}

// ---------- validation of restored backups ----------
export function validBackup(obj) {
  return !!obj && obj.app === 'session-tracker' && Array.isArray(obj.sessions) && obj.sessions.every((s) => s && s.id && s.start && Array.isArray(s.money));
}
