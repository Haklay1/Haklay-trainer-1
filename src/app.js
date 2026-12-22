// Hold'em Lab UI.
import { HAND_CLASSES, parseRange, rangePercent, classAt } from './engine/hands.js';
import { parseCards, cardToString } from './engine/cards.js';
import { equityVsHands, equityVsRange } from './engine/equity.js';
import { RFI_SPOTS, SOURCES } from './data/ranges.js';
import { loadData, getNash, TABLE_POSITIONS, openStrategy, defenseStrategy, squeezeSpots, squeezeStrategy } from './trainer/strategy.js';
import { renderTable } from './ui/table.js';
import { DRILLS, SECTIONS } from './trainer/drills.js';
import * as progress from './trainer/progress.js';
import { withSeed, newSeed } from './trainer/seed.js';
import { summarize } from './trainer/stats.js';
import { createAnalyzer } from './ui/analyzer.js';
import { PROFILES, PROFILE_IDS } from './trainer/profiles.js';

const main = document.getElementById('main');
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const state = {
  tab: 'train', drill: null, q: null, answered: null, session: { n: 0, c: 0 },
  settings: store.get('hl-settings', { table: 9, stacks: [15, 25, 40, 60] }),
  charts: store.get('hl-charts', { kind: 'open', depth: 40, position: 'UTG', opener: 'BTN', pfDepth: 10, pfMode: 'push', pfPos: 'BTN', pfCaller: 'BB', pfAnte: 'bb-ante' }),
  confirmReset: false,
  anTab: 'hand',
};
let ready = false;
loadData().then(() => { ready = true; render(); });

// ---------- tiny DOM helper ----------
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false && k !== '') el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
};
const chipRow = (items, current, onPick, multi = false, wrap = false) => h('div', { class: `chips${wrap ? ' wrap' : ''}` },
  items.map((it) => h('button', { class: 'chip', 'aria-pressed': String(multi ? current.includes(it.value) : it.value === current), onclick: () => onPick(it.value) }, it.label)));
const select = (id, label, options, value, onChange) => h('div', { class: 'field' },
  h('label', { for: id }, label),
  h('select', { id, onchange: (e) => onChange(e.target.value) }, options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value) }, o.label))));

// ---------- cards ----------
const SUIT_GLYPH = { c: '♣', d: '♦', h: '♥', s: '♠' };
function card(c, size = '') {
  const t = cardToString(c);
  const r = t[0] === 'T' ? '10' : t[0];
  return h('span', { class: `pcard s-${t[1]} ${size}`, 'aria-label': t }, h('b', {}, r), h('i', {}, SUIT_GLYPH[t[1]]));
}
const cardRow = (cards, size) => h('div', { class: 'cardrow' }, cards.map((c) => card(c, size)));

// ---------- range grid ----------
const ACTION_CLASS = { raise: 'a-raise', '3bet': 'a-raise', jam: 'a-jam', call: 'a-call', fold: '' };
function grid({ actions, freq, highlight }) {
  const g = h('div', { class: 'grid', role: 'img', 'aria-label': 'Range chart' });
  for (let r = 0; r < 13; r++) for (let c = 0; c < 13; c++) {
    const n = classAt(r, c);
    const a = actions[n];
    const f = freq ? freq[n] : null;
    const mixed = f != null && f > 0.1 && f < 0.9;
    const cell = h('div', { class: `cell ${ACTION_CLASS[a] || ''} ${mixed ? 'mixed' : ''} ${n === highlight ? 'hl' : ''}`, title: f != null ? `${n} ${Math.round(f * 100)}%` : `${n} ${a}` }, h('span', {}, n));
    if (mixed) cell.style.setProperty('--f', `${Math.round(f * 100)}%`);
    g.append(cell);
  }
  return h('div', { class: 'grid-wrap' }, g);
}
function legend(actions) {
  const present = new Set(Object.values(actions));
  const items = [['raise', 'Raise'], ['3bet', '3-bet'], ['jam', 'All-in'], ['call', 'Call'], ['fold', 'Fold']].filter(([k]) => present.has(k));
  return h('div', { class: 'legend' }, items.map(([k, l]) => h('span', {}, h('i', { class: `sw ${ACTION_CLASS[k] || 'a-fold'}` }), l)));
}

// ---------- TRAIN ----------
function viewTrain() {
  const s = state.settings;
  const titles = Object.fromEntries(Object.entries(DRILLS).map(([k, d]) => [k, d.title]));
  const weak = progress.weakSpots(titles);
  return h('section', { class: 'view' },
    h('div', { class: 'hero' },
      h('h2', {}, 'Train'),
      h('p', { class: 'lede' }, 'Tournament first. Pick a drill; every answer updates your accuracy for that spot.')),
    h('div', { class: 'panel settings' },
      h('div', { class: 'setting' }, h('span', { class: 'lbl' }, 'Table'), chipRow([{ value: 9, label: '9-handed' }, { value: 8, label: '8-handed' }, { value: 6, label: '6-max' }], s.table, (v) => { s.table = v; saveSettings(); })),
      h('div', { class: 'setting' }, h('span', { class: 'lbl' }, 'Stacks'), chipRow([15, 25, 40, 60].map((v) => ({ value: v, label: `${v}bb` })), s.stacks, (v) => {
        const has = s.stacks.includes(v);
        if (has && s.stacks.length === 1) return;
        s.stacks = has ? s.stacks.filter((x) => x !== v) : [...s.stacks, v].sort((a, b) => a - b); saveSettings();
      }, true)),
      h('div', { class: 'setting' }, h('span', { class: 'lbl' }, 'Opponent in postflop drills'),
        chipRow([...PROFILE_IDS.map((k) => ({ value: k, label: PROFILES[k].label })), { value: 'mixed', label: 'Mixed' }], s.opponent || 'balanced', (v) => { s.opponent = v; saveSettings(); }, false, true),
        h('p', { class: 'hint' }, (s.opponent || 'balanced') === 'balanced' ? 'Balanced: answers follow sound default strategy. Pick a player type to practice exploiting it.' : s.opponent === 'mixed' ? 'Mixed: each hand is against a random player type, shown above the table.' : PROFILES[s.opponent].note)),
      h('p', { class: 'hint' }, 'Live tournament setup: big blind ante of 1bb. Opens show online sizes with the live size alongside.')),
    progress.reviewCount() ? h('div', { class: 'panel reviewcta' },
      h('div', {}, h('h3', {}, `${progress.reviewCount()} hand${progress.reviewCount() === 1 ? '' : 's'} to review`), h('p', { class: 'hint' }, 'Hands you missed come back until you get them right three times.')),
      h('button', { class: 'btn', onclick: startReview }, 'Practice mistakes')) : null,
    weak.length ? h('div', { class: 'panel weak' }, h('h3', {}, 'Your weakest spots'),
      weak.map((w) => h('button', { class: 'weakrow', onclick: () => startDrill(w.drillId) }, h('span', {}, `${w.drill} · ${w.tag}`), h('b', {}, `${Math.round(w.acc * 100)}%`), h('small', {}, `${w.n} tries`)))) : null,
    SECTIONS.map((sec) => h('div', { class: 'section' },
      h('h3', { class: 'sec-title' }, sec.title),
      h('div', { class: 'drills' }, Object.entries(DRILLS).filter(([, d]) => d.section === sec.id).map(([id, d]) => {
        const st = progress.stats(id);
        return h('button', { class: 'drill', onclick: () => startDrill(id) },
          h('span', { class: 'dt' }, d.title),
          h('span', { class: 'db' }, d.blurb),
          h('span', { class: 'dm' }, st.n ? [h('b', {}, `${Math.round((st.recent ?? st.accuracy) * 100)}%`), ` last ${Math.min(st.n, 30)} · ${st.n} total`] : 'Not started'),
          st.n ? h('span', { class: 'meter' }, h('span', { style: `width:${Math.round((st.recent ?? 0) * 100)}%` })) : null);
      })))),
    h('div', { class: 'reset' }, state.confirmReset
      ? [h('span', {}, 'Clear all progress on this device?'), h('button', { class: 'btn danger', onclick: () => { progress.reset(); state.confirmReset = false; render(); } }, 'Clear'), h('button', { class: 'btn secondary', onclick: () => { state.confirmReset = false; render(); } }, 'Keep')]
      : h('button', { class: 'linkbtn', onclick: () => { state.confirmReset = true; render(); } }, 'Reset progress')));
}
function saveSettings() { store.set('hl-settings', state.settings); render(); }
function startDrill(id) { state.tab = 'train'; state.drill = id; state.session = { n: 0, c: 0 }; nextQuestion(); }
function startReview() { startDrill('review'); }
// Rebuild one stored hand exactly (from the mistakes list).
function replay(entry) {
  state.tab = 'train'; state.drill = entry.drill; state.session = { n: 0, c: 0 };
  loadQuestion(entry.drill, entry.seed, entry.settings || state.settings, null);
}
function loadQuestion(drill, seed, settings, reviewKey) {
  state.q = withSeed(seed, () => DRILLS[drill].make(settings));
  state.q.meta = { drill, seed, settings, reviewKey };
  state.answered = null;
  state.painted = new Set();
  render(); window.scrollTo(0, 0);
}
function nextQuestion() {
  if (state.drill === 'review') {
    const r = progress.nextReview(null);
    if (!r) { state.q = null; render(); return; }
    return loadQuestion(r.drill, r.seed, r.settings || state.settings, r.key);
  }
  const due = progress.nextReview(state.drill);
  if (due) return loadQuestion(due.drill, due.seed, due.settings || state.settings, due.key);
  loadQuestion(state.drill, newSeed(), { ...state.settings }, null);
}
function answer(id) {
  if (state.answered) return;
  const g = state.q.grade(id);
  state.answered = { id: state.q.kind === 'builder' ? 'build' : id, ...g };
  state.session.n++; if (g.correct) state.session.c++;
  const q = state.q;
  const label = q.kind === 'builder' ? `${Math.round(g.score * 100)}% match` : (q.options.find((o) => o.id === id)?.label || id);
  progress.record(q.meta.drill, g.correct, q.tags, { seed: q.meta.seed, settings: q.meta.settings, prompt: q.prompt, answer: label, headline: g.headline, reviewKey: q.meta.reviewKey });
  render();
  requestAnimationFrame(() => document.getElementById('feedback')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' }));
}

function viewBuilder() {
  const d = DRILLS[state.q.meta.drill], q = state.q, a = state.answered, spot = q.spot;
  const painted = state.painted || (state.painted = new Set());
  const pctEl = h('b', {}, `${rangePercent(painted).toFixed(1)}%`);
  const cells = new Map();
  const g = h('div', { class: 'grid builder', role: 'grid', 'aria-label': 'Paint your range' });
  let mode = null;
  const paint = (n, on) => {
    if (on) painted.add(n); else painted.delete(n);
    cells.get(n).classList.toggle('a-raise', on);
    pctEl.textContent = `${rangePercent(painted).toFixed(1)}%`;
  };
  for (let r = 0; r < 13; r++) for (let c = 0; c < 13; c++) {
    const n = classAt(r, c);
    let cls = 'cell';
    if (a) {
      const inT = spot.target.has(n), inP = painted.has(n);
      cls += spot.mixed.has(n) ? ' b-mixed' : inT && inP ? ' b-hit' : inT ? ' b-miss' : inP ? ' b-extra' : '';
    } else if (painted.has(n)) cls += ' a-raise';
    const cell = h('button', { class: cls, type: 'button', 'data-hand': n, 'aria-pressed': String(painted.has(n)), disabled: a ? true : null }, h('span', {}, n));
    cells.set(n, cell);
    g.append(cell);
  }
  if (!a) {
    g.addEventListener('pointerdown', (e) => {
      const n = e.target.closest('[data-hand]')?.dataset.hand; if (!n) return;
      e.preventDefault(); mode = !painted.has(n); paint(n, mode);
    });
    g.addEventListener('pointermove', (e) => {
      if (mode === null) return;
      const n = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-hand]')?.dataset.hand;
      if (n && painted.has(n) !== mode) paint(n, mode);
    });
    const stop = () => { mode = null; };
    g.addEventListener('pointerup', stop); g.addEventListener('pointercancel', stop); g.addEventListener('pointerleave', stop);
    g.addEventListener('keydown', (e) => { const n = e.target.dataset?.hand; if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); paint(n, !painted.has(n)); } });
  }
  return h('section', { class: 'view drillview' },
    h('div', { class: 'drillbar' },
      h('button', { class: 'back', onclick: () => { state.drill = null; render(); } }, '‹ Train'),
      h('span', { class: 'dtitle' }, d.title, q.meta.reviewKey ? h('span', { class: 'revbadge' }, 'Review') : null),
      h('span', { class: 'score' }, `${state.session.c}/${state.session.n}`)),
    h('div', { class: 'line' }, spot.title),
    h('p', { class: 'prompt' }, q.prompt),
    h('div', { class: 'stats' }, h('span', {}, 'Painted ', pctEl), h('span', {}, 'Tap or drag across hands. Drag starting on a filled hand to erase.')),
    h('div', { class: 'grid-wrap' }, g),
    a ? h('div', { class: 'legend' },
      h('span', {}, h('i', { class: 'sw b-hit' }), 'Correct'), h('span', {}, h('i', { class: 'sw b-miss' }), 'Missed'),
      h('span', {}, h('i', { class: 'sw b-extra' }), 'Extra'), spot.mixed.size ? h('span', {}, h('i', { class: 'sw b-mixed' }), 'Mixed') : null) : null,
    !a ? h('div', { class: 'controls' },
      h('button', { class: 'btn secondary', onclick: () => { painted.clear(); render(); } }, 'Clear'),
      h('button', { class: 'btn', style: 'flex:1', onclick: () => submitBuild() }, 'Check my range')) : null,
    a ? h('div', { class: `feedback ${a.correct ? 'ok' : 'bad'}`, id: 'feedback', 'aria-live': 'polite' },
      h('div', { class: 'verdict' }, h('b', {}, a.correct ? 'Correct' : 'Not quite'), h('span', {}, a.headline)),
      h('ul', {}, a.explain.filter(Boolean).map((t) => h('li', {}, t)))) : null,
    a ? h('div', { class: 'nextbar' }, h('button', { class: 'btn big', onclick: nextQuestion, id: 'next-btn' }, 'Next range')) : null);
}
function submitBuild() { answer(state.painted || new Set()); }

function viewReviewDone() {
  return h('section', { class: 'view' },
    h('div', { class: 'drillbar' }, h('button', { class: 'back', onclick: () => { state.drill = null; render(); } }, '‹ Train'), h('span', { class: 'dtitle' }, 'Practice mistakes'), h('span', {})),
    h('div', { class: 'panel' }, h('h3', {}, 'No mistakes left to review'),
      h('p', { class: 'lede' }, state.session.n ? `You went through ${state.session.n} hands and got ${state.session.c} right. Hands you missed again will come back later.` : 'Hands you get wrong in any drill land here and come back until you get them right three times.')));
}
function viewDrill() {
  if (!state.q) return viewReviewDone();
  if (state.q.kind === 'builder') return viewBuilder();
  const d = DRILLS[state.q.meta.drill], q = state.q, a = state.answered, sc = q.scene;
  return h('section', { class: 'view drillview' },
    h('div', { class: 'drillbar' },
      h('button', { class: 'back', onclick: () => { state.drill = null; render(); } }, '‹ Train'),
      h('span', { class: 'dtitle' }, d.title, q.meta.reviewKey ? h('span', { class: 'revbadge' }, 'Review') : null),
      h('span', { class: 'score' }, `${state.session.c}/${state.session.n}`)),
    h('div', { class: 'scene' },
      sc.line ? h('div', { class: 'line' }, sc.line) : null,
      sc.table2 ? renderTable(sc.table2) : null,
      (sc.hero || sc.villain) ? h('div', { class: 'hands' },
        sc.hero ? h('div', {}, h('small', {}, `Your hand${sc.table2 ? ` · ${sc.table2.heroPos}` : ''}`), cardRow(sc.hero, 'lg')) : null,
        sc.villain ? h('div', {}, h('small', {}, 'Villain'), cardRow(sc.villain, 'lg')) : null) : null),
    h('p', { class: 'prompt' }, q.prompt),
    h('div', { class: `options n${q.options.length}` }, q.options.map((o) => {
      let cls = 'opt';
      if (a) { if (a.correctIds.includes(o.id)) cls += ' right'; else if (o.id === a.id) cls += ' wrong'; else cls += ' dim'; }
      return h('button', { class: cls, onclick: () => answer(o.id), disabled: a ? true : null }, o.label);
    })),
    a ? h('div', { class: `feedback ${a.correct ? 'ok' : 'bad'}`, id: 'feedback', 'aria-live': 'polite' },
      h('div', { class: 'verdict' }, h('b', {}, a.correct ? 'Correct' : 'Not quite'), h('span', {}, a.headline)),
      h('ul', {}, a.explain.filter(Boolean).map((t) => h('li', {}, t))),
      a.outs ? h('div', { class: 'outs' }, h('small', {}, 'Your outs'), cardRow(a.outs, 'sm')) : null,
      a.exampleHole ? h('div', { class: 'outs' }, h('small', {}, 'Example hole cards'), cardRow(a.exampleHole, 'sm')) : null,
      a.grid ? h('div', { class: 'fgrid' }, h('small', {}, a.grid.title), grid(a.grid), legend(a.grid.actions)) : null) : null,
    a ? h('div', { class: 'nextbar' }, h('button', { class: 'btn big', onclick: nextQuestion, id: 'next-btn' }, 'Next hand')) : null);
}

// ---------- CHARTS ----------
function viewCharts() {
  const c = state.charts, table = state.settings.table;
  const seats = TABLE_POSITIONS[table];
  const save = () => { store.set('hl-charts', c); render(); };
  const view = h('section', { class: 'view' }, h('h2', {}, 'Charts'),
    chipRow([{ value: 'open', label: 'Open' }, { value: 'defend', label: 'BB defense' }, { value: 'pushfold', label: 'Push/fold' }, { value: 'multi', label: 'Open + caller' }, { value: 'cash', label: 'Cash 6-max' }], c.kind, (v) => { c.kind = v; save(); }));
  if (c.kind === 'open') {
    if (!seats.slice(0, -1).includes(c.position)) c.position = seats[0];
    const depths = [15, 25, 40, 60, 100];
    const st = openStrategy({ table, depth: +c.depth, position: c.position });
    const pctPlayed = rangePercent(Object.fromEntries(HAND_CLASSES.map((n) => [n, st.action[n] !== 'fold' ? 1 : 0])));
    view.append(
      chipRow(depths.map((d) => ({ value: d, label: `${d}bb` })), +c.depth, (v) => { c.depth = v; save(); }),
      chipRow(seats.slice(0, -1).map((p) => ({ value: p, label: p })), c.position, (v) => { c.position = v; save(); }),
      h('div', { class: 'stats' }, h('span', {}, 'Plays ', h('b', {}, `${pctPlayed.toFixed(1)}%`)), st.range ? h('span', {}, 'Published benchmark ', h('b', {}, `~${st.range.benchmarkPct}%`)) : h('span', {}, 'Source ', h('b', {}, 'solved here')), h('span', {}, 'Size ', h('b', {}, st.openSize))),
      grid({ actions: st.action, freq: st.freq }), legend(st.action),
      st.spot?.benchmarkNote ? h('div', { class: 'note' }, st.spot.benchmarkNote) : null,
      st.range?.note ? h('div', { class: 'note' }, st.range.note) : null,
      h('div', { class: 'note' }, st.spot ? `Sources: ${st.spot.sources.map((k) => SOURCES[k].publisher).join(' · ')}` : 'At 20bb and below, ranges come from the push/fold Nash solution computed in this app.'));
  } else if (c.kind === 'defend') {
    const depth = [25, 40, 60].includes(+c.depth) ? +c.depth : 40;
    if (!seats.slice(0, -1).includes(c.opener)) c.opener = 'BTN';
    const st = defenseStrategy({ table, depth, opener: c.opener });
    view.append(
      chipRow([25, 40, 60].map((d) => ({ value: d, label: `${d}bb` })), depth, (v) => { c.depth = v; save(); }),
      chipRow(seats.slice(0, -1).map((p) => ({ value: p, label: `vs ${p}` })), c.opener, (v) => { c.opener = v; save(); }),
      h('div', { class: 'stats' }, h('span', {}, 'Call ', h('b', {}, `${st.stats.callPct}%`)), h('span', {}, depth <= 30 ? 'All-in ' : '3-bet ', h('b', {}, `${st.stats.threebetPct}%`)), h('span', {}, 'Fold ', h('b', {}, `${st.stats.foldPct}%`))),
      grid({ actions: st.action }), legend(st.action),
      h('div', { class: 'note' }, 'Model, not solver output: hands ranked by equity against the opener\'s range (adjusted for how well they play out of position), sized to published defend and 3-bet frequencies (GTO Wizard via PokerNews, Preflop Wizard, BBZ Poker).'));
  } else if (c.kind === 'pushfold') {
    const nash = getNash();
    const key = `${table}-${c.pfAnte}-${c.pfDepth}`;
    const sol = nash.solutions[key];
    const pushers = Object.keys(sol.push);
    if (!pushers.includes(c.pfPos)) c.pfPos = pushers[pushers.length - 1];
    const callers = Object.keys(sol.call).filter((k) => k.endsWith(`vs ${c.pfPos}`)).map((k) => k.split(' vs ')[0]);
    if (!callers.includes(c.pfCaller)) c.pfCaller = callers[callers.length - 1];
    const dec = (str) => Object.fromEntries(HAND_CLASSES.map((n, i) => [n, str[i] === 'a' ? 1 : Number(str[i]) / 10]));
    const freq = c.pfMode === 'push' ? dec(sol.push[c.pfPos]) : dec(sol.call[`${c.pfCaller} vs ${c.pfPos}`]);
    const act = c.pfMode === 'push' ? 'jam' : 'call';
    const actions = Object.fromEntries(HAND_CLASSES.map((n) => [n, freq[n] >= 0.5 ? act : 'fold']));
    view.append(
      h('div', { class: 'controls' },
        select('pf-depth', 'Stack', nash.meta.depths.filter((d) => d <= 20).map((d) => ({ value: d, label: `${d}bb` })), c.pfDepth, (v) => { c.pfDepth = +v; save(); }),
        select('pf-ante', 'Ante', [{ value: 'bb-ante', label: 'BB ante' }, { value: 'no-ante', label: 'No ante' }], c.pfAnte, (v) => { c.pfAnte = v; save(); })),
      chipRow([{ value: 'push', label: 'Shove first in' }, { value: 'call', label: 'Call a shove' }], c.pfMode, (v) => { c.pfMode = v; save(); }),
      chipRow(pushers.map((p) => ({ value: p, label: c.pfMode === 'push' ? p : `vs ${p}` })), c.pfPos, (v) => { c.pfPos = v; save(); }),
      c.pfMode === 'call' ? chipRow(callers.map((p) => ({ value: p, label: `${p} calls` })), c.pfCaller, (v) => { c.pfCaller = v; save(); }) : null,
      h('div', { class: 'stats' }, h('span', {}, c.pfMode === 'push' ? 'Shoves ' : 'Calls ', h('b', {}, `${rangePercent(freq).toFixed(1)}%`))),
      grid({ actions, freq }), legend(actions),
      h('div', { class: 'note' }, 'Chip-EV Nash computed in this app (no ICM yet). Partly shaded cells are mixed. Validated against published heads-up Nash: at 10bb the SB shoves 58% and the BB calls 37%.'));
  } else if (c.kind === 'multi') {
    const spots = squeezeSpots();
    const depth = [25, 40, 60].includes(+c.depth) ? +c.depth : 40;
    const pairs = spots.filter((sp) => sp.depth === depth).map((sp) => `${sp.opener}-${sp.caller}`);
    if (!pairs.includes(c.mwPair)) c.mwPair = pairs[0];
    const [opener, caller] = c.mwPair.split('-');
    const st = squeezeStrategy({ depth, opener, caller });
    const actions = Object.fromEntries(Object.entries(st.action).map(([k, v]) => [k, v === 'squeeze' ? '3bet' : v]));
    view.append(
      chipRow([25, 40, 60].map((d) => ({ value: d, label: `${d}bb` })), depth, (v) => { c.depth = v; save(); }),
      chipRow(pairs.map((p) => ({ value: p, label: `${p.replace('-', ' opens, ')} calls` })), c.mwPair, (v) => { c.mwPair = v; save(); }),
      h('div', { class: 'stats' }, h('span', {}, 'Call ', h('b', {}, `${st.stats.callPct}%`)), h('span', {}, depth <= 25 ? 'All-in ' : 'Squeeze ', h('b', {}, `${st.stats.squeezePct}%`)), h('span', {}, 'Fold ', h('b', {}, `${st.stats.foldPct}%`))),
      grid({ actions }), legend(actions),
      h('div', { class: 'note' }, `9-handed seats; on smaller tables use the seat with the same number of players behind. Model, not solver output: three-way equity against the opener's range and a typical cold-calling range (${st.stats.callerRange.length} hand types), adjusted for playing out of position, compared with the pot odds. Squeezes are the strongest ~4.5% plus wheel-ace bluffs.`));
  } else {
    const spot = RFI_SPOTS.find((s) => s.format === 'Cash');
    if (!spot.ranges.some((r) => r.position === c.position)) c.position = 'UTG';
    const r = spot.ranges.find((x) => x.position === c.position);
    const set = parseRange(r.range);
    const actions = Object.fromEntries(HAND_CLASSES.map((n) => [n, set.has(n) ? 'raise' : 'fold']));
    view.append(
      chipRow(spot.ranges.map((x) => ({ value: x.position, label: x.position })), c.position, (v) => { c.position = v; save(); }),
      h('div', { class: 'stats' }, h('span', {}, 'Opens ', h('b', {}, `${rangePercent(set).toFixed(1)}%`)), h('span', {}, 'Benchmark ', h('b', {}, `~${r.benchmarkPct}%`)), h('span', {}, 'Size ', h('b', {}, spot.openSize))),
      grid({ actions }), legend(actions),
      h('div', { class: 'note' }, `Cash section is a preview; drills come after the tournament side. Sources: ${spot.sources.map((k) => SOURCES[k].publisher).join(' · ')}`));
  }
  return view;
}

// ---------- EQUITY ----------
function viewEquity() {
  const out = h('div', { class: 'panel', 'aria-live': 'polite' });
  const field = (id, label, value, ph) => h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, type: 'text', value, placeholder: ph, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }));
  const run = () => {
    const heroS = document.getElementById('eq-hero').value.trim();
    const villS = document.getElementById('eq-vill').value.trim();
    const boardS = document.getElementById('eq-board').value.trim();
    out.replaceChildren();
    try {
      const hero = parseCards(heroS); const board = boardS ? parseCards(boardS) : [];
      if (hero.length !== 2) throw new Error('Your hand needs exactly two cards, like AhKh.');
      if (![0, 3, 4, 5].includes(board.length)) throw new Error('The board needs 0, 3, 4 or 5 cards.');
      const isHand = /^[2-9TJQKA][cdhs][2-9TJQKA][cdhs]$/i.test(villS.replace(/\s/g, ''));
      let e1, detail, vCards = null;
      if (isHand) {
        vCards = parseCards(villS);
        const all = [...hero, ...vCards, ...board];
        if (new Set(all).size !== all.length) throw new Error('The same card appears twice.');
        const r = equityVsHands([hero, vCards], board, { iterations: 40000 });
        e1 = r.equities[0];
        detail = r.exact ? `Exact over ${r.samples.toLocaleString()} runouts` : `${r.samples.toLocaleString()} simulated runouts`;
      } else {
        const range = parseRange(villS);
        if (!range.size) throw new Error('Enter a villain hand (QcQd) or a range (TT+, AQs+).');
        const r = equityVsRange(hero, range, board, { iterations: 30000 });
        e1 = r.equity;
        detail = `Villain range is ${rangePercent(range).toFixed(1)}% of hands · ${r.samples.toLocaleString()} simulations`;
      }
      const row = (who, eq) => h('div', { class: 'eq-row' }, h('div', { class: 'eq-who' }, who, h('div', { class: 'eq-bar' }, h('div', { style: `width:${eq * 100}%` }))), h('span', { class: 'eq-val' }, `${(eq * 100).toFixed(1)}%`));
      out.append(row(h('div', { class: 'eq-lbl' }, 'You', cardRow(hero, 'sm')), e1), row(h('div', { class: 'eq-lbl' }, 'Villain', vCards ? cardRow(vCards, 'sm') : h('span', { class: 'mono' }, villS)), 1 - e1),
        board.length ? h('div', { class: 'eq-lbl' }, 'Board', cardRow(board, 'sm')) : '', h('p', { class: 'hint' }, detail));
    } catch (e) { out.append(h('p', { class: 'lede' }, e.message)); }
  };
  const view = h('section', { class: 'view' },
    h('h2', {}, 'Equity calculator'),
    h('p', { class: 'lede' }, 'Cards are rank then suit: As Kd 7h 2c. Villain can be a hand or a range like 22+, A2s+, KTo+.'),
    h('div', { class: 'panel' },
      field('eq-hero', 'Your hand', 'AsKs', 'AsKs'),
      field('eq-vill', 'Villain hand or range', '22+, A7s+, A9o+, KTs+, KQo', 'QcQd or TT+, AQs+'),
      field('eq-board', 'Board (optional)', '', 'Qs7d2s'),
      h('div', { class: 'controls' }, h('button', { class: 'btn', onclick: run }, 'Calculate'))),
    out);
  queueMicrotask(run);
  return view;
}

// ---------- ANALYZE (played hand + equity calculator) ----------
let analyzer = null;
function viewAnalyze() {
  analyzer = analyzer || createAnalyzer({ h, card, cardRow, grid, legend, render, store, getSettings: () => state.settings });
  const seg = h('div', { class: 'seg', role: 'tablist' },
    [['hand', 'Played hand'], ['equity', 'Equity calculator']].map(([k, l]) => h('button', { role: 'tab', 'aria-selected': String(state.anTab === k), onclick: () => { state.anTab = k; render(); } }, l)));
  if (state.anTab === 'equity') { const v = viewEquity(); v.prepend(seg); return v; }
  return h('section', { class: 'view' }, seg,
    h('div', { class: 'hero' }, h('h2', {}, 'Analyze a hand'), h('p', { class: 'lede' }, 'Enter a hand you played. Each of your decisions is checked against the charts before the flop, and against pot odds and an estimated opponent range after it.')),
    analyzer());
}

// ---------- PROGRESS ----------
const pctTxt = (r) => `${Math.round((100 * r.c) / r.n)}%`;
function barRows(rows, labelOf, onPick) {
  return h('div', { class: 'brows' }, rows.map((r) => h(onPick ? 'button' : 'div', { class: 'brow', onclick: onPick ? () => onPick(r) : null },
    h('span', { class: 'bl' }, labelOf(r)),
    h('span', { class: 'bt' }, h('span', { class: `bf ${r.c / r.n < 0.6 ? 'low' : r.c / r.n < 0.8 ? 'mid' : ''}`, style: `width:${(100 * r.c) / r.n}%` })),
    h('span', { class: 'bv' }, h('b', {}, pctTxt(r)), ` · ${r.n}`))));
}
function statsBlock(hist) {
  const s = summarize(hist);
  const maxN = Math.max(1, ...s.days.map((d) => d.n));
  return h('div', { class: 'dash' },
    h('div', { class: 'panel' },
      h('div', { class: 'dhead' }, h('h3', {}, 'Last 14 days'), s.streak ? h('span', { class: 'streak' }, `${s.streak}-day streak`) : null),
      h('div', { class: 'days', role: 'img', 'aria-label': 'Hands and accuracy per day for the last 14 days' }, s.days.map((d, i) => h('div', { class: `day ${i === s.days.length - 1 ? 'today' : ''}`, title: `${d.date.toLocaleDateString()}: ${d.n} hands${d.n ? `, ${pctTxt(d)} right` : ''}` },
        h('span', { class: 'dv' }, d.n ? pctTxt(d) : ''),
        h('span', { class: 'dcol' }, h('span', { class: 'dbar', style: `height:${(100 * d.n) / maxN}%` }, h('span', { class: 'dok', style: `height:${d.n ? (100 * d.c) / d.n : 0}%` }))),
        h('span', { class: 'dl' }, d.label)))),
      h('p', { class: 'hint' }, 'Bar height is hands played; the green part is the share you got right.')),
    h('div', { class: 'panel' }, h('h3', {}, 'By drill'), h('p', { class: 'hint' }, 'Tap a drill to practice it.'), barRows(s.byDrill, (r) => DRILLS[r.key]?.title || r.key, (r) => startDrill(r.key))),
    s.bySeat.length ? h('div', { class: 'panel' }, h('h3', {}, 'By your seat'), barRows(s.bySeat, (r) => r.key)) : null,
    s.byStack.length ? h('div', { class: 'panel' }, h('h3', {}, 'By stack depth'), barRows(s.byStack, (r) => r.key)) : null,
    h('p', { class: 'hint' }, `Based on your last ${hist.length} hands on this device.`));
}

const fmtWhen = (t) => {
  const d = new Date(t), now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
function viewProgress() {
  const hist = progress.history();
  const week = Date.now() - 7 * 864e5;
  const recent = hist.filter((x) => x.t >= week);
  const seen = new Set();
  const misses = recent.filter((x) => !x.correct).reverse().filter((x) => { const k = `${x.drill}:${x.seed}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const acc = recent.length ? recent.filter((x) => x.correct).length / recent.length : null;
  const ui = (state.prog ||= { exportText: '', importText: '', msg: '', confirmImport: false, showAll: false });
  const shown = ui.showAll ? misses : misses.slice(0, 25);
  return h('section', { class: 'view' },
    h('h2', {}, 'Progress'),
    h('div', { class: 'stats big' },
      h('span', {}, 'Hands this week ', h('b', {}, String(recent.length))),
      h('span', {}, 'Accuracy ', h('b', {}, acc == null ? '–' : `${Math.round(acc * 100)}%`)),
      h('span', {}, 'To review ', h('b', {}, String(progress.reviewCount())))),
    hist.length ? statsBlock(hist) : h('p', { class: 'lede' }, 'Play a few drills and your accuracy by day, drill, seat and stack depth shows up here.'),
    progress.reviewCount() ? h('button', { class: 'btn', onclick: startReview }, `Practice ${progress.reviewCount()} missed hand${progress.reviewCount() === 1 ? '' : 's'}`) : null,
    h('div', { class: 'section' },
      h('h3', { class: 'sec-title' }, 'Mistakes in the last 7 days'),
      misses.length ? h('div', { class: 'mistakes' }, shown.map((m) => h('div', { class: 'mrow' },
        h('div', { class: 'mtop' }, h('b', {}, DRILLS[m.drill]?.title || m.drill), h('small', {}, fmtWhen(m.t))),
        h('p', {}, m.prompt),
        h('div', { class: 'mans' }, h('span', { class: 'you' }, `You: ${m.answer}`), h('span', { class: 'right' }, `Answer: ${m.headline}`)),
        h('button', { class: 'btn secondary small', onclick: () => replay(m) }, 'Replay this hand'))))
        : h('p', { class: 'lede' }, 'No mistakes this week. Wrong answers from any drill show up here, and you can replay each one.'),
      misses.length > 25 && !ui.showAll ? h('button', { class: 'linkbtn', onclick: () => { ui.showAll = true; render(); } }, `Show all ${misses.length}`) : null),
    h('div', { class: 'panel' },
      h('h3', {}, 'Back up your progress'),
      h('p', { class: 'hint' }, 'Progress is saved only in this browser. Copy the backup text and keep it somewhere safe, such as your notes app. Paste it below on another device to carry your progress over.'),
      h('div', { class: 'controls' },
        h('button', { class: 'btn secondary', onclick: () => { ui.exportText = progress.exportText({ settings: state.settings }); ui.msg = ''; render(); } }, 'Create backup text'),
        ui.exportText ? h('button', { class: 'btn', onclick: async (e) => {
          const ta = document.getElementById('bk-out');
          try { await navigator.clipboard.writeText(ui.exportText); e.target.textContent = 'Copied'; } catch { ta.focus(); ta.select(); e.target.textContent = 'Selected: copy it now'; }
        } }, 'Copy') : null),
      ui.exportText ? h('textarea', { id: 'bk-out', class: 'bk', readonly: true, rows: 3 }, ui.exportText) : null,
      h('label', { for: 'bk-in', class: 'lbl' }, 'Restore from backup'),
      h('textarea', { id: 'bk-in', class: 'bk', rows: 3, placeholder: 'Paste backup text here', oninput: (e) => { ui.importText = e.target.value; ui.confirmImport = false; } }, ui.importText),
      ui.confirmImport
        ? h('div', { class: 'reset' }, h('span', {}, 'Replace the progress on this device with the backup?'),
          h('button', { class: 'btn danger', onclick: () => {
            try { const obj = progress.importText(ui.importText); if (obj.settings) { state.settings = obj.settings; store.set('hl-settings', obj.settings); } ui.msg = 'Progress restored.'; ui.importText = ''; }
            catch (err) { ui.msg = err.message; }
            ui.confirmImport = false; render();
          } }, 'Replace'),
          h('button', { class: 'btn secondary', onclick: () => { ui.confirmImport = false; render(); } }, 'Cancel'))
        : h('div', { class: 'controls' }, h('button', { class: 'btn secondary', onclick: () => { if (ui.importText.trim()) { ui.confirmImport = true; ui.msg = ''; } else ui.msg = 'Paste the backup text first.'; render(); } }, 'Restore')),
      ui.msg ? h('p', { class: 'hint', role: 'status' }, ui.msg) : null));
}

// ---------- SOURCES ----------
function viewSources() {
  return h('section', { class: 'view' },
    h('h2', {}, 'Sources'),
    h('p', { class: 'lede' }, 'Where the numbers come from. Published solver charts are paid and image-only, so opening ranges are rebuilt to match the frequencies and boundary hands those sources state in text. Push/fold charts and equities are computed in this app.'),
    h('div', { class: 'sources' }, Object.values(SOURCES).map((s) => h('article', { class: 'src' },
      h('h3', {}, s.title), h('div', { class: 'meta' }, s.publisher, s.date ? ` · ${s.date}` : ''), h('p', {}, s.notes),
      s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.url) : null))));
}

// ---------- shell ----------
const VIEWS = { train: () => (state.drill ? viewDrill() : viewTrain()), progress: viewProgress, charts: viewCharts, equity: viewAnalyze, sources: viewSources };
function render() {
  if (!ready) { main.replaceChildren(h('p', { class: 'lede', style: 'padding-top:24px' }, 'Loading strategy data…')); return; }
  main.replaceChildren(VIEWS[state.tab]());
  document.querySelectorAll('nav.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === state.tab)));
  document.body.classList.toggle('in-drill', state.tab === 'train' && !!state.drill);
}
document.querySelectorAll('nav.tabs button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.view === 'train' && state.tab === 'train') state.drill = null;
  state.tab = b.dataset.view; render(); window.scrollTo(0, 0);
}));
document.addEventListener('keydown', (e) => {
  if (!(state.tab === 'train' && state.drill) || e.target.matches('input, select, textarea')) return;
  if (state.answered && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); nextQuestion(); }
  const n = Number(e.key);
  if (!state.q) return;
  if (!state.answered && state.q.options.length && n >= 1 && n <= state.q.options.length) answer(state.q.options[n - 1].id);
});
render();

if ('serviceWorker' in navigator && location.protocol === 'https:' && !location.hostname.endsWith('claude.ai')) navigator.serviceWorker.register('sw.js').catch(() => {});
