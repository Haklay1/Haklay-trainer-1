// Drill generators. Each returns a question:
// { scene, prompt, options:[{id,label}], grade(id) -> { correct, correctIds, headline, explain[], grid? }, tags[] }
import { HAND_CLASSES, combosOf, classAt, rangePercent } from '../engine/hands.js';
import { fullDeck, shuffle } from '../engine/cards.js';
import { equityVsHands, requiredEquity, countOuts } from '../engine/equity.js';
import { nutsOn, boardTexture, describeHand } from '../engine/describe.js';
import { evaluate } from '../engine/evaluator.js';
import { rangeVsRange, rangeBreakdown } from '../engine/ranges-postflop.js';
import { TABLE_POSITIONS, openStrategy, defenseStrategy, pushFold, callShove, squeezeSpots, squeezeStrategy } from './strategy.js';
import { preflopTable, postflopTable } from '../ui/table.js';
import { liveCombos } from '../engine/ranges-postflop.js';
import { builderSpot, scoreBuild } from './builder.js';
import { cbetDrill, cbetSizeDrill, facingCbetDrill, turnBarrelDrill, riverDrill } from './postflop.js';

const pick = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length)];
const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`;

// Hands whose action differs from a grid neighbour are the ones worth drilling.
function borderline(actionOf) {
  const out = [];
  for (let r = 0; r < 13; r++) for (let c = 0; c < 13; c++) {
    const n = classAt(r, c), a = actionOf(n);
    const nb = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].filter(([x, y]) => x >= 0 && y >= 0 && x < 13 && y < 13);
    if (nb.some(([x, y]) => actionOf(classAt(x, y)) !== a)) out.push(n);
  }
  return out;
}
// Weighted by combos for the random half so frequencies feel like real dealing.
function randomClass() {
  const deck = shuffle(fullDeck());
  const [a, b] = deck;
  return classFromCards(a, b);
}
function classFromCards(a, b) {
  const RANKS = '23456789TJQKA';
  let r1 = a >> 2, r2 = b >> 2;
  if (r1 < r2) [r1, r2] = [r2, r1];
  if (r1 === r2) return RANKS[r1] + RANKS[r1];
  return RANKS[r1] + RANKS[r2] + ((a & 3) === (b & 3) ? 's' : 'o');
}
function dealClass(actionOf) {
  const edge = borderline(actionOf);
  const cls = edge.length && Math.random() < 0.55 ? pick(edge) : randomClass();
  return { cls, cards: pick(combosOf(cls)) };
}
const ACTION_LABEL = { raise: 'Raise', jam: 'All-in', fold: 'Fold', call: 'Call', '3bet': '3-bet' };

// ---------------- Preflop: open or fold ----------------
export function openDrill(settings) {
  const table = settings.table;
  const depth = pick(settings.stacks);
  const seats = TABLE_POSITIONS[table].slice(0, -1); // BB can't open
  const position = pick(seats);
  const strat = openStrategy({ table, depth, position });
  const { cls, cards } = dealClass((n) => strat.action[n]);
  const correct = strat.action[cls];
  const options = depth <= 20 ? ['fold', 'jam'] : depth <= 30 ? ['fold', 'raise', 'jam'] : ['fold', 'raise'];
  return {
    drill: 'open', tags: [`${depth}bb ${position}`],
    scene: { position, stack: depth, table, hero: cards, line: 'Folded to you', table2: preflopTable({ size: table, heroPos: position, stack: depth, heroCards: cards }) },
    prompt: `Folded to you in the ${position}. ${depth}bb deep. What do you do?`,
    options: options.map((id) => ({ id, label: ACTION_LABEL[id] })),
    grade(id) {
      const ok = id === correct;
      const pctOpen = rangePercent(Object.fromEntries(HAND_CLASSES.map((n) => [n, strat.action[n] !== 'fold' ? 1 : 0])));
      const explain = [`${cls} is a ${ACTION_LABEL[correct].toLowerCase()} from the ${position} at ${depth}bb.`,
        `This seat plays ${pctOpen.toFixed(1)}% of hands${depth > 20 ? `, opening to ${strat.openSize}` : ' as all-in or fold'}.`];
      if (depth <= 20) {
        const f = strat.freq[cls];
        if (f > 0.1 && f < 0.9) explain.push(`The equilibrium mixes here (shove ${Math.round(f * 100)}%), so either answer is close.`);
      } else if (strat.range.note) explain.push(strat.range.note);
      if (strat.seat && strat.seat !== position) explain.push(`Same strategy as the 9-handed ${strat.seat}: with a BB ante the same number of players are left behind.`);
      const mixed = depth <= 20 && strat.freq[cls] > 0.1 && strat.freq[cls] < 0.9;
      return { correct: ok || mixed, correctIds: [correct], headline: `${ACTION_LABEL[correct]}`, explain, grid: { actions: strat.action, highlight: cls, title: `${position} · ${depth}bb` } };
    },
  };
}

// ---------------- Preflop: big blind defense ----------------
export function defendDrill(settings) {
  const table = settings.table;
  const depths = settings.stacks.filter((d) => d >= 25);
  const depth = pick(depths.length ? depths : [40]);
  const opener = pick(TABLE_POSITIONS[table].slice(0, -1));
  const strat = defenseStrategy({ table, depth, opener });
  const { cls, cards } = dealClass((n) => strat.action[n]);
  const correct = strat.action[cls];
  const openTo = depth <= 30 ? '2bb' : depth <= 45 ? '2.3bb' : '2.2bb';
  const threeLabel = depth <= 30 ? 'All-in' : '3-bet';
  return {
    drill: 'defend', tags: [`${depth}bb vs ${opener}`],
    scene: { position: 'BB', stack: depth, table, hero: cards, line: `${opener} opens to ${openTo}`, table2: preflopTable({ size: table, heroPos: 'BB', stack: depth, heroCards: cards, acts: [{ pos: opener, kind: 'raise', amount: parseFloat(openTo) }] }) },
    prompt: `${opener} opens to ${openTo}. You're in the big blind with ${depth}bb. What do you do?`,
    options: [{ id: 'fold', label: 'Fold' }, { id: 'call', label: 'Call' }, { id: '3bet', label: threeLabel }],
    grade(id) {
      const s = strat.stats;
      const ok = id === correct;
      const explain = [
        `${cls} is a ${correct === '3bet' ? threeLabel.toLowerCase() : correct} here.`,
        `Against a ${opener} open at ${depth}bb the big blind defends about ${(100 - s.foldPct).toFixed(0)}% of hands (call ${s.callPct}%, ${threeLabel.toLowerCase()} ${s.threebetPct}%).`,
        'You already have 1bb in plus the ante in the pot, so you get a big discount to call.',
      ];
      return { correct: ok, correctIds: [correct], headline: correct === '3bet' ? threeLabel : ACTION_LABEL[correct], explain, grid: { actions: strat.action, highlight: cls, title: `BB vs ${opener} · ${depth}bb` } };
    },
  };
}

// ---------------- Short stack: push/fold (shove or call a shove) ----------------
export function pushFoldDrill(settings) {
  const table = settings.table;
  const depth = pick([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  const seats = TABLE_POSITIONS[table];
  const mode = Math.random() < 0.65 ? 'shove' : 'call';
  if (mode === 'shove') {
    const position = pick(seats.slice(0, -1));
    const freq = pushFold({ table, depth, position });
    const act = (n) => (freq[n] >= 0.5 ? 'jam' : 'fold');
    const { cls, cards } = dealClass(act);
    return {
      drill: 'pushfold', tags: [`shove ${position}`],
      scene: { position, stack: depth, table, hero: cards, line: 'Folded to you', table2: preflopTable({ size: table, heroPos: position, stack: depth, heroCards: cards }) },
      prompt: `Folded to you in the ${position} with ${depth}bb. Shove or fold?`,
      options: [{ id: 'fold', label: 'Fold' }, { id: 'jam', label: 'All-in' }],
      grade(id) {
        const f = freq[cls];
        const mixed = f > 0.1 && f < 0.9;
        const correct = act(cls);
        const range = rangePercent(freq);
        return {
          correct: id === correct || mixed, correctIds: [correct], headline: correct === 'jam' ? 'All-in' : 'Fold',
          explain: [`At equilibrium ${cls} shoves ${Math.round(f * 100)}% of the time from the ${position} at ${depth}bb.`, `Total shoving range: ${range.toFixed(1)}% of hands.`, mixed ? 'This hand is mixed, so either answer counts.' : ''],
          grid: { actions: Object.fromEntries(HAND_CLASSES.map((n) => [n, act(n)])), freq, highlight: cls, title: `${position} shove · ${depth}bb` },
        };
      },
    };
  }
  // Call a shove
  const sIdx = Math.floor(Math.random() * (seats.length - 1));
  const shover = seats[sIdx];
  const caller = pick(seats.slice(sIdx + 1));
  const freq = callShove({ table, depth, shover, caller });
  const act = (n) => (freq[n] >= 0.5 ? 'call' : 'fold');
  const { cls, cards } = dealClass(act);
  const between = seats.slice(sIdx + 1, seats.indexOf(caller));
  return {
    drill: 'pushfold', tags: [`call ${caller} vs ${shover}`],
    scene: { position: caller, stack: depth, table, hero: cards, line: `${shover} shoves ${depth}bb`, table2: preflopTable({ size: table, heroPos: caller, stack: depth, heroCards: cards, acts: [{ pos: shover, kind: 'allin' }] }) },
    prompt: `${shover} shoves ${depth}bb${between.length ? ', everyone else folds' : ''}. You're in the ${caller}, also ${depth}bb. Call or fold?`,
    options: [{ id: 'fold', label: 'Fold' }, { id: 'call', label: 'Call' }],
    grade(id) {
      const f = freq[cls];
      const mixed = f > 0.1 && f < 0.9;
      const correct = act(cls);
      return {
        correct: id === correct || mixed, correctIds: [correct], headline: correct === 'call' ? 'Call' : 'Fold',
        explain: [`At equilibrium ${cls} calls ${Math.round(f * 100)}% of the time here.`, `Calling range: ${rangePercent(freq).toFixed(1)}% of hands.`, mixed ? 'This hand is mixed, so either answer counts.' : ''],
        grid: { actions: Object.fromEntries(HAND_CLASSES.map((n) => [n, act(n)])), freq, highlight: cls, title: `${caller} calls ${shover} · ${depth}bb` },
      };
    },
  };
}

// ---------------- Math: pot odds ----------------
const BET_SIZES = [0.25, 0.33, 0.5, 0.66, 0.75, 1, 1.25, 1.5, 2];
export function potOddsDrill() {
  const pot = pick([4.5, 6, 8, 10.5, 12, 15, 18, 22, 27, 34]);
  const frac = pick(BET_SIZES);
  const bet = Math.round(pot * frac * 2) / 2;
  const need = requiredEquity(bet, pot + bet);
  const correctPct = Math.round(need * 100);
  const opts = new Set([correctPct]);
  const deltas = [-12, -8, -5, 5, 8, 12, 15];
  while (opts.size < 4) { const v = correctPct + pick(deltas); if (v > 3 && v < 60) opts.add(v); }
  const sorted = [...opts].sort((a, b) => a - b);
  return {
    drill: 'potodds', tags: [`${Math.round(frac * 100)}% pot bet`],
    scene: { line: `Villain bets ${bet}bb into ${pot}bb`, table2: postflopTable({ heroPos: 'BB', players: { BTN: { bet, tag: `Bet ${bet}`, tagKind: 'raise' } }, board: dealBoard(pick([3, 4])), pot }) },
    prompt: `The pot is ${pot}bb. Villain bets ${bet}bb. What equity do you need to call?`,
    options: sorted.map((v) => ({ id: String(v), label: `${v}%` })),
    grade(id) {
      return {
        correct: +id === correctPct, correctIds: [String(correctPct)], headline: `${correctPct}%`,
        explain: [`You call ${bet}bb to win a pot of ${pot + bet + bet}bb (${pot} + ${bet} + your ${bet}).`, `${bet} ÷ ${pot + 2 * bet} = ${pct(need, 1)}.`, `Shortcut: a ${Math.round(frac * 100)}% pot bet needs ${pct(frac / (1 + 2 * frac), 0)} equity.`],
      };
    },
  };
}

// ---------------- Math: outs and call/fold with a draw ----------------
function drawSpot() {
  for (let tries = 0; tries < 400; tries++) {
    const d = shuffle(fullDeck());
    const hero = d.slice(0, 2), vill = d.slice(2, 4), board = d.slice(4, 8); // turn: one card to come
    const hv = evaluate([...hero, ...board]), vv = evaluate([...vill, ...board]);
    if (hv >= vv) continue;
    const outs = countOuts(hero, vill, board);
    if (outs.length >= 4 && outs.length <= 15) return { hero, vill, board, outs };
  }
  return null;
}
export function outsDrill() {
  const s = drawSpot();
  const n = s.outs.length;
  const opts = new Set([n]);
  while (opts.size < 4) { const v = n + pick([-4, -3, -2, -1, 1, 2, 3, 4]); if (v > 0) opts.add(v); }
  const hv = evaluate([...s.hero, ...s.board]), vv = evaluate([...s.vill, ...s.board]);
  return {
    drill: 'outs', tags: [n >= 8 ? 'big draws' : 'small draws'],
    scene: { hero: s.hero, villain: s.vill, line: 'Turn · cards face up', table2: postflopTable({ heroPos: 'BB', heroCards: s.hero, players: { BTN: { cards: s.vill } }, board: s.board, pot: 12 }) },
    prompt: 'You\'re behind on the turn. How many river cards win for you?',
    options: [...opts].sort((a, b) => a - b).map((v) => ({ id: String(v), label: String(v) })),
    grade(id) {
      return {
        correct: +id === n, correctIds: [String(n)], headline: `${n} outs`,
        explain: [`You have ${describeHand(hv).toLowerCase()}; villain has ${describeHand(vv).toLowerCase()}.`, `${n} of the 44 unseen cards win: that's ${pct(n / 44, 1)} (rule of 2: about ${n * 2}%).`],
        outs: s.outs,
      };
    },
  };
}
export function callDrawDrill() {
  const s = drawSpot();
  const pot = pick([10, 14, 20, 26, 32]);
  const bet = Math.round(pot * pick([0.33, 0.5, 0.75, 1]) * 2) / 2;
  const eq = s.outs.length / 44;
  const need = requiredEquity(bet, pot + bet);
  const correct = eq >= need ? 'call' : 'fold';
  return {
    drill: 'calldraw', tags: [correct],
    scene: { hero: s.hero, villain: s.vill, line: `Villain bets ${bet}bb into ${pot}bb · last bet`, table2: postflopTable({ heroPos: 'BB', heroCards: s.hero, players: { BTN: { cards: s.vill, bet, tag: `Bet ${bet}`, tagKind: 'raise' } }, board: s.board, pot }) },
    prompt: `Villain bets ${bet}bb into ${pot}bb and will bet nothing on the river. Call or fold?`,
    options: [{ id: 'fold', label: 'Fold' }, { id: 'call', label: 'Call' }],
    grade(id) {
      const close = Math.abs(eq - need) < 0.015;
      return {
        correct: id === correct || close, correctIds: [correct], headline: correct === 'call' ? 'Call' : 'Fold',
        explain: [`You have ${s.outs.length} outs: ${pct(eq, 1)} to win.`, `You need ${pct(need, 1)} (${bet} ÷ ${pot + 2 * bet}).`, close ? 'It\'s within 1.5%, so either answer counts.' : `${eq >= need ? 'Enough' : 'Not enough'} equity, so ${correct}.`],
        outs: s.outs,
      };
    },
  };
}

// ---------------- Math: preflop matchups ----------------
export function preflopEqDrill() {
  const d = shuffle(fullDeck());
  const hero = d.slice(0, 2), vill = d.slice(2, 4);
  const r = equityVsHands([hero, vill], [], { iterations: 12000 });
  const e = Math.round(r.equities[0] * 100);
  const opts = new Set([e]);
  const deltas = [-24, -16, -10, 10, 16, 24];
  while (opts.size < 4) { const v = e + pick(deltas); if (v >= 5 && v <= 95) opts.add(v); }
  return {
    drill: 'preflopeq', tags: ['matchups'],
    scene: { hero, villain: vill, line: 'All-in preflop', table2: postflopTable({ heroPos: 'BB', heroCards: hero, players: { BTN: { cards: vill, allin: true, tag: 'All-in', tagKind: 'raise', stack: 0 } }, board: [], pot: 41.5 }) },
    prompt: 'All-in preflop. Roughly how often does your hand win (ties count half)?',
    options: [...opts].sort((a, b) => a - b).map((v) => ({ id: String(v), label: `${v}%` })),
    grade(id) {
      const hc = classFromCards(...hero), vc = classFromCards(...vill);
      return {
        correct: +id === e, correctIds: [String(e)], headline: `${e}%`,
        explain: [`${hc} vs ${vc}: ${pct(r.equities[0], 1)} for you.`, 'Benchmarks: pair vs two overcards ≈ 55%, overpair vs underpair ≈ 80%, two overcards vs two undercards ≈ 63%, dominated hand ≈ 25-30%.'],
      };
    },
  };
}

// ---------------- Board reading ----------------
function dealBoard(n, { unpaired = false } = {}) {
  for (;;) {
    const d = shuffle(fullDeck());
    const b = d.slice(0, n);
    if (unpaired && new Set(b.map((c) => c >> 2)).size < n) continue;
    return b;
  }
}
export function nutsDrill() {
  const board = dealBoard(Math.random() < 0.5 ? 3 : 4);
  const ladder = nutsOn(board);
  const correct = ladder[0];
  const options = [correct, ...ladder.slice(1, 4)];
  shuffle(options);
  return {
    drill: 'nuts', tags: [board.length === 3 ? 'flop' : 'turn'],
    scene: { line: board.length === 3 ? 'Flop' : 'Turn', table2: postflopTable({ heroPos: 'BB', players: { BTN: {} }, board, pot: 5.6 }) },
    prompt: 'What is the best possible hand (the nuts) on this board?',
    options: options.map((o) => ({ id: o.description, label: o.description })),
    grade(id) {
      const ex = correct.example;
      return { correct: id === correct.description, correctIds: [correct.description], headline: correct.description, explain: ['Made with hole cards like the ones below.', `Next best: ${ladder[1].description}.`], exampleHole: ex };
    },
  };
}
export function textureDrill() {
  const board = dealBoard(3);
  const t = boardTexture(board);
  const all = [];
  for (const s of ['Rainbow', 'Two-tone', 'Monotone']) for (const c of ['disconnected', 'connected', 'paired']) all.push(`${s}, ${c}`);
  const correct = t.label;
  const opts = new Set([correct]);
  // Prefer near-miss distractors: same suit texture or same connectivity.
  const near = shuffle(all.filter((o) => o !== correct && (o.startsWith(t.suitTexture) || o.endsWith(t.connectivity.toLowerCase()))));
  for (const o of near) { if (opts.size >= 4) break; opts.add(o); }
  return {
    drill: 'texture', tags: [t.suitTexture],
    scene: { line: 'Flop', table2: postflopTable({ heroPos: 'BB', players: { BTN: {} }, board, pot: 5.6 }) },
    prompt: 'How would you describe this flop?',
    options: shuffle([...opts]).map((o) => ({ id: o, label: o })),
    grade(id) {
      return {
        correct: id === correct, correctIds: [correct], headline: correct,
        explain: [
          `${t.suitTexture}: ${t.suitTexture === 'Rainbow' ? 'three suits, no flush draw yet' : t.suitTexture === 'Two-tone' ? 'two of one suit, so flush draws exist' : 'one suit, so flushes are already possible'}.`,
          t.paired ? 'Paired: trips and full houses are possible, and fewer strong hands overall.' : t.straightPossible ? 'Connected: three ranks fit in one five-card window, so a straight is already possible with two hole cards.' : 'Disconnected: no straight is possible yet with two hole cards.',
        ],
      };
    },
  };
}
const OPENERS_FOR_POSTFLOP = ['UTG', 'LJ', 'HJ', 'CO', 'BTN'];
function openerAndCaller(settings, depth = 40) {
  const opener = pick(OPENERS_FOR_POSTFLOP);
  const open = openStrategy({ table: 9, depth, position: opener });
  const def = defenseStrategy({ table: 9, depth, opener });
  const openRange = HAND_CLASSES.filter((n) => open.action[n] === 'raise');
  const callRange = HAND_CLASSES.filter((n) => def.action[n] === 'call');
  return { opener, openRange, callRange, depth };
}
export function rangeAdvDrill(settings) {
  const { opener, openRange, callRange, depth } = openerAndCaller(settings);
  const board = dealBoard(3);
  const eq = rangeVsRange(openRange, callRange, board, { iterations: 2500 });
  const bOpen = rangeBreakdown(openRange, board), bCall = rangeBreakdown(callRange, board);
  const buckets = [
    { id: 'opener-big', label: `${opener} by a lot (57%+)`, test: (e) => e >= 0.57 },
    { id: 'opener', label: `${opener} slightly (50-57%)`, test: (e) => e >= 0.5 && e < 0.57 },
    { id: 'bb', label: 'Big blind slightly (43-50%)', test: (e) => e >= 0.43 && e < 0.5 },
    { id: 'bb-big', label: 'Big blind by a lot (under 43% for opener)', test: (e) => e < 0.43 },
  ];
  const correct = buckets.find((b) => b.test(eq)).id;
  return {
    drill: 'rangeadv', tags: [opener],
    scene: { line: `${opener} opened, BB called · ${depth}bb`, table2: postflopTable({ size: 9, heroPos: 'BB', players: { [opener]: { tag: 'Opened', tagKind: 'raise' } }, board, pot: 5.6 }) },
    prompt: `${opener} opened and the big blind called. Whose range has more equity on this flop?`,
    options: buckets.map(({ id, label }) => ({ id, label })),
    grade(id) {
      const close = Math.abs(eq - 0.5) < 0.012 || [0.43, 0.57].some((x) => Math.abs(eq - x) < 0.012);
      return {
        correct: id === correct || (close && Math.abs(buckets.findIndex((b) => b.id === id) - buckets.findIndex((b) => b.id === correct)) === 1),
        correctIds: [correct], headline: `${opener} has ${pct(eq, 1)} equity`,
        explain: [`Two pair or better: ${opener} ${pct(bOpen.share.strong, 1)} of range, BB ${pct(bCall.share.strong, 1)}.`, `Overpair or top pair: ${opener} ${pct(bOpen.share.overpair + bOpen.share.toppair, 1)}, BB ${pct(bCall.share.overpair + bCall.share.toppair, 1)}.`, 'High cards and big pairs favor the opener. Low, connected boards favor the big blind\'s wider, suited range.'],
      };
    },
  };
}
export function handReadDrill(settings) {
  const { opener, openRange } = openerAndCaller(settings);
  const board = dealBoard(3, { unpaired: true });
  const b = rangeBreakdown(openRange, board);
  const v = b.topPairPlus;
  const buckets = [[0, 0.15], [0.15, 0.3], [0.3, 0.45], [0.45, 1.01]];
  const label = ([lo, hi]) => (hi > 1 ? `${Math.round(lo * 100)}% or more` : `${Math.round(lo * 100)}-${Math.round(hi * 100)}%`);
  const ci = buckets.findIndex(([lo, hi]) => v >= lo && v < hi);
  return {
    drill: 'handread', tags: [opener],
    scene: { line: `${opener} opened, you called in the BB · flop`, table2: postflopTable({ size: 9, heroPos: 'BB', players: { [opener]: { tag: 'Opened', tagKind: 'raise' } }, board, pot: 5.6 }) },
    prompt: `${opener} opened (40bb). On this flop, how much of their range has top pair or better?`,
    options: buckets.map((bk, i) => ({ id: String(i), label: label(bk) })),
    grade(id) {
      const close = buckets.some(([lo]) => lo > 0 && Math.abs(v - lo) < 0.015) && Math.abs(+id - ci) === 1;
      return {
        correct: +id === ci || close, correctIds: [String(ci)], headline: pct(v, 1),
        explain: [`${b.total} live combos in the ${opener} range. Two pair or better ${pct(b.share.strong, 1)}, overpair ${pct(b.share.overpair, 1)}, top pair ${pct(b.share.toppair, 1)}, weaker pair ${pct(b.share.weakpair, 1)}, nothing ${pct(b.share.nothing, 1)}.`, 'Most of any range misses most flops: about two thirds of the time you hold no pair.'],
      };
    },
  };
}


// ---------------- Multiway ----------------
// Seat on a smaller table with the same number of players behind as a 9-handed seat.
function seatOnTable(seat9, table) {
  const nine = TABLE_POSITIONS[9], seats = TABLE_POSITIONS[table];
  const behind = nine.length - 1 - nine.indexOf(seat9);
  const idx = seats.length - 1 - behind;
  return idx >= 0 ? seats[idx] : null;
}
function pickSqueezeSpot(settings) {
  const depths = settings.stacks.filter((d) => d >= 25);
  const ok = squeezeSpots().filter((sp) => (depths.length ? depths : [40]).includes(sp.depth) && seatOnTable(sp.opener, settings.table) && seatOnTable(sp.caller, settings.table));
  return pick(ok);
}
export function squeezeDrill(settings) {
  const sp = pickSqueezeSpot(settings);
  const table = settings.table;
  const opener = seatOnTable(sp.opener, table), caller = seatOnTable(sp.caller, table);
  const strat = squeezeStrategy(sp);
  const { cls, cards } = dealClass((n) => strat.action[n]);
  const correct = strat.action[cls];
  const sq = sp.depth <= 25 ? 'All-in' : 'Squeeze';
  return {
    drill: 'squeeze', tags: [`${sp.depth}bb ${opener}+${caller}`],
    scene: { hero: cards, line: `${opener} opens ${sp.openSize}bb, ${caller} calls`, table2: preflopTable({ size: table, heroPos: 'BB', stack: sp.depth, heroCards: cards, acts: [{ pos: opener, kind: 'raise', amount: sp.openSize }, { pos: caller, kind: 'call', amount: sp.openSize }] }) },
    prompt: `${opener} opens to ${sp.openSize}bb and ${caller} calls. You're in the big blind with ${sp.depth}bb. What do you do?`,
    options: [{ id: 'fold', label: 'Fold' }, { id: 'call', label: 'Call' }, { id: 'squeeze', label: sq }],
    grade(id) {
      const e = strat.eq[cls];
      return {
        correct: id === correct, correctIds: [correct], headline: correct === 'squeeze' ? sq : ACTION_LABEL[correct],
        explain: [
          `${cls} has ${pct(e, 1)} equity against both ranges if all-in (a fair share three ways is 33%).`,
          `You call ${fmtBB(sp.toCall)} to win ${fmtBB(sp.pot + sp.toCall)}, so you need ${pct(sp.need, 1)} after accounting for playing out of position against two players.`,
          `This spot: call ${sp.callPct}%, ${sq.toLowerCase()} ${sp.squeezePct}%, fold ${sp.foldPct}%. Multiway, suited hands and pairs gain value; offsuit hands that make second-best pairs lose it.`,
        ],
        grid: { actions: Object.fromEntries(Object.entries(strat.action).map(([k, v]) => [k, v === 'squeeze' ? '3bet' : v])), highlight: cls, title: `BB vs ${opener} open + ${caller} call · ${sp.depth}bb` },
      };
    },
  };
}
const fmtBB = (x) => `${Math.round(x * 10) / 10}bb`;

export function multiwayAllinDrill(settings) {
  const players = pick([3, 3, 4]);
  const seats = TABLE_POSITIONS[settings.table].slice(0, -1);
  const villPos = shuffle(seats.slice()).slice(0, players - 1);
  const d = shuffle(fullDeck());
  const hands = Array.from({ length: players }, (_, i) => d.slice(i * 2, i * 2 + 2));
  const flop = Math.random() < 0.35 ? d.slice(players * 2, players * 2 + 3) : [];
  const r = equityVsHands(hands, flop, { iterations: 12000 });
  const e = Math.round(r.equities[0] * 100);
  const opts = new Set([e]);
  while (opts.size < 4) { const v = e + pick([-21, -14, -8, 8, 14, 21]); if (v >= 2 && v <= 95) opts.add(v); }
  const pl = {};
  villPos.forEach((p, i) => { pl[p] = { cards: hands[i + 1], allin: true, tag: 'All-in', tagKind: 'raise', stack: 0 }; });
  return {
    drill: 'mwallin', tags: [`${players} players`],
    scene: { hero: hands[0], line: `${players}-way all-in${flop.length ? ' on the flop' : ' preflop'}`, table2: postflopTable({ size: settings.table, heroPos: 'BB', heroCards: hands[0], players: pl, board: flop, pot: 20 * players }) },
    prompt: `${players} players are all-in${flop.length ? ' on the flop' : ' preflop'}, cards face up. Roughly how often do you win?`,
    options: [...opts].sort((a, b) => a - b).map((v) => ({ id: String(v), label: `${v}%` })),
    grade(id) {
      const lines = villPos.map((p, i) => `${p}: ${pct(r.equities[i + 1], 1)}`);
      return {
        correct: +id === e, correctIds: [String(e)], headline: `${pct(r.equities[0], 1)}`,
        explain: [`You ${pct(r.equities[0], 1)}; ${lines.join(', ')}.`, `A fair share ${players} ways is ${Math.round(100 / players)}%. Big pairs lose a lot of equity multiway; suited and connected hands hold up better.`],
      };
    },
  };
}

export function multiwayFlopDrill(settings) {
  const sp = pickSqueezeSpot(settings);
  const table = settings.table;
  const opener = seatOnTable(sp.opener, table), caller = seatOnTable(sp.caller, table);
  const strat = squeezeStrategy(sp);
  const callHands = HAND_CLASSES.filter((n) => strat.action[n] === 'call');
  const rfiOpen = openStrategy({ table: 9, depth: sp.depth, position: sp.opener });
  const openR = HAND_CLASSES.filter((n) => rfiOpen.action[n] === 'raise');
  const callerR = sp.callerRange;
  const cls = pick(callHands);
  const hero = pick(combosOf(cls));
  const board = (() => { for (;;) { const b = dealBoard(3); if (!b.some((c) => hero.includes(c))) return b; } })();
  const A = liveCombos(openR, [...board, ...hero]), B = liveCombos(callerR, [...board, ...hero]);
  let share = 0, n = 0;
  for (let it = 0; it < 6000 && n < 2500; it++) {
    const a = A[Math.floor(Math.random() * A.length)], b = B[Math.floor(Math.random() * B.length)];
    if (a.some((c) => b.includes(c))) continue;
    const used = new Set([...board, ...hero, ...a, ...b]);
    const run = [];
    while (run.length < 2) { const c = Math.floor(Math.random() * 52); if (!used.has(c)) { used.add(c); run.push(c); } }
    const full = board.concat(run);
    const vh = evaluate([...hero, ...full]), va = evaluate([...a, ...full]), vb = evaluate([...b, ...full]);
    const best = Math.max(vh, va, vb);
    if (vh === best) share += 1 / [vh, va, vb].filter((v) => v === best).length;
    n++;
  }
  const eq = share / n;
  const buckets = [[0, 0.2, 'Under 20%'], [0.2, 0.33, '20-33%'], [0.33, 0.5, '33-50%'], [0.5, 1.01, '50% or more']];
  const ci = buckets.findIndex(([lo, hi]) => eq >= lo && eq < hi);
  const made = describeHand(evaluate([...hero, ...board]));
  const potNow = sp.pot + sp.toCall;
  return {
    drill: 'mwflop', tags: [ci >= 2 ? 'strong hands' : 'weak hands'],
    scene: { hero, line: `3-way flop · ${opener} opened, ${caller} and you called`, table2: postflopTable({ size: table, heroPos: 'BB', heroCards: hero, stack: sp.depth - sp.openSize, players: { [opener]: { tag: 'Opened', tagKind: 'raise', stack: sp.depth - sp.openSize }, [caller]: { tag: 'Called', tagKind: 'call', stack: sp.depth - sp.openSize } }, board, pot: potNow }) },
    prompt: `${opener} opened, ${caller} called and you called in the big blind. What's your equity against both ranges on this flop?`,
    options: buckets.map(([, , l], i) => ({ id: String(i), label: l })),
    grade(id) {
      const close = buckets.some(([lo]) => lo > 0 && Math.abs(eq - lo) < 0.015) && Math.abs(+id - ci) === 1;
      return {
        correct: +id === ci || close, correctIds: [String(ci)], headline: pct(eq, 1),
        explain: [`You have ${made.toLowerCase()} with ${cls}. Against the ${opener} opening range and the ${caller} calling range together you win ${pct(eq, 1)} by the river.`, 'Fair share three ways is 33%. Hands that would be strong heads-up, like one pair with a weak kicker, often fall below that in a 3-way pot.'],
      };
    },
  };
}

export function builderDrill(settings) {
  const spot = builderSpot(settings);
  return {
    drill: 'builder', kind: 'builder', tags: spot.tags, spot, prompt: spot.prompt, options: [],
    grade(painted) {
      const r = scoreBuild(spot, painted);
      const list = (arr) => (arr.length > 14 ? `${arr.slice(0, 14).join(', ')} and ${arr.length - 14} more` : arr.join(', '));
      return {
        correct: r.correct, correctIds: [], headline: `${Math.round(r.score * 100)}% match`, score: r.score,
        explain: [
          `You painted ${r.paintedPct.toFixed(1)}% of hands; the chart plays ${r.targetPct.toFixed(1)}%.`,
          r.missed.length ? `Missed: ${list(r.missed)}.` : 'You missed nothing.',
          r.extras.length ? `Extra: ${list(r.extras)}.` : 'No extra hands.',
          spot.mixed.size ? `${spot.mixed.size} mixed hands count as right either way.` : '',
          '85% or better counts as correct.',
        ],
        build: { painted, spot },
      };
    },
  };
}

export const DRILLS = {
  builder: { title: 'Build the range', section: 'preflop', make: builderDrill, blurb: 'Paint a chart from memory' },
  open: { title: 'Open or fold', section: 'preflop', make: openDrill, blurb: 'First in at 15, 25, 40 or 60bb' },
  defend: { title: 'Big blind defense', section: 'preflop', make: defendDrill, blurb: 'Fold, call or 3-bet vs an open' },
  pushfold: { title: 'Push/fold', section: 'short', make: pushFoldDrill, blurb: 'Shove or call a shove, 4-15bb' },
  potodds: { title: 'Pot odds', section: 'math', make: potOddsDrill, blurb: 'Equity needed to call a bet' },
  outs: { title: 'Count your outs', section: 'math', make: outsDrill, blurb: 'Turn spots, cards face up' },
  calldraw: { title: 'Call or fold a draw', section: 'math', make: callDrawDrill, blurb: 'Outs against the price' },
  preflopeq: { title: 'Preflop matchups', section: 'math', make: preflopEqDrill, blurb: 'Estimate all-in equity' },
  nuts: { title: 'Find the nuts', section: 'board', make: nutsDrill, blurb: 'Best possible hand on the board' },
  texture: { title: 'Board texture', section: 'board', make: textureDrill, blurb: 'Suits, pairs and connectedness' },
  rangeadv: { title: 'Range advantage', section: 'board', make: rangeAdvDrill, blurb: 'Opener vs big blind on the flop' },
  handread: { title: 'Read their range', section: 'board', make: handReadDrill, blurb: 'How often they hit the flop' },
  cbet: { title: 'C-bet or check', section: 'postflop', make: cbetDrill, blurb: 'You opened, BB checks the flop' },
  cbetsize: { title: 'C-bet size', section: 'postflop', make: cbetSizeDrill, blurb: 'Small or big, by board' },
  facecbet: { title: 'Facing a c-bet', section: 'postflop', make: facingCbetDrill, blurb: 'Big blind: fold, call or raise' },
  barrel: { title: 'Turn barrel', section: 'postflop', make: turnBarrelDrill, blurb: 'Bet again or slow down' },
  river: { title: 'River decision', section: 'postflop', make: riverDrill, blurb: 'Value bet, bluff or check' },
  squeeze: { title: 'Open and a caller', section: 'multi', make: squeezeDrill, blurb: 'Big blind: fold, call or squeeze' },
  mwallin: { title: 'Multiway all-ins', section: 'multi', make: multiwayAllinDrill, blurb: '3-4 players, cards face up' },
  mwflop: { title: 'Three-way flops', section: 'multi', make: multiwayFlopDrill, blurb: 'Your equity vs two ranges' },
};
export const SECTIONS = [
  { id: 'preflop', title: 'Preflop ranges' },
  { id: 'short', title: 'Short stack' },
  { id: 'postflop', title: 'Postflop play' },
  { id: 'multi', title: 'Multiway pots' },
  { id: 'math', title: 'Poker math' },
  { id: 'board', title: 'Board reading' },
];
