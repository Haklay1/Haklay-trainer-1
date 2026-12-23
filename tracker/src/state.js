// Saved data, screen state and the small helpers every screen shares.
import { normalize, newBankroll, eventKey, results, playerBook } from './model.js';
import { money } from './export.js';

const KEY = 'st-data-v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
export const data = load() || { sessions: [] };
data.settings = { currency: '$', theme: 'system', breakEvery: 60, ...data.settings };
data.bankroll = { ...newBankroll(), ...data.bankroll };
data.players ||= []; // players imported from another app, with no session here
data.sessions = data.sessions.map(normalize);

export const app = { render() {}, rerender() {}, renderSheet() {}, saveFailed: false };
export const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); app.saveFailed = false; } catch { app.saveFailed = true; } };

export const ui = {
  tab: 'live', open: null, sheet: null, confirm: null, msg: '', search: '', pane: {}, pick: {},
  filter: { type: 'all', period: 'all', venue: '', tType: 'all' },
  exp: { type: 'all', period: 'all' }, grid: 'played', cell: null, scope: 'day', liveSum: false, startAnother: false, start: null,
};

export const cur = () => data.settings.currency;
export const M = (v, o) => money(v, cur(), o);
export const byId = (id) => data.sessions.find((s) => s.id === id);
export const eventOf = (s) => results(data.sessions.filter((x) => x.type === 'mtt' && eventKey(x) === eventKey(s)))[0];
export const live = () => data.sessions.filter((s) => s.status === 'live').sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
export const done = () => data.sessions.filter((s) => s.status === 'done').sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
export const venues = () => [...new Set(data.sessions.map((s) => s.venue).filter(Boolean))].sort();
export const book = () => playerBook(data.sessions, data.players);
export const sessionTitle = (s) => (s.name || (s.type === 'mtt' ? 'Tournament' : s.stakes ? `Cash ${s.stakes}` : 'Cash game')) + (s.day ? ` · ${s.day}` : '');
export const resultTitle = (r) => r.name || (r.type === 'mtt' ? r.venue || 'Tournament' : r.stakes ? `Cash ${r.stakes}` : 'Cash game');
export const toInput = (iso) => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
export const fromInput = (v) => (v ? new Date(v).toISOString() : null);
export const n = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : +v);
export const dur = (h) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
export const dateLabel = (iso) => {
  const d = new Date(iso), o = { weekday: 'short', month: 'short', day: 'numeric' };
  if (d.getFullYear() !== new Date().getFullYear()) { o.year = 'numeric'; delete o.weekday; }
  return d.toLocaleDateString('en-US', o);
};
export const tone = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
export const plural = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

// ---------- DOM helpers ----------
export const h = (tag, attrs = {}, ...kids) => {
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
export const opts = (list) => list.map((v) => ({ value: v, label: v }));
export const chips = (items, current, onPick, wrap = false) => h('div', { class: `chips${wrap ? ' wrap' : ''}` },
  items.map((it) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(Array.isArray(current) ? current.includes(it.value) : it.value === current), onclick: () => onPick(it.value) }, it.label)));
export const toggled = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
export const field = (label, input, hint) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), input, hint && h('span', { class: 'hint' }, hint));
export const group = (label, ...kids) => h('div', { class: 'wide' }, h('span', { class: 'lbl' }, label), kids);
export const numInput = (value, oninput, attrs = {}) => h('input', { type: 'number', inputmode: 'decimal', step: 'any', min: '0', value: value ?? '', oninput: (e) => oninput(e.target.value), ...attrs });
export const textInput = (value, oninput, attrs = {}) => h('input', { type: 'text', value: value ?? '', oninput: (e) => oninput(e.target.value), ...attrs });
export const area = (label, value, oninput, placeholder, rows = 2) => h('label', { class: 'field wide' }, h('span', { class: 'lbl' }, label),
  h('textarea', { rows, placeholder, oninput: (e) => oninput(e.target.value) }, value || ''));
export const timeInput = (value, oninput) => h('input', { type: 'datetime-local', value, oninput: (e) => oninput(e.target.value) });
export const tile = (label, value, cls = '') => h('div', { class: 'tile' }, h('small', {}, label), h('b', { class: cls }, value));
export const btn = (label, onclick, cls = '', attrs = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick, ...attrs }, label);
export const link = (label, onclick) => h('button', { type: 'button', class: 'linkbtn', onclick }, label);

// ---------- sheets and undo ----------
export function openSheet(sheet) {
  hideToast();
  const s = sheet.sid && byId(sheet.sid);
  ui.sheet = { before: s ? JSON.stringify(s) : null, ...sheet };
  ui.sheetConfirm = false;
  app.renderSheet(true);
}
export function closeSheet() { ui.sheet = null; app.renderSheet(); }

const toastRoot = document.getElementById('toast');
let toastTimer;
export const hideToast = () => toastRoot.replaceChildren();
export function toast(label, undo) {
  clearTimeout(toastTimer);
  toastRoot.replaceChildren(h('div', { class: 'toast', role: 'status' }, h('span', {}, label),
    undo ? h('button', { type: 'button', onclick: () => { hideToast(); undo(); } }, 'Undo') : null));
  toastTimer = setTimeout(hideToast, undo ? 7000 : 3000);
}
// Saves a change to one session and offers to put it back. before: the session as JSON, taken first.
export function commit(s, before, label) {
  save();
  closeSheet();
  app.rerender();
  toast(label, before && (() => {
    const i = data.sessions.findIndex((x) => x.id === s.id);
    if (i < 0) return;
    data.sessions[i] = { ...JSON.parse(before), notes: s.notes }; // notes typed since are kept
    save(); app.rerender();
  }));
}
export const change = (s, label, fn) => { const before = JSON.stringify(s); fn(); commit(s, before, label); };

export function applyTheme() {
  const t = data.settings.theme;
  if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
}
