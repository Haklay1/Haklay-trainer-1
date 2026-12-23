// Forms that slide up from the bottom. Each returns { title, content, onSave } for renderSheet.
import {
  newSession, uid, totals, results, eventKey, stageFor, nextDayLabel, nextFlightLabel, positions, playerKey, cashNow,
  KIND_LABEL, T_TYPES, MOODS, RATINGS, HAND_TAGS, PLAYER_TYPES, PLAYER_STYLES, ACTIONS, HAND_GRID,
} from './model.js';
import { fixed } from './export.js';
import {
  data, ui, app, save, M, byId, eventOf, venues, book, resultTitle, toInput, fromInput, n, dateLabel,
  h, opts, chips, toggled, field, group, numInput, textInput, area, timeInput, btn, closeSheet, commit,
} from './state.js';

const root = document.getElementById('sheet');
const again = () => app.renderSheet();
const fail = (sh, msg) => { sh.error = msg; again(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.sheet) closeSheet(); });

export function renderSheet(fresh = false) {
  const sh = ui.sheet;
  document.body.classList.toggle('sheet-open', !!sh);
  if (!sh) { root.replaceChildren(); return; }
  const y = fresh ? 0 : root.querySelector('.sheet')?.scrollTop || 0;
  const s = sh.sid ? byId(sh.sid) : null;
  const body = forms[sh.kind](sh, s);
  root.replaceChildren(h('div', { class: 'scrim', onclick: closeSheet }),
    h('div', { class: `sheet${fresh ? ' fresh' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': body.title },
      h('div', { class: 'sheethead' }, h('h3', {}, body.title), h('button', { type: 'button', class: 'back', onclick: closeSheet }, 'Cancel')),
      body.content,
      sh.error ? h('p', { class: 'note', role: 'alert' }, sh.error) : null,
      h('div', { class: 'controls' }, btn(body.saveLabel || 'Save', body.onSave), body.extra,
        sh.id && body.onDelete ? (ui.sheetConfirm ? btn('Confirm delete', body.onDelete, 'danger')
          : btn('Delete', () => { ui.sheetConfirm = true; again(); }, 'secondary')) : null)));
  const box = root.querySelector('.sheet');
  box.scrollTop = sh.error ? box.scrollHeight : y;
  if (fresh && body.focus) box.querySelector(body.focus)?.focus({ preventScroll: true });
}

const upsert = (list, sh, item) => {
  const i = sh.id ? list.findIndex((x) => x.id === sh.id) : -1;
  if (i >= 0) { list[i] = { ...list[i], ...item }; return list[i]; }
  const made = { id: uid(), at: new Date().toISOString(), ...item };
  list.push(made);
  return made;
};
const remover = (s, listName, sh, label) => () => { s[listName] = s[listName].filter((x) => x.id !== sh.id); commit(s, sh.before, `${label} deleted`); };
const timeField = (x) => (x.at ? field('Time', timeInput(toInput(x.at), (v) => { x.at = fromInput(v) || x.at; })) : null);
const keepTime = (x) => (x.at ? { at: x.at } : {});
const moodChips = (label, x, key) => group(label, chips(opts(MOODS), x[key], (v) => { x[key] = x[key] === v ? '' : v; again(); }, true));
const ratingChips = (x) => group('How did it go?', chips(opts(RATINGS), x.ratings, (v) => { x.ratings = toggled(x.ratings, v); again(); }, true));
const tTypeChips = (x) => group('Tournament type', chips(Object.entries(T_TYPES).map(([value, label]) => ({ value, label })), x.tType, (v) => { x.tType = v; again(); }, true));

function money(sh, s) {
  const m = sh.m;
  const kinds = (s.type === 'mtt' ? ['buyin', 'reentry', 'rebuy', 'addon', 'bounty', 'prize'] : ['buyin', 'topup', 'cashout']).concat('expense');
  if (m.kind && !kinds.includes(m.kind)) kinds.push(m.kind);
  return {
    title: sh.id ? 'Edit entry' : KIND_LABEL[m.kind], focus: '.bignum',
    content: h('div', { class: 'formgrid' },
      h('div', { class: 'wide' }, chips(kinds.map((k) => ({ value: k, label: KIND_LABEL[k] })), m.kind, (v) => { m.kind = v; again(); }, true)),
      field('Amount', numInput(m.amount, (v) => (m.amount = v), { class: 'bignum' })),
      field('Note', textInput(m.note, (v) => (m.note = v), { placeholder: m.kind === 'expense' ? 'Travel, food, dealer tips' : 'Optional' })),
      sh.id ? timeField(m) : null),
    onSave: () => {
      if (!(n(m.amount) > 0)) return fail(sh, 'Enter an amount.');
      upsert(s.money, sh, { kind: m.kind, amount: n(m.amount), note: (m.note || '').trim(), ...keepTime(m) });
      commit(s, sh.before, `${KIND_LABEL[m.kind]} ${M(n(m.amount))} saved`);
    },
    onDelete: remover(s, 'money', sh, 'Entry'),
  };
}

function stack(sh, s) {
  const x = sh.x, cash = s.type === 'cash';
  const say = () => (n(x.chips) && n(x.bb) ? `${fixed(x.chips / x.bb, 1)} big blinds` : '');
  const show = () => { root.querySelector('.bbshow').textContent = say(); };
  return {
    title: sh.id ? 'Edit stack' : 'Stack update', focus: '.bignum',
    content: h('div', { class: 'formgrid' },
      field(cash ? `Stack in ${data.settings.currency || 'money'}` : 'Chips', numInput(x.chips, (v) => { x.chips = v; show(); }, { class: 'bignum' })),
      field('Big blind', numInput(x.bb, (v) => { x.bb = v; show(); })),
      cash ? null : [field('Level', numInput(x.level, (v) => (x.level = v), { step: '1' })), field('Players left', numInput(x.left, (v) => (x.left = v), { step: '1' })), field('Average stack', numInput(x.avg, (v) => (x.avg = v)))],
      h('p', { class: 'bbshow mono wide' }, say()),
      sh.id ? timeField(x) : null),
    onSave: () => {
      if (n(x.chips) == null) return fail(sh, cash ? 'Enter your stack.' : 'Enter your chip count.');
      upsert(s.stacks, sh, { chips: n(x.chips), bb: n(x.bb), level: n(x.level), left: n(x.left), avg: n(x.avg), ...keepTime(x) });
      commit(s, sh.before, 'Stack saved');
    },
    onDelete: remover(s, 'stacks', sh, 'Stack'),
  };
}

function hand(sh, s) {
  const x = sh.x;
  const pos = positions(s.table.size);
  if (x.pos && !pos.includes(x.pos)) pos.unshift(x.pos);
  return {
    title: sh.review ? 'Review hand' : sh.id ? 'Edit hand note' : 'Hand note',
    content: h('div', { class: 'formgrid' },
      group('Your position', chips(opts(pos), x.pos, (v) => { x.pos = x.pos === v ? '' : v; again(); }, true)),
      field('Your cards', textInput(x.cards, (v) => (x.cards = v), { placeholder: 'e.g. AQs or Ah Qh', autocomplete: 'off' })),
      field('Stack (bb)', numInput(x.stackBB, (v) => (x.stackBB = v))),
      area('What happened', x.text, (v) => (x.text = v), 'e.g. CO opens 2.2bb, I 3-bet 7bb from BTN, CO jams 25bb, I fold', 3),
      s.type === 'cash' ? field('Won or lost (optional)', h('input', { type: 'number', step: 'any', value: x.result ?? '', oninput: (e) => (x.result = e.target.value) }), 'Use a minus sign for a loss') : null,
      group('Spot', chips(opts(HAND_TAGS), x.tags || [], (v) => { x.tags = toggled(x.tags || [], v); again(); }, true)),
      sh.review ? null : h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: x.flag, onchange: (e) => { x.flag = e.target.checked; again(); } }), 'Flag to review later'),
      sh.review || x.lesson ? area('Takeaway', x.lesson, (v) => (x.lesson = v), 'What would you do next time?') : null,
      sh.id ? timeField(x) : null),
    saveLabel: sh.review ? 'Save as reviewed' : 'Save',
    onSave: () => {
      if (!x.pos && !(x.cards || '').trim() && !(x.text || '').trim()) return fail(sh, 'Add a position, your cards or a line on what happened.');
      upsert(s.hands, sh, { pos: x.pos || '', cards: (x.cards || '').trim(), stackBB: n(x.stackBB), text: (x.text || '').trim(), result: n(x.result),
        tags: x.tags || [], flag: !!x.flag || !!sh.review, reviewed: sh.review ? true : !!x.reviewed, lesson: (x.lesson || '').trim(), ...keepTime(x) });
      commit(s, sh.before, 'Hand note saved');
    },
    onDelete: remover(s, 'hands', sh, 'Hand note'),
  };
}

// One hand from the hand-by-hand log.
function log(sh, s) {
  const x = sh.x;
  const pos = positions(s.table.size);
  if (x.pos && !pos.includes(x.pos)) pos.unshift(x.pos);
  const list = HAND_GRID.flat();
  return {
    title: 'Edit logged hand',
    content: h('div', { class: 'formgrid' },
      group('Position', chips(opts(pos), x.pos, (v) => { x.pos = x.pos === v ? '' : v; again(); }, true)),
      group('Action', chips(opts(ACTIONS), x.action, (v) => { x.action = v; again(); }, true)),
      field('Your cards', h('select', { onchange: (e) => (x.hand = e.target.value || null) }, h('option', { value: '' }, 'Not noted'),
        list.map((c) => h('option', { value: c, selected: c === x.hand }, c)))),
      field('Villain showed', textInput(x.villain, (v) => (x.villain = v), { placeholder: 'e.g. KQs', autocomplete: 'off' })),
      group('Result', chips(opts(['Won', 'Lost', 'Chopped']), x.result, (v) => { x.result = x.result === v ? null : v; again(); })),
      s.type === 'cash' ? field('Amount won or lost', numInput(x.amount, (v) => (x.amount = v))) : null,
      field('Note', textInput(x.note, (v) => (x.note = v)))),
    onSave: () => {
      upsert(s.log, sh, { pos: x.pos, action: x.action, hand: x.hand, villain: (x.villain || '').trim(), result: x.result, amount: n(x.amount), note: (x.note || '').trim() });
      commit(s, sh.before, 'Hand saved');
    },
    onDelete: remover(s, 'log', sh, 'Hand'),
  };
}

// A player note. With a seat it also puts the player on the table map.
function player(sh, s) {
  const x = sh.x;
  const known = book();
  const match = () => known.find((p) => p.key === playerKey(x.name));
  const past = match()?.notes.filter((q) => q.id !== sh.id && q.note).slice(0, 3) || [];
  const seated = s && sh.id && s.table.seats[x.seat] === sh.id;
  const list = s ? s.players : data.players;
  return {
    title: sh.id ? 'Edit player' : x.seat ? `Seat ${x.seat}` : 'Player note',
    content: h('div', { class: 'formgrid' },
      field('Name or description', h('input', { type: 'text', value: x.name, list: 'players', placeholder: 'e.g. Grey hoodie', autocomplete: 'off',
        // Redrawn while typing, never on leaving the box: that would swallow the tap that left it.
        oninput: (e) => {
          const was = match(); x.name = e.target.value; const m = match();
          if (m === was) return;
          if (m && !x.type) x.type = m.type;
          again(); const el = root.querySelector('input[list=players]'); el.focus(); el.setSelectionRange(x.name.length, x.name.length);
        } })),
      h('datalist', { id: 'players' }, known.map((p) => h('option', { value: p.name }))),
      s ? field('Seat', numInput(x.seat, (v) => (x.seat = v), { step: '1', max: s.table.size })) : null,
      group('Type', chips(opts(PLAYER_TYPES), x.type, (v) => { x.type = x.type === v ? '' : v; again(); }, true)),
      group('Traits', chips(opts([...new Set([...PLAYER_STYLES, ...(x.styles || [])])]), x.styles || [], (v) => { x.styles = toggled(x.styles || [], v); again(); }, true)),
      area('Note', x.note, (v) => (x.note = v), 'e.g. Limps from early position, folds to 3-bets, overbets the river when strong', 3),
      past.length ? group('What you noted before', past.map((q) => h('p', { class: 'pastnote' }, h('small', {}, dateLabel(q.at)), q.note))) : null,
      sh.id ? timeField(x) : null),
    extra: seated ? btn('Left the table', () => { delete s.table.seats[x.seat]; commit(s, sh.before, `Seat ${x.seat} is open`); }, 'secondary') : null,
    onSave: () => {
      const seat = n(x.seat);
      const name = (x.name || '').trim() || (seat && s ? `Seat ${seat}, ${s.venue || dateLabel(s.start)}` : '');
      if (!name) return fail(sh, 'Give the player a name, a description or a seat so you can find the note later.');
      if (s && seat != null && (seat < 1 || seat > s.table.size)) return fail(sh, `This table has seats 1 to ${s.table.size}.`);
      const made = upsert(list, sh, { name, seat: seat == null ? '' : String(seat), type: x.type || '', styles: x.styles || [], note: (x.note || '').trim(), ...keepTime(x) });
      if (!s) { save(); closeSheet(); return app.rerender(); }
      if (s.status === 'live') {
        for (const [k, id] of Object.entries(s.table.seats)) if (id === made.id) delete s.table.seats[k];
        if (seat && (!sh.id || seated || sh.seat)) { s.table.seats[seat] = made.id; if (s.table.me === seat) s.table.me = null; }
      }
      commit(s, sh.before, `${name} saved`);
    },
    onDelete: () => {
      if (!s) { data.players = data.players.filter((p) => p.id !== sh.id); save(); closeSheet(); return app.rerender(); }
      for (const [k, id] of Object.entries(s.table.seats)) if (id === sh.id) delete s.table.seats[k];
      remover(s, 'players', sh, 'Player note')();
    },
  };
}

function breakSheet(sh, s) {
  const x = sh.x;
  return {
    title: 'Edit break',
    content: h('div', { class: 'formgrid' },
      field('Started', timeInput(toInput(x.start), (v) => (x.start = fromInput(v) || x.start))),
      x.end ? field('Ended', timeInput(toInput(x.end), (v) => (x.end = fromInput(v) || x.end))) : null),
    onSave: () => {
      if (x.end && x.end < x.start) return fail(sh, 'The break ends before it starts.');
      s.breaks[sh.index] = { start: x.start, end: x.end };
      commit(s, sh.before, 'Break saved');
    },
    onDelete: () => { s.breaks.splice(sh.index, 1); commit(s, sh.before, 'Break deleted'); },
  };
}

const OUTCOMES = [{ value: 'busted', label: 'Busted' }, { value: 'bagged', label: 'Bagged chips' }, { value: 'cashed', label: 'Finished in the money' }];

function end(sh, s) {
  const x = sh.x;
  const mtt = s.type === 'mtt';
  const r = mtt ? eventOf(s) : null;
  const t = totals(s);
  const now = mtt ? null : cashNow(s);
  return {
    title: mtt ? 'End this day' : 'Cash out',
    content: h('div', { class: 'formgrid' },
      mtt ? h('div', { class: 'wide' }, chips(OUTCOMES, x.outcome, (v) => { x.outcome = v; again(); }, true)) : null,
      mtt && x.outcome === 'bagged' ? [
        field('Chips bagged', numInput(x.bagged, (v) => (x.bagged = v), { class: 'bignum' })),
        h('p', { class: 'hint wide' }, 'The tournament stays open. Start the next day, or play another flight, from the Live tab.')] : null,
      mtt && x.outcome === 'cashed' ? field('Prize', numInput(x.amount, (v) => (x.amount = v), { class: 'bignum' }), 'Without bounties') : null,
      mtt && x.outcome !== 'bagged' && s.tType !== 'standard' ? field('Bounties not logged yet', numInput(x.bounty, (v) => (x.bounty = v)), r.ret ? `Already logged: ${M(r.ret)}` : null) : null,
      mtt && x.outcome !== 'bagged' ? [
        field('Finish place', numInput(x.finish, (v) => (x.finish = v), { step: '1' })),
        field('Total entries', numInput(x.field, (v) => (x.field = v), { step: '1' }), 'Across all flights')] : null,
      mtt ? null : field('Cash-out amount', numInput(x.amount, (v) => (x.amount = v), { class: 'bignum' }), now != null ? `Last stack: ${M(now + t.cost - t.ret)}` : null),
      field('Ended at', timeInput(x.end, (v) => (x.end = v))),
      h('p', { class: 'hint wide' }, `You are in for ${M(mtt ? r.cost : t.cost)}${mtt && r.sessions.length > 1 ? ' across all days and flights' : ''}.`),
      moodChips('How do you feel now?', x, 'moodEnd'), ratingChips(x),
      area('Session notes', x.notes, (v) => (x.notes = v), 'What went well, what to work on')),
    saveLabel: mtt ? 'End day' : 'End session',
    onSave: () => {
      const at = fromInput(x.end) || new Date().toISOString();
      if (Date.parse(at) < Date.parse(s.start) - 60000) return fail(sh, 'The end time is before the start time.');
      if (mtt && !x.outcome) return fail(sh, 'Pick how the day ended: busted, bagged or in the money.');
      if (mtt && x.outcome === 'bagged' && !(n(x.bagged) > 0)) return fail(sh, 'Enter the chips you bagged.');
      if (mtt && x.outcome === 'cashed' && !(n(x.amount) > 0)) return fail(sh, 'Enter your prize.');
      if (!mtt && n(x.amount) == null) return fail(sh, 'Enter what you cashed out, 0 if you lost it all.');
      const add = (kind, v) => { if (n(v) > 0) s.money.push({ id: uid(), kind, amount: n(v), at, note: '' }); };
      if (mtt) {
        s.outcome = x.outcome;
        if (x.outcome === 'bagged') s.bagged = n(x.bagged);
        else { s.finish = n(x.finish); s.field = n(x.field); add('bounty', x.bounty); }
        if (x.outcome === 'cashed') add('prize', x.amount);
      } else add('cashout', x.amount);
      for (const b of s.breaks) if (!b.end) b.end = at;
      Object.assign(s, { end: at, status: 'done', moodEnd: x.moodEnd, ratings: x.ratings, notes: x.notes });
      ui.tab = 'sessions'; ui.open = s.id; ui.toTop = true;
      commit(s, sh.before, 'Session ended');
    },
  };
}

// Pick a tournament back up: the next day from a bag, or another starting flight.
function next(sh) {
  const r = results(data.sessions).find((q) => q.id === sh.event);
  const day = sh.stage === 'day';
  const x = (sh.x ||= { day: day ? nextDayLabel(r) : nextFlightLabel(r), amount: r.buyIn || '', moodStart: '' });
  return {
    title: day ? 'Start the next day' : 'Play another flight',
    content: h('div', { class: 'formgrid' },
      h('p', { class: 'wide lede' }, `${resultTitle(r)}${r.venue && r.name ? `, ${r.venue}` : ''}. In for ${M(r.cost)} so far.${r.bag != null ? ` Best bag: ${r.bag.toLocaleString()}.` : ''}`),
      field(day ? 'Day' : 'Flight', textInput(x.day, (v) => (x.day = v))),
      day ? null : field('Re-entry cost', numInput(x.amount, (v) => (x.amount = v))),
      moodChips('How do you feel?', x, 'moodStart')),
    saveLabel: day ? 'Start day' : 'Start flight',
    onSave: () => {
      for (const q of r.sessions) q.eventId = r.id;
      const f = r.first;
      const s = newSession({ type: 'mtt', venue: r.venue, name: r.name, buyIn: r.buyIn, entryKind: 'reentry', entry: day ? 0 : n(x.amount) ?? 0,
        tType: f.tType, eventId: r.id, day: x.day.trim(), stage: sh.stage, moodStart: x.moodStart });
      s.table.size = f.table.size;
      if (day) s.stacks.push({ id: uid(), at: s.start, chips: r.bag, bb: null, level: null });
      data.sessions.push(s);
      save(); closeSheet(); ui.tab = 'live'; ui.open = null; app.render();
    },
  };
}

// Edit a session's details, or add one you already played.
function details(sh, s) {
  sh.x ||= s
    ? { ...s, link: s.eventId ? eventKey(s) : '', bb: s.bb ?? '', buyIn: s.buyIn || '', start: toInput(s.start), end: toInput(s.end), field: s.field ?? '', finish: s.finish ?? '', bagged: s.bagged ?? '', size: s.table.size, ratings: [...s.ratings] }
    : { type: 'mtt', venue: '', name: '', stakes: '1/3', bb: '3', buyIn: '', rebuys: '', addons: '', ret: '', start: '', end: '', field: '', finish: '', notes: '',
      tType: 'standard', day: '', link: '', outcome: '', bagged: '', moodStart: '', moodEnd: '', ratings: [] };
  const x = sh.x;
  const mtt = x.type === 'mtt';
  const others = mtt ? results(data.sessions).filter((r) => r.type === 'mtt' && r.sessions.some((q) => q !== s)).reverse().slice(0, 30) : [];
  const pickEvent = (v) => {
    x.link = v;
    const r = others.find((q) => q.id === v);
    if (r) { x.name ||= r.name; x.venue ||= r.venue; x.tType = r.tType; }
    again();
  };
  return {
    title: s ? 'Edit session' : 'Add a past session',
    content: h('div', { class: 'formgrid' },
      h('div', { class: 'wide' }, chips([{ value: 'mtt', label: 'Tournament' }, { value: 'cash', label: 'Cash game' }], x.type, (v) => { x.type = v; again(); })),
      field('Venue', textInput(x.venue, (v) => (x.venue = v), { list: 'venues2', autocomplete: 'off' })),
      h('datalist', { id: 'venues2' }, venues().map((v) => h('option', { value: v }))),
      field(mtt ? 'Tournament name' : 'Game', textInput(x.name, (v) => (x.name = v))),
      mtt ? [tTypeChips(x),
        field('Day or flight', textInput(x.day, (v) => (x.day = v), { placeholder: 'e.g. Day 1A, Day 2' }), 'Leave empty for a one-day event'),
        others.length ? field('Same event as', h('select', { onchange: (e) => pickEvent(e.target.value) }, h('option', { value: '' }, 'On its own'),
          others.map((r) => h('option', { value: r.id, selected: r.id === x.link }, `${resultTitle(r)}, ${dateLabel(r.start)}`))), 'Joins its days and flights') : null]
        : [field('Stakes', textInput(x.stakes, (v) => (x.stakes = v), { placeholder: 'e.g. 1/3' })), field('Big blind', numInput(x.bb, (v) => (x.bb = v)))],
      field('Started', timeInput(x.start, (v) => (x.start = v))),
      field('Ended', timeInput(x.end, (v) => (x.end = v))),
      s ? field(mtt ? 'Usual re-entry cost' : 'Usual top-up', numInput(x.buyIn, (v) => (x.buyIn = v)), 'Edit buy-ins and payouts in the session\u2019s list') : [
        field('Buy-in', numInput(x.buyIn, (v) => (x.buyIn = v)), mtt && x.day ? '0 if you played on from a bag' : null),
        field(mtt ? 'Re-entries (total cost)' : 'Top-ups (total)', numInput(x.rebuys, (v) => (x.rebuys = v))),
        mtt ? field('Add-ons (total)', numInput(x.addons, (v) => (x.addons = v))) : null,
        mtt ? null : field('Cash-out', numInput(x.ret, (v) => (x.ret = v)))],
      mtt ? group('How it ended', chips(OUTCOMES, x.outcome, (v) => { x.outcome = x.outcome === v ? '' : v; again(); }, true)) : null,
      mtt && x.outcome === 'bagged' ? field('Chips bagged', numInput(x.bagged, (v) => (x.bagged = v))) : null,
      mtt && !s && x.outcome === 'cashed' ? field('Prize', numInput(x.ret, (v) => (x.ret = v))) : null,
      mtt && !s && x.tType !== 'standard' ? field('Bounties', numInput(x.bounty, (v) => (x.bounty = v))) : null,
      mtt && x.outcome !== 'bagged' ? [field('Finish place', numInput(x.finish, (v) => (x.finish = v), { step: '1' })),
        field('Total entries', numInput(x.field, (v) => (x.field = v), { step: '1' }))] : null,
      moodChips('Mood at the start', x, 'moodStart'), moodChips('Mood at the end', x, 'moodEnd'), ratingChips(x),
      area('Notes', x.notes, (v) => (x.notes = v), '')),
    saveLabel: s ? 'Save' : 'Add session',
    onSave: () => {
      const start = fromInput(x.start), endAt = fromInput(x.end);
      if (!start) return fail(sh, 'Enter when the session started.');
      if (!endAt && s?.status !== 'live') return fail(sh, 'Enter when the session ended.');
      if (endAt && Date.parse(endAt) < Date.parse(start)) return fail(sh, 'The end time is before the start time.');
      if (mtt && x.outcome === 'bagged' && !(n(x.bagged) > 0)) return fail(sh, 'Enter the chips you bagged.');
      if (mtt && !s && x.outcome === 'cashed' && !(n(x.ret) > 0)) return fail(sh, 'Enter your prize.');
      const day = mtt ? (x.day || '').trim() : '';
      const common = { type: x.type, venue: (x.venue || '').trim(), name: (x.name || '').trim(), stakes: mtt ? '' : (x.stakes || '').trim(), bb: mtt ? null : n(x.bb),
        tType: x.tType, day, stage: stageFor(day), eventId: null, outcome: mtt ? x.outcome || null : null, bagged: mtt && x.outcome === 'bagged' ? n(x.bagged) : null,
        field: mtt ? n(x.field) : null, finish: mtt ? n(x.finish) : null, moodStart: x.moodStart, moodEnd: x.moodEnd, ratings: x.ratings, notes: x.notes || '' };
      const joined = mtt && x.link ? others.find((r) => r.id === x.link) : null;
      if (joined) { for (const q of joined.sessions) q.eventId = joined.id; common.eventId = joined.id; }
      else if (s?.eventId) common.eventId = uid(); // taken out of its event
      if (s) {
        Object.assign(s, common, { buyIn: n(x.buyIn) ?? 0, start, end: endAt });
        if (endAt) s.status = 'done';
        return commit(s, null, 'Session saved');
      }
      const made = newSession({ ...common, buyIn: n(x.buyIn) ?? 0, start, status: 'done' });
      made.end = endAt;
      const add = (kind, v, at) => { if (n(v) > 0) made.money.push({ id: uid(), kind, amount: n(v), at, note: '' }); };
      add(mtt ? 'reentry' : 'topup', x.rebuys, start);
      if (mtt) { add('addon', x.addons, start); add('bounty', x.tType === 'standard' ? 0 : x.bounty, endAt); if (x.outcome === 'cashed') add('prize', x.ret, endAt); } else add('cashout', x.ret, endAt);
      data.sessions.push(made);
      ui.tab = 'sessions'; ui.open = made.id;
      save(); closeSheet(); app.render();
    },
  };
}

function bankMove(sh) {
  const x = sh.x;
  return {
    title: sh.id ? 'Edit entry' : 'Deposit or withdraw', focus: '.bignum',
    content: h('div', { class: 'formgrid' },
      h('div', { class: 'wide' }, chips([{ value: 'deposit', label: 'Deposit' }, { value: 'withdraw', label: 'Withdraw' }], x.kind, (v) => { x.kind = v; again(); })),
      field('Amount', numInput(x.amount, (v) => (x.amount = v), { class: 'bignum' })),
      field('Note', textInput(x.note, (v) => (x.note = v), { placeholder: 'Optional' })),
      sh.id ? timeField(x) : null),
    onSave: () => {
      if (!(n(x.amount) > 0)) return fail(sh, 'Enter an amount.');
      upsert(data.bankroll.tx, sh, { kind: x.kind, amount: n(x.amount), note: (x.note || '').trim(), ...keepTime(x) });
      save(); closeSheet(); app.rerender();
    },
    onDelete: () => { data.bankroll.tx = data.bankroll.tx.filter((t) => t.id !== sh.id); save(); closeSheet(); app.rerender(); },
  };
}

function bankSetup(sh) {
  const b = data.bankroll;
  const x = (sh.x ||= { start: b.start ?? '', since: toInput(b.since || new Date().toISOString()), target: b.goal?.target ?? '', label: b.goal?.label || '',
    stopLoss: b.stopLoss ?? '', stopWin: b.stopWin ?? '', mttMax: b.mttMax ?? '', ruleCash: b.ruleCash, ruleMtt: b.ruleMtt });
  const num = (label, key, hint) => field(label, numInput(x[key], (v) => (x[key] = v)), hint);
  return {
    title: 'Bankroll settings',
    content: h('div', { class: 'formgrid' },
      num('Starting bankroll', 'start'),
      field('As of', timeInput(x.since, (v) => (x.since = v)), 'Sessions from this time on are added to it'),
      num('Goal (optional)', 'target'), field('Goal name', textInput(x.label, (v) => (x.label = v), { placeholder: 'e.g. Main event seat' })),
      num('Buy-ins for tournaments', 'ruleMtt', 'How many you want behind you'), num('Buy-ins for cash', 'ruleCash', 'How many you want behind you'),
      num('Cash stop-loss', 'stopLoss', 'Warns when you are down this much'), num('Cash stop-win', 'stopWin', 'Warns when you are up this much'),
      num('Most to spend on one tournament', 'mttMax', 'Warns when re-entries reach it')),
    onSave: () => {
      const start = x.start === '' ? null : n(x.start);
      Object.assign(b, { start, since: start == null ? null : fromInput(x.since), goal: n(x.target) > 0 ? { target: n(x.target), label: x.label.trim() } : null,
        stopLoss: n(x.stopLoss), stopWin: n(x.stopWin), mttMax: n(x.mttMax), ruleCash: n(x.ruleCash) || 20, ruleMtt: n(x.ruleMtt) || 100 });
      save(); closeSheet(); app.rerender();
    },
  };
}

const forms = { money, stack, hand, log, player, break: breakSheet, end, next, details, bankMove, bankSetup };

