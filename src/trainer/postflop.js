// Postflop drills: single-raised pot, one player opens and the big blind calls.
//
// The answers come from a rule model built on published solver findings, not
// from a solver run:
//  - Range advantage (more total equity) sets how often the opener c-bets;
//    nut advantage (more of the strongest hands) sets how big.
//  - Dry, static boards: bet small (about a third of the pot) with most of the
//    range. Wet, dynamic boards where the opener has the nut advantage: bet big
//    and polarized (strong hands and draws), check medium hands. Boards that
//    favor the big blind (low and connected) or monotone boards: check more.
//  - Facing a bet: compare equity (discounted for playing out of position)
//    with the pot odds; raise the strongest hands and big draws.
//  - Later streets: bet hands that are ahead of the range that called, semi-
//    bluff strong draws, bluff hands with no showdown value, check the middle.
// Sources: VIP Grinders' summaries of solver data on c-betting and range/nut
// advantage (2026), and Acevedo, Modern Poker Theory (2019).
import { HAND_CLASSES, combosOf } from '../engine/hands.js';
import { fullDeck, shuffle, rankOf, suitOf, cardToString } from '../engine/cards.js';
import { evaluate, categoryOf, CATEGORY } from '../engine/evaluator.js';
import { describeHand, boardTexture } from '../engine/describe.js';
import { rangeVsRange } from '../engine/ranges-postflop.js';
import { TABLE_POSITIONS, openStrategy, defenseStrategy } from './strategy.js';
import { weightsFromSet, equityVsWeighted, narrow, drawsOf } from './analyze.js';
import { postflopTable } from '../ui/table.js';
import { PROFILES, PROFILE_IDS } from './profiles.js';
export { PROFILES, PROFILE_IDS };

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const an = (w) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;
const pct = (x) => `${Math.round(x * 100)}%`;
const bb = (x) => `${Math.round(x * 10) / 10}bb`;
const seed = () => Math.floor(Math.random() * 1e9); // follows the drill's seeded Math.random
const RANK_WORD = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King', 'Ace'];
const SOURCE_NOTE = 'Rule model based on published solver findings (range advantage sets how often, nut advantage sets how big). It is a guide, not solver output.';

// ---------- opponent types (Exploit mode, see profiles.js) ----------
function profileFor(settings) {
  const o = settings.opponent || 'balanced';
  return o === 'mixed' ? pick(PROFILE_IDS) : PROFILES[o] ? o : 'balanced';
}
const vsLine = (id) => (id === 'balanced' ? '' : ` · vs ${PROFILES[id].short}`);
const EXPLOIT_NOTE = 'Opponent types are this app’s own models of common player types, inspired by exploit-first coaching (Uri Peleg and others), not published numbers.';

// ---------- spot setup ----------
const OPEN_SIZE = { 25: 2, 40: 2.3, 60: 2.2 };
function spot(settings) {
  const table = settings.table;
  const depths = settings.stacks.filter((d) => d >= 25);
  const depth = depths.length ? pick(depths) : 40;
  const openers = TABLE_POSITIONS[table].filter((p) => !['SB', 'BB'].includes(p));
  const opener = pick(openers);
  const open = openStrategy({ table, depth, position: opener });
  const def = defenseStrategy({ table, depth, opener });
  const openRange = HAND_CLASSES.filter((n) => open.action[n] === 'raise' || open.action[n] === 'jam');
  const callRange = HAND_CLASSES.filter((n) => def.action[n] === 'call');
  const size = OPEN_SIZE[depth] || 2.3;
  const pot = 2 * size + 0.5 + 1; // two opens, small blind, big blind ante
  return { table, depth, opener, openRange, callRange, pot, stack: depth - size };
}

// Board families, so drills cover every kind of flop evenly.
const FAMILIES = ['dry-high', 'wet', 'low-connected', 'paired', 'monotone'];
function familyOf(board) {
  const t = boardTexture(board);
  const rs = board.map(rankOf).sort((a, b) => b - a);
  const high = rs[0];
  if (t.suitTexture === 'Monotone') return 'monotone';
  if (t.paired) return 'paired';
  if (high <= 8 && t.straightPossible) return 'low-connected'; // ten-high or lower and connected
  // Dynamic: a straight is possible, two cards sit close together below a king, or two suited cards are close in rank.
  const close = rs.some((a, i) => rs.slice(i + 1).some((b) => a - b <= 2 && a !== b && a <= 10));
  const suited = board.filter((c, i) => board.some((d, j) => j !== i && suitOf(d) === suitOf(c)));
  const suitedClose = suited.length === 2 && Math.abs(rankOf(suited[0]) - rankOf(suited[1])) <= 4;
  if (t.straightPossible || close || suitedClose) return 'wet';
  return 'dry-high';
}
function dealFlop(family, dead = []) {
  for (let i = 0; i < 400; i++) {
    const d = shuffle(fullDeck().filter((c) => !dead.includes(c)));
    const b = d.slice(0, 3);
    if (!family || familyOf(b) === family) return b;
  }
  return shuffle(fullDeck().filter((c) => !dead.includes(c))).slice(0, 3);
}

// Share of a range holding a near-nut hand: two pair or better that uses a hole card
// (trips or better on a paired board), or a made straight or flush.
function strongShare(classes, board) {
  const paired = new Set(board.map(rankOf)).size < board.length;
  const d = new Set(board);
  let n = 0, s = 0;
  for (const cls of classes) for (const c of combosOf(cls)) {
    if (d.has(c[0]) || d.has(c[1])) continue;
    n++;
    const cat = categoryOf(evaluate([...c, ...board]));
    if (cat >= (paired ? CATEGORY.TRIPS : CATEGORY.TWO_PAIR)) s++;
  }
  return n ? s / n : 0;
}

// Board plan for the opener: how often and how big to c-bet.
export function flopPlan(openRange, callRange, board) {
  const eq = rangeVsRange(openRange, callRange, board, { iterations: 2200 });
  const so = strongShare(openRange, board), sc = strongShare(callRange, board);
  const family = familyOf(board);
  const nutAdv = so > sc * 1.25;
  let plan, size, why;
  if (family === 'monotone') {
    plan = 'check-more'; size = 'small';
    why = 'On a monotone flop the big blind holds many of the suited hands, so the opener’s edge mostly disappears. C-bet less often and small.';
  } else if (family === 'paired') {
    plan = 'small-often'; size = 'small';
    why = 'On a paired flop few hands connect, and the opener has more big pairs. Bet small with most of the range; big bets only get called by trips.';
  } else if (eq >= 0.53 && family === 'dry-high') {
    plan = 'small-often'; size = 'small';
    why = 'Dry flops (no flush draw, hard to connect with) favor the opener’s range, which has more big cards and big pairs. Bet small, about a third of the pot, with most hands.';
  } else if (eq >= 0.5 && nutAdv && family !== 'low-connected') {
    plan = 'big-polar'; size = 'big';
    why = 'This flop has draws, and the opener holds more of the strongest hands. Bet big with strong hands and good draws, and check medium hands.';
  } else if (eq >= 0.56 && family === 'wet') {
    plan = 'small-often'; size = 'small';
    why = 'This flop has some draws, but the opener’s range is well ahead and neither side has more of the strongest hands. Bet small with most of the range.';
  } else {
    plan = 'check-more'; size = nutAdv ? 'big' : 'small';
    why = family === 'low-connected'
      ? 'Low, connected flops hit the big blind’s wide, suited calling range hard. The opener should check a lot and bet only strong hands and good draws.'
      : 'The opener has no clear edge here, so checking more is right. Bet only strong hands and good draws.';
  }
  return { eq, so, sc, family, plan, size, why, nutAdv };
}

// What kind of hand this is on the board, for the drills.
export function bucketOf(hole, board) {
  const v = evaluate([...hole, ...board]);
  const cat = categoryOf(v);
  const br = board.map(rankOf).sort((a, b) => b - a);
  const paired = new Set(br).size < br.length;
  const dr = drawsOf(hole, board);
  const hr = hole.map(rankOf).sort((a, b) => b - a);
  // Straights and better, sets and two pair on an unpaired board, trips on a paired one.
  if (cat >= CATEGORY.STRAIGHT || cat === CATEGORY.TRIPS || (cat === CATEGORY.TWO_PAIR && !paired)) return { b: 'nutted', dr };
  const hasPair = cat === CATEGORY.PAIR || (paired && cat === CATEGORY.TWO_PAIR);
  // Does a hole card make the pair (not just the board pair)?
  const ownPair = hasPair && (hr[0] === hr[1] || hole.some((c) => br.includes(rankOf(c))));
  if (ownPair) {
    const myPair = hr[0] === hr[1] ? hr[0] : hole.map(rankOf).find((r) => br.includes(r) && !(paired && br.filter((x) => x === r).length === 2)) ?? hr[0];
    const kicker = hr[0] === hr[1] ? null : hole.map(rankOf).find((r) => r !== myPair);
    let b;
    if (hr[0] === hr[1] && hr[0] > br[0]) b = 'strong'; // overpair
    else if (myPair === br[0]) b = (kicker != null && kicker >= 9) || myPair >= 11 && kicker >= 7 ? 'strong' : 'medium';
    else b = 'medium';
    if (b === 'medium' && dr.outs >= 8) b = 'draw';
    return { b, dr };
  }
  if (dr.outs >= 8) return { b: 'draw', dr };
  const overcards = hr[0] > br[0] && hr[1] > br[0];
  if (dr.outs >= 4 || overcards) return { b: 'weak', dr, overcards };
  return { b: 'air', dr };
}
const BUCKET_WORD = {
  nutted: 'a very strong hand', strong: 'a strong one-pair hand', medium: 'a medium-strength hand',
  draw: 'a strong draw', weak: 'a weak hand with some equity', air: 'nothing (air)',
};
const handName = (hole, board) => describeHand(evaluate([...hole, ...board]));

// Deal a hero hand from a range, choosing the bucket first so answers vary.
function dealHand(classes, board, preferred = null, accept = null) {
  const dead = new Set(board);
  const combos = [];
  for (const cls of classes) for (const c of combosOf(cls)) if (!dead.has(c[0]) && !dead.has(c[1])) combos.push(c);
  const byBucket = {};
  for (const c of combos) {
    const k = bucketOf(c, board).b;
    if (accept && !accept(k, c)) continue;
    (byBucket[k] ||= []).push(c);
  }
  const keys = Object.keys(byBucket);
  if (!keys.length) return null;
  const pool = preferred ? keys.filter((k) => preferred.includes(k)) : keys;
  const k = pick(pool.length ? pool : keys);
  return pick(byBucket[k]);
}

// ---------- 1. C-bet or check ----------
function cbetAnswer(plan, bucket, prof = 'balanced') {
  const both = ['bet', 'check'];
  if (prof === 'station') return { nutted: ['bet'], strong: ['bet'], medium: ['bet'], draw: both, weak: ['check'], air: ['check'] }[bucket];
  if (prof === 'nit') return { nutted: ['bet'], strong: ['bet'], medium: both, draw: ['bet'], weak: ['bet'], air: ['bet'] }[bucket];
  if (prof === 'aggro') return { nutted: both, strong: both, medium: ['check'], draw: ['bet'], weak: ['check'], air: plan === 'small-often' ? both : ['check'] }[bucket];
  if (plan === 'small-often') return bucket === 'medium' ? both : ['bet'];
  if (plan === 'big-polar') return { nutted: ['bet'], strong: ['bet'], draw: ['bet'], weak: both, medium: ['check'], air: ['check'] }[bucket];
  return { nutted: both, strong: both, draw: both, weak: ['check'], medium: ['check'], air: ['check'] }[bucket];
}
function sceneFor(s, board, heroCards, heroPos, villain, extra = {}) {
  return postflopTable({ size: s.table, heroPos, players: { [villain]: { tag: extra.tag, tagKind: extra.tagKind, bet: extra.bet || 0, stack: extra.vStack } }, board, pot: extra.pot ?? s.pot, stack: extra.stack ?? s.stack, heroCards });
}
const PROFILE_CBET = {
  station: 'Against a calling station, bet every hand that beats what they call with (even medium pairs), and stop bluffing: they won’t fold.',
  nit: 'Against a nit, bluff with almost everything: they fold most hands that missed. Medium hands can check, since they only call when they beat you.',
  aggro: 'Against an aggressive player, check medium and strong hands to let them bluff, and don’t bluff into someone who check-raises a lot.',
};
export function cbetDrill(settings) {
  const s = spot(settings);
  const prof = profileFor(settings);
  const board = dealFlop(pick(FAMILIES));
  const plan = flopPlan(s.openRange, s.callRange, board);
  const hero = dealHand(s.openRange, board, plan.plan === 'small-often' ? ['medium', 'air', 'weak', 'strong'] : null);
  const b = bucketOf(hero, board);
  const correct = cbetAnswer(plan.plan, b.b, prof);
  const base = cbetAnswer(plan.plan, b.b);
  return {
    drill: 'cbet', tags: [`${s.depth}bb ${s.opener}`, plan.family, prof],
    scene: { line: `You opened ${s.opener}, BB called · ${s.depth}bb${vsLine(prof)}`, hero, table2: sceneFor(s, board, hero, s.opener, 'BB', { tag: 'Checks', tagKind: 'call' }) },
    prompt: `The big blind checks to you. Do you c-bet?`,
    options: [{ id: 'bet', label: 'Bet' }, { id: 'check', label: 'Check' }],
    grade(id) {
      const ok = correct.includes(id);
      return {
        correct: ok, correctIds: correct,
        headline: correct.length > 1 ? 'Either works' : correct[0] === 'bet' ? 'Bet' : 'Check',
        explain: [
          `Board: ${plan.why}`,
          `Your range has ${pct(plan.eq)} equity against the big blind’s. Near-nut hands: you ${pct(plan.so)}, BB ${pct(plan.sc)}.`,
          `You have ${handName(hero, board).toLowerCase()}${b.dr.label ? ` with ${an(b.dr.label)}` : ''}: ${BUCKET_WORD[b.b]}.`,
          prof === 'balanced' ? handAdvice(plan.plan, b.b) : PROFILE_CBET[prof],
          prof !== 'balanced' ? exploitDiff(base, correct) : null,
          SOURCE_NOTE,
          prof !== 'balanced' ? EXPLOIT_NOTE : null,
        ],
      };
    },
  };
}
function exploitDiff(base, now, word = (x) => cap(x)) {
  const same = base.length === now.length && base.every((x) => now.includes(x));
  return same ? 'Against a balanced player the answer would be the same.' : `Against a balanced player: ${base.map(word).join(' or ')}.`;
}
function handAdvice(plan, bucket) {
  if (plan === 'small-often') return bucket === 'medium'
    ? 'Medium hands can bet small or check back. Both are fine.'
    : bucket === 'air' || bucket === 'weak' ? 'A small bet works as a cheap bluff here, because the big blind misses this flop often.' : 'Bet for value; the small size keeps worse hands calling.';
  if (plan === 'big-polar') return {
    nutted: 'Bet big for value: you want the pot large when you have one of the best hands.',
    strong: 'Bet big for value and protection: many turn cards are bad for you.',
    draw: 'Bet big as a semi-bluff: you win now when they fold, and can still hit.',
    weak: 'A few of these can bluff (overcards and gutshots have backup equity). Checking is also fine.',
    medium: 'Check. A big bet folds out worse hands and gets called by better ones.',
    air: 'Check and give up. Bluff with hands that have some equity instead.',
  }[bucket];
  return {
    nutted: 'Betting or checking both work. With a hand this strong you can bet now or trap.',
    strong: 'Either works. Betting protects your hand; checking keeps the pot small on a board that favors them.',
    draw: 'Either works. Betting adds fold equity; checking takes a free card.',
    weak: 'Check. This flop favors the big blind, so bluffs fail more often.',
    medium: 'Check. Your hand has showdown value but doesn’t want a big pot here.',
    air: 'Check and give up unless the turn helps you.',
  }[bucket];
}

// ---------- 2. C-bet size ----------
export function cbetSizeDrill(settings) {
  const s = spot(settings);
  const prof = profileFor(settings);
  let board, plan, hero;
  for (let i = 0; i < 6; i++) {
    board = dealFlop(pick([...FAMILIES, 'wet', 'wet']));
    plan = flopPlan(s.openRange, s.callRange, board);
    hero = dealHand(s.openRange, board, null, (k) => cbetAnswer(plan.plan, k, prof).includes('bet'));
    if (hero) break;
  }
  const b = bucketOf(hero, board);
  const valueHand = ['nutted', 'strong', 'medium'].includes(b.b);
  const correct = prof === 'station' ? (valueHand ? 'big' : 'small') : prof === 'nit' ? 'small' : plan.size;
  const profWhy = {
    station: valueHand ? 'Against a calling station, bet bigger with value hands: they call anyway, so make them pay.' : 'Against a calling station a bluff rarely works, so if you bet at all, keep it small.',
    nit: 'Against a nit, small bets do the job: they fold their misses to any size, so don’t risk more than you need.',
  }[prof];
  const small = Math.round(s.pot * 0.33 * 10) / 10, big = Math.round(s.pot * 0.75 * 10) / 10;
  return {
    drill: 'cbetsize', tags: [`${s.depth}bb ${s.opener}`, plan.family, prof],
    scene: { line: `You opened ${s.opener}, BB called · ${s.depth}bb${vsLine(prof)}`, hero, table2: sceneFor(s, board, hero, s.opener, 'BB', { tag: 'Checks', tagKind: 'call' }) },
    prompt: 'The big blind checks and you decide to bet. Which size?',
    options: [{ id: 'small', label: `Small · ⅓ pot (${bb(small)})` }, { id: 'big', label: `Big · ¾ pot (${bb(big)})` }],
    grade(id) {
      return {
        correct: id === correct, correctIds: [correct], headline: correct === 'small' ? 'Small, about ⅓ pot' : 'Big, about ¾ pot',
        explain: [
          plan.why,
          `Near-nut hands: you ${pct(plan.so)} of your range, BB ${pct(plan.sc)}. ${plan.size === 'big' ? 'You have the nut advantage, which supports bigger bets.' : plan.nutAdv ? 'You hold more strong hands, but on this board a small bet still does the job: big bets only get called by hands that beat you.' : 'You don’t have a clear nut advantage, so keep bets small.'}`,
          profWhy || `On a given board, one size for your whole betting range hides your hand: ${handName(hero, board).toLowerCase()} uses the same size as your bluffs.`,
          profWhy && correct !== plan.size ? `Against a balanced player: ${plan.size === 'small' ? 'small' : 'big'}.` : null,
          SOURCE_NOTE,
          prof !== 'balanced' ? EXPLOIT_NOTE : null,
        ],
      };
    },
  };
}

// ---------- 3. Facing a c-bet (you're the big blind) ----------
export function facingCbetDrill(settings) {
  const s = spot(settings);
  const prof = profileFor(settings);
  const P = PROFILES[prof];
  const board = dealFlop(pick(FAMILIES));
  const plan = flopPlan(s.openRange, s.callRange, board);
  const betFrac = plan.size === 'small' ? 0.33 : 0.75;
  const bet = Math.round(s.pot * betFrac * 10) / 10;
  const hero = dealHand(s.callRange, board, null);
  const b = bucketOf(hero, board);
  let vRange = narrow(weightsFromSet(s.openRange, hero), board, 'bet', hero, P.bet);
  // A small c-bet from a balanced player is a range bet: much less narrowing.
  if (plan.size === 'small' && prof === 'balanced') vRange = vRange.map((x) => ({ c: x.c, w: Math.sqrt(x.w) }));
  const eq = equityVsWeighted(hero, board, [vRange], 3000, seed()).equity;
  const need = bet / (s.pot + 2 * bet);
  const real = { nutted: 1, strong: 0.95, draw: 1, medium: 0.85, weak: 0.7, air: 0.6 }[b.b];
  const eff = eq * real;
  let correct;
  if (b.b === 'nutted') correct = prof === 'aggro' ? ['call', 'raise'] : ['raise', 'call'];
  else if (b.dr.outs >= 12) correct = prof === 'station' ? ['call'] : ['raise', 'call'];
  else if (eff >= need + 0.03) correct = ['call'];
  else if (eff >= need - 0.03) correct = ['call', 'fold'];
  else correct = ['fold'];
  const mdf = s.pot / (s.pot + bet);
  return {
    drill: 'facecbet', tags: [`${s.depth}bb vs ${s.opener}`, plan.family, prof],
    scene: { line: `${s.opener} opened, you called in the BB · ${s.depth}bb${vsLine(prof)}`, hero, table2: sceneFor(s, board, hero, 'BB', s.opener, { tag: `Bets ${bb(bet)}`, tagKind: 'raise', bet, vStack: s.stack - bet }) },
    prompt: `You check and ${s.opener} bets ${bb(bet)} into ${bb(s.pot)}. What do you do?`,
    options: [{ id: 'fold', label: 'Fold' }, { id: 'call', label: 'Call' }, { id: 'raise', label: 'Raise' }],
    grade(id) {
      return {
        correct: correct.includes(id), correctIds: correct,
        headline: correct.length > 1 ? `${cap(correct[0])} (or ${correct[1]})` : cap(correct[0]),
        explain: [
          `Price: you call ${bb(bet)} to win ${bb(s.pot + bet)}, so you need ${pct(need)} equity.`,
          `You have ${handName(hero, board).toLowerCase()}${b.dr.label ? ` with ${an(b.dr.label)}` : ''}, about ${pct(eq)} against the hands that bet. Out of position you realize less of it${real < 1 ? `, roughly ${pct(eff)}` : ''}.`,
          b.b === 'nutted' ? 'Raise for value, or call to keep their bluffs in. Both work.'
            : b.dr.outs >= 12 ? 'A big draw is a great raise: you can win now, and you have lots of equity when called.'
              : correct.includes('call') ? 'Calling makes money against this bet.' : 'Your hand doesn’t have enough equity to continue.',
          prof === 'balanced' ? `Against a ${plan.size === 'small' ? 'small' : 'big'} bet you should keep about ${pct(mdf)} of your range overall, so ${plan.size === 'small' ? 'fold only your weakest hands' : 'you can fold more of your weak hands'}.`
            : { station: 'A calling station rarely bluffs, so their bets are mostly real hands: fold more. And don’t raise draws, because they won’t fold.', nit: 'A nit only bets strong hands, so give their bet lots of credit and fold more than the usual defense numbers say.', aggro: 'An aggressive player bets lots of weak hands, so call down lighter. With very strong hands, calling lets them keep bluffing.' }[prof],
          SOURCE_NOTE,
          prof !== 'balanced' ? EXPLOIT_NOTE : null,
        ],
      };
    },
  };
}
const cap = (w) => ({ fold: 'Fold', call: 'Call', raise: 'Raise', bet: 'Bet', check: 'Check', value: 'Bet for value', bluff: 'Bluff' }[w] || w);

// ---------- shared: play a hand to the turn or river ----------
function turnType(board, turn) {
  const fl = board.slice(0, 3);
  const r = rankOf(turn);
  const suits = [0, 0, 0, 0];
  for (const c of [...fl, turn]) suits[suitOf(c)]++;
  if (suits.some((n) => n >= 3) && fl.filter((c) => suitOf(c) === suitOf(turn)).length === 2) return 'flush';
  if (fl.some((c) => rankOf(c) === r)) return 'paired';
  const before = boardTexture(fl).straightPossible;
  const has = new Set([...fl, turn].map((c) => rankOf(c) + 1));
  if (has.has(13)) has.add(0);
  let four = false;
  for (let lo = 0; lo <= 9; lo++) { let n = 0; for (let k = lo; k < lo + 5; k++) if (has.has(k)) n++; if (n >= 4) four = true; }
  if (four || (!before && boardTexture([fl[0], fl[1], turn]).straightPossible)) return 'straight';
  if (r > Math.max(...fl.map(rankOf)) && r >= 11) return 'overcard';
  return 'blank';
}
const TURN_WORD = {
  flush: 'completes a flush draw', paired: 'pairs the board', straight: 'brings a straight draw or a straight closer',
  overcard: 'is a high overcard, which is good for the opener’s range', blank: 'changes little (a blank)',
};

function turnAnswer(bucket, eq, type, dr, prof = 'balanced') {
  if (prof === 'station') return eq >= 0.5 ? ['bet'] : dr.outs >= 8 ? ['bet', 'check'] : ['check'];
  if (prof === 'nit') return eq >= 0.7 ? ['bet'] : eq >= 0.45 && dr.outs < 8 ? ['check'] : ['bet'];
  if (prof === 'aggro') return eq >= 0.75 ? ['bet', 'check'] : dr.outs >= 8 ? ['bet'] : ['check'];
  if (eq >= 0.62) return type === 'flush' || type === 'straight' ? (eq >= 0.75 ? ['bet'] : ['bet', 'check']) : ['bet'];
  if (bucket === 'draw' || dr.outs >= 8) return dr.outs >= 12 ? ['bet'] : ['bet', 'check'];
  if (eq >= 0.4) return ['check'];
  if (type === 'overcard') return ['bet'];
  return ['check'];
}
function setupTurn(settings, preferred = null, prof = 'balanced') {
  for (let i = 0; i < 12; i++) {
    const s = spot(settings);
    const board = dealFlop(pick(FAMILIES));
    const plan = flopPlan(s.openRange, s.callRange, board);
    const hero = dealHand(s.openRange, board, preferred, (k) => cbetAnswer(plan.plan, k, prof).includes('bet'));
    if (!hero) continue;
    const flopBet = Math.round(s.pot * (plan.size === 'small' ? 0.33 : 0.75) * 10) / 10;
    const pot = s.pot + 2 * flopBet;
    const range = narrow(weightsFromSet(s.callRange, hero), board, 'call', hero, PROFILES[prof].call);
    const deck = shuffle(fullDeck().filter((c) => !board.includes(c) && !hero.includes(c)));
    return { s, board, plan, hero, flopBet, pot, range, deck, stack: s.stack - flopBet };
  }
  throw new Error('Could not set up a turn spot');
}

// ---------- 4. Turn barrel ----------
export function turnBarrelDrill(settings) {
  const prof = profileFor(settings);
  const t = setupTurn(settings, null, prof);
  const turn = t.deck[0];
  const board = [...t.board, turn];
  const b = bucketOf(t.hero, board);
  const eq = equityVsWeighted(t.hero, board, [t.range], 3000, seed()).equity;
  const type = turnType(t.board, turn);
  const correct = turnAnswer(b.b, eq, type, b.dr, prof);
  const base = turnAnswer(b.b, eq, type, b.dr);
  const { s } = t;
  return {
    drill: 'barrel', tags: [`${s.depth}bb ${s.opener}`, type, prof],
    scene: { line: `Flop: you bet ${bb(t.flopBet)}, BB called · turn${vsLine(prof)}`, hero: t.hero, table2: sceneFor(s, board, t.hero, s.opener, 'BB', { tag: 'Checks', tagKind: 'call', pot: t.pot, stack: t.stack, vStack: t.stack }) },
    prompt: `The big blind checks the turn. Bet again or check?`,
    options: [{ id: 'bet', label: 'Bet' }, { id: 'check', label: 'Check' }],
    grade(id) {
      return {
        correct: correct.includes(id), correctIds: correct,
        headline: correct.length > 1 ? 'Either works' : cap(correct[0]),
        explain: [
          `The turn ${cardToString(turn)} ${TURN_WORD[type]}.`,
          `You have ${handName(t.hero, board).toLowerCase()}${b.dr.label ? ` with ${an(b.dr.label)}` : ''}: about ${pct(eq)} against the hands that called the flop.`,
          prof !== 'balanced' ? null : eq >= 0.62 ? (correct.length > 1 ? 'You’re ahead, but this card helps their draws. Betting for value or checking to control the pot both work.' : 'You’re well ahead of the calling range, so keep betting for value.')
            : b.dr.outs >= 8 ? `Your draw has about ${b.dr.outs} outs. Betting again as a semi-bluff wins when they fold and can still hit on the river.`
              : eq >= 0.4 ? 'A medium hand: worse hands fold to a bet and better ones call. Check and try to get to showdown cheaply.'
                : type === 'overcard' ? 'This card hits your range more than theirs, so it’s a good card to keep bluffing on.' : 'This card doesn’t help your range, and you have little equity. Check and give up.',
          prof !== 'balanced' ? { station: 'Against a calling station: keep betting any hand that’s ahead of their wide calling range, and don’t bluff.', nit: 'Against a nit: they called the flop with a strong range, so value bet only very strong hands, but keep bluffing, since they still fold a lot.', aggro: 'Against an aggressive player: check medium and strong hands to let them bluff, and keep semi-bluffing your draws.' }[prof] : null,
          prof !== 'balanced' ? exploitDiff(base, correct) : null,
          SOURCE_NOTE,
          prof !== 'balanced' ? EXPLOIT_NOTE : null,
        ],
      };
    },
  };
}

// ---------- 5. River: value, bluff or check ----------
// Share of a range that folds to a bet, and hero's equity against the part that calls.
function foldModel(hero, board, range, prof) {
  const f = PROFILES[prof].foldTo;
  let total = 0, folds = 0;
  const callers = [];
  for (const x of range) {
    if (x.w <= 0) continue;
    const k = bucketOf(x.c, board).b;
    const pf = f[k] ?? 0;
    total += x.w; folds += x.w * pf;
    if (pf < 1) callers.push({ c: x.c, w: x.w * (1 - pf) });
  }
  return { fold: total ? folds / total : 0, callers };
}
export function riverDrill(settings) {
  const prof = profileFor(settings);
  for (let i = 0; i < 12; i++) {
    // Mostly draws and weak hands on the flop, so the river has bluffs and missed draws as well as value.
    const t = setupTurn(settings, i < 8 && Math.random() < 0.65 ? ['draw', 'weak', 'air'] : null, prof);
    const turn = t.deck[0], river = t.deck[1];
    const turnBoard = [...t.board, turn];
    const tb = bucketOf(t.hero, turnBoard);
    const teq = equityVsWeighted(t.hero, turnBoard, [t.range], 1500, seed()).equity;
    const type = turnType(t.board, turn);
    if (!turnAnswer(tb.b, teq, type, tb.dr, prof).includes('bet')) continue;
    const turnBet = Math.round(t.pot * 0.66 * 10) / 10;
    const pot = t.pot + 2 * turnBet;
    const stack = t.stack - turnBet;
    const range = narrow(t.range, turnBoard, 'call', t.hero, PROFILES[prof].call);
    const board = [...turnBoard, river];
    const eq = equityVsWeighted(t.hero, board, [range], 2500, seed()).equity;
    const dr = tb.dr;
    const missed = dr.outs >= 4 && eq < 0.3;
    const riverAnswer = (p) => {
      if (p === 'balanced') {
        if (eq >= 0.62) return ['value'];
        if (eq >= 0.55) return ['value', 'check'];
        if (eq >= 0.25) return ['check'];
        if (eq >= 0.15 && !missed) return ['check', 'bluff'];
        return ['bluff'];
      }
      // Exploit: value bet if you beat the hands that call; bluff if they fold often enough.
      const fm = foldModel(t.hero, board, range, p);
      const callEq = fm.callers.length ? equityVsWeighted(t.hero, board, [fm.callers], 1500, seed()).equity : 1;
      const need = 0.75 / 1.75;
      if (callEq >= 0.55) return ['value'];
      if (callEq >= 0.48) return ['value', 'check'];
      if (eq < 0.35 && fm.fold >= need + 0.05) return ['bluff'];
      if (eq < 0.35 && fm.fold >= need - 0.03) return ['bluff', 'check'];
      return ['check'];
    };
    const correct = riverAnswer(prof);
    const base = prof === 'balanced' ? correct : riverAnswer('balanced');
    const fmNow = prof === 'balanced' ? null : foldModel(t.hero, board, range, prof);
    const { s } = t;
    const rb = Math.round(pot * 0.75 * 10) / 10;
    const foldNeed = rb / (pot + rb);
    return {
      drill: 'river', tags: [`${s.depth}bb ${s.opener}`, prof],
      scene: { line: `You bet flop and turn, BB called both · river${vsLine(prof)}`, hero: t.hero, table2: sceneFor(s, board, t.hero, s.opener, 'BB', { tag: 'Checks', tagKind: 'call', pot, stack, vStack: stack }) },
      prompt: `The big blind checks the river. Pot ${bb(pot)}. What do you do?`,
      options: [{ id: 'value', label: 'Bet for value' }, { id: 'bluff', label: 'Bet as a bluff' }, { id: 'check', label: 'Check' }],
      grade(id) {
        return {
          correct: correct.includes(id), correctIds: correct,
          headline: correct.map(cap).join(' or '),
          explain: [
            `You have ${handName(t.hero, board).toLowerCase()}${missed ? `, a missed ${dr.label}` : ''}. Against the hands that called twice you win about ${pct(eq)} at showdown.`,
            fmNow ? `Against ${PROFILES[prof].short}, about ${pct(fmNow.fold)} of the hands that got here fold to a ¾-pot bet. A bluff needs ${pct(foldNeed)}, so ${fmNow.fold >= foldNeed ? 'bluffing makes money here' : 'a bluff loses money here'}. ${{ station: 'Stations call with almost any pair, so value bet thinner and don’t bluff.', nit: 'Nits fold everything but strong hands. After calling twice their range is mostly strong, so value bet only hands that beat it, and bluff when enough of it can still fold.', aggro: 'Aggressive players don’t fold much once they’ve called twice, so bluff less and value bet hands that beat their bluff-catchers.' }[prof]}`
            : eq >= 0.62 ? 'You beat most of what calls, so bet for value.'
              : eq >= 0.55 ? 'A thin value bet: it’s close. Checking is fine too.'
                : eq >= 0.25 ? 'You beat some hands but not the ones that call a bet. Check and take your showdown value.'
                  : `You almost never win at showdown, so a bet is your only way to win. A ¾-pot bluff (${bb(rb)}) needs them to fold ${pct(foldNeed)} of the time.`,
            fmNow ? exploitDiff(base, correct) : 'Rule of thumb: bet your best hands, bluff with your worst ones (missed draws), and check the hands in between.',
            SOURCE_NOTE,
            fmNow ? EXPLOIT_NOTE : null,
          ],
        };
      },
    };
  }
  throw new Error('Could not set up a river spot');
}
