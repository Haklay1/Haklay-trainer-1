// Exports: raw data (CSV for spreadsheets, JSON for a full backup) and the executive summary
// (a one-page report as a self-contained HTML file that prints to PDF). Pure string builders.
import { totals, hours, breakHours, eventKey, summarize, groupBy, monthKey, tagCounts, handStats, logOf, KIND_LABEL, PERIODS, T_TYPES } from './model.js';

const pad = (n) => String(n).padStart(2, '0');
export const localDate = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const localTime = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export function money(v, cur = '$', { sign = false } = {}) {
  if (v == null || !Number.isFinite(v)) return '–';
  const abs = Math.abs(v);
  const txt = abs.toLocaleString('en-US', { maximumFractionDigits: abs < 100 && abs % 1 ? 2 : 0 });
  const s = v < 0 ? '−' : sign && v > 0 ? '+' : '';
  return `${s}${cur}${txt}`;
}
export const pct = (v, d = 0) => (v == null || !Number.isFinite(v) ? '–' : `${v.toFixed(d)}%`);
export const fixed = (v, d = 1) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));

// ---------- CSV ----------
const cell = (v) => {
  if (v == null) return '';
  if (typeof v === 'number') return String(v);
  // Text that starts like a formula gets a leading apostrophe so a spreadsheet shows it as text.
  const s = /^[=+\-@]/.test(String(v)) ? `'${v}` : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (header, rows) => [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
const sumKind = (s, kind) => s.money.filter((t) => t.kind === kind).reduce((a, t) => a + (+t.amount || 0), 0);
const round2 = (v) => Math.round(v * 100) / 100;

export function sessionsCsv(sessions) {
  const header = ['date', 'start', 'end', 'hours', 'type', 'tournament_type', 'event_id', 'day', 'outcome', 'chips_bagged', 'venue', 'name', 'stakes', 'big_blind', 'buy_in', 're_entries', 'rebuys', 'add_ons', 'top_ups',
    'total_cost', 'prize', 'bounties', 'cash_out', 'total_return', 'profit', 'expenses', 'net_after_expenses', 'field', 'finish',
    'break_minutes', 'mood_start', 'mood_end', 'how_it_went', 'hands_logged', 'hand_notes', 'player_notes', 'notes'];
  const rows = [...sessions].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).map((s) => {
    const t = totals(s);
    return [localDate(s.start), localTime(s.start), s.end ? localTime(s.end) : '', round2(hours(s)), s.type === 'mtt' ? 'tournament' : 'cash',
      s.type === 'mtt' ? T_TYPES[s.tType] || '' : '', s.type === 'mtt' ? eventKey(s) : '', s.day, s.outcome, s.bagged ?? '', s.venue, s.name, s.stakes, s.bb ?? '', sumKind(s, 'buyin'), sumKind(s, 'reentry'), sumKind(s, 'rebuy'), sumKind(s, 'addon'), sumKind(s, 'topup'),
      t.cost, sumKind(s, 'prize'), sumKind(s, 'bounty'), sumKind(s, 'cashout'), t.ret, t.profit, t.expenses, t.net,
      s.field ?? '', s.finish ?? '', Math.round(breakHours(s) * 60), s.moodStart, s.moodEnd, s.ratings.join('; '), s.log.length, s.hands.length, s.players.length, s.notes];
  });
  return csv(header, rows);
}

// Every money movement, stack update, logged hand, hand note and player note, one per row.
export function detailCsv(sessions) {
  const header = ['session_date', 'session', 'type', 'record', 'time', 'kind', 'amount', 'chips', 'big_blind', 'level',
    'position', 'cards', 'stack_bb', 'tags', 'flagged', 'reviewed', 'player', 'seat', 'text', 'lesson', 'action', 'result', 'villain_hand'];
  const rows = [];
  for (const s of [...sessions].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))) {
    const base = [localDate(s.start), [s.name || s.venue, s.day].filter(Boolean).join(' '), s.type === 'mtt' ? 'tournament' : 'cash'];
    for (const t of s.money) rows.push([...base, 'money', localTime(t.at), KIND_LABEL[t.kind] || t.kind, t.amount, '', '', '', '', '', '', '', '', '', '', '', t.note || '', '']);
    for (const x of s.stacks) rows.push([...base, 'stack', localTime(x.at), '', '', x.chips, x.bb ?? s.bb ?? '', x.level ?? '', '', '', '', '', '', '', '', '', '', '']);
    for (const hd of s.hands) rows.push([...base, 'hand', localTime(hd.at), '', hd.result ?? '', '', '', '', hd.pos || '', hd.cards || '', hd.stackBB ?? '',
      (hd.tags || []).join('; '), hd.flag ? 'yes' : '', hd.reviewed ? 'yes' : '', '', '', hd.text || '', hd.lesson || '']);
    for (const x of s.log) rows.push([...base, 'logged hand', localTime(x.at), '', x.amount ? (x.result === 'Lost' ? -x.amount : x.amount) : '', '', '', '', x.pos || '', x.hand || '', '',
      '', '', '', '', '', x.note || '', '', x.action, x.result || '', x.villain || '']);
    for (const p of s.players) rows.push([...base, 'player', localTime(p.at), '', '', '', '', '', '', '', '', [p.type, ...(p.styles || [])].filter(Boolean).join('; '), '', '', p.name || '', p.seat || '', p.note || '', '']);
  }
  return csv(header, rows);
}

export const backupJson = (data) => JSON.stringify({ app: 'session-tracker', version: 1, exported: new Date().toISOString(), ...data }, null, 1);

// ---------- executive summary ----------
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function curveSvg(curve, cur) {
  if (curve.length < 2) return '';
  const W = 640, H = 200, L = 64, R = 12, T = 12, B = 26;
  const vs = curve.map((p) => p.v);
  let lo = Math.min(0, ...vs), hi = Math.max(0, ...vs);
  if (hi === lo) hi = lo + 1;
  const x = (i) => L + (i * (W - L - R)) / (curve.length - 1);
  const y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const path = curve.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const last = curve[curve.length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Running profit after each session">
  <line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#b8c2d6" stroke-width="1"/>
  <text x="${L - 8}" y="${y(hi) + 4}" text-anchor="end" class="ax">${esc(money(hi, cur))}</text>
  <text x="${L - 8}" y="${y(0) + 4}" text-anchor="end" class="ax">${esc(money(0, cur))}</text>
  ${lo < 0 ? `<text x="${L - 8}" y="${y(lo) + 4}" text-anchor="end" class="ax">${esc(money(lo, cur))}</text>` : ''}
  <text x="${L}" y="${H - 6}" class="ax">${esc(localDate(curve[0].r.date))}</text>
  <text x="${W - R}" y="${H - 6}" text-anchor="end" class="ax">${esc(localDate(last.r.date))}</text>
  <path d="${path}" fill="none" stroke="#14213a" stroke-width="2" stroke-linejoin="round"/>
  <circle cx="${x(curve.length - 1)}" cy="${y(last.v)}" r="4" fill="#14213a" stroke="#fff" stroke-width="2"/>
</svg>`;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const countLabel = (d) => [d.mtt.count && plural(d.mtt.count, 'tournament'), d.cash.count && plural(d.cash.count, 'cash session')].filter(Boolean).join(', ');

// rs: finished results from filterResults, oldest first.
export function summaryData(rs, filter) {
  const sum = summarize(rs);
  const sessions = rs.flatMap((r) => r.sessions);
  const months = groupBy(rs, monthKey).sort((a, b) => a.key.localeCompare(b.key));
  const venues = groupBy(rs, (r) => r.venue, 'Not set').sort((a, b) => b.count - a.count);
  const types = groupBy(rs.filter((r) => r.type === 'mtt'), (r) => T_TYPES[r.tType]).sort((a, b) => b.count - a.count);
  const moods = groupBy(rs, (r) => r.mood).sort((a, b) => b.count - a.count);
  const hands = handStats(logOf(sessions));
  const tags = tagCounts(sessions).slice(0, 6);
  const flagged = sessions.reduce((a, s) => a + s.hands.filter((h) => h.flag && !h.reviewed).length, 0);
  const periodLabel = PERIODS.find((p) => p.value === filter.period)?.label || 'All time';
  const typeLabel = { all: 'Tournaments and cash', mtt: 'Tournaments', cash: 'Cash games' }[filter.type];
  const range = rs.length ? `${localDate(rs[0].date)} to ${localDate(rs[rs.length - 1].date)}` : '';
  return { ...sum, months, venues, types, moods, hands, tags, flagged, periodLabel, typeLabel, range };
}

export function summaryText(rs, filter, cur) {
  const d = summaryData(rs, filter);
  const { all, mtt, cash } = d;
  const lines = [`Poker results: ${d.typeLabel}, ${d.periodLabel.toLowerCase()}${d.range ? ` (${d.range})` : ''}`, '',
    `Net result: ${money(all.profit, cur, { sign: true })} over ${countLabel(d)} and ${fixed(all.hours)} hours (${money(all.perHour, cur, { sign: true })} an hour).`];
  if (all.expenses) lines.push(`After expenses of ${money(all.expenses, cur)}: ${money(all.net, cur, { sign: true })}.`);
  if (mtt.count) lines.push('', `Tournaments: ${mtt.count} played with ${plural(mtt.entries, 'entry', 'entries')}, ${money(mtt.cost, cur)} invested, ${money(mtt.ret, cur)} won, ROI ${pct(mtt.roi)}, cashed ${plural(mtt.cashes, 'time')} (${pct(mtt.itm)}).`
    + (mtt.biggest ? ` Biggest cash ${money(mtt.biggest.ret, cur)} at ${mtt.biggest.name || mtt.biggest.venue || 'a tournament'}.` : ''));
  if (cash.count) lines.push('', `Cash: ${plural(cash.count, 'session')}, ${fixed(cash.hours)} hours, ${money(cash.profit, cur, { sign: true })} (${money(cash.perHour, cur, { sign: true })} an hour${cash.bbPerHour != null ? `, ${fixed(cash.bbPerHour)} big blinds an hour` : ''}).`);
  if (d.hands.n) lines.push('', `Hands logged: ${d.hands.n}, VPIP ${pct(d.hands.vpip)}, PFR ${pct(d.hands.pfr)}.`);
  if (d.tags.length) lines.push('', `Most noted spots: ${d.tags.map((t) => `${t.tag} (${t.n})`).join(', ')}.`);
  if (d.flagged) lines.push(`Hands still flagged for review: ${d.flagged}.`);
  return lines.join('\n');
}

export function summaryHtml(rs, filter, cur) {
  const d = summaryData(rs, filter);
  const { all, mtt, cash } = d;
  const tone = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const tile = (label, value, cls = '') => `<div class="tile"><small>${esc(label)}</small><b class="${cls}">${esc(value)}</b></div>`;
  const table = (title, rows) => rows.length ? `<h2>${esc(title)}</h2><table><thead><tr><th></th><th>Played</th><th>Hours</th><th>Result</th></tr></thead><tbody>${
    rows.map((r) => `<tr><td>${esc(r.key)}</td><td>${r.count}</td><td>${fixed(r.hours)}</td><td class="${tone(r.profit)}">${esc(money(r.profit, cur, { sign: true }))}</td></tr>`).join('')}</tbody></table>` : '';
  return `<!DOCTYPE html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Poker results: ${esc(d.periodLabel)}</title>
<style>
body { font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #14213a; max-width: 720px; margin: 0 auto; padding: 24px 18px 40px; }
h1 { font-size: 24px; margin: 0; } h2 { font-size: 15px; margin: 26px 0 8px; text-transform: uppercase; letter-spacing: .06em; color: #5d6b85; }
.sub { color: #5d6b85; margin: 2px 0 18px; }
.hero { border-radius: 14px; background: #14213a; color: #fff; padding: 16px 18px; display: grid; gap: 2px; }
.hero small { opacity: .75; text-transform: uppercase; letter-spacing: .08em; font-size: 11px; }
.hero b { font-size: 34px; line-height: 1.1; } .hero span { opacity: .85; }
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; margin-top: 10px; }
.tile { border: 1px solid #d9dfea; border-radius: 10px; padding: 8px 12px; display: grid; }
.tile small { font-size: 11px; color: #5d6b85; text-transform: uppercase; letter-spacing: .06em; } .tile b { font-size: 18px; font-variant-numeric: tabular-nums; }
.pos { color: #17735f; } .neg { color: #b8352e; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { text-align: right; padding: 5px 8px; border-bottom: 1px solid #e3e8f0; } th:first-child, td:first-child { text-align: left; }
th { font-size: 11px; color: #5d6b85; text-transform: uppercase; letter-spacing: .06em; font-weight: 600; }
svg { width: 100%; height: auto; } .ax { font-size: 11px; fill: #5d6b85; }
ul { padding-left: 18px; margin: 0; } footer { margin-top: 30px; color: #5d6b85; font-size: 12px; }
@media print { body { padding: 0; } .hero { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style>
<h1>Poker results</h1>
<p class="sub">${esc(d.typeLabel)} · ${esc(d.periodLabel)}${d.range ? ` · ${esc(d.range)}` : ''}</p>
<div class="hero"><small>Net result</small><b>${esc(money(all.profit, cur, { sign: true }))}</b>
<span>${esc(countLabel(d))} · ${fixed(all.hours)} hours · ${esc(money(all.perHour, cur, { sign: true }))} an hour</span></div>
<div class="tiles">
${tile('Invested', money(all.cost, cur))}${tile('Returned', money(all.ret, cur))}
${tile('Finished ahead', `${all.winning} of ${all.count}`)}${tile('Deepest drop', money(-all.drawdown, cur), all.drawdown ? 'neg' : '')}
${all.expenses ? tile('Expenses', money(all.expenses, cur)) + tile('After expenses', money(all.net, cur, { sign: true }), tone(all.net)) : ''}
</div>
${d.curve.length > 1 ? `<h2>Running result</h2>${curveSvg(d.curve, cur)}` : ''}
${mtt.count ? `<h2>Tournaments</h2><div class="tiles">
${tile('Played', mtt.count)}${tile('Entries', mtt.entries)}${tile('ROI', pct(mtt.roi), tone(mtt.roi))}${tile('Cashed', `${mtt.cashes} (${pct(mtt.itm)})`)}
${tile('Result', money(mtt.profit, cur, { sign: true }), tone(mtt.profit))}${tile('Average cost', money(mtt.avgCost, cur))}
${mtt.biggest ? tile('Biggest cash', money(mtt.biggest.ret, cur)) : ''}${mtt.avgFinishPct != null ? tile('Average finish', `top ${pct(mtt.avgFinishPct, mtt.avgFinishPct < 10 ? 1 : 0)}`) : ''}
</div>` : ''}
${cash.count ? `<h2>Cash games</h2><div class="tiles">
${tile('Sessions', cash.count)}${tile('Hours', fixed(cash.hours))}${tile('Result', money(cash.profit, cur, { sign: true }), tone(cash.profit))}
${tile('Per hour', money(cash.perHour, cur, { sign: true }), tone(cash.perHour))}${cash.bbPerHour != null ? tile('Big blinds an hour', fixed(cash.bbPerHour), tone(cash.bbPerHour)) : ''}
</div>` : ''}
${table('By month', d.months)}
${table('By venue', d.venues)}
${d.types.length > 1 ? table('By tournament type', d.types) : ''}
${d.moods.length > 1 ? table('By mood at the start', d.moods) : ''}
${d.hands.n ? `<h2>Hands logged</h2><div class="tiles">${tile('Hands', d.hands.n)}${tile('VPIP', pct(d.hands.vpip))}${tile('PFR', pct(d.hands.pfr))}${tile('3-bet', pct(d.hands.threeBet))}${tile('Won–lost', `${d.hands.won}–${d.hands.lost}`)}</div>${d.hands.byPos.length ? `<table><thead><tr><th>Position</th><th>Hands</th><th>VPIP</th><th>PFR</th><th>Won–lost</th></tr></thead><tbody>${
  d.hands.byPos.map((p) => `<tr><td>${esc(p.pos)}</td><td>${p.n}</td><td>${pct(p.vpip)}</td><td>${pct(p.pfr)}</td><td>${p.won}–${p.lost}</td></tr>`).join('')}</tbody></table>` : ''}` : ''}
${d.tags.length ? `<h2>Spots noted most</h2><ul>${d.tags.map((t) => `<li>${esc(t.tag)}: ${t.n} hand${t.n > 1 ? 's' : ''}${t.flagged ? `, ${t.flagged} flagged` : ''}</li>`).join('')}</ul>` : ''}
${d.flagged ? `<p>${d.flagged} hand${d.flagged > 1 ? 's are' : ' is'} still flagged for review.</p>` : ''}
<footer>Made with Session Tracker on ${esc(localDate(new Date().toISOString()))}. Result means returns minus buy-ins, re-entries, rebuys, add-ons and top-ups; expenses are shown separately. A tournament counts once, with all its flights and days.</footer>
</html>
`;
}
