// Hand analyzer screen: enter a hand you played, then review each decision.
import { TABLE_POSITIONS } from '../trainer/strategy.js';
import { cardToString, RANKS, SUITS, makeCard } from '../engine/cards.js';
import { classOfCards } from '../engine/hands.js';
import { STACK_OPTIONS, seatsBefore, seatsAfter, handFlow, analyzeHand } from '../trainer/analyze.js';
import { renderTable, postflopTable } from './table.js';
import { PROFILES, PROFILE_IDS } from '../trainer/profiles.js';

const NEED = [3, 1, 1];
const STREET = ['Flop', 'Turn', 'River'];
const fmt = (x) => `${Math.round(x * 10) / 10}bb`;
const pct = (x) => `${Math.round(x * 100)}%`;

const blankDraft = (table = 9) => ({
  table, stack: 40, heroPos: 'CO', hero: [null, null],
  pre: { kind: 'folded', action: null, opener: null, caller: null, openSize: 2.2, size: null, response: null, responder: null },
  streets: [{ board: [null, null, null], actions: [] }, { board: [null], actions: [] }, { board: [null], actions: [] }],
  shown: {},
});

// The page keeps its own state between renders.
export function createAnalyzer({ h, card, cardRow, grid, legend, render, store, getSettings }) {
  const A = {
    mode: 'edit',
    draft: store.get('hl-an-draft', null) || blankDraft(getSettings().table),
    result: null,
    picker: null, // { group, idx }
    sizing: null, // 'bet' | 'raise'
    custom: '',
    saved: store.get('hl-hands', []),
  };
  const save = () => store.set('hl-an-draft', A.draft);
  const d = () => A.draft;

  // ---------- draft edits ----------
  const resetStreets = () => { d().streets = blankDraft().streets; d().shown = {}; A.sizing = null; };
  const resetPre = (keepKind = true) => {
    const k = d().pre.kind;
    d().pre = { ...blankDraft().pre, kind: keepKind ? k : 'folded', openSize: d().pre.openSize };
    resetStreets();
  };
  const update = (fn) => { fn(d()); save(); render(); };

  const groupCards = (g) => {
    if (g === 'hero') return d().hero;
    if (g.startsWith('board')) return d().streets[Number(g.slice(5))].board;
    const pos = g.slice(6);
    if (!d().shown[pos]) d().shown[pos] = [null, null];
    return d().shown[pos];
  };
  const usedCards = (except) => {
    const out = new Set();
    const add = (g, arr) => arr.forEach((c, i) => { if (c != null && !(except && except.group === g && except.idx === i)) out.add(c); });
    add('hero', d().hero);
    d().streets.forEach((s, i) => add(`board${i}`, s.board));
    for (const [p, arr] of Object.entries(d().shown)) add(`shown:${p}`, arr);
    return out;
  };

  // ---------- small widgets ----------
  const chips = (items, current, onPick, wrap = false) => h('div', { class: `chips${wrap ? ' wrap' : ''}` },
    items.map((it) => h('button', { class: 'chip', 'aria-pressed': String(it.value === current), onclick: () => onPick(it.value) }, it.label)));
  const row = (label, ...kids) => h('div', { class: 'setting' }, h('span', { class: 'lbl' }, label), ...kids);
  const visible = new Set(); // slot groups drawn in the last render
  const slots = (group, n) => {
    visible.add(group);
    const arr = groupCards(group);
    return h('div', { class: 'slots' }, Array.from({ length: n }, (_, i) => {
      const c = arr[i];
      const open = A.picker && A.picker.group === group && A.picker.idx === i;
      return h('button', { class: `slot${c == null ? ' empty' : ''}${open ? ' open' : ''}`, 'aria-label': c == null ? 'Pick a card' : `Change ${cardToString(c)}`, onclick: () => { A.picker = { group, idx: i }; render(); } },
        c == null ? '+' : card(c, 'md'));
    }));
  };
  function pickerEl() {
    if (!A.picker) return null;
    const used = usedCards(A.picker);
    const { group, idx } = A.picker;
    const arr = groupCards(group);
    const pick = (c) => {
      arr[idx] = c;
      const next = arr.findIndex((x, i) => x == null && i > idx);
      const first = arr.findIndex((x) => x == null);
      A.picker = next >= 0 ? { group, idx: next } : first >= 0 ? { group, idx: first } : null;
      // On an all-in runout, keep going to the next board card.
      if (!A.picker && group.startsWith('board')) {
        for (let k = Number(group.slice(5)) + 1; k < 3 && !A.picker; k++) {
          const g = `board${k}`, i = groupCards(g).findIndex((x) => x == null);
          if (visible.has(g) && i >= 0) A.picker = { group: g, idx: i };
        }
      }
      save(); render();
    };
    const SUIT_GLYPH = { c: '♣', d: '♦', h: '♥', s: '♠' };
    return h('div', { class: 'picker-backdrop', onclick: (e) => { if (e.target === e.currentTarget) { A.picker = null; render(); } } },
      h('div', { class: 'picker', role: 'dialog', 'aria-label': 'Pick a card' },
        h('div', { class: 'picker-head' }, h('b', {}, 'Pick a card'),
          arr[idx] != null ? h('button', { class: 'linkbtn', onclick: () => { arr[idx] = null; A.picker = null; save(); render(); } }, 'Clear') : null,
          h('button', { class: 'linkbtn', onclick: () => { A.picker = null; render(); } }, 'Done')),
        h('div', { class: 'pgrid' }, [3, 2, 1, 0].flatMap((s) => [...RANKS].reverse().map((r) => {
          const c = makeCard(RANKS.indexOf(r), s);
          const t = SUITS[s];
          return h('button', { class: `pc s-${t}`, disabled: used.has(c) ? true : null, 'aria-label': `${r}${t}`, onclick: () => pick(c) }, r === 'T' ? '10' : r, h('i', {}, SUIT_GLYPH[t]));
        })))));
  }

  // ---------- preflop entry ----------
  function preflopPanel() {
    const D = d(), P = D.pre;
    const before = seatsBefore(D.table, D.heroPos);
    const after = seatsAfter(D.table, D.heroPos);
    const kinds = [
      D.heroPos !== 'BB' && { value: 'folded', label: 'Folded to me' },
      before.length >= 1 && { value: 'raise', label: 'Someone raised' },
      before.length >= 2 && { value: 'raisecall', label: 'Raise and a call' },
      before.length >= 1 && { value: 'allin', label: 'Someone went all-in' },
    ].filter(Boolean);
    if (!kinds.some((k) => k.value === P.kind)) P.kind = kinds[0].value;
    const seatChips = (list, cur, key) => chips(list.map((p) => ({ value: p, label: p })), cur, (v) => update(() => { P[key] = v; if (key === 'opener') P.caller = null; P.response = null; P.responder = null; resetStreets(); }), true);
    const parts = [row('Before you acted', chips(kinds, P.kind, (v) => update(() => { P.kind = v; resetPre(); }), true))];
    if (P.kind === 'raise' || P.kind === 'allin' || P.kind === 'raisecall') {
      const openers = P.kind === 'raisecall' ? before.slice(0, -1) : before;
      parts.push(row(P.kind === 'allin' ? 'Who went all-in' : 'Who raised', seatChips(openers, P.opener, 'opener')));
    }
    if (P.kind === 'raisecall' && P.opener) {
      const callers = before.slice(before.indexOf(P.opener) + 1);
      parts.push(row('Who called', seatChips(callers, P.caller, 'caller')));
    }
    if ((P.kind === 'raise' || P.kind === 'raisecall') && P.opener) {
      parts.push(row('Raise size', chips([2, 2.2, 2.5, 3, 4].map((v) => ({ value: v, label: fmt(v) })), P.openSize, (v) => update(() => { P.openSize = v; }))));
    }
    const ready = P.kind === 'folded' || (P.opener && (P.kind !== 'raisecall' || P.caller));
    if (!ready) return h('div', { class: 'panel' }, h('h3', {}, 'Preflop'), ...parts);

    const acts = {
      folded: [['fold', 'Fold'], ['raise', 'Raise'], ['allin', 'All-in'], ...(D.heroPos === 'SB' ? [['limp', 'Limp']] : [])],
      raise: [['fold', 'Fold'], ['call', 'Call'], ['3bet', '3-bet'], ['allin', 'All-in']],
      raisecall: [['fold', 'Fold'], ['call', 'Call'], ['squeeze', 'Squeeze'], ['allin', 'All-in']],
      allin: [['fold', 'Fold'], ['call', 'Call']],
    }[P.kind].map(([value, label]) => ({ value, label }));
    parts.push(row('What you did', chips(acts, P.action, (v) => update(() => { P.action = v; P.size = null; P.response = null; P.responder = null; resetStreets(); }))));

    if (['raise', '3bet', 'squeeze'].includes(P.action)) {
      const o = P.openSize || 2.2;
      const sizes = P.action === 'raise' ? [2, 2.2, 2.5, 3] : P.action === '3bet' ? [o * 3, o * 3.5, o * 4, o * 5] : [o * 4, o * 4.5, o * 5, o * 6];
      const rounded = sizes.map((v) => Math.round(v * 10) / 10);
      if (P.size == null) P.size = rounded[1];
      parts.push(row('Your size', chips(rounded.map((v) => ({ value: v, label: fmt(v) })), P.size, (v) => update(() => { P.size = v; }))));
    }
    // What happened next
    let resp = null;
    if (P.kind === 'folded' && ['raise', 'allin'].includes(P.action)) {
      resp = [{ value: 'fold', label: 'Everyone folded' }, ...after.map((p) => ({ value: `call:${p}`, label: `${p} called` }))];
    } else if (P.kind === 'folded' && P.action === 'limp') {
      resp = [{ value: 'call:BB', label: 'BB checked' }];
    } else if (P.kind === 'raise' && ['3bet', 'allin'].includes(P.action)) {
      resp = [{ value: 'fold', label: `${P.opener} folded` }, { value: `call:${P.opener}`, label: `${P.opener} called` }];
    } else if (P.kind === 'raisecall' && ['squeeze', 'allin'].includes(P.action)) {
      resp = [{ value: 'fold', label: 'Both folded' }, { value: `call:${P.opener}`, label: `${P.opener} called` }, { value: `call:${P.caller}`, label: `${P.caller} called` }];
    }
    if (resp) {
      const cur = P.response === 'call' ? `call:${P.responder}` : P.response;
      parts.push(row('Then', chips(resp, cur, (v) => update(() => {
        if (v === 'fold') { P.response = 'fold'; P.responder = null; } else { P.response = 'call'; P.responder = v.slice(5); }
        resetStreets();
      }), true)));
    }
    return h('div', { class: 'panel' }, h('h3', {}, 'Preflop'), ...parts);
  }

  const preComplete = () => {
    const D = d(), P = D.pre;
    if (D.hero.some((c) => c == null) || !P.action) return false;
    if (P.kind !== 'folded' && !P.opener) return false;
    if (P.kind === 'raisecall' && !P.caller) return false;
    const needsResp = (P.kind === 'folded' && ['raise', 'allin', 'limp'].includes(P.action))
      || (P.kind === 'raise' && ['3bet', 'allin'].includes(P.action))
      || (P.kind === 'raisecall' && ['squeeze', 'allin'].includes(P.action));
    return !needsResp || !!P.response;
  };
  const toHand = () => {
    const D = d();
    return {
      table: D.table, stack: D.stack, heroPos: D.heroPos, hero: D.hero, pre: D.pre, opponent: D.opponent || 'balanced',
      streets: D.streets.map((s, i) => ({ board: s.board.every((c) => c != null) && s.board.length === NEED[i] ? s.board : [], actions: s.actions })),
      shown: Object.fromEntries(Object.entries(D.shown).filter(([, a]) => a.every((c) => c != null))),
    };
  };

  // ---------- postflop entry ----------
  function actionText(a, hero) {
    const who = a.who === hero ? 'You' : a.who;
    const verb = { check: 'check', bet: `bet ${fmt(a.to)}`, raise: `raise to ${fmt(a.to)}`, call: 'call', fold: 'fold', allin: 'go all-in' }[a.act];
    return `${who} ${who === 'You' ? verb : verb.replace(/^(check|bet|call|fold|raise)/, (m) => ({ check: 'checks', bet: 'bets', call: 'calls', fold: 'folds', raise: 'raises' })[m]).replace('go all-in', 'goes all-in')}`;
  }
  function streetPanel(fs, flow) {
    const D = d();
    const st = D.streets[fs.si];
    const hero = D.heroPos;
    const status = fs.status;
    const parts = [h('div', { class: 'street-head' }, h('h3', {}, STREET[fs.si]), h('span', { class: 'hint' }, `Pot ${fmt(fs.potStart)} · ${fs.players.map((p) => (p === hero ? 'You' : p)).join(' vs ')}`)),
      slots(`board${fs.si}`, NEED[fs.si])];
    if (!fs.boardReady) return h('div', { class: 'panel' }, ...parts, h('p', { class: 'hint' }, `Add the ${STREET[fs.si].toLowerCase()} card${NEED[fs.si] > 1 ? 's' : ''} to enter the betting.`));
    if (st.actions.length) parts.push(h('ol', { class: 'alist' }, st.actions.map((a) => h('li', { class: a.who === hero ? 'me' : '' }, actionText(a, hero)))));
    if (!status.closed && status.next) {
      const who = status.next;
      const isHero = who === hero;
      const add = (a) => update(() => { st.actions.push({ who, ...a }); A.sizing = null; A.custom = ''; });
      const potNow = fs.potStart + Object.values(status.bets).reduce((s, x) => s + x, 0);
      const left = (fs.stacks[who] ?? D.stack) - (status.bets[who] || 0);
      const btns = status.toCall > 0
        ? [h('button', { class: 'btn secondary', onclick: () => add({ act: 'fold' }) }, 'Fold'),
          h('button', { class: 'btn secondary', onclick: () => add({ act: status.toCall >= left ? 'allin' : 'call' }) }, `Call ${fmt(Math.min(status.toCall, left))}`),
          status.toCall < left ? h('button', { class: 'btn secondary', 'aria-pressed': String(A.sizing === 'raise'), onclick: () => { A.sizing = A.sizing === 'raise' ? null : 'raise'; render(); } }, 'Raise…') : null]
        : [h('button', { class: 'btn secondary', onclick: () => add({ act: 'check' }) }, 'Check'),
          h('button', { class: 'btn secondary', 'aria-pressed': String(A.sizing === 'bet'), onclick: () => { A.sizing = A.sizing === 'bet' ? null : 'bet'; render(); } }, 'Bet…')];
      parts.push(h('div', { class: 'tolact' }, h('span', { class: 'lbl' }, isHero ? 'Your turn' : `${who} to act`), h('div', { class: 'actbtns' }, btns)));
      if (A.sizing) {
        const already = status.bets[who] || 0;
        const opts = A.sizing === 'bet'
          ? [[0.33, '⅓ pot'], [0.5, '½ pot'], [0.75, '¾ pot'], [1, 'Pot']].map(([f, l]) => ({ to: Math.round(potNow * f * 10) / 10, l }))
          : [[2.5, '2.5×'], [3, '3×'], [4, '4×']].map(([m, l]) => ({ to: Math.round(status.current * m * 10) / 10, l }));
        const valid = opts.filter((o) => o.to - already < left);
        const act = A.sizing;
        parts.push(h('div', { class: 'sizes' },
          valid.map((o) => h('button', { class: 'chip', onclick: () => add({ act, to: o.to }) }, `${o.l} · ${fmt(o.to)}`)),
          h('button', { class: 'chip', onclick: () => add({ act: 'allin' }) }, `All-in · ${fmt(already + left)}`),
          h('span', { class: 'custom' },
            h('input', { type: 'number', inputmode: 'decimal', min: '0', step: '0.1', placeholder: act === 'bet' ? 'Bet bb' : 'Raise to bb', value: A.custom, 'aria-label': 'Custom amount in big blinds', oninput: (e) => { A.custom = e.target.value; } }),
            h('button', { class: 'chip', onclick: () => {
              const v = Number(A.custom);
              if (!(v > (act === 'raise' ? status.current : 0))) return;
              add(v - already >= left ? { act: 'allin' } : { act, to: v });
            } }, 'Add'))));
      }
    } else if (status.closed) {
      parts.push(h('p', { class: 'hint' }, status.active.length <= 1 ? 'Hand over.' : `Betting done. Pot ${fmt(fs.potStart + Object.values(status.bets).reduce((s, x) => s + x, 0))}.`));
    }
    if (st.actions.length) parts.push(h('button', { class: 'linkbtn', onclick: () => update(() => { st.actions.pop(); for (let k = fs.si + 1; k < 3; k++) D.streets[k].actions = []; }) }, 'Undo last action'));
    return h('div', { class: 'panel' }, ...parts);
  }

  // ---------- edit view ----------
  function viewEdit() {
    const D = d();
    const seats = TABLE_POSITIONS[D.table];
    if (!seats.includes(D.heroPos)) D.heroPos = seats[seats.length - 4] || seats[0];
    let flow = null, err = null;
    if (preComplete()) { try { flow = handFlow(toHand()); } catch (e) { err = e.message; } }
    const out = [
      h('div', { class: 'panel' },
        h('h3', {}, 'Setup'),
        row('Table', chips([9, 8, 6].map((n) => ({ value: n, label: `${n}-handed` })), D.table, (v) => update(() => { D.table = v; resetPre(false); }))),
        row('Your stack at the start of the hand', chips(STACK_OPTIONS.map((v) => ({ value: v, label: `${v}bb` })), D.stack, (v) => update(() => { D.stack = v; resetStreets(); }), true)),
        row('Your seat', chips(seats.map((p) => ({ value: p, label: p })), D.heroPos, (v) => update(() => { D.heroPos = v; resetPre(false); }), true)),
        row('Your cards', slots('hero', 2)),
        row('Opponent type', chips(PROFILE_IDS.map((k) => ({ value: k, label: PROFILES[k].label })), D.opponent || 'balanced', (v) => update(() => { D.opponent = v; }), true))),
      preflopPanel(),
    ];
    if (err) out.push(h('p', { class: 'lede' }, err));
    if (flow) {
      if (flow.pre.done) out.push(h('p', { class: 'hint' }, flow.pre.result || 'The hand ended preflop.'));
      else if (flow.runout && flow.runoutFrom == null) {
        out.push(h('div', { class: 'panel' }, h('h3', {}, 'All-in preflop'), h('p', { class: 'hint' }, 'Add the board if you want to see how it ran out (optional).'),
          slots('board0', 3), slots('board1', 1), slots('board2', 1)));
      } else {
        for (const fs of flow.streets) out.push(streetPanel(fs, flow));
        if (flow.runout && flow.runoutFrom < 3) {
          out.push(h('div', { class: 'panel' }, h('h3', {}, 'All-in: the rest of the board'), h('p', { class: 'hint' }, 'Optional.'),
            ...[1, 2].filter((i) => i >= flow.runoutFrom).map((i) => slots(`board${i}`, 1))));
        }
      }
      const villains = flow.pre.villains.map((v) => v.pos);
      if (villains.length && !flow.pre.done) {
        out.push(h('div', { class: 'panel' }, h('h3', {}, 'Opponent cards (optional)'),
          h('p', { class: 'hint' }, 'If you saw them, add them to see your real equity on each street.'),
          villains.map((p) => row(p, slots(`shown:${p}`, 2)))));
      }
    }
    const can = preComplete();
    out.push(h('div', { class: 'controls' },
      h('button', { class: 'btn big', disabled: can ? null : true, onclick: () => runAnalysis() }, can ? 'Analyze hand' : 'Add your cards and preflop action to analyze'),
      h('button', { class: 'linkbtn', onclick: () => { A.draft = blankDraft(D.table); A.draft.stack = D.stack; A.draft.heroPos = D.heroPos; save(); render(); } }, 'Start a new hand')));
    if (A.saved.length) {
      out.push(h('div', { class: 'section' }, h('span', { class: 'sec-title' }, 'Recent hands'),
        h('div', { class: 'hlist' }, A.saved.slice(0, 12).map((s, i) => h('button', { class: 'hrow', onclick: () => { A.draft = JSON.parse(JSON.stringify(s.draft)); save(); runAnalysis(false); } },
          h('span', { class: 'hc' }, cardRow(s.draft.hero, 'xs')),
          h('span', { class: 'ht' }, h('b', {}, `${s.draft.heroPos} · ${s.draft.stack}bb`), h('small', {}, s.label)),
          h('span', { class: 'hv' }, s.summary))))));
    }
    return out;
  }

  function runAnalysis(store_ = true) {
    const hand = toHand();
    const res = analyzeHand(hand);
    A.result = { hand, res };
    A.mode = 'result';
    A.picker = null;
    if (store_) {
      const s = res.summary;
      const entry = { at: Date.now(), draft: JSON.parse(JSON.stringify(A.draft)), label: res.decisions[0]?.spot || '', summary: s.mistake ? `${s.mistake} mistake${s.mistake > 1 ? 's' : ''}` : s.ok ? `${s.ok} close` : 'All good' };
      A.saved = [entry, ...A.saved.filter((x) => JSON.stringify(x.draft) !== JSON.stringify(entry.draft))].slice(0, 30);
      store.set('hl-hands', A.saved);
    }
    render();
    window.scrollTo(0, 0);
  }

  // ---------- result view ----------
  function viewResult() {
    const { hand, res } = A.result;
    const hero = hand.heroPos;
    const board = hand.streets.flatMap((s) => s.board);
    const players = {};
    for (const v of res.preflop.villains) players[v.pos] = { cards: hand.shown[v.pos] };
    if (!res.preflop.villains.length && res.preflop.decision && hand.pre.opener) players[hand.pre.opener] = { tag: 'Opener' };
    const left = res.preflop.allin ? 0 : hand.stack;
    for (const v of Object.values(players)) v.stack = left;
    const t = postflopTable({ size: hand.table, heroPos: hero, players, board, pot: res.pot ?? undefined, stack: left, heroCards: hand.hero });
    const s = res.summary;
    const decEl = (dc) => h('article', { class: `dec ${dc.verdict}` },
      h('div', { class: 'dec-head' }, h('span', { class: 'vbadge' }, dc.verdictWord), h('span', { class: 'dec-spot' }, dc.spot)),
      h('div', { class: 'dec-you' }, 'You: ', h('b', {}, { jam: 'all-in', allin: 'all-in', '3bet': '3-bet' }[dc.played] || dc.played),
        dc.hand ? h('span', { class: 'hint' }, ` · ${dc.hand}${dc.draws ? `, ${dc.draws}` : ''}`) : null),
      h('p', {}, dc.why),
      dc.equity != null && !Number.isNaN(dc.equity) ? h('div', { class: 'eqline' },
        h('div', { class: 'eqbar2', role: 'img', 'aria-label': `Equity ${pct(dc.equity)}${dc.need != null ? `, needed ${pct(dc.need)}` : ''}` },
          h('span', { class: 'fill', style: `width:${dc.equity * 100}%` }),
          dc.need != null ? h('span', { class: 'need', style: `left:${dc.need * 100}%` }) : null),
        h('span', { class: 'mono' }, `${pct(dc.equity)}${dc.need != null ? ` · need ${pct(dc.need)}` : ''}`)) : null);
    const ch = res.preflop.chart;
    return [
      h('div', { class: 'drillbar' },
        h('button', { class: 'back', onclick: () => { A.mode = 'edit'; render(); } }, '‹ Edit hand'),
        h('span', { class: 'dtitle' }, 'Hand review')),
      h('div', { class: 'scene' }, renderTable(t)),
      h('div', { class: 'sumrow' },
        h('span', { class: 'pill good' }, `${s.good} good`), h('span', { class: 'pill ok' }, `${s.ok} close`), h('span', { class: 'pill mistake' }, `${s.mistake} likely mistake${s.mistake === 1 ? '' : 's'}`)),
      res.result ? h('p', { class: 'lede' }, res.result) : null,
      ...res.decisions.map(decEl),
      ch ? h('div', { class: 'panel' }, h('small', {}, ch.title), grid({ actions: ch.actions, freq: ch.freq, highlight: classOfCards(hand.hero[0], hand.hero[1]) }), legend(ch.actions)) : null,
      res.streets.length ? h('div', { class: 'panel' }, h('h3', {}, 'Street by street'),
        res.streets.map((st) => h('div', { class: 'strow' },
          h('div', { class: 'strow-h' }, h('b', {}, st.name), st.board.length ? cardRow(st.board, 'xs') : null),
          st.hand ? h('div', { class: 'hint' }, `Your hand: ${st.hand}${st.draws ? ` · ${st.draws}` : ''}${st.texture ? ` · board ${st.texture.toLowerCase()}` : ''}`) : null,
          st.equity != null && !Number.isNaN(st.equity) ? h('div', { class: 'hint' }, `Equity vs estimated range: `, h('b', {}, pct(st.equity))) : null,
          st.actual != null ? h('div', { class: 'hint' }, 'Equity vs their actual cards: ', h('b', {}, pct(st.actual))) : null))) : null,
      res.villains?.length ? h('div', { class: 'note' }, h('b', {}, 'Opponent ranges used: '), res.villains.map((v) => v.label).join('; '),
        '. After the flop, each range is narrowed by what the player did (bets keep stronger hands, checks keep weaker ones)', hand.opponent && hand.opponent !== 'balanced' ? `, adjusted for ${PROFILES[hand.opponent].short}` : '', '. This is a rough model, not a solver.') : null,
      h('div', { class: 'controls' },
        h('button', { class: 'btn secondary', onclick: () => { A.mode = 'edit'; render(); } }, 'Edit this hand'),
        h('button', { class: 'btn', onclick: () => { const D = d(); A.draft = blankDraft(D.table); A.draft.stack = D.stack; save(); A.mode = 'edit'; render(); window.scrollTo(0, 0); } }, 'Analyze another hand')),
    ];
  }

  return function view() {
    visible.clear();
    const body = A.mode === 'result' && A.result ? viewResult() : viewEdit();
    return h('div', { class: 'analyzer' }, ...body, pickerEl());
  };
}
