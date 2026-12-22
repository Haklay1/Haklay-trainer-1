// Session Tracker UI: Live, Sessions, Stats, Review and Export tabs. Data stays in this browser.
import {
  newSession, totals, hours, uid, summarize, filterSessions, groupBy, monthKey, levelKey, tagCounts, playerBook, stackSeries,
  validBackup, KIND_LABEL, COST_KINDS, RETURN_KINDS, POSITIONS, HAND_TAGS, PLAYER_STYLES, PERIODS,
} from './model.js';
import { money, pct, fixed, localDate, localTime, sessionsCsv, detailCsv, backupJson, summaryHtml, summaryText } from './export.js';

const KEY = 'st-data-v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const data = load() || { sessions: [], settings: { currency: '$' } };
data.settings ||= { currency: '$' };
let saveFailed = false;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); saveFailed = false; } catch { saveFailed = true; } };
navigator.storage?.persist?.().catch(() => {});

const ui = {
  tab: 'live', open: null, sheet: null, confirm: null, msg: '', search: '',
  filter: { type: 'all', period: 'all', venue: '' },
  exp: { type: 'all', period: 'all' },
  start: { type: 'mtt', venue: '', name: '', stakes: '', bb: '', buyIn: '' },
};
const cur = () => data.settings.currency;
const M = (v, o) => money(v, cur(), o);
const byId = (id) => data.sessions.find((s) => s.id === id);
const live = () => data.sessions.filter((s) => s.status === 'live').sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
const done = () => data.sessions.filter((s) => s.status === 'done').sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
const venues = () => [...new Set(data.sessions.map((s) => s.venue).filter(Boolean))].sort();
const sessionTitle = (s) => s.name || (s.type === 'mtt' ? 'Tournament' : s.stakes ? `Cash ${s.stakes}` : 'Cash game');
const toInput = (iso) => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromInput = (v) => (v ? new Date(v).toISOString() : null);
const n = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : +v);
const dur = (h) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
const dateLabel = (iso) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const tone = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');

// ---------- tiny DOM helper ----------
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v ?? '';
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false && k !== '') el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
};
const chips = (items, current, onPick, multi = false) => h('div', { class: 'chips' },
  items.map((it) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(multi ? current.includes(it.value) : it.value === current), onclick: () => onPick(it.value) }, it.label)));
const field = (label, input, hint) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), input, hint && h('span', { class: 'hint' }, hint));
const numInput = (value, oninput, attrs = {}) => h('input', { type: 'number', inputmode: 'decimal', step: 'any', min: '0', value: value ?? '', oninput: (e) => oninput(e.target.value), ...attrs });
const textInput = (value, oninput, attrs = {}) => h('input', { type: 'text', value: value ?? '', oninput: (e) => oninput(e.target.value), ...attrs });
const venueList = () => h('datalist', { id: 'venues' }, venues().map((v) => h('option', { value: v })));
const tile = (label, value, cls = '') => h('div', { class: 'tile' }, h('small', {}, label), h('b', { class: cls }, value));

// ---------- render ----------
const main = document.getElementById('main');
const sheetRoot = document.getElementById('sheet');
function render() {
  document.querySelectorAll('nav.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === ui.tab)));
  const liveDot = document.querySelector('nav.tabs [data-view="live"] .dot');
  if (liveDot) liveDot.hidden = !live().length;
  const y = ui.keepScroll ? window.scrollY : 0;
  main.replaceChildren(views[ui.tab]());
  if (saveFailed) main.prepend(h('p', { class: 'note' }, 'This browser is not letting the tracker save. Export a backup now so nothing is lost.'));
  window.scrollTo(0, y); ui.keepScroll = false;
  renderSheet();
}
const rerender = () => { ui.keepScroll = true; render(); };
document.querySelectorAll('nav.tabs button').forEach((b) => b.addEventListener('click', () => {
  ui.tab = b.dataset.view; ui.open = null; ui.confirm = null; ui.msg = ''; render();
}));

// Clocks on live sessions tick without re-rendering the page.
setInterval(() => document.querySelectorAll('[data-clock]').forEach((el) => {
  const s = byId(el.dataset.clock); if (s) el.textContent = dur(hours(s));
}), 15000);

// ---------- Live ----------
function liveView() {
  const ls = live();
  return h('section', { class: 'view' },
    ls.length ? ls.map(livePanel) : startPanel(),
    ls.length ? h('button', { class: 'linkbtn', onclick: () => { ui.startAnother = !ui.startAnother; rerender(); } }, ui.startAnother ? 'Hide' : 'Start another session at the same time') : null,
    ls.length && ui.startAnother ? startPanel() : null,
    h('button', { class: 'linkbtn', onclick: () => openSheet({ kind: 'details', past: true }) }, 'Add a session you already played'));
}

function startPanel() {
  const f = ui.start;
  const last = done().find((s) => s.type === f.type);
  const isMtt = f.type === 'mtt';
  return h('div', { class: 'panel' },
    h('div', { class: 'hero' }, h('h2', {}, 'Start a session'), h('p', { class: 'lede' }, 'Log buy-ins, rebuys, your stack and quick notes while you play. End it with your prize or cash-out.')),
    chips([{ value: 'mtt', label: 'Tournament' }, { value: 'cash', label: 'Cash game' }], f.type, (v) => { f.type = v; rerender(); }),
    h('div', { class: 'formgrid' },
      field('Venue', textInput(f.venue, (v) => (f.venue = v), { list: 'venues', placeholder: last?.venue || 'Casino or club', autocomplete: 'off' })),
      field(isMtt ? 'Tournament' : 'Game', textInput(f.name, (v) => (f.name = v), { placeholder: isMtt ? 'e.g. Sunday Deepstack' : 'e.g. NLH 9-handed' })),
      !isMtt && field('Stakes', textInput(f.stakes, (v) => (f.stakes = v), { placeholder: last?.stakes || 'e.g. 1/2' })),
      !isMtt && field('Big blind', numInput(f.bb, (v) => (f.bb = v), { placeholder: last?.bb ?? '2' }), 'For big blinds an hour'),
      field(isMtt ? 'Buy-in (with fee)' : 'Buy-in', numInput(f.buyIn, (v) => (f.buyIn = v), { placeholder: last ? String(last.buyIn || '') : '' }))),
    venueList(),
    h('button', { class: 'btn big', onclick: () => {
      const s = newSession({ type: f.type, venue: f.venue.trim() || last?.venue || '', name: f.name.trim(), stakes: isMtt ? '' : (f.stakes.trim() || last?.stakes || ''),
        bb: isMtt ? null : (n(f.bb) ?? last?.bb ?? null), buyIn: n(f.buyIn) ?? last?.buyIn ?? 0 });
      data.sessions.push(s); save();
      ui.start = { type: f.type, venue: '', name: '', stakes: '', bb: '', buyIn: '' }; ui.startAnother = false;
      render();
    } }, 'Start session'));
}

function livePanel(s) {
  const t = totals(s);
  const isMtt = s.type === 'mtt';
  const lastStack = stackSeries(s).at(-1);
  const action = (label, onclick, cls = '') => h('button', { class: `qa ${cls}`, onclick }, label);
  return h('div', { class: 'livecard' },
    h('div', { class: 'livehead' },
      h('div', {}, h('small', { class: 'livetag' }, h('span', { class: 'pulse' }), 'Live · ', isMtt ? 'Tournament' : 'Cash'),
        h('h2', {}, sessionTitle(s)), h('p', { class: 'lede' }, [s.venue, isMtt ? null : s.stakes].filter(Boolean).join(' · ') || 'No venue set')),
      h('div', { class: 'clock' }, h('small', {}, 'Playing'), h('b', { 'data-clock': s.id }, dur(hours(s))))),
    h('div', { class: 'tiles' },
      tile('In for', M(t.cost)),
      tile(isMtt ? 'Entries' : 'Buy-ins', String(s.money.filter((m) => COST_KINDS.includes(m.kind) && m.kind !== 'addon').length)),
      lastStack ? tile('Stack', lastStack.bb != null ? `${fixed(lastStack.bb, 0)} bb` : lastStack.chips.toLocaleString()) : null,
      t.ret ? tile('Won so far', M(t.ret)) : null),
    h('div', { class: 'quick' },
      isMtt ? action('+ Rebuy', () => openSheet({ kind: 'money', sid: s.id, m: { kind: 'rebuy', amount: s.buyIn || '' } }))
        : action('+ Top-up', () => openSheet({ kind: 'money', sid: s.id, m: { kind: 'topup', amount: s.buyIn || '' } })),
      isMtt ? action('+ Add-on', () => openSheet({ kind: 'money', sid: s.id, m: { kind: 'addon', amount: '' } })) : null,
      action('Stack', () => openSheet({ kind: 'stack', sid: s.id, x: { chips: '', bb: lastStack ? (s.stacks.at(-1).bb ?? '') : (s.bb ?? ''), level: s.stacks.at(-1)?.level ?? '' } })),
      isMtt ? action('+ Bounty', () => openSheet({ kind: 'money', sid: s.id, m: { kind: 'bounty', amount: '' } })) : null,
      action('Hand note', () => openSheet({ kind: 'hand', sid: s.id, x: { pos: '', cards: '', stackBB: lastStack?.bb ? Math.round(lastStack.bb) : '', text: '', result: '', tags: [], flag: false } }), 'note'),
      action('Player note', () => openSheet({ kind: 'player', sid: s.id, x: { name: '', seat: '', styles: [], note: '' } }), 'note'),
      action('Expense', () => openSheet({ kind: 'money', sid: s.id, m: { kind: 'expense', amount: '', note: '' } }))),
    timeline(s, 6),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Session notes'),
      h('textarea', { rows: 2, placeholder: 'Table dynamics, how you feel, anything to remember', oninput: (e) => { s.notes = e.target.value; save(); } }, s.notes)),
    h('div', { class: 'controls' },
      h('button', { class: 'btn big', onclick: () => openSheet({ kind: 'end', sid: s.id, x: { amount: '', finish: s.finish ?? '', field: s.field ?? '', end: toInput(new Date().toISOString()) } }) }, isMtt ? 'End: busted or cashed' : 'End: cash out'),
      h('button', { class: 'linkbtn', onclick: () => { ui.tab = 'sessions'; ui.open = s.id; render(); } }, 'Open full session')));
}

// Everything logged in a session, newest first.
function events(s) {
  return [
    ...s.money.map((m) => ({ at: m.at, kind: 'money', item: m })),
    ...s.stacks.map((x) => ({ at: x.at, kind: 'stack', item: x })),
    ...s.hands.map((x) => ({ at: x.at, kind: 'hand', item: x })),
    ...s.players.map((x) => ({ at: x.at, kind: 'player', item: x })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
function eventRow(s, e) {
  const { item: x } = e;
  let label, value = '', cls = '';
  if (e.kind === 'money') {
    label = KIND_LABEL[x.kind] + (x.note ? `: ${x.note}` : '');
    value = M(RETURN_KINDS.includes(x.kind) ? +x.amount : -x.amount, { sign: true }); cls = RETURN_KINDS.includes(x.kind) ? 'pos' : '';
  } else if (e.kind === 'stack') {
    const bb = +x.bb || +s.bb;
    label = `Stack ${(+x.chips).toLocaleString()}${x.level ? ` · level ${x.level}` : ''}`; value = bb ? `${fixed(x.chips / bb, 0)} bb` : '';
  } else if (e.kind === 'hand') {
    label = [x.flag ? '⚑' : null, x.pos, x.cards, x.text].filter(Boolean).join(' · ') || 'Hand note';
    value = x.result ? M(+x.result, { sign: true }) : ''; cls = tone(+x.result);
  } else {
    label = `${x.name || 'Player'}${x.seat ? ` (seat ${x.seat})` : ''}${x.note ? `: ${x.note}` : ''}`; value = (x.styles || []).join(', ');
  }
  const open = () => openSheet({ kind: e.kind, sid: s.id, id: x.id, ...(e.kind === 'money' ? { m: { ...x } } : { x: { ...x } }) });
  return h('button', { class: `evrow ev-${e.kind}`, onclick: open },
    h('span', { class: 'evt' }, localTime(x.at)), h('span', { class: 'evl' }, label), h('span', { class: `evv ${cls}` }, value));
}
function timeline(s, limit) {
  const ev = events(s);
  if (!ev.length) return h('p', { class: 'hint' }, 'Nothing logged yet. Tap a button above; tap any entry later to fix it.');
  return h('div', { class: 'timeline' }, ev.slice(0, limit ?? ev.length).map((e) => eventRow(s, e)),
    limit && ev.length > limit ? h('p', { class: 'hint' }, `${ev.length - limit} earlier entries are in the full session.`) : null);
}

// ---------- Sessions ----------
function sessionsView() {
  if (ui.open && byId(ui.open)) return sessionDetail(byId(ui.open));
  const list = done();
  const ls = live();
  if (!list.length && !ls.length) return h('section', { class: 'view' }, h('h2', {}, 'Sessions'), h('p', { class: 'lede' }, 'Sessions you finish show up here. Start one on the Live tab, or add one you already played.'),
    h('button', { class: 'btn', onclick: () => openSheet({ kind: 'details', past: true }) }, 'Add a past session'));
  const groups = new Map();
  for (const s of list) { const k = new Date(s.start).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); (groups.get(k) || groups.set(k, []).get(k)).push(s); }
  return h('section', { class: 'view' },
    h('div', { class: 'rowhead' }, h('h2', {}, 'Sessions'), h('button', { class: 'btn small secondary', onclick: () => openSheet({ kind: 'details', past: true }) }, '+ Past session')),
    ls.length ? h('div', { class: 'srows' }, ls.map(sessionRow)) : null,
    [...groups].map(([k, ss]) => {
      const p = ss.reduce((a, s) => a + totals(s).profit, 0);
      return h('div', { class: 'section' }, h('div', { class: 'rowhead' }, h('span', { class: 'sec-title' }, k), h('span', { class: `mono ${tone(p)}` }, M(p, { sign: true }))),
        h('div', { class: 'srows' }, ss.map(sessionRow)));
    }));
}
function sessionRow(s) {
  const t = totals(s);
  const meta = [dateLabel(s.start), s.venue, s.type === 'mtt' && s.finish ? `${s.finish}${s.field ? ` of ${s.field}` : ''}` : null, dur(hours(s))].filter(Boolean).join(' · ');
  return h('button', { class: 'srow', onclick: () => { ui.open = s.id; ui.tab = 'sessions'; render(); } },
    h('span', { class: `badge ${s.type}` }, s.status === 'live' ? 'Live' : s.type === 'mtt' ? 'MTT' : 'Cash'),
    h('span', { class: 'st' }, h('b', {}, sessionTitle(s)), h('small', {}, meta)),
    h('span', { class: `sv ${tone(t.profit)}` }, s.status === 'live' ? M(-t.cost) : M(t.profit, { sign: true })));
}

function sessionDetail(s) {
  const t = totals(s);
  const isMtt = s.type === 'mtt';
  const confirmDel = ui.confirm === `del-${s.id}`;
  const series = stackSeries(s);
  return h('section', { class: 'view' },
    h('div', { class: 'drillbar' }, h('button', { class: 'back', onclick: () => { ui.open = null; render(); } }, '‹ Sessions'), h('span'),
      h('button', { class: 'btn small secondary', onclick: () => openSheet({ kind: 'details', sid: s.id }) }, 'Edit')),
    h('div', { class: 'hero' }, h('small', { class: 'sec-title' }, `${isMtt ? 'Tournament' : 'Cash game'} · ${dateLabel(s.start)}`), h('h2', {}, sessionTitle(s)),
      h('p', { class: 'lede' }, [s.venue, !isMtt && s.stakes, `${localTime(s.start)}${s.end ? `–${localTime(s.end)}` : ''}`, dur(hours(s))].filter(Boolean).join(' · '))),
    h('div', { class: 'tiles' },
      tile('Result', s.status === 'live' ? 'Still playing' : M(t.profit, { sign: true }), tone(t.profit)),
      tile('Cost', M(t.cost)), tile('Returned', M(t.ret)),
      isMtt && s.finish ? tile('Finish', `${s.finish}${s.field ? ` of ${s.field}` : ''}`) : null,
      !isMtt && s.bb && hours(s) > 0 && s.status === 'done' ? tile('Big blinds an hour', fixed(t.profit / s.bb / hours(s)), tone(t.profit)) : null,
      t.expenses ? tile('Expenses', M(t.expenses)) : null),
    s.status === 'live' ? h('button', { class: 'btn', onclick: () => { ui.tab = 'live'; ui.open = null; render(); } }, 'Back to live session') : null,
    series.length > 1 && series.some((p) => p.bb != null) ? h('div', { class: 'panel' }, h('h3', {}, 'Stack in big blinds'),
      lineChart(series.filter((p) => p.bb != null).map((p) => ({ x: p.t, y: p.bb, tip: `${localTime(new Date(p.t).toISOString())}: ${fixed(p.bb, 0)} bb${p.level ? `, level ${p.level}` : ''}` })),
        { fmt: (v) => `${Math.round(v)} bb`, zero: true })) : null,
    h('div', { class: 'panel' },
      h('div', { class: 'rowhead' }, h('h3', {}, 'Everything logged'),
        h('div', { class: 'controls' },
          h('button', { class: 'btn small secondary', onclick: () => openSheet({ kind: 'money', sid: s.id, m: { kind: isMtt ? 'rebuy' : 'topup', amount: s.buyIn || '', at: s.end || undefined } }) }, '+ Money'),
          h('button', { class: 'btn small secondary', onclick: () => openSheet({ kind: 'hand', sid: s.id, x: { pos: '', cards: '', stackBB: '', text: '', result: '', tags: [], flag: false } }) }, '+ Hand'),
          h('button', { class: 'btn small secondary', onclick: () => openSheet({ kind: 'player', sid: s.id, x: { name: '', seat: '', styles: [], note: '' } }) }, '+ Player'))),
      timeline(s)),
    s.notes ? h('div', { class: 'panel' }, h('h3', {}, 'Notes'), h('p', { class: 'pre' }, s.notes)) : null,
    confirmDel
      ? h('div', { class: 'reset' }, h('span', {}, 'Delete this session and everything in it?'),
        h('button', { class: 'btn danger small', onclick: () => { data.sessions = data.sessions.filter((x) => x.id !== s.id); save(); ui.open = null; ui.confirm = null; render(); } }, 'Delete'),
        h('button', { class: 'btn secondary small', onclick: () => { ui.confirm = null; rerender(); } }, 'Keep'))
      : h('button', { class: 'linkbtn', onclick: () => { ui.confirm = `del-${s.id}`; rerender(); } }, 'Delete session'));
}

// ---------- Stats ----------
function filters(f, withVenue) {
  return h('div', { class: 'filters' },
    chips([{ value: 'all', label: 'All games' }, { value: 'mtt', label: 'Tournaments' }, { value: 'cash', label: 'Cash' }], f.type, (v) => { f.type = v; rerender(); }),
    chips(PERIODS, f.period, (v) => { f.period = v; rerender(); }),
    withVenue && venues().length > 1 ? h('select', { 'aria-label': 'Venue', onchange: (e) => { f.venue = e.target.value; rerender(); } },
      h('option', { value: '' }, 'All venues'), venues().map((v) => h('option', { value: v, selected: v === f.venue }, v))) : null);
}

function statsView() {
  const ss = filterSessions(data.sessions, ui.filter);
  const head = [h('h2', {}, 'Stats'), filters(ui.filter, true)];
  if (!ss.length) return h('section', { class: 'view' }, head, h('p', { class: 'lede' }, done().length ? 'No finished sessions match these filters.' : 'Finish a session and your results show up here.'));
  const { all, mtt, cash, curve } = summarize(ss);
  const months = groupBy(ss, monthKey).sort((a, b) => b.key.localeCompare(a.key)).slice(0, 12);
  const venueRows = groupBy(ss, (s) => s.venue).sort((a, b) => b.sessions - a.sessions);
  const levelRows = groupBy(ss, levelKey).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
  return h('section', { class: 'view' }, head,
    h('div', { class: 'bighero' }, h('small', {}, 'Net result'), h('b', {}, M(all.profit, { sign: true })),
      h('span', {}, `${all.sessions} session${all.sessions > 1 ? 's' : ''} · ${fixed(all.hours)} hours · ${M(all.perHour, { sign: true })} an hour`)),
    h('div', { class: 'tiles' },
      tile('Invested', M(all.cost)), tile('Returned', M(all.ret)),
      tile('Winning sessions', `${all.winning} of ${all.sessions}`), tile('Deepest drop', M(-all.drawdown), all.drawdown ? 'neg' : ''),
      all.expenses ? tile('Expenses', M(all.expenses)) : null, all.expenses ? tile('After expenses', M(all.net, { sign: true }), tone(all.net)) : null),
    curve.length > 1 ? h('div', { class: 'panel' }, h('h3', {}, 'Running result'),
      lineChart(curve.map((p) => ({ x: p.t, y: p.v, tip: `${localDate(p.s.start)} ${sessionTitle(p.s)}: ${M(p.d, { sign: true })}, total ${M(p.v, { sign: true })}` })),
        { fmt: (v) => M(v), zero: true })) : null,
    mtt.count ? h('div', { class: 'panel' }, h('h3', {}, 'Tournaments'), h('div', { class: 'tiles' },
      tile('Played', String(mtt.count)), tile('ROI', pct(mtt.roi), tone(mtt.roi)), tile('Cashed', `${mtt.cashes} (${pct(mtt.itm)})`),
      tile('Result', M(mtt.profit, { sign: true }), tone(mtt.profit)), tile('Average cost', M(mtt.avgBuyIn)),
      mtt.biggest ? tile('Biggest cash', M(mtt.biggest.ret)) : null,
      mtt.avgFinishPct != null ? tile('Average finish', `top ${pct(mtt.avgFinishPct)}`) : null)) : null,
    cash.count ? h('div', { class: 'panel' }, h('h3', {}, 'Cash games'), h('div', { class: 'tiles' },
      tile('Sessions', String(cash.count)), tile('Hours', fixed(cash.hours)), tile('Result', M(cash.profit, { sign: true }), tone(cash.profit)),
      tile('Per hour', M(cash.perHour, { sign: true }), tone(cash.perHour)),
      cash.bbPerHour != null ? tile('Big blinds an hour', fixed(cash.bbPerHour), tone(cash.bbPerHour)) : null)) : null,
    barPanel('By month', months.map((m) => ({ ...m, label: new Date(`${m.key}-15`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) }))),
    venueRows.length > 1 ? barPanel('By venue', venueRows) : null,
    levelRows.length > 1 ? barPanel('By buy-in or stakes', levelRows) : null,
    all.sessions < 30 ? h('p', { class: 'hint' }, `Results swing a lot over ${all.sessions} session${all.sessions > 1 ? 's' : ''}. Tournament results in particular take hundreds of entries to settle.`) : null);
}

// Win/loss bars: length is the size of the result, color and sign say which way.
function barPanel(title, rows) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.profit)));
  return h('div', { class: 'panel' }, h('h3', {}, title), h('div', { class: 'brows' }, rows.map((r) =>
    h('div', { class: 'brow', title: `${r.label || r.key}: ${M(r.profit, { sign: true })} over ${r.sessions} session${r.sessions > 1 ? 's' : ''}, ${fixed(r.hours)} hours` },
      h('span', { class: 'bl' }, r.label || r.key),
      h('span', { class: 'bt' }, h('span', { class: `bf ${r.profit < 0 ? 'neg' : 'pos'}`, style: `width:${Math.max(2, (100 * Math.abs(r.profit)) / max)}%` })),
      h('span', { class: 'bv' }, h('b', { class: tone(r.profit) }, M(r.profit, { sign: true })), ` · ${r.sessions}`)))));
}

// Line chart with a crosshair and a tooltip. points: [{ x, y, tip }]
function lineChart(points, { fmt, zero }) {
  // Drawn at the width it will show at, so labels stay at their real size on a phone.
  const W = Math.round(Math.min(680, Math.max(300, main.clientWidth - 30))), H = Math.round(W < 480 ? 190 : 230), L = 58, R = 14, T = 14, B = 10;
  const ys = points.map((p) => p.y);
  let lo = Math.min(...ys, zero ? 0 : Infinity), hi = Math.max(...ys, zero ? 0 : -Infinity);
  if (hi === lo) hi = lo + 1;
  const padY = (hi - lo) * 0.06; hi += padY; if (lo < 0 || !zero) lo -= padY;
  const X = (i) => L + (points.length === 1 ? 0 : (i * (W - L - R)) / (points.length - 1));
  const Y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const ticks = [hi - padY, lo < 0 ? 0 : null, lo + (lo < 0 || !zero ? padY : 0)].filter((v) => v != null);
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'chart'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', points.map((p) => p.tip).join('; '));
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  svg.innerHTML = `${[...new Set(ticks)].map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="${v === 0 ? 'zero' : 'grid'}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="ax">${fmt(v).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`).join('')}
    <path d="${d}" class="ln"/><circle cx="${X(points.length - 1)}" cy="${Y(points.at(-1).y)}" r="4.5" class="end"/>
    <line class="xh" y1="${T}" y2="${H - B}" x1="0" x2="0" visibility="hidden"/><circle class="hov" r="5" visibility="hidden"/>`;
  const tipEl = h('div', { class: 'tip', hidden: true });
  const box = h('div', { class: 'chartbox' }, svg, tipEl);
  const show = (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = points.length === 1 ? 0 : Math.max(0, Math.min(points.length - 1, Math.round(((px - L) / (W - L - R)) * (points.length - 1))));
    const xh = svg.querySelector('.xh'), hov = svg.querySelector('.hov');
    xh.setAttribute('x1', X(i)); xh.setAttribute('x2', X(i)); xh.setAttribute('visibility', 'visible');
    hov.setAttribute('cx', X(i)); hov.setAttribute('cy', Y(points[i].y)); hov.setAttribute('visibility', 'visible');
    tipEl.hidden = false; tipEl.textContent = points[i].tip;
    const left = (X(i) / W) * r.width;
    tipEl.style.left = `${Math.min(Math.max(left, 90), r.width - 90)}px`;
  };
  const hide = () => { tipEl.hidden = true; svg.querySelectorAll('.xh,.hov').forEach((el) => el.setAttribute('visibility', 'hidden')); };
  svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show); svg.addEventListener('pointerleave', hide);
  return box;
}

// ---------- Review ----------
function reviewView() {
  const all = data.sessions;
  const flagged = all.flatMap((s) => s.hands.filter((x) => x.flag && !x.reviewed).map((x) => ({ s, x }))).sort((a, b) => Date.parse(b.x.at) - Date.parse(a.x.at));
  const reviewed = all.flatMap((s) => s.hands.filter((x) => x.flag && x.reviewed).map((x) => ({ s, x }))).sort((a, b) => Date.parse(b.x.at) - Date.parse(a.x.at)).slice(0, 10);
  const tags = tagCounts(all.filter((s) => Date.parse(s.start) > Date.now() - 90 * 86400000));
  const q = ui.search.trim().toLowerCase();
  const book = playerBook(all).filter((p) => !q || p.name.toLowerCase().includes(q) || p.notes.some((x) => (x.note || '').toLowerCase().includes(q)));
  const handCard = ({ s, x }) => h('div', { class: 'mrow' },
    h('div', { class: 'mtop' }, h('b', {}, [x.pos, x.cards].filter(Boolean).join(' · ') || 'Hand'), h('small', {}, `${dateLabel(x.at)} · ${sessionTitle(s)}`)),
    x.text ? h('p', {}, x.text) : null,
    (x.tags || []).length ? h('div', { class: 'tagrow' }, x.tags.map((t) => h('span', { class: 'tg' }, t))) : null,
    x.lesson ? h('p', { class: 'lesson' }, h('b', {}, 'Takeaway: '), x.lesson) : null,
    h('div', { class: 'controls' },
      h('button', { class: 'btn small', onclick: () => openSheet({ kind: 'hand', sid: s.id, id: x.id, x: { ...x }, review: true }) }, x.reviewed ? 'Edit takeaway' : 'Review'),
      x.reviewed ? null : h('button', { class: 'btn small secondary', onclick: () => { x.reviewed = true; save(); rerender(); } }, 'Done')));
  return h('section', { class: 'view' },
    h('div', { class: 'hero' }, h('h2', {}, 'Review'), h('p', { class: 'lede' }, 'Hands you flagged during play, the spots that keep coming up, and what you know about other players.')),
    h('div', { class: 'section' }, h('span', { class: 'sec-title' }, `To review (${flagged.length})`),
      flagged.length ? h('div', { class: 'mistakes' }, flagged.map(handCard)) : h('p', { class: 'hint' }, 'No flagged hands. Turn on "Flag to review" when you write a hand note.')),
    tags.length ? h('div', { class: 'panel' }, h('h3', {}, 'Spots in your hand notes, last 90 days'),
      h('div', { class: 'brows' }, tags.map((t) => h('div', { class: 'brow' }, h('span', { class: 'bl' }, t.tag),
        h('span', { class: 'bt' }, h('span', { class: 'bf neutral', style: `width:${(100 * t.n) / tags[0].n}%` })),
        h('span', { class: 'bv' }, h('b', {}, String(t.n)), t.flagged ? ` · ${t.flagged} flagged` : ''))))) : null,
    h('div', { class: 'section' }, h('span', { class: 'sec-title' }, 'Players'),
      textInput(ui.search, (v) => { ui.search = v; clearTimeout(ui.st); ui.st = setTimeout(() => { rerender(); document.getElementById('psearch')?.focus(); }, 250); },
        { id: 'psearch', placeholder: 'Search names and notes', type: 'search' }),
      book.length ? h('div', { class: 'mistakes' }, book.slice(0, 50).map((p) => h('div', { class: 'mrow' },
        h('div', { class: 'mtop' }, h('b', {}, p.name), h('small', {}, `${p.notes.length} note${p.notes.length > 1 ? 's' : ''}`)),
        p.styles.length ? h('div', { class: 'tagrow' }, p.styles.map((t) => h('span', { class: 'tg' }, t))) : null,
        p.notes.slice(0, 4).map((x) => h('button', { class: 'pnote', onclick: () => openSheet({ kind: 'player', sid: x.session.id, id: x.id, x: { ...x, session: undefined } }) },
          h('small', {}, `${dateLabel(x.at)} · ${x.session.venue || sessionTitle(x.session)}${x.seat ? ` · seat ${x.seat}` : ''}`), x.note || '(no note)')))))
        : h('p', { class: 'hint' }, q ? 'No players match.' : 'Player notes you add during a session are collected here by name.')),
    reviewed.length ? h('div', { class: 'section' }, h('span', { class: 'sec-title' }, 'Reviewed recently'), h('div', { class: 'mistakes' }, reviewed.map(handCard))) : null);
}

// ---------- Export ----------
function saveFile(name, type, text) {
  const blob = new Blob([text], { type });
  const file = new File([blob], name, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file], title: name }).catch(() => {});
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const stamp = () => localDate(new Date().toISOString());

function exportView() {
  const ss = filterSessions(data.sessions, ui.exp);
  const confirmWipe = ui.confirm === 'wipe';
  const text = ss.length ? summaryText(ss, ui.exp, cur()) : '';
  return h('section', { class: 'view' },
    h('div', { class: 'hero' }, h('h2', {}, 'Export'), h('p', { class: 'lede' }, 'Your data lives only on this phone. Export it to share results or keep a backup.')),
    h('div', { class: 'panel' }, h('h3', {}, 'Executive summary'),
      h('p', { class: 'hint' }, 'A one-page report: net result, ROI and cashes, cash game win rate, month and venue tables, the running result chart and the spots you noted most. It opens in any browser and prints to PDF.'),
      filters(ui.exp, false),
      ss.length ? [
        h('pre', { class: 'preview' }, text),
        h('div', { class: 'controls' },
          h('button', { class: 'btn', onclick: () => saveFile(`poker-summary-${stamp()}.html`, 'text/html', summaryHtml(ss, ui.exp, cur())) }, 'Save report'),
          h('button', { class: 'btn secondary', onclick: async (e) => {
            try { await navigator.clipboard.writeText(text); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Copy failed: select the text above'; }
          } }, 'Copy as text'))]
        : h('p', { class: 'hint' }, 'No finished sessions in this period.')),
    h('div', { class: 'panel' }, h('h3', {}, 'Raw data'),
      h('p', { class: 'hint' }, 'Spreadsheet files with every session and every entry, for Excel, Numbers or Google Sheets. These include all sessions, not just the period above.'),
      h('div', { class: 'controls' },
        h('button', { class: 'btn secondary', disabled: !data.sessions.length, onclick: () => saveFile(`poker-sessions-${stamp()}.csv`, 'text/csv', sessionsCsv(data.sessions)) }, 'Sessions (CSV)'),
        h('button', { class: 'btn secondary', disabled: !data.sessions.length, onclick: () => saveFile(`poker-entries-${stamp()}.csv`, 'text/csv', detailCsv(data.sessions)) }, 'All entries and notes (CSV)')),
      h('p', { class: 'hint' }, 'The backup file holds everything and can be restored here, for example on a new phone.'),
      h('div', { class: 'controls' },
        h('button', { class: 'btn secondary', disabled: !data.sessions.length, onclick: () => saveFile(`poker-tracker-backup-${stamp()}.json`, 'application/json', backupJson(data)) }, 'Backup file (JSON)'),
        h('label', { class: 'btn secondary filebtn' }, 'Restore from backup', h('input', { type: 'file', accept: '.json,application/json', onchange: restore }))),
      ui.msg ? h('p', { class: 'note' }, ui.msg) : null),
    h('div', { class: 'panel' }, h('h3', {}, 'Settings'),
      field('Currency symbol', h('select', { onchange: (e) => { data.settings.currency = e.target.value; save(); rerender(); } },
        ['$', '€', '£', '₪', ''].map((c) => h('option', { value: c, selected: c === cur() }, c || 'None')))),
      confirmWipe
        ? h('div', { class: 'reset' }, h('span', {}, 'Delete every session on this phone? Export a backup first if you might want it.'),
          h('button', { class: 'btn danger small', onclick: () => { data.sessions = []; save(); ui.confirm = null; render(); } }, 'Delete all'),
          h('button', { class: 'btn secondary small', onclick: () => { ui.confirm = null; rerender(); } }, 'Keep'))
        : h('button', { class: 'linkbtn', onclick: () => { ui.confirm = 'wipe'; rerender(); } }, 'Delete all data')));
}
async function restore(e) {
  const f = e.target.files?.[0]; if (!f) return;
  try {
    const obj = JSON.parse(await f.text());
    if (!validBackup(obj)) throw new Error('bad');
    const have = new Set(data.sessions.map((s) => s.id));
    const added = obj.sessions.filter((s) => !have.has(s.id));
    data.sessions.push(...added);
    if (obj.settings?.currency != null && !data.sessions.length) data.settings = obj.settings;
    save();
    ui.msg = `Restored ${added.length} session${added.length === 1 ? '' : 's'}${obj.sessions.length - added.length ? `; ${obj.sessions.length - added.length} were already here` : ''}.`;
  } catch { ui.msg = 'That file is not a Session Tracker backup.'; }
  rerender();
}

// ---------- sheets (forms that slide up) ----------
function openSheet(sheet) { ui.sheet = sheet; ui.sheetConfirm = false; renderSheet(); setTimeout(() => sheetRoot.querySelector('input:not([type=file]),textarea')?.focus({ preventScroll: true }), 50); }
function closeSheet() { ui.sheet = null; renderSheet(); }
function commit() { save(); closeSheet(); rerender(); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.sheet) closeSheet(); });

function renderSheet() {
  const sh = ui.sheet;
  document.body.classList.toggle('sheet-open', !!sh);
  if (!sh) { sheetRoot.replaceChildren(); return; }
  const s = sh.sid ? byId(sh.sid) : null;
  const body = { money: moneyForm, stack: stackForm, hand: handForm, player: playerForm, end: endForm, details: detailsForm }[sh.kind](sh, s);
  sheetRoot.replaceChildren(h('div', { class: 'scrim', onclick: closeSheet }),
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': body.title },
      h('div', { class: 'sheethead' }, h('h3', {}, body.title), h('button', { class: 'back', onclick: closeSheet }, 'Cancel')),
      body.content,
      h('div', { class: 'controls' }, h('button', { class: 'btn', onclick: body.onSave }, body.saveLabel || 'Save'),
        sh.id && body.onDelete ? (ui.sheetConfirm
          ? h('button', { class: 'btn danger', onclick: body.onDelete }, 'Confirm delete')
          : h('button', { class: 'btn secondary', onclick: () => { ui.sheetConfirm = true; renderSheet(); } }, 'Delete')) : null),
      body.error ? h('p', { class: 'note' }, body.error) : null));
}
const upsert = (list, sh, item) => {
  const i = sh.id ? list.findIndex((x) => x.id === sh.id) : -1;
  if (i >= 0) list[i] = { ...list[i], ...item }; else list.push({ id: uid(), at: new Date().toISOString(), ...item });
};
const remover = (s, listName, sh) => () => { s[listName] = s[listName].filter((x) => x.id !== sh.id); commit(); };
const timeField = (obj) => obj.at ? field('Time', h('input', { type: 'datetime-local', value: toInput(obj.at), oninput: (e) => { obj.at = fromInput(e.target.value) || obj.at; } })) : null;

function moneyForm(sh, s) {
  const m = sh.m;
  const kinds = (s.type === 'mtt' ? ['buyin', 'rebuy', 'addon', 'prize', 'bounty'] : ['buyin', 'topup', 'cashout']).concat('expense');
  return {
    title: sh.id ? 'Edit entry' : KIND_LABEL[m.kind],
    content: h('div', { class: 'formgrid' },
      h('div', { class: 'wide' }, chips(kinds.map((k) => ({ value: k, label: KIND_LABEL[k] })), m.kind, (v) => { m.kind = v; renderSheet(); })),
      field('Amount', numInput(m.amount, (v) => (m.amount = v), { class: 'bignum' })),
      field('Note', textInput(m.note, (v) => (m.note = v), { placeholder: m.kind === 'expense' ? 'Travel, food, dealer tips' : 'Optional' })),
      sh.id ? timeField(m) : null),
    error: sh.error,
    onSave: () => {
      if (!(n(m.amount) > 0)) { sh.error = 'Enter an amount.'; return renderSheet(); }
      upsert(s.money, sh, { kind: m.kind, amount: n(m.amount), note: (m.note || '').trim(), ...(m.at ? { at: m.at } : {}) });
      commit();
    },
    onDelete: remover(s, 'money', sh),
  };
}

function stackForm(sh, s) {
  const x = sh.x;
  const bbShown = n(x.chips) && n(x.bb) ? `${fixed(x.chips / x.bb, 1)} big blinds` : '';
  return {
    title: sh.id ? 'Edit stack' : 'Stack update',
    content: h('div', { class: 'formgrid' },
      field('Chips', numInput(x.chips, (v) => { x.chips = v; sheetRoot.querySelector('.bbshow').textContent = n(x.chips) && n(x.bb) ? `${fixed(x.chips / x.bb, 1)} big blinds` : ''; }, { class: 'bignum' })),
      field('Big blind', numInput(x.bb, (v) => { x.bb = v; sheetRoot.querySelector('.bbshow').textContent = n(x.chips) && n(x.bb) ? `${fixed(x.chips / x.bb, 1)} big blinds` : ''; })),
      s.type === 'mtt' ? field('Level', numInput(x.level, (v) => (x.level = v), { step: '1' })) : null,
      h('p', { class: 'bbshow mono wide' }, bbShown),
      sh.id ? timeField(x) : null),
    error: sh.error,
    onSave: () => {
      if (n(x.chips) == null) { sh.error = 'Enter your chip count.'; return renderSheet(); }
      upsert(s.stacks, sh, { chips: n(x.chips), bb: n(x.bb), level: n(x.level), ...(x.at ? { at: x.at } : {}) });
      commit();
    },
    onDelete: remover(s, 'stacks', sh),
  };
}

function handForm(sh, s) {
  const x = sh.x;
  return {
    title: sh.review ? 'Review hand' : sh.id ? 'Edit hand note' : 'Hand note',
    content: h('div', { class: 'formgrid' },
      h('div', { class: 'wide' }, h('span', { class: 'lbl' }, 'Your position'), chips(POSITIONS.map((p) => ({ value: p, label: p })), x.pos, (v) => { x.pos = x.pos === v ? '' : v; renderSheet(); })),
      field('Your cards', textInput(x.cards, (v) => (x.cards = v), { placeholder: 'e.g. AQs or Ah Qh', autocapitalize: 'characters', autocomplete: 'off' })),
      field('Stack (bb)', numInput(x.stackBB, (v) => (x.stackBB = v))),
      h('label', { class: 'field wide' }, h('span', { class: 'lbl' }, 'What happened'),
        h('textarea', { rows: 3, placeholder: 'e.g. CO opens 2.2bb, I 3-bet 7bb from BTN, he jams 25bb, I fold', oninput: (e) => (x.text = e.target.value) }, x.text || '')),
      field('Won or lost (optional)', h('input', { type: 'number', inputmode: 'decimal', step: 'any', value: x.result ?? '', oninput: (e) => (x.result = e.target.value) }), 'Use a minus sign for a loss'),
      h('div', { class: 'wide' }, h('span', { class: 'lbl' }, 'Spot'), h('div', { class: 'chips wrap' },
        HAND_TAGS.map((t) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String((x.tags || []).includes(t)), onclick: () => {
          x.tags = (x.tags || []).includes(t) ? x.tags.filter((y) => y !== t) : [...(x.tags || []), t]; renderSheet();
        } }, t)))),
      h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: x.flag, onchange: (e) => (x.flag = e.target.checked) }), 'Flag to review later'),
      sh.review || x.flag || x.lesson ? h('label', { class: 'field wide' }, h('span', { class: 'lbl' }, 'Takeaway'),
        h('textarea', { rows: 2, placeholder: 'What would you do next time?', oninput: (e) => (x.lesson = e.target.value) }, x.lesson || '')) : null,
      sh.id ? timeField(x) : null),
    saveLabel: sh.review ? 'Save as reviewed' : 'Save',
    onSave: () => {
      upsert(s.hands, sh, { pos: x.pos || '', cards: (x.cards || '').trim(), stackBB: n(x.stackBB), text: (x.text || '').trim(), result: n(x.result),
        tags: x.tags || [], flag: !!x.flag || !!sh.review, reviewed: sh.review ? true : !!x.reviewed, lesson: (x.lesson || '').trim(), ...(x.at ? { at: x.at } : {}) });
      commit();
    },
    onDelete: remover(s, 'hands', sh),
  };
}

function playerForm(sh, s) {
  const x = sh.x;
  const known = [...new Set(data.sessions.flatMap((ss) => ss.players.map((p) => p.name)).filter(Boolean))];
  return {
    title: sh.id ? 'Edit player note' : 'Player note',
    content: h('div', { class: 'formgrid' },
      field('Name or description', textInput(x.name, (v) => (x.name = v), { list: 'players', placeholder: 'e.g. Moshe, or Grey hoodie', autocomplete: 'off' })),
      h('datalist', { id: 'players' }, known.map((p) => h('option', { value: p }))),
      field('Seat', numInput(x.seat, (v) => (x.seat = v), { step: '1' })),
      h('div', { class: 'wide' }, h('span', { class: 'lbl' }, 'Plays'), h('div', { class: 'chips wrap' },
        PLAYER_STYLES.map((t) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String((x.styles || []).includes(t)), onclick: () => {
          x.styles = (x.styles || []).includes(t) ? x.styles.filter((y) => y !== t) : [...(x.styles || []), t]; renderSheet();
        } }, t)))),
      h('label', { class: 'field wide' }, h('span', { class: 'lbl' }, 'Note'),
        h('textarea', { rows: 3, placeholder: 'e.g. Limps a lot from early position, folds to 3-bets, overbets the river when strong', oninput: (e) => (x.note = e.target.value) }, x.note || '')),
      sh.id ? timeField(x) : null),
    error: sh.error,
    onSave: () => {
      if (!(x.name || '').trim()) { sh.error = 'Give the player a name or a description so notes can be found later.'; return renderSheet(); }
      upsert(s.players, sh, { name: x.name.trim(), seat: (x.seat ?? '').toString().trim(), styles: x.styles || [], note: (x.note || '').trim(), ...(x.at ? { at: x.at } : {}) });
      commit();
    },
    onDelete: remover(s, 'players', sh),
  };
}

function endForm(sh, s) {
  const x = sh.x;
  const isMtt = s.type === 'mtt';
  const t = totals(s);
  return {
    title: isMtt ? 'End tournament' : 'Cash out',
    content: h('div', { class: 'formgrid' },
      field(isMtt ? 'Prize (0 if you busted)' : 'Cash-out amount', numInput(x.amount, (v) => (x.amount = v), { class: 'bignum' }),
        isMtt && t.ret ? `Bounties already logged: ${M(t.ret)}` : null),
      isMtt ? field('Finish place', numInput(x.finish, (v) => (x.finish = v), { step: '1' })) : null,
      isMtt ? field('Players entered', numInput(x.field, (v) => (x.field = v), { step: '1' })) : null,
      field('Ended at', h('input', { type: 'datetime-local', value: x.end, oninput: (e) => (x.end = e.target.value) })),
      h('p', { class: 'hint wide' }, `You are in for ${M(t.cost)}.`)),
    error: sh.error,
    saveLabel: 'End session',
    onSave: () => {
      if (!isMtt && n(x.amount) == null) { sh.error = 'Enter what you cashed out, 0 if you lost it all.'; return renderSheet(); }
      const end = fromInput(x.end) || new Date().toISOString();
      if (n(x.amount) > 0) s.money.push({ id: uid(), kind: isMtt ? 'prize' : 'cashout', amount: n(x.amount), at: end, note: '' });
      if (isMtt) { s.finish = n(x.finish); s.field = n(x.field); }
      s.end = end; s.status = 'done';
      save(); closeSheet(); ui.tab = 'sessions'; ui.open = s.id; render();
    },
  };
}

// Edit a session's details, or add one you already played.
function detailsForm(sh, s) {
  if (!sh.x) {
    sh.x = s ? { type: s.type, venue: s.venue, name: s.name, stakes: s.stakes, bb: s.bb ?? '', buyIn: s.buyIn || '', start: toInput(s.start), end: toInput(s.end), field: s.field ?? '', finish: s.finish ?? '', notes: s.notes }
      : { type: 'mtt', venue: '', name: '', stakes: '', bb: '', buyIn: '', rebuys: '', addons: '', ret: '', start: '', end: '', field: '', finish: '', notes: '' };
  }
  const x = sh.x;
  const isMtt = x.type === 'mtt';
  return {
    title: s ? 'Edit session' : 'Add a past session',
    content: h('div', { class: 'formgrid' },
      h('div', { class: 'wide' }, chips([{ value: 'mtt', label: 'Tournament' }, { value: 'cash', label: 'Cash game' }], x.type, (v) => { x.type = v; renderSheet(); })),
      field('Venue', textInput(x.venue, (v) => (x.venue = v), { list: 'venues2', autocomplete: 'off' })),
      h('datalist', { id: 'venues2' }, venues().map((v) => h('option', { value: v }))),
      field(isMtt ? 'Tournament' : 'Game', textInput(x.name, (v) => (x.name = v))),
      !isMtt ? field('Stakes', textInput(x.stakes, (v) => (x.stakes = v), { placeholder: 'e.g. 1/2' })) : null,
      !isMtt ? field('Big blind', numInput(x.bb, (v) => (x.bb = v))) : null,
      field('Started', h('input', { type: 'datetime-local', value: x.start, oninput: (e) => (x.start = e.target.value) })),
      field('Ended', h('input', { type: 'datetime-local', value: x.end, oninput: (e) => (x.end = e.target.value) })),
      s ? field(isMtt ? 'Default rebuy amount' : 'Default top-up', numInput(x.buyIn, (v) => (x.buyIn = v)), 'Buy-ins and payouts are edited in the session\u2019s list') : [
        field('Buy-in', numInput(x.buyIn, (v) => (x.buyIn = v))),
        isMtt ? field('Rebuys (total)', numInput(x.rebuys, (v) => (x.rebuys = v))) : field('Top-ups (total)', numInput(x.rebuys, (v) => (x.rebuys = v))),
        isMtt ? field('Add-ons (total)', numInput(x.addons, (v) => (x.addons = v))) : null,
        field(isMtt ? 'Prize and bounties' : 'Cash-out', numInput(x.ret, (v) => (x.ret = v)))],
      isMtt ? field('Finish place', numInput(x.finish, (v) => (x.finish = v), { step: '1' })) : null,
      isMtt ? field('Players entered', numInput(x.field, (v) => (x.field = v), { step: '1' })) : null,
      h('label', { class: 'field wide' }, h('span', { class: 'lbl' }, 'Notes'), h('textarea', { rows: 2, oninput: (e) => (x.notes = e.target.value) }, x.notes || ''))),
    error: sh.error,
    saveLabel: s ? 'Save' : 'Add session',
    onSave: () => {
      const start = fromInput(x.start);
      if (!start) { sh.error = 'Enter when the session started.'; return renderSheet(); }
      const end = fromInput(x.end);
      if (end && Date.parse(end) < Date.parse(start)) { sh.error = 'The end time is before the start time.'; return renderSheet(); }
      const common = { type: x.type, venue: (x.venue || '').trim(), name: (x.name || '').trim(), stakes: x.type === 'cash' ? (x.stakes || '').trim() : '',
        bb: x.type === 'cash' ? n(x.bb) : null, field: x.type === 'mtt' ? n(x.field) : null, finish: x.type === 'mtt' ? n(x.finish) : null, notes: x.notes || '' };
      if (s) {
        Object.assign(s, common, { buyIn: n(x.buyIn) ?? 0, start, end: s.status === 'live' ? end : (end || s.end) });
        if (end && s.status === 'live') s.status = 'done';
      } else {
        if (!end) { sh.error = 'Enter when the session ended.'; return renderSheet(); }
        const ns = newSession({ ...common, buyIn: n(x.buyIn) ?? 0, start, status: 'done' });
        Object.assign(ns, common, { end });
        const add = (kind, v) => { if (n(v) > 0) ns.money.push({ id: uid(), kind, amount: n(v), at: kind === 'prize' || kind === 'cashout' ? end : start, note: '' }); };
        add(x.type === 'mtt' ? 'rebuy' : 'topup', x.rebuys);
        if (x.type === 'mtt') add('addon', x.addons);
        add(x.type === 'mtt' ? 'prize' : 'cashout', x.ret);
        data.sessions.push(ns);
        ui.tab = 'sessions'; ui.open = ns.id;
      }
      save(); closeSheet(); render();
    },
  };
}

const views = { live: liveView, sessions: sessionsView, stats: statsView, review: reviewView, export: exportView };
render();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
