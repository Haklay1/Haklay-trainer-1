// Reads the file PocketTrack saves with "Export Data" and turns it into tracker sessions.
import { newSession, uid, MOODS, PLAYER_TYPES } from './model.js';

const RATING = { 'played-well': 'Played well', 'played-bad': 'Played badly', tilted: 'Tilted', grinded: 'Grinded', 'ran-hot': 'Ran hot', 'ran-cold': 'Ran cold',
  'bad-beat': 'Bad beat', outplayed: 'Normal bust', itm: null, 'deep-run': 'Deep run', 'walked-up': 'Left early', 'broke-even': null };
const TAG = { 'Played Well': 'Played well', 'Played Bad': 'Played badly', Tilted: 'Tilted', Cooler: 'Cooler', 'Bad Beats': 'Bad beat', 'Deep Run': 'Deep run', Heater: 'Ran hot' };
const ACTION = { Fold: 'Fold', 'Fold to Raise': 'Fold', Limp: 'Limp', Call: 'Call', Raise: 'Raise', 'All-In': 'All-in' };
const RESULT = { Won: 'Won', Lost: 'Lost', Chopped: 'Chopped' };
const num = (v) => (Number.isFinite(+v) ? +v : 0);
const iso = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
const type = (t) => PLAYER_TYPES.find((x) => x.toLowerCase() === String(t || '').toLowerCase()) || '';

export const isPocketTrack = (o) => !!o && Array.isArray(o.sessions) && !o.app
  && o.sessions.every((s) => s && s.id != null && Array.isArray(s.hands) && 'buyIn' in s);

function session(p, live) {
  const start = iso(p.startTime) || iso(`${p.date}T12:00:00`);
  if (!start) return null;
  let end = live ? null : iso(p.endTime) || start;
  // PocketTrack saved some sessions that crossed midnight with the wrong end date.
  if (end && Date.parse(end) < Date.parse(start)) end = iso(Date.parse(end) + 86400000);
  const mtt = p.type === 'tournament';
  const s = newSession({ type: mtt ? 'mtt' : 'cash', venue: p.location || '', name: (mtt && p.tournamentName) || '', buyIn: num(p.buyIn), start, status: live ? 'live' : 'done' });
  s.id = `pt-${p.id}`; s.end = end;
  const add = (kind, amount, at, note = '') => { if (num(amount) > 0) s.money.push({ id: uid(), kind, amount: num(amount), at, note }); };
  for (const a of p.addOns || []) add(mtt ? 'rebuy' : 'topup', a.amount, iso(a.time) || start, a.reason || '');
  if (!live) { add(mtt ? 'prize' : 'cashout', p.cashOut, end); }
  add('bounty', p.bountyWinnings, end || start);
  if (mtt) {
    s.tType = ['bounty', 'mystery'].includes(p.tournamentType) ? p.tournamentType : 'standard';
    s.finish = num(p.placement) || null; s.field = num(p.entrants) || null;
    if (!live) s.outcome = num(p.cashOut) > 0 ? 'cashed' : 'busted';
    if (num(p.startingChips) > 0) s.stacks.push({ id: uid(), at: start, chips: num(p.startingChips), bb: null, level: null });
  }
  // Stacks noted at each break, with the field at that point.
  for (const b of p.breakSnapshots || []) if (num(b.stack) > 0) {
    s.stacks.push({ id: uid(), at: iso(b.time) || end || start, chips: num(b.stack), bb: null, level: null, left: num(b.remainingPlayers) || null, avg: num(b.avgStack) || null });
  }
  s.field ||= num(p.breakSnapshots?.map((b) => num(b.totalEntries)).filter(Boolean).at(-1)) || null;
  s.moodStart = MOODS[num(p.tiltStart) - 1] || ''; s.moodEnd = MOODS[num(p.tiltEnd) - 1] || '';
  const tags = p.tags || [];
  s.ratings = [...new Set([...[p.selfRating ?? []].flat().map((r) => RATING[r]), ...tags.map((t) => TAG[t])].filter(Boolean))];
  const other = tags.filter((t) => !TAG[t]);
  s.notes = [p.sessionNotes, p.endNotes, other.length ? `Tags: ${other.join(', ')}` : ''].filter(Boolean).join('\n');
  s.log = p.hands.map((x) => ({ id: `pt-${x.id}`, at: iso(num(x.id)) || start, pos: x.position || '', hand: x.hand || null, action: ACTION[x.action] || 'Fold',
    result: RESULT[x.result] || null, amount: num(x.amount) || null, villain: x.villainHand || '', note: x.notes || '' }));
  for (const [seat, one] of Object.entries(p.seats || {})) for (const q of [one, ...(one?.history || [])]) {
    if (q?.name) s.players.push({ id: uid(), at: start, name: q.name, seat: String(seat), type: type(q.type), styles: [], note: q.notes || '' });
  }
  return s;
}

export function fromPocketTrack(o) {
  const sessions = o.sessions.map((p) => session(p, false));
  if (o.currentSession?.id != null && Array.isArray(o.currentSession.hands)) sessions.push(session(o.currentSession, true));
  const noted = new Set(sessions.filter(Boolean).flatMap((s) => s.players.map((p) => p.name.toLowerCase())));
  const players = (o.playerRolodex || []).filter((p) => p?.name && !noted.has(p.name.toLowerCase()))
    .map((p) => ({ id: uid(), at: iso(p.lastSeen) || new Date().toISOString(), name: p.name, seat: '', type: type(p.type), styles: [], note: p.notes || '' }));
  return { sessions: sessions.filter(Boolean), players, skipped: sessions.filter((s) => !s).length };
}
