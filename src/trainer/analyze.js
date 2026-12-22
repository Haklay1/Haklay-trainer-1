// Played-hand analyzer.
//
// A hand is entered as a setup (table, stack, seat, hole cards), a preflop
// scenario and the postflop action. The analyzer replays it, and at every
// decision you made it compares your play with the app's charts (preflop) or
// with pot odds and equity against an estimated range (postflop).
//
// Villain ranges postflop are a model: the preflop range is narrowed after
// each villain action by how strong each combo is on the board. Every result
// says so.
import { evaluate, categoryOf, CATEGORY } from '../engine/evaluator.js';
import { rankOf, suitOf, seededRng } from '../engine/cards.js';
import { HAND_CLASSES, parseRange, combosOf, classOfCards, classInfo, rangePercent } from '../engine/hands.js';
import { equityVsHands } from '../engine/equity.js';
import { describeHand, boardTexture } from '../engine/describe.js';
import { PROFILES } from './profiles.js';
import {
  TABLE_POSITIONS, nineMaxSeat, openStrategy, defenseStrategy, pushFold, callShove, squeezeStrategy, squeezeSpots, getMultiway,
} from './strategy.js';

export const STACK_OPTIONS = [8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100];
const ANTE = 1; // big blind ante

// ---------- chart depth mapping ----------
export function openDepth(stack) {
  if (stack <= 20) return Math.max(2, Math.min(20, Math.round(stack)));
  if (stack <= 32) return 25;
  if (stack <= 50) return 40;
  if (stack <= 80) return 60;
  return 100;
}
export const defenseDepth = (stack) => (stack <= 32 ? 25 : stack <= 50 ? 40 : 60);
export const shoveDepth = (stack) => (stack <= 20 ? Math.max(2, Math.round(stack)) : 25);

// Postflop order: blinds first, button last.
export function postflopOrder(table, seats) {
  const order = TABLE_POSITIONS[table];
  const rank = (p) => (p === 'SB' ? -2 : p === 'BB' ? -1 : order.indexOf(p));
  return [...seats].sort((a, b) => rank(a) - rank(b));
}
export const seatsBefore = (table, pos) => TABLE_POSITIONS[table].slice(0, TABLE_POSITIONS[table].indexOf(pos));
export const seatsAfter = (table, pos) => TABLE_POSITIONS[table].slice(TABLE_POSITIONS[table].indexOf(pos) + 1);

// ---------- preflop hand strength (for narrowing a range after a 3-bet) ----------
function classScore(name) {
  const { hi, lo, type } = classInfo(name);
  const suited = type === 'suited';
  if (type === 'pair') return 30 + 2.2 * lo;
  const gap = hi - lo;
  return hi * 1.6 + lo * 0.9 + (suited ? 4 : 0) - Math.max(0, gap - 1) * 1.2;
}
function topShare(classes, share) {
  const list = [...classes].sort((a, b) => classScore(b) - classScore(a));
  const total = list.reduce((s, n) => s + combosOf(n).length, 0);
  const out = new Set();
  let acc = 0;
  for (const n of list) { if (acc >= total * share) break; out.add(n); acc += combosOf(n).length; }
  return out;
}
const setOf = (actionMap, ...acts) => new Set(HAND_CLASSES.filter((n) => acts.includes(actionMap[n])));
const freqSet = (freq) => new Set(HAND_CLASSES.filter((n) => freq[n] >= 0.5));

// Opening range of a seat (raise + jam hands) at a stack depth.
function openRange(table, stack, pos) {
  const s = openStrategy({ table, depth: openDepth(stack), position: pos });
  return setOf(s.action, 'raise', 'jam');
}
// Cold-call range (not the big blind) from the multiway model.
function flatRange(stack) {
  const mw = getMultiway();
  return parseRange(mw.meta.flat[String(defenseDepth(stack))]);
}
function bbCallRange(table, stack, opener) {
  return setOf(defenseStrategy({ table, depth: defenseDepth(stack), opener }).action, 'call');
}

const VERDICT_WORD = { good: 'Good play', ok: 'Close', mistake: 'Likely mistake', info: 'Note' };
const an = (w) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;
const pct = (x) => `${Math.round(x * 100)}%`;
const bb = (x) => `${Math.round(x * 10) / 10}bb`;
const ACT_WORD = { raise: 'raise', jam: 'go all-in', fold: 'fold', call: 'call', '3bet': '3-bet', squeeze: 'squeeze' };

// ---------- preflop ----------
// hand.pre = { kind: 'folded'|'raise'|'raisecall'|'allin', opener, caller, openSize, action, size, response, responder }
export function analyzePreflop(hand, { light = false } = {}) {
  const { table, stack, heroPos, hero, pre } = hand;
  // light: only work out who is still in the hand (no equity), for the entry screen.
  const eqW = (...a) => (light ? { equity: 0.5 } : equityVsWeighted(...a));
  const cls = classOfCards(hero[0], hero[1]);
  const res = { cls, decision: null, chart: null, villains: [], committed: {}, done: false, allin: false };
  const order = TABLE_POSITIONS[table];
  const blind = (p) => (p === 'SB' ? 0.5 : p === 'BB' ? 1 : 0);
  const decide = (recommended, played, extra = {}) => {
    let verdict;
    if (recommended.includes(played)) verdict = 'good';
    else if (extra.close) verdict = 'ok';
    else verdict = 'mistake';
    return { street: 'Preflop', verdict, verdictWord: VERDICT_WORD[verdict], played, recommended, ...extra };
  };

  if (pre.kind === 'folded') {
    const depth = openDepth(stack);
    const s = openStrategy({ table, depth, position: heroPos });
    const rec = s.action[cls];
    const freq = s.freq ? s.freq[cls] : null;
    const played = pre.action === 'allin' ? 'jam' : pre.action === 'limp' ? 'limp' : pre.action;
    let close = freq != null && freq > 0.2 && freq < 0.8;
    let why;
    const chartName = depth <= 20 ? `${depth}bb push/fold chart (Nash, solved in this app)` : `${depth}bb tournament opening chart`;
    if (rec === played) why = `The ${chartName} says ${ACT_WORD[rec]} with ${cls} from the ${heroPos}.`;
    else if (played === 'limp') { close = heroPos === 'SB'; why = `The chart has no limping, and it says ${ACT_WORD[rec]} with ${cls}.${heroPos === 'SB' ? ' Limping from the small blind is a real strategy that solvers use, so this is not a clear error.' : ' Limping from early seats lets the blinds in cheaply and is rarely right.'}`; }
    else if ((rec === 'raise' && played === 'jam') || (rec === 'jam' && played === 'raise')) {
      close = true;
      why = rec === 'jam'
        ? `The chart shoves ${cls} here. A small raise is playable, but if someone shoves over it you have to fold and lose the raise, and calling leaves you out of position with a weak hand.`
        : `The chart raises ${cls} here. Shoving also wins the blinds, but it risks your whole stack to win 2.5bb and only gets called by hands that beat you.`;
    } else if (rec === 'fold') why = `${cls} is outside the ${heroPos} ${depth <= 20 ? 'shoving' : 'opening'} range in the ${chartName}. Too many players are left to act who can wake up with a better hand.`;
    else why = `${cls} is inside the ${heroPos} ${rec === 'jam' ? 'shoving' : 'opening'} range in the ${chartName}, so folding gives up a profitable spot.`;
    if (freq != null && close && rec !== played) why += ` In the Nash solution it's played ${pct(freq)} of the time, so both answers are close.`;
    res.decision = decide([rec], played, { close, why, spot: `Folded to you in the ${heroPos}, ${stack}bb` });
    res.chart = { actions: s.action, freq: s.freq, title: chartName, seat: heroPos };
    if (played === 'fold') { res.done = true; return res; }
    const size = played === 'jam' ? stack : played === 'limp' ? 1 : (pre.size || 2.2);
    res.committed[heroPos] = size;
    if (pre.response !== 'call' || !pre.responder) {
      res.done = true; res.result = 'Everyone folded. You won the blinds and ante.';
      res.committed = { [heroPos]: res.committed[heroPos] };
      return res;
    }
    const v = pre.responder;
    let range, label;
    if (played === 'jam') {
      range = freqSet(callShove({ table, depth: shoveDepth(stack), shover: heroPos, caller: v }));
      label = `${v} calling range vs your all-in (Nash, ${shoveDepth(stack)}bb)`;
      res.allin = true;
    } else if (v === 'BB') { range = bbCallRange(table, stack, heroPos); label = `Big blind calling range vs a ${heroPos} open (model, ${defenseDepth(stack)}bb)`; }
    else { range = flatRange(stack); label = `Cold-calling range (model, ${defenseDepth(stack)}bb)`; }
    res.committed[v] = played === 'jam' ? stack : size;
    res.villains.push({ pos: v, range, label });
    return res;
  }

  if (pre.kind === 'allin') {
    const v = pre.opener;
    const depth = shoveDepth(stack);
    const callF = callShove({ table, depth, shover: v, caller: heroPos });
    const pushF = pushFold({ table, depth, position: v });
    const f = callF[cls];
    const rec = f >= 0.5 ? 'call' : 'fold';
    const played = pre.action === 'call' ? 'call' : 'fold';
    const close = f > 0.2 && f < 0.8;
    const pushRange = freqSet(pushF);
    const eq = eqW(hero, [], [weightsFromSet(pushRange, hero)], 12000, 7).equity;
    const toCall = stack - blind(heroPos);
    const potBefore = stack + ANTE + (v !== 'SB' ? 0.5 : 0) + (v !== 'BB' ? 1 : 0);
    const need = toCall / (potBefore + toCall);
    let why = `At ${depth}bb the ${v} shoves about ${Math.round(rangePercent(pushRange))}% of hands.`;
    why += ` ${cls} has ${pct(eq)} equity against that range, and calling needs about ${pct(need)} to break even.`;
    why += rec === played ? ` The Nash chart agrees: ${ACT_WORD[rec]}.` : ` The Nash chart says ${ACT_WORD[rec]}.`;
    if (stack > 20) why += ` (Charts for shoves go up to 25bb, so this uses the 25bb solution.)`;
    res.decision = decide([rec], played, { close, why, equity: eq, need, spot: `${v} goes all-in, you're in the ${heroPos}` });
    res.chart = { actions: Object.fromEntries(HAND_CLASSES.map((n) => [n, callF[n] >= 0.5 ? 'call' : 'fold'])), freq: callF, title: `Calling vs ${v} all-in, ${depth}bb (Nash)`, seat: heroPos };
    if (played === 'fold') { res.done = true; return res; }
    res.committed = { [heroPos]: stack, [v]: stack };
    res.villains.push({ pos: v, range: pushRange, label: `${v} shoving range (Nash, ${depth}bb)` });
    res.allin = true;
    return res;
  }

  if (pre.kind === 'raise') {
    const v = pre.opener;
    const openSize = pre.openSize || 2.2;
    const vRange = openRange(table, stack, v);
    const played = pre.action === 'allin' ? 'jam' : pre.action;
    let rec, why, close = false, chart = null;
    if (heroPos === 'BB') {
      const depth = defenseDepth(stack);
      const d = defenseStrategy({ table, depth, opener: v });
      rec = d.action[cls];
      const p = played === 'jam' ? '3bet' : played;
      chart = { actions: d.action, title: `Big blind vs ${v} open, ${depth}bb (model)`, seat: 'BB' };
      why = `In the big blind you already have 1bb in, so you get a good price. The defense chart (${depth}bb, a model tuned to published frequencies) says ${ACT_WORD[rec]} with ${cls} against a ${v} open.`;
      if (p !== rec) {
        close = (rec === '3bet' && p === 'call') || (rec === 'call' && p === '3bet' && classScore(cls) > 24);
        why += close ? ' What you did is a reasonable alternative.' : '';
      }
      res.decision = decide([rec], p, { close, why, spot: `${v} opens to ${bb(openSize)}, you're in the big blind` });
    } else {
      const eq = eqW(hero, [], [weightsFromSet(vRange, hero)], 10000, 3).equity;
      const ip = postflopOrder(table, [heroPos, v])[1] === heroPos;
      const deep = stack >= 35;
      if (eq >= 0.56) rec = ['3bet'];
      else if (eq >= 0.47 && ip && deep) rec = ['call', '3bet'];
      else if (eq >= 0.5) rec = stack <= 30 ? ['jam', '3bet'] : ['3bet'];
      else rec = ['fold'];
      if (stack <= 30 && rec.includes('3bet')) rec.push('jam');
      const p = played;
      close = !rec.includes(p) && Math.abs(eq - (rec[0] === 'fold' ? 0.47 : 0.5)) < 0.04;
      why = `There's no chart in the app for this spot yet, so this uses equity. ${cls} has ${pct(eq)} against a typical ${v} opening range at ${openDepth(stack)}bb. `
        + (eq >= 0.56 ? 'That is well ahead, so raising again (3-betting) builds the pot while you are ahead.'
          : eq >= 0.47 ? (ip && deep ? 'That is close to even, and you have position and deep stacks, so calling or 3-betting both work.' : `That is close to even, but ${!ip ? 'you will be out of position' : 'stacks are short'}, so it's 3-bet or fold rather than call.`)
            : 'That is behind the opener’s range, and others can still wake up behind you, so folding is usually best.');
      res.decision = decide(rec, p, { close, why, equity: eq, spot: `${v} opens to ${bb(openSize)}, you're in the ${heroPos}` });
      rec = rec[0];
    }
    res.chart = chart;
    if (played === 'fold') { res.done = true; return res; }
    if (played === 'call') {
      res.committed = { [heroPos]: openSize, [v]: openSize };
      res.villains.push({ pos: v, range: vRange, label: `${v} opening range (${openDepth(stack)}bb chart)` });
      return res;
    }
    // 3-bet or jam
    if (pre.response !== 'call') { res.done = true; res.result = `${v} folded. You won the pot.`; return res; }
    const size = played === 'jam' ? stack : (pre.size || openSize * 3.5);
    res.committed = { [heroPos]: size, [v]: size };
    res.villains.push({ pos: v, range: topShare(vRange, played === 'jam' ? 0.3 : 0.45), label: `Strongest part of the ${v} opening range (rough model of a ${played === 'jam' ? 'call of an all-in' : 'call of a 3-bet'})` });
    if (played === 'jam') res.allin = true;
    return res;
  }

  if (pre.kind === 'raisecall') {
    const v1 = pre.opener, v2 = pre.caller;
    const openSize = pre.openSize || 2.2;
    const r1 = openRange(table, stack, v1);
    const r2 = v2 === 'BB' ? bbCallRange(table, stack, v1) : flatRange(stack);
    const played = pre.action === 'allin' ? 'squeeze' : pre.action === '3bet' ? 'squeeze' : pre.action;
    const depth = defenseDepth(stack);
    const key = `${depth}-${nineMaxSeat(table, v1)}-${nineMaxSeat(table, v2)}`;
    const spot = heroPos === 'BB' && squeezeSpots().some((s) => `${s.depth}-${s.opener}-${s.caller}` === key);
    let rec, why, close = false;
    if (spot) {
      const sq = squeezeStrategy({ depth, opener: nineMaxSeat(table, v1), caller: nineMaxSeat(table, v2) });
      rec = [sq.action[cls]];
      res.chart = { actions: sq.action, title: `Big blind vs ${v1} open + ${v2} call, ${depth}bb (model)`, seat: 'BB' };
      why = `The open-and-caller chart (${depth}bb, a model) says ${ACT_WORD[rec[0]]} with ${cls}. With two opponents, hands need to be stronger or play well multiway, like pairs and suited cards.`;
      close = !rec.includes(played) && Math.abs(sq.eq[cls] - sq.stats.need - 0.05) < 0.04;
    } else {
      const eq = eqW(hero, [], [weightsFromSet(r1, hero), weightsFromSet(r2, hero)], 8000, 5).equity;
      const fair = 1 / 3;
      rec = eq >= 0.45 ? ['squeeze'] : eq >= fair ? ['call', 'squeeze'] : eq >= 0.28 && classInfo(cls).type === 'suited' ? ['call'] : ['fold'];
      why = `No chart covers this exact spot, so this uses three-way equity. ${cls} has ${pct(eq)} against the opener and caller (a fair share is 33%). `
        + (eq >= 0.45 ? 'That is strong enough to squeeze (re-raise) and play for stacks.' : eq >= fair ? 'That is enough to continue.' : 'That is below a fair share, so folding is usually best unless the hand plays well in multiway pots.');
      close = !rec.includes(played) && Math.abs(eq - fair) < 0.04;
    }
    res.decision = decide(rec, played, { close, why, spot: `${v1} opens to ${bb(openSize)}, ${v2} calls, you're in the ${heroPos}` });
    if (played === 'fold') { res.done = true; return res; }
    if (played === 'call') {
      res.committed = { [heroPos]: openSize, [v1]: openSize, [v2]: openSize };
      res.villains.push({ pos: v1, range: r1, label: `${v1} opening range` }, { pos: v2, range: r2, label: `${v2} calling range (model)` });
      return res;
    }
    if (pre.response !== 'call') { res.done = true; res.result = 'Both players folded. You won the pot.'; return res; }
    const size = pre.action === 'allin' ? stack : (pre.size || openSize * 4.5);
    const resp = pre.responder || v1;
    res.committed = { [heroPos]: size, [v1]: resp === v1 ? size : openSize, [v2]: resp === v2 ? size : openSize };
    res.villains.push({ pos: resp, range: topShare(resp === v1 ? r1 : r2, 0.35), label: `Strongest part of the ${resp} range (rough model)` });
    if (pre.action === 'allin') res.allin = true;
    return res;
  }
  throw new Error(`Unknown preflop scenario ${pre.kind}`);
}

// Pot after preflop: what everyone put in, plus blinds of players who folded, plus the ante.
export function preflopPot(table, committed) {
  let pot = ANTE;
  for (const p of TABLE_POSITIONS[table]) {
    if (committed[p] != null) pot += committed[p];
    else if (p === 'SB') pot += 0.5;
    else if (p === 'BB') pot += 1;
  }
  return pot;
}

// ---------- ranges as weighted combos ----------
export function weightsFromSet(classes, dead = []) {
  const d = new Set(dead);
  const out = [];
  for (const n of classes) for (const c of combosOf(n)) if (!d.has(c[0]) && !d.has(c[1])) out.push({ c, w: 1 });
  return out;
}

// Hero equity vs one or more weighted ranges on a board (Monte Carlo).
export function equityVsWeighted(hero, board, ranges, iterations = 8000, seed = 1) {
  const rng = seededRng(seed);
  const dead = new Set([...hero, ...board]);
  const live = ranges.map((r) => r.filter((x) => x.w > 0 && !dead.has(x.c[0]) && !dead.has(x.c[1])));
  if (live.some((r) => !r.length)) return { equity: NaN, samples: 0 };
  const totals = live.map((r) => r.reduce((s, x) => s + x.w, 0));
  const pick = (k) => {
    let x = rng() * totals[k];
    const r = live[k];
    for (let i = 0; i < r.length; i++) { x -= r[i].w; if (x <= 0) return r[i].c; }
    return r[r.length - 1].c;
  };
  const need = 5 - board.length;
  let share = 0, n = 0;
  for (let it = 0; it < iterations * 3 && n < iterations; it++) {
    const used = new Set(dead);
    const opp = [];
    let clash = false;
    for (let k = 0; k < live.length; k++) {
      const c = pick(k);
      if (used.has(c[0]) || used.has(c[1])) { clash = true; break; }
      used.add(c[0]); used.add(c[1]); opp.push(c);
    }
    if (clash) continue;
    const run = [];
    while (run.length < need) { const c = Math.floor(rng() * 52); if (!used.has(c)) { used.add(c); run.push(c); } }
    const full = board.concat(run);
    const hv = evaluate([...hero, ...full]);
    let best = 0, ties = 1, heroBest = true;
    for (const o of opp) {
      const v = evaluate([...o, ...full]);
      if (v > hv) { heroBest = false; break; }
      if (v === hv) ties++;
      best = Math.max(best, v);
    }
    if (heroBest) share += 1 / ties;
    n++;
  }
  return { equity: share / n, samples: n };
}

// ---------- draws ----------
export function drawsOf(hole, board) {
  if (board.length >= 5) return { flush: false, straight: 0, outs: 0, label: '' };
  const all = [...hole, ...board];
  const made = categoryOf(evaluate(all));
  const suits = [0, 0, 0, 0];
  for (const c of all) suits[suitOf(c)]++;
  const fs = suits.findIndex((n) => n === 4);
  const flush = made < CATEGORY.FLUSH && fs >= 0 && hole.some((c) => suitOf(c) === fs);
  let straight = 0;
  if (made < CATEGORY.STRAIGHT) {
    const has = new Set(all.map((c) => rankOf(c) + 1));
    if (has.has(13)) has.add(0);
    const holeR = new Set(hole.map((c) => rankOf(c) + 1));
    if (holeR.has(13)) holeR.add(0);
    const outsR = new Set();
    for (let lo = 0; lo <= 9; lo++) {
      const win = [lo, lo + 1, lo + 2, lo + 3, lo + 4];
      const missing = win.filter((r) => !has.has(r));
      if (missing.length === 1 && win.some((r) => holeR.has(r))) outsR.add(missing[0] === 0 ? 13 : missing[0]);
    }
    straight = outsR.size;
  }
  // Flush and straight outs overlap by about two cards.
  const outs = (flush ? 9 : 0) + Math.min(straight, 2) * 4 - (flush && straight ? 2 : 0);
  const parts = [];
  if (flush) parts.push('flush draw');
  if (straight >= 2) parts.push('open-ended straight draw');
  else if (straight === 1) parts.push('gutshot straight draw');
  return { flush, straight, outs, label: parts.join(' + ') };
}

// Rough hand name relative to the board, for the explanation.
function madeLabel(hole, board) {
  const v = evaluate([...hole, ...board]);
  const name = describeHand(v);
  const cat = categoryOf(v);
  const bv = board.length >= 5 ? evaluate(board) : null;
  if (bv != null && bv === v) return `${name} (playing the board)`;
  if (cat === CATEGORY.HIGH_CARD) return 'No pair';
  if (cat === CATEGORY.PAIR) {
    const pr = (v >> 16) & 15;
    const br = board.map(rankOf).sort((a, b) => b - a);
    const boardPaired = new Set(br).size < br.length && br.filter((r) => r === pr).length === 2;
    if (boardPaired) return `${name} (the pair is on the board)`;
    if (pr > br[0]) return `${name} (overpair)`;
    if (pr === br[0]) return `${name} (top pair)`;
    if (pr === br[1]) return `${name} (second pair)`;
    return `${name} (weak pair)`;
  }
  return name;
}

// ---------- villain range narrowing ----------
// Each villain combo gets a weight by its strength on the board (percentile
// within the villain's current range) and whether it has a draw.
const NARROW = {
  bet: { strong: 1, medium: 0.4, draw: 0.6, weak: 0.12 },
  raise: { strong: 1, medium: 0.25, draw: 0.45, weak: 0.08 },
  call: { strong: 0.8, medium: 1, draw: 0.9, weak: 0.12 },
  check: { strong: 0.45, medium: 0.9, draw: 0.7, weak: 1 },
};
export function narrow(range, board, action, dead = [], weights = null) {
  const m = weights || NARROW[action];
  if (!m || board.length < 3) return range;
  const d = new Set([...board, ...dead]);
  const live = range.filter((x) => x.w > 0 && !d.has(x.c[0]) && !d.has(x.c[1]));
  const vals = live.map((x) => evaluate([...x.c, ...board]));
  const sorted = [...vals].sort((a, b) => a - b);
  const total = live.reduce((s, x) => s + x.w, 0);
  // Weighted percentile thresholds.
  const byVal = live.map((x, i) => ({ v: vals[i], w: x.w })).sort((a, b) => a.v - b.v);
  let acc = 0, t50 = sorted[0], t75 = sorted[0];
  for (const e of byVal) { acc += e.w; if (acc <= total * 0.5) t50 = e.v; if (acc <= total * 0.75) t75 = e.v; }
  return live.map((x, i) => {
    const v = vals[i];
    let k;
    if (v > t75) k = 'strong';
    else if (v > t50) k = 'medium';
    else k = board.length < 5 && drawsOf(x.c, board).outs >= 8 ? 'draw' : 'weak';
    return { c: x.c, w: x.w * m[k] };
  });
}

// ---------- postflop ----------
// streets: [{ board: [cards added this street], actions: [{ who: pos, act, to }] }]
// act: 'check' | 'bet' | 'call' | 'raise' | 'fold' | 'allin'. `to` is the player's total bet this street.
const STREET_NAMES = ['Flop', 'Turn', 'River'];

export function analyzeHand(hand, { iterations = 6000 } = {}) {
  const { table, stack, heroPos, hero } = hand;
  const pre = analyzePreflop(hand);
  const out = { preflop: pre, decisions: pre.decision ? [pre.decision] : [], streets: [], warnings: [], result: pre.result || null };
  const shown = hand.shown || {};
  if (pre.done) { out.pot = pre.committed ? preflopPot(table, pre.committed) : null; return finish(out); }

  let pot = preflopPot(table, pre.committed);
  const stacks = {};
  for (const p of Object.keys(pre.committed)) stacks[p] = Math.max(0, stack - pre.committed[p]);
  let ranges = Object.fromEntries(pre.villains.map((v) => [v.pos, weightsFromSet(v.range, hero)]));
  const inHand = new Set([heroPos, ...pre.villains.map((v) => v.pos)]);
  out.villains = pre.villains.map((v) => ({ pos: v.pos, label: v.label }));
  let board = [];
  let seedN = 11;
  const knownEq = () => {
    const opp = [...inHand].filter((p) => p !== heroPos && shown[p]?.length === 2);
    if (!opp.length || opp.length !== inHand.size - 1) return null;
    const r = equityVsHands([hero, ...opp.map((p) => shown[p])], board, { iterations: 20000, rng: seededRng(seedN++) });
    return r.equities[0];
  };
  const rangeEq = () => equityVsWeighted(hero, board, [...inHand].filter((p) => p !== heroPos).map((p) => ranges[p]), iterations, seedN++).equity;

  out.startPot = pot;
  if (pre.allin) {
    // All-in preflop: deal the board, report equity.
    const allBoard = (hand.streets || []).flatMap((s) => s.board || []);
    out.streets.push({ name: 'Preflop all-in', board: [], pot, equity: rangeEq(), actual: knownEq() });
    board = allBoard;
    if (board.length) out.streets.push({ name: board.length >= 5 ? 'Runout' : 'Board', board: [...board], pot, equity: board.length < 5 ? rangeEq() : null, actual: knownEq(), hand: board.length >= 3 ? madeLabel(hero, board) : null });
    out.pot = pot;
    return finish(out, board, inHand);
  }

  const streets = hand.streets || [];
  for (let si = 0; si < streets.length && si < 3; si++) {
    const st = streets[si];
    if (!st.board?.length) break;
    board = board.concat(st.board);
    const bets = {};
    let current = 0;
    const startPot = pot;
    const info = {
      name: STREET_NAMES[si], board: [...board], potStart: pot, hand: madeLabel(hero, board),
      draws: drawsOf(hero, board).label, texture: si === 0 ? boardTexture(board).label : null,
      equity: rangeEq(), actual: knownEq(), spr: Math.min(...[...inHand].map((p) => stacks[p] ?? stack)) / pot,
    };
    out.streets.push(info);
    for (const [ai, a] of (st.actions || []).entries()) {
      const p = a.who;
      if (!inHand.has(p)) continue;
      const already = bets[p] || 0;
      if (p === heroPos) {
        const toCall = Math.max(0, current - already);
        const d = judgePostflop({ first: ai === 0, si, act: a.act, to: a.to, toCall, pot, current, already, board, hero, ranges, inHand, heroPos, stacks, stack, iterations, seed: seedN++ });
        out.decisions.push(d);
      }
      // Apply the action.
      if (a.act === 'fold') { inHand.delete(p); if (p !== heroPos) delete ranges[p]; }
      else if (a.act === 'call') { const add = Math.min(current - already, stacks[p] ?? stack); bets[p] = already + add; pot += add; stacks[p] = (stacks[p] ?? stack) - add; }
      else if (a.act === 'bet' || a.act === 'raise' || a.act === 'allin') {
        const to = a.act === 'allin' ? already + (stacks[p] ?? stack) : a.to;
        const add = Math.max(0, to - already);
        bets[p] = to; pot += add; stacks[p] = (stacks[p] ?? stack) - add; current = Math.max(current, to);
      }
      if (p !== heroPos && ranges[p]) {
        const kind = a.act === 'allin' ? 'raise' : a.act;
        const P = PROFILES[hand.opponent] || PROFILES.balanced;
        const w = kind === 'bet' ? P.bet : kind === 'call' ? P.call : kind === 'raise' && P.bet ? Object.fromEntries(Object.entries(P.bet).map(([k, v]) => [k, v * (k === 'strong' ? 1 : 0.6)])) : null;
        ranges[p] = narrow(ranges[p], board, kind, hero, w);
      }
      if (inHand.size <= 1) break;
    }
    info.potEnd = pot;
    if (inHand.size <= 1) break;
  }
  out.pot = pot;
  return finish(out, board, inHand);

  function finish(o, b = [], players = null) {
    o.heroInHand = players ? players.has(heroPos) : !pre.done || pre.decision?.played !== 'fold';
    if (players && !players.has(heroPos)) o.result = o.result || 'You folded.';
    else if (players && players.size === 1) o.result = o.result || 'Everyone else folded. You won the pot.';
    else if (players && b.length === 5) {
      const opp = [...players].filter((p) => p !== heroPos);
      if (opp.every((p) => shown[p]?.length === 2)) {
        const hv = evaluate([...hero, ...b]);
        const best = Math.max(...opp.map((p) => evaluate([...shown[p], ...b])));
        o.result = hv > best ? `You won at showdown with ${describeHand(hv).toLowerCase()}.` : hv === best ? 'Split pot.' : `You lost at showdown. ${describeHand(best)} beat your ${describeHand(hv).toLowerCase()}.`;
      } else o.result = o.result || 'Showdown. Add the opponent’s cards to see who won.';
    }
    const counts = { good: 0, ok: 0, mistake: 0 };
    for (const d of o.decisions) if (counts[d.verdict] != null) counts[d.verdict]++;
    o.summary = counts;
    return o;
  }
}

function judgePostflop({ first, si, act, to, toCall, pot, current, already, board, hero, ranges, inHand, heroPos, stacks, stack, iterations, seed }) {
  const street = STREET_NAMES[si];
  const river = si === 2;
  const opp = [...inHand].filter((p) => p !== heroPos);
  const eq = equityVsWeighted(hero, board, opp.map((p) => ranges[p]), iterations, seed).equity;
  const dr = drawsOf(hero, board);
  const made = madeLabel(hero, board);
  const fair = 1 / (opp.length + 1);
  const strongEq = opp.length > 1 ? 0.5 : 0.65;
  const valueEq = opp.length > 1 ? 0.4 : 0.55;
  const heroStack = stacks[heroPos] ?? stack;
  let verdict, why, need = null;
  const sizeOf = (amount) => amount / Math.max(pot, 0.01);
  const base = { street, equity: eq, hand: made, draws: dr.label };

  if (toCall > 0) {
    const call = Math.min(toCall, heroStack);
    need = call / (pot + call);
    const potOdds = `You had to call ${bb(call)} into a pot of ${bb(pot)}, so you needed ${pct(need)} equity to break even.`;
    const eqTxt = `Against the estimated range you had about ${pct(eq)}.`;
    if (act === 'call' || (act === 'allin' && to <= current)) {
      if (eq >= need) { verdict = 'good'; why = `${potOdds} ${eqTxt} The call makes money.`; }
      else if (!river && dr.outs >= 8 && eq >= need - 0.08) { verdict = 'ok'; why = `${potOdds} ${eqTxt} That's a little short, but with ${an(dr.label)} you can win extra chips when you hit (implied odds).`; }
      else if (eq >= need - 0.04) { verdict = 'ok'; why = `${potOdds} ${eqTxt} That's close to break-even.`; }
      else { verdict = 'mistake'; why = `${potOdds} ${eqTxt} Calling loses chips over time unless this player bluffs much more often than usual.`; }
    } else if (act === 'fold') {
      if (eq >= need + 0.08) { verdict = 'mistake'; why = `${potOdds} ${eqTxt} You had the price to call, so folding gave up a profitable spot.`; }
      else if (eq >= need) { verdict = 'ok'; why = `${potOdds} ${eqTxt} Calling was slightly profitable, but folding is close.`; }
      else { verdict = 'good'; why = `${potOdds} ${eqTxt} Folding was right.`; }
    } else {
      // raise
      const raiseTo = act === 'allin' ? already + heroStack : to;
      if (eq >= strongEq) { verdict = 'good'; why = `${eqTxt} You're well ahead of the hands that bet, so raising for value is right.`; }
      else if (!river && dr.outs >= 8) { verdict = 'ok'; why = `${eqTxt} Raising with ${an(dr.label)} is a semi-bluff: they may fold, and you can still hit. Calling is also fine.`; }
      else if (eq >= need) { verdict = 'ok'; why = `${eqTxt} Your hand is good enough to call. Raising mostly makes better hands stay in and worse hands fold.`; }
      else { verdict = 'mistake'; why = `${eqTxt} Raising to ${bb(raiseTo)} is a bluff here. It only works if they fold a lot, and ranges that bet${river ? ' the river' : ''} rarely fold to a raise.`; }
    }
    return { ...base, verdict, verdictWord: VERDICT_WORD[verdict], played: act, need, why, spot: `${street}: facing a bet of ${bb(current)}` };
  }

  // No bet to face.
  if (act === 'check') {
    if (eq >= strongEq + 0.1) { verdict = 'ok'; why = `You had about ${pct(eq)} equity with ${made.toLowerCase()}. That's strong, so betting usually earns more. Checking to trap can work against players who bet a lot.`; }
    else if (!river && dr.outs >= 8) { verdict = 'good'; why = `You had ${an(dr.label)} (${pct(eq)} equity). Checking is fine, and betting or check-raising as a semi-bluff also works: you can win now or hit later.`; }
    else { verdict = 'good'; why = `You had about ${pct(eq)} equity with ${made.toLowerCase()}. ${eq >= valueEq ? 'Checking keeps the pot controlled with a medium hand.' : 'Not strong enough to bet for value, so checking is fine.'}`; }
    return { ...base, verdict, verdictWord: VERDICT_WORD[verdict], played: 'check', why, spot: first ? `${street}: you act first` : `${street}: checked to you` };
  }
  // bet / allin
  const amount = act === 'allin' ? heroStack : to;
  const sz = sizeOf(amount);
  const foldNeed = amount / (pot + amount);
  const sizeTxt = `You bet ${bb(amount)}, ${Math.round(sz * 100)}% of the pot.`;
  if (eq >= valueEq) {
    verdict = 'good';
    why = `${sizeTxt} You had about ${pct(eq)} equity with ${made.toLowerCase()}, so this is a value bet.`;
    if (river && eq >= strongEq + 0.1 && sz < 0.5) { verdict = 'ok'; why += ' With a hand this strong on the river, a bigger bet usually earns more.'; }
  } else if (!river && dr.outs >= 8) {
    verdict = 'good'; why = `${sizeTxt} You had ${an(dr.label)} (${pct(eq)} equity), so this is a semi-bluff. You win when they fold and can still hit when called.`;
  } else if (eq >= fair * 0.9 && !river) {
    verdict = 'ok'; why = `${sizeTxt} With ${made.toLowerCase()} and ${pct(eq)} equity, betting protects your hand but gets called mostly by better hands. Checking is also fine.`;
  } else {
    verdict = 'ok';
    why = `${sizeTxt} With ${pct(eq)} equity this works as a bluff. To break even it needs them to fold ${pct(foldNeed)} of the time.`;
    if (river && eq >= 0.3 && eq < valueEq) { verdict = 'mistake'; why = `${sizeTxt} On the river, a medium hand (${made.toLowerCase()}, ${pct(eq)} equity) gets called by better hands and folds out worse ones. Checking is usually better.`; }
  }
  return { ...base, verdict, verdictWord: VERDICT_WORD[verdict], played: act, why, spot: `${street}: you bet` };
}

// ---------- entry flow (no equity) ----------
// Who acts next on a street, given the players in postflop order and the actions so far.
export function streetStatus(players, actions, stacks = {}) {
  const active = [...players];
  const bets = {}, allin = new Set();
  let current = 0, acted = new Set(), last = null;
  for (const a of actions) {
    const p = a.who;
    last = p;
    const already = bets[p] || 0;
    const left = stacks[p] ?? Infinity;
    if (a.act === 'fold') { active.splice(active.indexOf(p), 1); continue; }
    if (a.act === 'call') { bets[p] = Math.min(current, already + left); if (bets[p] - already >= left) allin.add(p); }
    if (a.act === 'bet' || a.act === 'raise') { bets[p] = a.to; if (a.to > current) { current = a.to; acted = new Set(); } if (a.to - already >= left) allin.add(p); }
    if (a.act === 'allin') { bets[p] = already + left; allin.add(p); if (bets[p] > current) { current = bets[p]; acted = new Set(); } }
    acted.add(p);
  }
  const live = active.filter((p) => !allin.has(p));
  const settled = (p) => acted.has(p) && (bets[p] || 0) >= current;
  let closed = active.length <= 1 || live.every(settled) || (live.length === 1 && (bets[live[0]] || 0) >= current && live.length < active.length);
  if (!closed && live.length === 0) closed = true;
  let next = null;
  if (!closed) {
    const start = last == null ? 0 : (players.indexOf(last) + 1);
    for (let k = 0; k < players.length; k++) {
      const p = players[(start + k) % players.length];
      if (live.includes(p) && !settled(p)) { next = p; break; }
    }
    if (!next) closed = true;
  }
  return { next, toCall: next ? Math.max(0, current - (bets[next] || 0)) : 0, current, bets, closed, active, allin: [...allin], betBy: next ? bets[next] || 0 : 0 };
}

// Walk an entered hand without equity: preflop outcome, then each street's state.
export function handFlow(hand) {
  const pre = analyzePreflop(hand, { light: true });
  const flow = { pre, streets: [], finished: pre.done, runout: pre.allin, pot: null };
  if (pre.done) return flow;
  let pot = preflopPot(hand.table, pre.committed);
  const stacks = {};
  for (const p of Object.keys(pre.committed)) stacks[p] = Math.max(0, hand.stack - pre.committed[p]);
  let players = postflopOrder(hand.table, [hand.heroPos, ...pre.villains.map((v) => v.pos)]);
  if (pre.allin) { flow.players = players; flow.pot = pot; return flow; }
  const streets = hand.streets || [];
  for (let si = 0; si < 3; si++) {
    const st = streets[si] || { board: [], actions: [] };
    const need = si === 0 ? 3 : 1;
    const startStacks = { ...stacks };
    const status = streetStatus(players, st.board?.length === need ? st.actions || [] : [], startStacks);
    flow.streets.push({ si, players: [...players], potStart: pot, stacks: startStacks, status, boardReady: st.board?.length === need });
    if (st.board?.length !== need) break;
    for (const p of Object.keys(status.bets)) { pot += status.bets[p]; stacks[p] = (stacks[p] ?? hand.stack) - status.bets[p]; }
    if (!status.closed) break;
    players = players.filter((p) => status.active.includes(p));
    if (players.length <= 1 || !players.includes(hand.heroPos)) { flow.finished = true; break; }
    if (status.allin.length && players.filter((p) => !status.allin.includes(p) && stacks[p] > 0).length <= 1) { flow.runout = true; flow.runoutFrom = si + 1; break; }
    if (si === 2) flow.finished = true;
  }
  flow.players = players;
  flow.pot = pot;
  return flow;
}
