// Session Tracker screens: Live, Sessions, Stats, Bankroll, Review and Export. Data stays in this browser.
import {
  newSession, normalize, totals, hours, uid, summarize, filterResults, groupBy, monthKey, levelKey, tagCounts, stackSeries, continuable, stageFor, cashNow,
  limitAlert, onBreak, breakHours, sinceBreak, positions, nextPosition, played, handStats, logOf, bankrollCurve, cover, validBackup,
  KIND_LABEL, RETURN_KINDS, PERIODS, T_TYPES, MOODS, PLAYER_TYPES, TABLE_SIZES, HAND_GRID,
} from './model.js';
import { pct, fixed, localDate, localTime, sessionsCsv, detailCsv, backupJson, summaryHtml, summaryText, countLabel } from './export.js';
import { isPocketTrack, fromPocketTrack } from './import.js';
import { lineChart, barPanel } from './charts.js';
import { renderSheet } from './sheets.js';
import { handSummary } from './hands.js';
import {
  data, ui, app, save, cur, M, byId, eventOf, live, done, venues, book, sessionTitle, resultTitle, toInput, n, dur, dateLabel, tone, plural,
  h, opts, chips, field, group, numInput, textInput, tile, btn, link, openSheet, change, toast, hideToast, applyTheme,
} from './state.js';

navigator.storage?.persist?.().catch(() => {});
const main = document.getElementById('main');
function render() {
  document.querySelectorAll('nav.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === ui.tab)));
  document.querySelector('nav.tabs .dot').hidden = !live().length;
  const y = ui.keepScroll && !ui.toTop ? window.scrollY : 0;
  main.replaceChildren(views[ui.tab]());
  if (app.saveFailed) main.prepend(h('p', { class: 'note' }, 'This browser is not letting the tracker save. Export a backup now so nothing is lost.'));
  window.scrollTo(0, y); ui.keepScroll = false; ui.toTop = false;
}
const rerender = () => { ui.keepScroll = true; render(); };
Object.assign(app, { render, rerender, renderSheet });
document.querySelectorAll('nav.tabs button').forEach((b) => b.addEventListener('click', () => {
  Object.assign(ui, { tab: b.dataset.view, open: null, confirm: null, msg: '' }); hideToast(); render();
}));

// Clocks on live sessions tick without re-rendering the page.
const clockText = (s) => dur(onBreak(s) ? (Date.now() - Date.parse(onBreak(s).start)) / 3600000 : hours(s));
const breakDue = (s) => data.settings.breakEvery > 0 && !onBreak(s) && sinceBreak(s) * 60 >= data.settings.breakEvery;
const buzzed = new Set();
function tick() {
  document.querySelectorAll('[data-clock]').forEach((el) => { const s = byId(el.dataset.clock); if (s) el.textContent = clockText(s); });
  document.querySelectorAll('[data-break]').forEach((el) => {
    const s = byId(el.dataset.break); if (!s) return;
    el.hidden = !breakDue(s);
    el.querySelector('span').textContent = `You have played ${dur(sinceBreak(s))} without a break.`;
    const key = `${s.id}-${s.breaks.length}`;
    if (!el.hidden && !buzzed.has(key)) { buzzed.add(key); navigator.vibrate?.([200, 100, 200]); }
  });
}
setInterval(tick, 15000);
const confirmRow = (key, ask, yes, act, opener) => (ui.confirm === key
  ? h('div', { class: 'reset' }, h('span', {}, ask), btn(yes, act, 'danger small'), btn('Keep', () => { ui.confirm = null; rerender(); }, 'secondary small'))
  : link(opener, () => { ui.confirm = key; rerender(); }));

// ---------- Live ----------
function liveView() {
  const ls = live();
  return h('section', { class: 'view' },
    ls.map(livePanel),
    ls.length ? link(ui.startAnother ? 'Hide' : 'Start another session at the same time', () => { ui.startAnother = !ui.startAnother; rerender(); }) : null,
    !ls.length || ui.startAnother ? [continuePanel(), startPanel()] : null,
    link('Add a session you already played', () => openSheet({ kind: 'details' })));
}

function continuePanel() {
  const rs = continuable(data.sessions);
  if (!rs.length) return null;
  return h('div', { class: 'section' }, h('span', { class: 'sec-title' }, 'Tournaments still open'), rs.map((r) => h('div', { class: 'panel' },
    h('div', {}, h('h3', {}, resultTitle(r)), h('p', { class: 'hint' },
      `${r.bag != null ? `Bagged ${r.bag.toLocaleString()}` : `Busted ${r.last.day || 'last flight'}`} · in for ${M(r.cost)} · ${dateLabel(r.last.start)}`)),
    h('div', { class: 'controls' },
      r.bag != null ? btn('Start next day', () => openSheet({ kind: 'next', event: r.id, stage: 'day' }), 'small') : null,
      r.last.stage === 'flight' ? btn('Another flight', () => openSheet({ kind: 'next', event: r.id, stage: 'flight' }), 'small secondary') : null,
      confirmRow(`close-${r.id}`, 'No more days to play in this one?', 'Close it', () => { r.last.eventClosed = true; save(); ui.confirm = null; rerender(); }, 'Close it')))));
}

const blankStart = (type) => ({ type, venue: '', name: '', stakes: '', bb: '', buyIn: '', tType: 'standard', multi: false, day: 'Day 1A', moodStart: '' });
function startPanel() {
  const f = (ui.start ||= blankStart('mtt'));
  const last = done().find((s) => s.type === f.type);
  const mtt = f.type === 'mtt';
  // Empty boxes use what they show in grey: your last session, or 1/3 for cash.
  const hint = { venue: last?.venue || '', stakes: last?.stakes || '1/3', bb: last?.bb || 3, buyIn: last?.buyIn || '' };
  return h('div', { class: 'panel' },
    h('div', { class: 'hero' }, h('h2', {}, 'Start a session'), h('p', { class: 'lede' }, 'Log buy-ins, your stack, hands and players while you play.')),
    chips([{ value: 'mtt', label: 'Tournament' }, { value: 'cash', label: 'Cash game' }], f.type, (v) => { ui.start = { ...f, type: v, buyIn: '' }; rerender(); }),
    h('div', { class: 'formgrid' },
      field('Venue', textInput(f.venue, (v) => (f.venue = v), { list: 'venues', placeholder: hint.venue || 'Casino or club', autocomplete: 'off' })),
      h('datalist', { id: 'venues' }, venues().map((v) => h('option', { value: v }))),
      field(mtt ? 'Tournament name' : 'Game', textInput(f.name, (v) => (f.name = v), { placeholder: mtt ? 'e.g. Winter Main Event' : 'e.g. No-limit hold\'em' })),
      field(mtt ? 'Buy-in (with fee)' : 'Buy-in', numInput(f.buyIn, (v) => (f.buyIn = v), { placeholder: String(hint.buyIn) })),
      mtt ? null : [field('Stakes', textInput(f.stakes, (v) => (f.stakes = v), { placeholder: hint.stakes })),
        field('Big blind', numInput(f.bb, (v) => (f.bb = v), { placeholder: String(hint.bb) }))],
      mtt ? [
        group('Tournament type', chips(Object.entries(T_TYPES).map(([value, label]) => ({ value, label })), f.tType, (v) => { f.tType = v; rerender(); }, true)),
        group('Length', chips([{ value: false, label: 'One day' }, { value: true, label: 'Multi-day' }], f.multi, (v) => { f.multi = v; rerender(); })),
        f.multi ? field('Flight', textInput(f.day, (v) => (f.day = v))) : null] : null,
      group('How do you feel?', chips(opts(MOODS), f.moodStart, (v) => { f.moodStart = f.moodStart === v ? '' : v; rerender(); }, true))),
    btn('Start session', () => {
      const day = mtt && f.multi ? f.day.trim() || 'Day 1' : '';
      const s = newSession({ type: f.type, venue: f.venue.trim() || hint.venue, name: f.name.trim(), stakes: mtt ? '' : f.stakes.trim() || hint.stakes,
        bb: mtt ? null : n(f.bb) ?? hint.bb, buyIn: n(f.buyIn) ?? (+hint.buyIn || 0), tType: mtt ? f.tType : 'standard', day, stage: stageFor(day), moodStart: f.moodStart });
      if (last) s.table.size = last.table.size;
      data.sessions.push(s); save();
      ui.start = blankStart(f.type); ui.startAnother = false;
      render();
    }, 'big'));
}

const PANES = [{ value: 'session', label: 'Session' }, { value: 'hands', label: 'Hands' }, { value: 'table', label: 'Table' }];
function livePanel(s) {
  const mtt = s.type === 'mtt';
  const r = mtt ? eventOf(s) : null;
  const pause = onBreak(s);
  const pane = ui.pane[s.id] || 'session';
  const alert = limitAlert(s, data.bankroll, r?.cost);
  const alertText = alert && { mtt: `You are in for ${M(alert.at)}, at or over your ${M(alert.limit)} limit for one tournament.`,
    loss: `Stop-loss reached: down ${M(-alert.at)} (limit ${M(alert.limit)}).`, win: `Stop-win reached: up ${M(alert.at)} (limit ${M(alert.limit)}).` }[alert.kind];
  return h('div', { class: `livecard${pause ? ' paused' : ''}` },
    h('div', { class: 'livehead' },
      h('div', {}, h('small', { class: 'livetag' }, h('span', { class: 'pulse' }), [pause ? 'On break' : mtt ? 'Live tournament' : 'Live cash game', s.day].filter(Boolean).join(' · ')),
        h('h2', {}, sessionTitle({ ...s, day: '' })), h('p', { class: 'lede' }, [s.venue, mtt ? (s.tType !== 'standard' && T_TYPES[s.tType]) : s.name && s.stakes].filter(Boolean).join(' · ') || 'No venue set')),
      h('div', { class: 'clock' }, h('small', {}, pause ? 'Break' : 'Playing'), h('b', { 'data-clock': s.id }, clockText(s)),
        h('button', { type: 'button', class: 'btn small secondary', onclick: () => change(s, pause ? 'Back from break' : 'Break started', () => {
          const now = new Date().toISOString();
          if (pause) onBreak(s).end = now; else s.breaks.push({ start: now, end: null });
        }) }, pause ? 'End break' : 'Take a break'))),
    alertText ? h('p', { class: `alert ${alert.kind}`, role: 'alert' }, alertText) : null,
    h('p', { class: 'alert due', 'data-break': s.id, hidden: !breakDue(s) }, h('span', {}, `You have played ${dur(sinceBreak(s))} without a break.`)),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Live tools' }, PANES.map((p) => h('button', { type: 'button', 'aria-pressed': String(p.value === pane), onclick: () => { ui.pane[s.id] = p.value; rerender(); } },
      p.label, p.value === 'hands' && s.log.length ? h('span', { class: 'count' }, s.log.length) : null))),
    { session: sessionPane, hands: handsPane, table: tablePane }[pane](s, r));
}

function sessionPane(s, r) {
  const mtt = s.type === 'mtt';
  const t = totals(s);
  const lastStack = stackSeries(s).at(-1), raw = s.stacks.at(-1);
  const act = (label, sheet, cls = '') => h('button', { type: 'button', class: `qa ${cls}`, onclick: () => openSheet({ sid: s.id, ...sheet }) }, label);
  const now = mtt ? null : cashNow(s);
  return [
    h('div', { class: 'tiles' },
      tile('In for', M(mtt ? r.cost : t.cost)),
      mtt ? tile('Entries', String(r.entries)) : now != null ? tile('Up or down', M(now, { sign: true }), tone(now)) : null,
      lastStack ? tile('Stack', lastStack.bb != null ? `${fixed(lastStack.bb, 0)} bb` : lastStack.chips.toLocaleString()) : null,
      mtt && r.ret ? tile('Bounties', M(r.ret)) : null),
    h('div', { class: 'quick' },
      act('Stack', { kind: 'stack', x: { chips: '', bb: raw?.bb ?? s.bb ?? '', level: raw?.level ?? '' } }),
      mtt ? act('Re-entry', { kind: 'money', m: { kind: 'reentry', amount: s.buyIn || '' } }) : act('Top-up', { kind: 'money', m: { kind: 'topup', amount: s.buyIn || '' } }),
      mtt ? act('Add-on', { kind: 'money', m: { kind: 'addon', amount: '' } }) : null,
      mtt && s.tType !== 'standard' ? act('Bounty', { kind: 'money', m: { kind: 'bounty', amount: '' } }) : null,
      act('Expense', { kind: 'money', m: { kind: 'expense', amount: '' } }),
      act('Hand note', { kind: 'hand', x: { pos: ui.pick[s.id]?.pos || '', cards: '', stackBB: lastStack?.bb ? Math.round(lastStack.bb) : '', text: '', result: '', tags: [], flag: false } }, 'note'),
      act('Player note', { kind: 'player', x: { name: '', seat: '', type: '', styles: [], note: '' } }, 'note')),
    timeline(s, 6),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Session notes'),
      h('textarea', { rows: 2, placeholder: 'Table dynamics, how you feel, anything to remember', oninput: (e) => { s.notes = e.target.value; save(); } }, s.notes)),
    h('div', { class: 'controls' },
      btn(mtt ? 'End this day' : 'Cash out', () => openSheet({ kind: 'end', sid: s.id, x: { amount: '', outcome: '', bagged: '', bounty: '', finish: s.finish ?? '', field: s.field ?? '',
        end: toInput(new Date().toISOString()), moodEnd: s.moodEnd, ratings: [...s.ratings], notes: s.notes } }), 'big'),
      link('Open full session', () => { ui.tab = 'sessions'; ui.open = s.id; render(); })),
  ];
}

// Hand-by-hand log: tap your cards, then what you did. The position moves on by itself.
function handsPane(s) {
  const size = s.table.size;
  const pick = (ui.pick[s.id] ||= { pos: nextPosition(s.log.at(-1)?.pos, size), hand: null });
  if (pick.pos && !positions(size).includes(pick.pos)) pick.pos = '';
  const st = handStats(s.log);
  const last = s.log.at(-1);
  const add = (action) => {
    const before = { ...pick };
    const x = { id: uid(), at: new Date().toISOString(), pos: pick.pos, hand: pick.hand, action, result: null, amount: null, villain: '', note: '' };
    s.log.push(x);
    ui.pick[s.id] = { pos: nextPosition(pick.pos, size), hand: null };
    navigator.vibrate?.(15);
    save(); rerender();
    toast([x.pos, x.hand, action].filter(Boolean).join(' '), () => { s.log = s.log.filter((q) => q.id !== x.id); ui.pick[s.id] = before; save(); rerender(); });
  };
  const act = (a, cls) => h('button', { type: 'button', class: `qa act-${cls}`, onclick: () => add(a) }, a);
  const hrs = hours(s);
  return [
    h('p', { class: 'hint' }, 'Optional. Tap your cards, then what you did before the flop. You can fold without noting the cards.'),
    h('div', { class: 'rowhead' }, h('span', { class: 'lbl' }, 'Position'), sizeSelect(s)),
    h('div', { class: 'poschips', style: `--n:${Math.min(size, 5)}` }, positions(size).map((p) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(p === pick.pos), onclick: () => { pick.pos = p; rerender(); } }, p))),
    h('div', { class: 'hgrid', role: 'group', 'aria-label': 'Your cards' }, HAND_GRID.flat().map((c) => h('button', { type: 'button', class: `hc ${c.length === 2 ? 'pair' : c[2] === 's' ? 'suited' : ''}`,
      'aria-pressed': String(c === pick.hand), onclick: () => { pick.hand = pick.hand === c ? null : c; rerender(); } }, c))),
    h('div', { class: 'acts' }, act('Fold', 'fold'), act('Call', 'call'), act('Raise', 'raise'), act('3-bet', 'raise'), act('All-in', 'jam'), act('Limp', 'call'), pick.pos === 'BB' || !pick.pos ? act('Check', 'fold') : null,
      h('button', { type: 'button', class: 'qa', onclick: () => { ui.pick[s.id] = { pos: nextPosition(pick.pos, size), hand: null }; rerender(); } }, 'Skip hand')),
    last ? h('div', { class: 'lasthand' },
      h('div', { class: 'rowhead' }, h('span', {}, h('small', {}, 'Last hand '), h('b', {}, [last.pos, last.hand, last.action].filter(Boolean).join(' '))),
        h('span', { class: 'controls' }, link('Edit', () => openSheet({ kind: 'log', sid: s.id, id: last.id, x: { ...last } })),
          link('Write a hand note', () => openSheet({ kind: 'hand', sid: s.id, x: { pos: last.pos, cards: last.hand || '', stackBB: '', text: '', result: '', tags: [], flag: true } })))),
      last.action !== 'Fold' ? chips(opts(['Won', 'Lost', 'Chopped']), last.result, (v) => { last.result = last.result === v ? null : v; save(); rerender(); }) : null,
      last.result ? h('div', { class: 'formgrid' },
        s.type === 'cash' && last.result !== 'Chopped' ? field(last.result === 'Won' ? 'Won how much' : 'Lost how much', numInput(last.amount, (v) => { last.amount = n(v); save(); })) : null,
        field('Villain showed', textInput(last.villain, (v) => { last.villain = v.trim(); save(); }, { placeholder: 'e.g. KQs', autocomplete: 'off' }))) : null) : null,
    st.n ? h('div', { class: 'tiles' }, tile('Hands', String(st.n)), tile('VPIP', pct(st.vpip)), tile('PFR', pct(st.pfr)), tile('Won–lost', `${st.won}–${st.lost}`)) : null,
    st.n ? btn(ui.liveSum ? 'Hide summary' : 'Positions and heat chart', () => { ui.liveSum = !ui.liveSum; rerender(); }, 'secondary') : null,
    ui.liveSum ? handSummary(logOf([s]), { title: 'So far today', perHour: hrs > 0.25 ? st.n / hrs : null }) : null,
  ];
}
const sizeSelect = (s) => h('label', { class: 'inline' }, h('span', {}, 'Players'), h('select', { onchange: (e) => change(s, `Table set to ${e.target.value} players`, () => {
  s.table.size = +e.target.value;
  for (const k of Object.keys(s.table.seats)) if (+k > s.table.size) delete s.table.seats[k];
  if (s.table.me > s.table.size) s.table.me = null;
}) }, TABLE_SIZES.map((k) => h('option', { value: k, selected: k === s.table.size }, k))));

// Table map: the dealer sits at the top and seats run clockwise from the dealer's left.
function tablePane(s) {
  const { size, seats, me } = s.table;
  const picking = ui.pickMe === s.id;
  const seatEl = (i) => {
    const a = (2 * Math.PI * i) / (size + 1);
    const p = s.players.find((q) => q.id === seats[i]);
    const mine = me === i;
    const label = mine ? 'You' : p ? p.name : '';
    return h('button', { type: 'button', class: `tseat${mine ? ' me' : p ? ` on t-${(p.type || 'none').toLowerCase()}` : ''}`,
      style: `left:${50 + 41 * Math.sin(a)}%;top:${50 - 41 * Math.cos(a)}%`, 'aria-label': `Seat ${i}${label ? `: ${label}${p?.type ? `, ${p.type}` : ''}` : ', empty'}`,
      onclick: () => {
        if (picking || mine) return change(s, mine ? 'Seat cleared' : `You are in seat ${i}`, () => { ui.pickMe = null; s.table.me = mine ? null : i; if (!mine) delete seats[i]; });
        openSheet({ kind: 'player', sid: s.id, seat: true, ...(p ? { id: p.id, x: { ...p } } : { x: { name: '', seat: String(i), type: '', styles: [], note: '' } }) });
      } }, h('small', {}, i), h('span', {}, label || '+'), p?.type && !mine ? h('em', {}, p.type) : null);
  };
  return [
    h('div', { class: 'rowhead' }, h('p', { class: 'hint' }, picking ? 'Tap the seat you are in.' : 'Tap a seat to add a player.'), sizeSelect(s)),
    h('div', { class: `tmap${picking ? ' picking' : ''}` }, h('div', { class: 'felt' }), h('span', { class: 'dealer' }, 'Dealer'),
      Array.from({ length: size }, (_, i) => seatEl(i + 1))),
    h('div', { class: 'legend' }, PLAYER_TYPES.map((t) => h('span', {}, h('i', { class: `t-${t.toLowerCase()}` }), t))),
    h('div', { class: 'controls' },
      btn(picking ? 'Never mind' : me ? 'I moved seats' : 'Set my seat', () => { ui.pickMe = picking ? null : s.id; rerender(); }, 'small secondary'),
      Object.keys(seats).length || me ? btn('New table: clear seats', () => change(s, 'Seats cleared', () => { s.table.seats = {}; s.table.me = null; }), 'small secondary') : null),
    h('p', { class: 'hint' }, 'Clearing seats keeps your notes. Find them by name under Review.'),
  ];
}

// Everything logged in a session, newest first. The hand-by-hand log is summed up separately.
function events(s) {
  const of = (kind, list, at = 'at') => list.map((item, index) => ({ at: item[at], kind, item, index }));
  return [...of('money', s.money), ...of('stack', s.stacks), ...of('hand', s.hands), ...of('player', s.players), ...of('break', s.breaks, 'start')]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
function eventRow(s, { kind, item: x, index }) {
  let label, value = '', cls = '';
  if (kind === 'money') {
    const back = RETURN_KINDS.includes(x.kind);
    label = KIND_LABEL[x.kind] + (x.note ? `: ${x.note}` : ''); value = M(back ? +x.amount : -x.amount, { sign: true }); cls = back ? 'pos' : '';
  } else if (kind === 'stack') {
    const bb = +x.bb || +s.bb;
    label = `Stack ${(+x.chips).toLocaleString()}${x.level ? ` · level ${x.level}` : ''}${x.left ? ` · ${(+x.left).toLocaleString()} left` : ''}`; value = bb ? `${fixed(x.chips / bb, 0)} bb` : '';
  } else if (kind === 'hand') {
    label = [x.flag ? '⚑' : null, x.pos, x.cards, x.text].filter(Boolean).join(' · ') || 'Hand note'; value = x.result ? M(+x.result, { sign: true }) : ''; cls = tone(+x.result);
  } else if (kind === 'break') { label = 'Break'; value = x.end ? dur((Date.parse(x.end) - Date.parse(x.start)) / 3600000) : 'now';
  } else { label = `${x.name}${x.seat && !/^Seat /.test(x.name) ? ` (seat ${x.seat})` : ''}${x.note ? `: ${x.note}` : ''}`; value = x.type || ''; }
  const open = () => openSheet({ kind, sid: s.id, id: x.id || 'break', index, ...(kind === 'money' ? { m: { ...x } } : { x: { ...x } }) });
  return h('button', { type: 'button', class: `evrow ev-${kind}`, onclick: open },
    h('span', { class: 'evt' }, localTime(x.at || x.start)), h('span', { class: 'evl' }, label), h('span', { class: `evv ${cls}` }, value));
}
function timeline(s, limit) {
  const ev = events(s);
  if (!ev.length) return h('p', { class: 'hint' }, 'Nothing logged yet. Tap any entry later to fix it.');
  return h('div', { class: 'timeline' }, ev.slice(0, limit ?? ev.length).map((e) => eventRow(s, e)),
    limit && ev.length > limit ? h('p', { class: 'hint' }, `${ev.length - limit} earlier entries are in the full session.`) : null);
}

// ---------- Sessions ----------
function sessionsView() {
  if (ui.open && byId(ui.open)) return sessionDetail(byId(ui.open));
  const list = done(), ls = live();
  if (!list.length && !ls.length) return h('section', { class: 'view' }, h('h2', {}, 'Sessions'), h('p', { class: 'lede' }, 'Sessions you finish show up here. Start one on the Live tab, add one you already played, or bring your PocketTrack history in from the Export tab.'),
    btn('Add a past session', () => openSheet({ kind: 'details' })));
  const groups = new Map();
  for (const s of list) { const k = new Date(s.start).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); (groups.get(k) || groups.set(k, []).get(k)).push(s); }
  return h('section', { class: 'view' },
    h('div', { class: 'rowhead' }, h('h2', {}, 'Sessions'), btn('Add past session', () => openSheet({ kind: 'details' }), 'small secondary')),
    ls.length ? h('div', { class: 'srows' }, ls.map(sessionRow)) : null,
    [...groups].map(([k, ss]) => {
      const p = ss.reduce((a, s) => a + totals(s).profit, 0);
      return h('div', { class: 'section' }, h('div', { class: 'rowhead' }, h('span', { class: 'sec-title' }, k), h('span', { class: `mono ${tone(p)}` }, M(p, { sign: true }))),
        h('div', { class: 'srows' }, ss.map(sessionRow)));
    }));
}
function sessionRow(s) {
  const t = totals(s);
  const meta = [dateLabel(s.start), s.venue, s.outcome === 'bagged' ? `bagged ${s.bagged?.toLocaleString()}` : s.type === 'mtt' && s.finish ? `${s.finish}${s.field ? ` of ${s.field}` : ''}` : null, dur(hours(s))].filter(Boolean).join(' · ');
  return h('button', { type: 'button', class: 'srow', onclick: () => { ui.open = s.id; ui.tab = 'sessions'; render(); } },
    h('span', { class: `badge ${s.type}` }, s.status === 'live' ? 'Live' : s.type === 'mtt' ? 'MTT' : 'Cash'),
    h('span', { class: 'st' }, h('b', {}, sessionTitle(s)), h('small', {}, meta)),
    h('span', { class: `sv ${tone(t.profit)}` }, M(t.profit, { sign: true })));
}

function sessionDetail(s) {
  const t = totals(s), mtt = s.type === 'mtt';
  const r = mtt ? eventOf(s) : null;
  const stacks = stackSeries(s);
  // In big blinds when they are known, otherwise in chips.
  const inBB = stacks.filter((p) => p.bb != null).length > 1;
  const series = inBB ? stacks.filter((p) => p.bb != null) : stacks;
  const scope = r && r.sessions.length > 1 && r.sessions.some((q) => q !== s && q.log.length) ? (ui.scope === 'event' ? 'event' : 'day') : null;
  const logged = scope === 'event' ? r.sessions : [s];
  const counted = logged.filter((q) => q.log.length), hrs = counted.reduce((sum, q) => sum + hours(q), 0);
  const hands = logOf(logged);
  const away = breakHours(s);
  const moods = [s.moodStart && `Started ${s.moodStart.toLowerCase()}`, s.moodEnd && `ended ${s.moodEnd.toLowerCase()}`].filter(Boolean).join(', ');
  const ended = { busted: 'Busted', bagged: `Bagged ${s.bagged?.toLocaleString()}`, cashed: 'In the money' }[s.outcome];
  return h('section', { class: 'view' },
    h('div', { class: 'drillbar' }, h('button', { type: 'button', class: 'back', onclick: () => { ui.open = null; render(); } }, '‹ Sessions'), h('span'),
      btn('Edit', () => openSheet({ kind: 'details', sid: s.id }), 'small secondary')),
    h('div', { class: 'hero' }, h('small', { class: 'sec-title' }, `${mtt ? (s.tType === 'standard' ? 'Tournament' : T_TYPES[s.tType]) : 'Cash game'} · ${dateLabel(s.start)}`), h('h2', {}, sessionTitle(s)),
      h('p', { class: 'lede' }, [s.venue, !mtt && s.stakes, `${localTime(s.start)}${s.end ? `–${localTime(s.end)}` : ''}`, `${dur(hours(s))} played`, away ? `${dur(away)} on break` : null].filter(Boolean).join(' · '))),
    h('div', { class: 'tiles' },
      tile(s.day ? 'This day' : 'Result', s.status === 'live' ? 'Still playing' : M(t.profit, { sign: true }), s.status === 'live' ? '' : tone(t.profit)),
      tile('Cost', M(t.cost)), t.ret ? tile('Returned', M(t.ret)) : null, ended ? tile('Ended', ended) : null,
      mtt && s.finish ? tile('Finish', `${s.finish}${s.field ? ` of ${s.field}` : ''}`) : null,
      !mtt && hours(s) > 0 && s.status === 'done' ? tile('Per hour', M(t.profit / hours(s), { sign: true }), tone(t.profit)) : null,
      !mtt && s.bb && hours(s) > 0 && s.status === 'done' ? tile('Big blinds an hour', fixed(t.profit / s.bb / hours(s)), tone(t.profit)) : null,
      t.expenses ? tile('Expenses', M(t.expenses)) : null),
    moods || s.ratings.length ? h('div', { class: 'section' }, moods ? h('p', { class: 'lede' }, `${moods}.`) : null, h('div', { class: 'tagrow' }, s.ratings.map((q) => h('span', { class: 'tg' }, q)))) : null,
    s.status === 'live' ? btn('Back to live session', () => { ui.tab = 'live'; ui.open = null; render(); }) : null,
    r && r.sessions.length > 1 ? h('div', { class: 'panel' }, h('div', { class: 'rowhead' }, h('h3', {}, 'Whole tournament'), h('b', { class: `mono ${r.open ? '' : tone(r.profit)}` }, r.open ? `In for ${M(r.cost)}` : M(r.profit, { sign: true }))),
      h('p', { class: 'hint' }, `${plural(r.entries, 'entry', 'entries')} · ${M(r.cost)} in · ${M(r.ret)} back · ${dur(r.hours)} played`),
      h('div', { class: 'srows' }, r.sessions.map((q) => (q === s ? h('div', { class: 'srow here' }, h('span', { class: 'badge' }, 'This'), h('span', { class: 'st' }, h('b', {}, q.day || dateLabel(q.start))), h('span', { class: 'sv' }, M(totals(q).profit, { sign: true }))) : sessionRow(q))))) : null,
    series.length > 1 ? h('div', { class: 'panel' }, h('h3', {}, inBB ? 'Stack in big blinds' : mtt ? 'Stack in chips' : 'Stack'),
      lineChart(series.map((p) => ({ y: inBB ? p.bb : p.chips, tip: [`${localTime(new Date(p.t).toISOString())}: ${inBB ? `${fixed(p.bb, 0)} bb` : p.chips.toLocaleString()}`, p.level && `level ${p.level}`,
        p.avg && `average ${p.avg.toLocaleString()}`, p.left && `${p.left.toLocaleString()} left`].filter(Boolean).join(', ') })), { fmt: (v) => (inBB ? `${Math.round(v)} bb` : v >= 10000 ? `${fixed(v / 1000, 0)}k` : Math.round(v).toLocaleString()), zero: true })) : null,
    scope ? chips([{ value: 'day', label: `Hands from ${s.day || 'this day'}` }, { value: 'event', label: 'Whole tournament' }], scope, (v) => { ui.scope = v; rerender(); }) : null,
    handSummary(hands, { title: 'Hand summary', perHour: hrs > 0.25 ? hands.length / hrs : null, list: true })
      || (scope ? h('p', { class: 'hint' }, 'No hands logged on this day.') : null),
    h('div', { class: 'panel' },
      h('div', { class: 'rowhead' }, h('h3', {}, 'Everything logged'),
        h('div', { class: 'controls' },
          btn('+ Money', () => openSheet({ kind: 'money', sid: s.id, m: { kind: mtt ? 'reentry' : 'topup', amount: s.buyIn || '', at: s.end || undefined } }), 'small secondary'),
          btn('+ Hand', () => openSheet({ kind: 'hand', sid: s.id, x: { pos: '', cards: '', stackBB: '', text: '', result: '', tags: [], flag: false, at: s.end || undefined } }), 'small secondary'),
          btn('+ Player', () => openSheet({ kind: 'player', sid: s.id, x: { name: '', seat: '', type: '', styles: [], note: '', at: s.end || undefined } }), 'small secondary'))),
      timeline(s)),
    s.notes ? h('div', { class: 'panel' }, h('h3', {}, 'Notes'), h('p', { class: 'pre' }, s.notes)) : null,
    confirmRow(`del-${s.id}`, 'Delete this session and everything in it?', 'Delete', () => { data.sessions = data.sessions.filter((x) => x.id !== s.id); save(); ui.open = null; ui.confirm = null; render(); }, 'Delete session'));
}

// ---------- Stats ----------
function filters(f, full) {
  return h('div', { class: 'filters' },
    chips([{ value: 'all', label: 'All games' }, { value: 'mtt', label: 'Tournaments' }, { value: 'cash', label: 'Cash' }], f.type, (v) => { f.type = v; if (v !== 'mtt' && full) f.tType = 'all'; rerender(); }),
    chips(PERIODS, f.period, (v) => { f.period = v; rerender(); }),
    full && f.type === 'mtt' ? chips([{ value: 'all', label: 'Every type' }, ...Object.entries(T_TYPES).map(([value, label]) => ({ value, label }))], f.tType, (v) => { f.tType = v; rerender(); }) : null,
    full && venues().length > 1 ? h('select', { 'aria-label': 'Venue', onchange: (e) => { f.venue = e.target.value; rerender(); } },
      h('option', { value: '' }, 'All venues'), venues().map((v) => h('option', { value: v, selected: v === f.venue }, v))) : null);
}

function statsView() {
  if (ui.filter.venue && !venues().includes(ui.filter.venue)) ui.filter.venue = '';
  const rs = filterResults(data.sessions, ui.filter);
  const open = continuable(data.sessions).filter((r) => r.bag != null).length + new Set(live().map((s) => s.eventId || s.id)).size;
  const head = [h('h2', {}, 'Stats'), filters(ui.filter, true)];
  const waiting = open ? h('p', { class: 'hint' }, `${plural(open, 'game')} still running ${open === 1 ? 'is' : 'are'} left out until ${open === 1 ? 'it ends' : 'they end'}.`) : null;
  if (!rs.length) return h('section', { class: 'view' }, head, h('p', { class: 'lede' }, done().length ? 'No finished sessions match these filters.' : 'Finish a session and your results show up here.'), waiting);
  const d = summarize(rs);
  const { all, mtt, cash, curve } = d;
  const months = groupBy(rs, monthKey).sort((a, b) => b.key.localeCompare(a.key)).slice(0, 12)
    .map((m) => ({ ...m, label: new Date(`${m.key}-15T12:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) }));
  const rows = (key, fallback) => groupBy(rs, key, fallback).sort((a, b) => b.count - a.count);
  const several = (list) => (list.length > 1 ? list : []);
  const named = (r) => `${M(r.profit, { sign: true })}`;
  return h('section', { class: 'view' }, head,
    h('div', { class: 'bighero' }, h('small', {}, 'Net result'), h('b', {}, M(all.profit, { sign: true })),
      h('span', {}, `${countLabel(d)} · ${fixed(all.hours)} hours · ${M(all.perHour, { sign: true })} an hour`)), waiting,
    h('div', { class: 'tiles' },
      tile('Invested', M(all.cost)), tile('Returned', M(all.ret)),
      tile('Finished ahead', `${all.winning} of ${all.count}`), tile('Deepest drop', M(-all.drawdown), all.drawdown ? 'neg' : ''),
      all.expenses ? tile('Expenses', M(all.expenses)) : null, all.expenses ? tile('After expenses', M(all.net, { sign: true }), tone(all.net)) : null),
    curve.length > 1 ? h('div', { class: 'panel' }, h('h3', {}, 'Running result'),
      lineChart(curve.map((p) => ({ y: p.v, tip: `${localDate(p.r.date)} ${resultTitle(p.r)}: ${M(p.d, { sign: true })}, total ${M(p.v, { sign: true })}` })), { fmt: (v) => M(v), zero: true })) : null,
    mtt.count ? h('div', { class: 'panel' }, h('h3', {}, 'Tournaments'), h('div', { class: 'tiles' },
      tile('Played', String(mtt.count)), tile('Entries', String(mtt.entries)), tile('ROI', pct(mtt.roi), tone(mtt.roi)), tile('Cashed', `${mtt.cashes} (${pct(mtt.itm)})`),
      tile('Result', M(mtt.profit, { sign: true }), tone(mtt.profit)), tile('Average cost', M(mtt.avgCost)),
      mtt.biggest ? tile('Biggest cash', M(mtt.biggest.ret)) : null,
      mtt.avgFinishPct != null ? tile('Average finish', `top ${pct(mtt.avgFinishPct, mtt.avgFinishPct < 10 ? 1 : 0)}`) : null),
    h('p', { class: 'hint' }, 'Each tournament counts once, with all its flights and days.')) : null,
    cash.count ? h('div', { class: 'panel' }, h('h3', {}, 'Cash games'), h('div', { class: 'tiles' },
      tile('Sessions', String(cash.count)), tile('Hours', fixed(cash.hours)), tile('Result', M(cash.profit, { sign: true }), tone(cash.profit)),
      tile('Per hour', M(cash.perHour, { sign: true }), tone(cash.perHour)),
      cash.bbPerHour != null ? tile('Big blinds an hour', fixed(cash.bbPerHour), tone(cash.bbPerHour)) : null)) : null,
    h('div', { class: 'panel' }, h('h3', {}, 'How your sessions run'), h('div', { class: 'tiles' },
      tile('Current streak', all.streak ? plural(Math.abs(all.streak), all.streak > 0 ? 'win' : 'loss', all.streak > 0 ? 'wins' : 'losses') : 'None', tone(all.streak)),
      tile('Average result', M(Math.round(all.average), { sign: true }), tone(all.average)), tile('Best', named(all.best), tone(all.best.profit)), tile('Worst', named(all.worst), tone(all.worst.profit)),
      tile('Average length', dur(all.avgHours))),
    h('p', { class: 'hint' }, `Best: ${resultTitle(all.best)}, ${dateLabel(all.best.date)}. Worst: ${resultTitle(all.worst)}, ${dateLabel(all.worst.date)}.`)),
    barPanel('By month', months),
    barPanel('By mood at the start', rows((r) => r.mood), 'For a multi-day tournament, the mood on its last day.'),
    barPanel('By how it went', rows((r) => r.ratings), 'A session with two tags counts under both.'),
    barPanel('By tournament type', several(rows((r) => r.type === 'mtt' && T_TYPES[r.tType]))),
    barPanel('By venue', several(rows((r) => r.venue, 'Not set'))),
    barPanel('By buy-in or stakes', several(groupBy(rs, levelKey).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true })))),
    handSummary(logOf(rs.flatMap((r) => r.sessions)), { title: 'Hands you logged' }),
    all.count < 30 ? h('p', { class: 'hint' }, `Results swing a lot over ${plural(all.count, 'result')}. Large-field tournaments take hundreds of entries to settle.`) : null);
}

// ---------- Bankroll ----------
function bankrollView() {
  const b = data.bankroll;
  const setup = () => openSheet({ kind: 'bankSetup' });
  const limits = [b.stopLoss && `cash stop-loss ${M(b.stopLoss)}`, b.stopWin && `cash stop-win ${M(b.stopWin)}`, b.mttMax && `${M(b.mttMax)} on one tournament`].filter(Boolean);
  const limitPanel = h('div', { class: 'panel' }, h('h3', {}, 'Session limits'),
    h('p', { class: 'lede' }, limits.length ? `Warnings on the Live tab: ${limits.join(', ')}.` : 'Set a stop-loss, a stop-win or a cap on re-entries, and the Live tab warns you when you reach it.'),
    limits.length ? h('p', { class: 'hint' }, 'The cash limits compare your last logged stack with what you put in, so keep your stack up to date.') : null,
    btn(limits.length ? 'Change limits' : 'Set limits', setup, 'small secondary'));
  if (b.start == null) return h('section', { class: 'view' },
    h('div', { class: 'hero' }, h('h2', {}, 'Bankroll'), h('p', { class: 'lede' }, 'Enter what you have set aside for poker. From then on every session moves it, and you see how many buy-ins it covers.')),
    btn('Set starting bankroll', setup, 'big'), limitPanel);
  const curve = bankrollCurve(data.sessions, b);
  const bal = curve.at(-1).v;
  const cov = cover(data.sessions, b, bal);
  const goal = b.goal && Math.min(100, Math.max(0, (100 * bal) / b.goal.target));
  const word = { ok: 'Covered', thin: 'Thin', over: 'Too high' };
  return h('section', { class: 'view' },
    h('div', { class: 'rowhead' }, h('h2', {}, 'Bankroll'), btn('Settings', setup, 'small secondary')),
    h('div', { class: 'bighero' }, h('small', {}, 'Balance now'), h('b', {}, M(bal)), h('span', {}, `Started at ${M(b.start)} on ${dateLabel(b.since)}. Expenses and games still running are included.`)),
    b.goal ? h('div', { class: 'panel' }, h('div', { class: 'rowhead' }, h('h3', {}, b.goal.label || 'Goal'), h('span', { class: 'mono' }, `${M(bal)} of ${M(b.goal.target)}`)),
      h('div', { class: 'meter', role: 'progressbar', 'aria-valuenow': Math.round(goal), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Goal progress' }, h('span', { style: `width:${goal}%` })), h('p', { class: 'hint' }, goal >= 100 ? 'Reached.' : `${fixed(goal, 0)}% there, ${M(b.goal.target - bal)} to go.`)) : null,
    curve.length > 1 ? h('div', { class: 'panel' }, h('h3', {}, 'Balance over time'),
      lineChart(curve.map((p) => ({ y: p.v, tip: `${localDate(new Date(p.t).toISOString())} ${p.label}${p.d ? ` ${M(p.d, { sign: true })}` : ''}: ${M(p.v)}` })), { fmt: (v) => M(v), zero: false })) : null,
    h('div', { class: 'panel' }, h('h3', {}, 'What it covers'),
      cov.length ? h('div', { class: 'covers' }, cov.map((c) => h('div', { class: 'cov' }, h('span', { class: 'bl' }, c.type === 'cash' ? `${c.key}, ${M(Math.round(c.buyIn))} buy-in` : `${M(Math.round(c.buyIn))} tournaments`),
        h('span', { class: 'mono' }, plural(c.n, 'buy-in')), h('span', { class: `cv ${c.level}` }, word[c.level]))))
        : h('p', { class: 'hint' }, 'The levels you play show up here after your first session.'),
      h('p', { class: 'hint' }, `Your rule: ${b.ruleMtt} buy-ins for tournaments, ${b.ruleCash} for cash. "Thin" means at least half of that.`)),
    h('div', { class: 'panel' }, h('div', { class: 'rowhead' }, h('h3', {}, 'Deposits and withdrawals'), btn('Add', () => openSheet({ kind: 'bankMove', x: { kind: 'deposit', amount: '', note: '' } }), 'small secondary')),
      b.tx.length ? h('div', { class: 'timeline' }, [...b.tx].sort((x, y) => Date.parse(y.at) - Date.parse(x.at)).map((t) => h('button', { type: 'button', class: 'evrow wide-t', onclick: () => openSheet({ kind: 'bankMove', id: t.id, x: { ...t } }) },
        h('span', { class: 'evt' }, dateLabel(t.at)), h('span', { class: 'evl' }, t.note || (t.kind === 'withdraw' ? 'Withdrawal' : 'Deposit')), h('span', { class: 'evv' }, M(t.kind === 'withdraw' ? -t.amount : t.amount, { sign: true })))))
        : h('p', { class: 'hint' }, 'Money you add to or take out of your poker funds, outside of sessions.')),
    limitPanel);
}

// ---------- Review ----------
function reviewView() {
  const all = data.sessions;
  const flagged = all.flatMap((s) => s.hands.filter((x) => x.flag && !x.reviewed).map((x) => ({ s, x }))).sort((a, b) => Date.parse(b.x.at) - Date.parse(a.x.at));
  const reviewed = all.flatMap((s) => s.hands.filter((x) => x.flag && x.reviewed).map((x) => ({ s, x }))).sort((a, b) => Date.parse(b.x.at) - Date.parse(a.x.at)).slice(0, 10);
  const tags = tagCounts(all.filter((s) => Date.parse(s.start) > Date.now() - 90 * 86400000));
  const q = ui.search.trim().toLowerCase();
  const players = book().filter((p) => !q || p.name.toLowerCase().includes(q) || p.notes.some((x) => (x.note || '').toLowerCase().includes(q)));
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
      textInput(ui.search, (v) => { ui.search = v; clearTimeout(ui.st); ui.st = setTimeout(() => { rerender(); const el = document.getElementById('psearch'); el?.focus(); el?.setSelectionRange(v.length, v.length); }, 250); },
        { id: 'psearch', placeholder: 'Search names and notes', type: 'search' }),
      players.length ? h('div', { class: 'mistakes' }, players.slice(0, 50).map((p) => h('div', { class: 'mrow' },
        h('div', { class: 'mtop' }, h('b', {}, p.name), h('small', {}, `${p.notes.length} note${p.notes.length > 1 ? 's' : ''}`)),
        p.type || p.styles.length ? h('div', { class: 'tagrow' }, p.type ? h('span', { class: `tg t-${p.type.toLowerCase()}` }, p.type) : null, p.styles.map((t) => h('span', { class: 'tg' }, t))) : null,
        p.notes.slice(0, 4).map(({ session, ...x }) => h('button', { type: 'button', class: 'pnote', onclick: () => openSheet({ kind: 'player', sid: session?.id, id: x.id, x }) },
          h('small', {}, `${dateLabel(x.at)} · ${session ? session.venue || sessionTitle(session) : 'imported'}${x.seat ? ` · seat ${x.seat}` : ''}`), x.note || '(no note)')))))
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
  const rs = filterResults(data.sessions, ui.exp);
  const none = !data.sessions.length;
  const text = rs.length ? summaryText(rs, ui.exp, cur()) : '';
  const set = (key, v) => { data.settings[key] = v; save(); applyTheme(); rerender(); };
  const fileBtn = (label) => h('label', { class: 'btn secondary filebtn' }, label, h('input', { type: 'file', accept: '.json,application/json', onchange: restore }));
  return h('section', { class: 'view' },
    h('div', { class: 'hero' }, h('h2', {}, 'Export and settings'), h('p', { class: 'lede' }, 'Your data lives only on this phone. Export it to share results or keep a backup.')),
    ui.msg ? h('p', { class: 'note', role: 'status' }, ui.msg) : null,
    h('div', { class: 'panel' }, h('h3', {}, 'Executive summary'),
      h('p', { class: 'hint' }, 'A one-page report with your results, charts and tables. It opens in any browser and prints to PDF.'),
      filters(ui.exp, false),
      rs.length ? [h('pre', { class: 'preview' }, text),
        h('div', { class: 'controls' },
          btn('Save report', () => saveFile(`poker-summary-${stamp()}.html`, 'text/html', summaryHtml(rs, ui.exp, cur()))),
          btn('Copy as text', async (e) => { const b = e.target; try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed: select the text above'; } }, 'secondary'))]
        : h('p', { class: 'hint' }, 'No finished sessions in this period.')),
    h('div', { class: 'panel' }, h('h3', {}, 'Raw data'),
      h('p', { class: 'hint' }, 'Spreadsheet files for Excel, Numbers or Google Sheets, with all sessions.'),
      h('div', { class: 'controls' },
        btn('Sessions (CSV)', () => saveFile(`poker-sessions-${stamp()}.csv`, 'text/csv', sessionsCsv(data.sessions)), 'secondary', { disabled: none }),
        btn('All entries and notes (CSV)', () => saveFile(`poker-entries-${stamp()}.csv`, 'text/csv', detailCsv(data.sessions)), 'secondary', { disabled: none }))),
    h('div', { class: 'panel' }, h('h3', {}, 'Backup'),
      h('p', { class: 'hint' }, 'The backup file holds everything. Restore it here, for example on a new phone.'),
      h('div', { class: 'controls' }, btn('Save backup', () => saveFile(`poker-tracker-backup-${stamp()}.json`, 'application/json', backupJson(data)), 'secondary', { disabled: none && data.bankroll.start == null }), fileBtn('Restore backup'))),
    h('div', { class: 'panel' }, h('h3', {}, 'Bring in PocketTrack history'),
      h('p', { class: 'hint' }, 'In PocketTrack, open History and tap Export Data. Then pick that file here. Your sessions, logged hands and players are added. Picking the same file again adds only what is missing.'),
      h('div', { class: 'controls' }, fileBtn('Choose PocketTrack file'))),
    h('div', { class: 'panel' }, h('h3', {}, 'Settings'),
      group('Appearance', chips([{ value: 'system', label: 'Same as phone' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }], data.settings.theme, (v) => set('theme', v))),
      group('Break reminder', chips([{ value: 0, label: 'Off' }, { value: 60, label: 'Every hour' }, { value: 90, label: '1.5 hours' }, { value: 120, label: '2 hours' }], data.settings.breakEvery, (v) => set('breakEvery', v), true)),
      field('Currency symbol', h('select', { onchange: (e) => set('currency', e.target.value) }, ['$', '€', '£', '₪', ''].map((c) => h('option', { value: c, selected: c === cur() }, c || 'None')))),
      confirmRow('wipe', 'Delete every session, player and bankroll entry on this phone? Save a backup first if you might want them.', 'Delete all', () => {
        localStorage.removeItem('st-data-v1'); location.reload();
      }, 'Delete all data')));
}

async function restore(e) {
  const f = e.target.files?.[0]; if (!f) return;
  try {
    const obj = JSON.parse(await f.text());
    const pocket = isPocketTrack(obj);
    if (!pocket && !validBackup(obj)) throw new Error('Not a backup');
    const got = pocket ? fromPocketTrack(obj) : { sessions: obj.sessions.map(normalize), players: obj.players || [], skipped: 0 };
    const empty = !data.sessions.length;
    const have = new Set(data.sessions.map((s) => s.id));
    const added = got.sessions.filter((s) => !have.has(s.id));
    const known = new Set(data.players.map((p) => p.name.toLowerCase()));
    const people = got.players.filter((p) => !known.has(p.name.toLowerCase()));
    // Version 0.2 left out the stacks PocketTrack saved at breaks; picking the file again fills them in.
    let filled = 0;
    if (pocket) for (const g of got.sessions) {
      const mine = have.has(g.id) && byId(g.id);
      if (mine && g.stacks.length > mine.stacks.length) { mine.stacks = g.stacks; mine.field ??= g.field; filled++; }
    }
    data.sessions.push(...added); data.players.push(...people);
    if (!pocket && empty) { Object.assign(data.settings, obj.settings); applyTheme(); }
    if (!pocket && data.bankroll.start == null) Object.assign(data.bankroll, obj.bankroll);
    save();
    const hands = added.reduce((a, s) => a + s.log.length, 0), dup = got.sessions.length - added.length;
    ui.msg = `Added ${plural(added.length, 'session')}${hands ? `, ${plural(hands, 'logged hand')}` : ''}${people.length ? `, ${plural(people.length, 'player')}` : ''}.${dup ? ` ${plural(dup, 'session')} already here.` : ''}${filled ? ` Added stack history to ${plural(filled, 'session')}.` : ''}${got.skipped ? ` ${plural(got.skipped, 'session')} had no usable date and ${got.skipped === 1 ? 'was' : 'were'} skipped.` : ''}`;
  } catch { ui.msg = 'That file is not a Session Tracker backup or a PocketTrack export.'; }
  render();
}

const views = { live: liveView, sessions: sessionsView, stats: statsView, bankroll: bankrollView, review: reviewView, export: exportView };
applyTheme();
render();
tick();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
