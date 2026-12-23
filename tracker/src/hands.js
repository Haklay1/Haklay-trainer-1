// Summary of a hand-by-hand log: counts, positions, heat chart and showdowns. Used live, per session and in Stats.
import { handStats, HAND_GRID } from './model.js';
import { pct, fixed } from './export.js';
import { ui, app, byId, M, h, chips, tile, tone, plural, openSheet } from './state.js';

const wl = (x) => `${x.won}–${x.lost}`;
const openHand = (x) => openSheet({ kind: 'log', sid: x.sid, id: x.id, x: { ...byId(x.sid).log.find((q) => q.id === x.id) } });
const outcome = (x) => (x.action === 'Fold' ? 'fold' : { Won: 'won', Lost: 'lost' }[x.result] || 'in');
const handLine = (x) => h('button', { type: 'button', class: `hline o-${outcome(x)}`, onclick: () => openHand(x) },
  h('b', {}, x.hand || '––'), h('span', { class: 'hp' }, x.pos), h('span', { class: 'ha' }, x.action, x.villain ? ` vs ${x.villain}` : '', x.note ? h('small', {}, x.note) : null),
  h('span', { class: `hr ${tone(x.money)}` }, [x.result, x.money ? M(x.money, { sign: true }) : null].filter(Boolean).join(' ')));

// What one square of the heat chart shows: a color class, its strength (0 to 100) and the small print.
const MODES = {
  played: { label: 'Played or folded', key: 'Green squares you played, grey ones you folded. 2/3 means played 2 of 3.',
    cell: (x) => ({ cls: x.played ? 'good' : 'out', v: Math.round(25 + (60 * x.played) / x.n), text: `${x.played}/${x.n}` }) },
  results: { label: 'Won or lost', key: 'Green squares won more often, red ones lost more often. 2–1 means won 2, lost 1. Grey ones have no result.',
    cell: (x) => (x.won + x.lost ? { cls: x.won === x.lost ? 'even' : x.won > x.lost ? 'good' : 'bad', v: Math.round(25 + (60 * Math.abs(x.won - x.lost)) / (x.won + x.lost)), text: wl(x) } : { cls: 'out', v: 0, text: '' }) },
  money: { label: 'Money', key: 'Cash games only, from the amounts you entered with each hand.',
    cell: (x, max) => (x.moneyOf ? { cls: x.money > 0 ? 'good' : x.money < 0 ? 'bad' : 'even', v: Math.round(25 + (60 * Math.abs(x.money)) / max.money), text: String(Math.round(x.money)).replace('-', '−') } : { cls: 'out', v: 0, text: '' }) },
  dealt: { label: 'Times dealt', key: 'Darker squares came up more often.',
    cell: (x, max) => ({ cls: 'count', v: Math.round(20 + (65 * x.n) / max.n), text: `${x.n}` }) },
};

function heatChart(st, log) {
  const all = Object.values(st.classes);
  if (!all.length) return h('p', { class: 'hint' }, 'The heat chart fills in when you note your cards.');
  const modes = Object.keys(MODES).filter((k) => (k !== 'money' || st.moneyOf) && (k !== 'results' || st.won + st.lost));
  const mode = modes.includes(ui.grid) ? ui.grid : 'played';
  const max = { n: Math.max(...all.map((x) => x.n)), money: Math.max(1, ...all.map((x) => Math.abs(x.money))) };
  const pick = st.classes[ui.cell] ? ui.cell : null;
  const x = pick && st.classes[pick];
  return h('div', { class: 'section' }, h('h4', {}, 'Hand heat chart'),
    chips(modes.map((value) => ({ value, label: MODES[value].label })), mode, (v) => { ui.grid = v; app.rerender(); }, true),
    h('div', { class: 'hgrid heat' }, HAND_GRID.flat().map((c) => {
      const s = st.classes[c];
      if (!s) return h('div', { class: 'hc' }, c);
      const { cls, v, text } = MODES[mode].cell(s, max);
      return h('button', { type: 'button', class: `hc c-${cls}${v > 60 ? ' strong' : ''}`, style: `--v:${v}%`, 'aria-pressed': String(c === pick),
        'aria-label': `${c}: dealt ${s.n}, played ${s.played}, won ${s.won}, lost ${s.lost}`, onclick: () => { ui.cell = c === pick ? null : c; app.rerender(); } }, c, h('small', {}, text));
    })),
    h('p', { class: 'hint' }, `${MODES[mode].key} Tap a square to see those hands.`),
    pick ? h('div', { class: 'picked' }, h('b', {}, `${pick}: dealt ${x.n}, played ${x.played}${x.won + x.lost ? `, won ${x.won}, lost ${x.lost}` : ''}${x.moneyOf ? `, ${M(x.money, { sign: true })}` : ''}`),
      log.filter((q) => q.hand === pick).reverse().slice(0, 12).map(handLine)) : null);
}

function positionTable(st) {
  if (!st.byPos.length) return null;
  const money = st.byPos.some((p) => p.moneyOf);
  return h('div', { class: 'section' }, h('h4', {}, 'By position'),
    h('table', { class: 'ptable' }, h('thead', {}, h('tr', {}, ['Seat', 'Hands', 'VPIP', 'PFR', 'W–L', money && 'Money'].filter(Boolean).map((t) => h('th', {}, t)))),
      h('tbody', {}, st.byPos.map((p) => h('tr', {}, h('td', {}, h('b', {}, p.pos)), h('td', {}, p.n),
        h('td', {}, pct(p.vpip)), h('td', {}, pct(p.pfr)),
        h('td', {}, p.won + p.lost ? wl(p) : '–'), money ? h('td', { class: tone(p.money) }, p.moneyOf ? M(p.money, { sign: true }) : '–') : null)))));
}

// log: entries from logOf(). perHour: hands an hour, when it is known. list: show every hand.
export function handSummary(log, { title = 'Hands', perHour = null, list = false } = {}) {
  const st = handStats(log);
  if (!st.n) return null;
  const shown = log.filter((x) => x.villain);
  const count = (label, k, cls) => h('div', { class: `cnt ${cls}` }, h('b', {}, k), h('small', {}, label));
  return h('div', { class: 'panel' }, h('h3', {}, title),
    h('div', { class: 'cnts' }, count('Played', st.played, 'in'), count('Folded', st.folded, ''), count('Won', st.won, 'won'), count('Lost', st.lost, 'lost')),
    h('div', { class: 'tiles three' }, tile('Hands', String(st.n)), perHour ? tile('Per hour', fixed(perHour, 0)) : null,
      tile('VPIP', pct(st.vpip)), tile('PFR', pct(st.pfr)), tile('3-bet', pct(st.threeBet)), st.af != null ? tile('AF', fixed(st.af)) : null,
      st.moneyOf ? tile('Hand money', M(st.money, { sign: true }), tone(st.money)) : null),
    positionTable(st), heatChart(st, log),
    shown.length ? h('div', { class: 'section' }, h('h4', {}, `Showdowns (${shown.length})`), h('div', { class: 'hlines' }, shown.slice().reverse().slice(0, 30).map(handLine))) : null,
    list ? h('div', { class: 'section' }, h('h4', {}, 'Every hand'), h('p', { class: 'hint' }, 'Tap one to edit it.'), h('div', { class: 'hlines scroll' }, log.slice().reverse().map(handLine))) : null,
    h('p', { class: 'hint' }, `VPIP is how often you put money in by choice, PFR how often you raised or went all-in before the flop, AF how many raises you made for each call. Folds without cards count there, but not in the heat chart.${st.n < 300 ? ` ${plural(st.n, 'hand')} is a small sample.` : ''}`));
}
