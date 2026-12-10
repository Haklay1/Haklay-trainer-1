// Stats dashboard numbers, computed from the stored hand history.
const SEATS = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const SEAT_DRILLS = new Set(['open', 'defend', 'pushfold', 'builder', 'squeeze']);

// Which seat you were in, read from the spot tag.
export function seatOf(drill, tag) {
  if (!SEAT_DRILLS.has(drill) || !tag) return null;
  const words = tag.split(/\s+/);
  const first = words.find((w) => SEATS.includes(w));
  if (tag.startsWith('call ')) return first || null;
  if (drill === 'defend' || drill === 'squeeze' || tag.startsWith('defend')) return 'BB';
  return first || null;
}
export function stackOf(tag) {
  const m = /(\d+)bb/.exec(tag || '');
  return m ? Number(m[1]) : null;
}

const bump = (map, key, ok) => { const r = (map[key] ||= { n: 0, c: 0 }); r.n++; if (ok) r.c++; };

export function summarize(history, now = new Date()) {
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    days.push({ key: d.toDateString(), label: d.toLocaleDateString([], { weekday: 'narrow' }), date: d, n: 0, c: 0 });
  }
  const dayIdx = Object.fromEntries(days.map((d, i) => [d.key, i]));
  const byDrill = {}, bySeat = {}, byStack = {};
  for (const h of history) {
    const i = dayIdx[new Date(h.t).toDateString()];
    if (i != null) { days[i].n++; if (h.correct) days[i].c++; }
    bump(byDrill, h.drill, h.correct);
    const tag = h.tags?.[0];
    const seat = seatOf(h.drill, tag);
    if (seat) bump(bySeat, seat, h.correct);
    const st = SEAT_DRILLS.has(h.drill) ? stackOf(tag) : null;
    if (st) bump(byStack, st <= 15 ? '15bb or less' : `${st}bb`, h.correct);
  }
  // Streak: consecutive days with at least one hand, ending today (or yesterday if none yet today).
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].n) streak++;
    else if (i === days.length - 1) continue;
    else break;
  }
  const order = (obj, keys) => keys.filter((k) => obj[k]).map((k) => ({ key: k, ...obj[k] }));
  return {
    days, streak,
    byDrill: Object.entries(byDrill).map(([key, v]) => ({ key, ...v })).sort((a, b) => b.n - a.n),
    bySeat: order(bySeat, SEATS),
    byStack: order(byStack, ['15bb or less', '25bb', '40bb', '60bb']),
  };
}
