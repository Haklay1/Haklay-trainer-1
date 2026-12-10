// Poker table graphic. Hero always sits at the bottom centre.
// scene.table = { size, heroPos, button, seats: { [pos]: { state, bet, betLabel, stack, cards, faceUp } }, pot, board }
import { cardToString } from '../engine/cards.js';
import { TABLE_POSITIONS } from '../trainer/strategy.js';

const SUIT = { c: '♣', d: '♦', h: '♥', s: '♠' };
const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};
export function cardEl(c, size = '') {
  const t = cardToString(c);
  const e = el('span', `pcard s-${t[1]} ${size}`, el('b', '', t[0] === 'T' ? '10' : t[0]), el('i', '', SUIT[t[1]]));
  e.setAttribute('aria-label', t);
  return e;
}
const backEl = (size) => el('span', `pcard back ${size}`);
const fmt = (x) => (Math.round(x * 10) / 10).toString();

export function renderTable(t) {
  const seatsOrder = TABLE_POSITIONS[t.size] || Object.keys(t.seats);
  const n = seatsOrder.length;
  const heroIdx = Math.max(0, seatsOrder.indexOf(t.heroPos));
  const wrap = el('div', `ptable n${n}`);
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', describe(t, seatsOrder));
  wrap.append(el('div', 'rail'), el('div', 'felt-oval'));

  // Centre: board + pot
  const center = el('div', 'center');
  if (t.board?.length) center.append(el('div', 'board', t.board.map((c) => cardEl(c, 'bd'))));
  if (t.pot != null) center.append(el('div', 'pot', `Pot ${fmt(t.pot)}bb`));
  wrap.append(center);

  seatsOrder.forEach((pos, i) => {
    const s = t.seats[pos] || { state: 'empty' };
    if (s.state === 'empty') return;
    const ang = Math.PI / 2 + ((i - heroIdx) * 2 * Math.PI) / n; // y-down: PI/2 = bottom
    const cx = 50 + 41 * Math.cos(ang), cy = 50 + 40 * Math.sin(ang);
    const isHero = pos === t.heroPos;
    const seat = el('div', `seat st-${s.state} ${isHero ? 'hero' : ''}`);
    seat.style.left = `${cx}%`; seat.style.top = `${cy}%`;
    // Cards above the name plate
    if (!isHero && s.state !== 'fold') {
      const cards = s.cards && s.faceUp ? s.cards.map((c) => cardEl(c, 'xs')) : [backEl('xs'), backEl('xs')];
      seat.append(el('div', 'seat-cards', cards));
    }
    if (isHero && s.cards) seat.append(el('div', 'seat-cards', s.cards.map((c) => cardEl(c, 'xs'))));
    seat.append(el('div', 'plate', el('span', 'pos', isHero ? `You · ${pos}` : pos), s.stack != null ? el('span', 'stk', s.state === 'allin' ? 'All-in' : `${fmt(s.stack)}`) : null));
    if (s.tag) seat.append(el('div', `act act-${s.tagKind || 'neutral'}`, s.tag));
    wrap.append(seat);

    if (s.bet) {
      const bx = 50 + 25 * Math.cos(ang), by = 50 + 23.5 * Math.sin(ang);
      const chip = el('div', `bet ${s.state === 'allin' ? 'allin' : ''}`, el('span', 'chipdot'), el('span', '', fmt(s.bet)));
      chip.style.left = `${bx}%`; chip.style.top = `${by}%`;
      wrap.append(chip);
    }
    if (pos === t.button) {
      const da = ang + (n > 6 ? 0.26 : 0.34);
      const d = el('div', 'dealer', 'D');
      d.style.left = `${50 + 30 * Math.cos(da)}%`; d.style.top = `${50 + 29 * Math.sin(da)}%`;
      wrap.append(d);
    }
  });
  return wrap;
}

function describe(t, order) {
  const parts = order.filter((p) => t.seats[p] && t.seats[p].state !== 'empty').map((p) => {
    const s = t.seats[p];
    return `${p === t.heroPos ? 'You' : p}: ${s.state}${s.bet ? ` ${s.bet}bb in` : ''}`;
  });
  return `Poker table. ${parts.join('; ')}.`;
}

// Build a table state for a preflop spot.
// acts: [{ pos, kind: 'raise'|'call'|'allin'|'limp', amount }]. Everyone not acting before hero has folded.
export function preflopTable({ size, heroPos, stack, heroCards, acts = [], ante = 1, faceUp = {} }) {
  const order = TABLE_POSITIONS[size];
  const heroIdx = order.indexOf(heroPos);
  const seats = {};
  const actMap = Object.fromEntries(acts.map((a) => [a.pos, a]));
  let pot = ante; // big blind ante is dead money
  order.forEach((pos, i) => {
    const blind = pos === 'SB' ? 0.5 : pos === 'BB' ? 1 : 0;
    const a = actMap[pos];
    let state = 'waiting', bet = blind, tag = null, tagKind = null;
    if (a) {
      bet = a.kind === 'allin' ? stack - (pos === 'BB' ? ante : 0) : a.amount;
      state = a.kind === 'allin' ? 'allin' : 'active';
      tag = a.kind === 'allin' ? 'All-in' : a.kind === 'raise' ? `Raise ${a.amount}` : a.kind === 'call' ? 'Call' : 'Limp';
      tagKind = a.kind === 'call' || a.kind === 'limp' ? 'call' : 'raise';
    } else if (pos !== heroPos && i < heroIdx) { state = 'fold'; tag = 'Fold'; }
    else if (pos !== heroPos && blind && i > heroIdx) state = 'waiting';
    if (pos === heroPos) state = 'hero';
    if (state === 'fold' && blind) { /* blinds that folded leave their blind in the pot */ }
    const behind = stack - (pos === 'BB' ? ante : 0);
    seats[pos] = { state, bet: state === 'fold' ? 0 : bet, stack: Math.max(0, behind - (state === 'fold' ? blind : bet)), tag, tagKind, cards: pos === heroPos ? heroCards : faceUp[pos], faceUp: !!faceUp[pos] };
    if (state === 'fold') pot += blind;
  });
  return { size, heroPos, button: order.includes('BTN') ? 'BTN' : 'SB', seats, pot };
}

// Postflop / math spot: hero vs listed opponents, rest folded. Bets are this street only.
export function postflopTable({ size = 6, heroPos, players, board, pot, stack = 40, heroCards }) {
  const order = TABLE_POSITIONS[size];
  const seats = {};
  for (const pos of order) {
    const p = players[pos];
    if (pos === heroPos) seats[pos] = { state: 'hero', stack, cards: heroCards, bet: 0 };
    else if (p) seats[pos] = { state: p.allin ? 'allin' : 'active', stack: p.stack ?? stack, bet: p.bet || 0, tag: p.tag, tagKind: p.tagKind, cards: p.cards, faceUp: !!p.cards };
    else seats[pos] = { state: 'fold' };
  }
  return { size, heroPos, button: order.includes('BTN') ? 'BTN' : 'SB', seats, pot, board };
}
