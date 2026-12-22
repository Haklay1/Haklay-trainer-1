// Charts drawn as plain SVG and HTML.
import { fixed } from './export.js';
import { h, M, tone } from './state.js';

// Line chart with a crosshair and a tooltip. points: [{ x, y, tip }]
export function lineChart(points, { fmt, zero }) {
  // Drawn at the width it will show at, so labels stay at their real size on a phone.
  const W = Math.round(Math.min(680, Math.max(300, document.getElementById('main').clientWidth - 30))), H = Math.round(W < 480 ? 190 : 230), L = 58, R = 14, T = 14, B = 10;
  const ys = points.map((p) => p.y);
  let lo = Math.min(...ys, zero ? 0 : Infinity), hi = Math.max(...ys, zero ? 0 : -Infinity);
  if (hi === lo) hi = lo + 1;
  const padY = (hi - lo) * 0.06; hi += padY; if (lo < 0 || !zero) lo -= padY;
  const X = (i) => L + (points.length === 1 ? 0 : (i * (W - L - R)) / (points.length - 1));
  const Y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const ticks = [hi - padY, lo < 0 ? 0 : null, lo + (lo < 0 || !zero ? padY : 0)]
    .filter((v) => v != null && (!v || !zero || Math.abs(Y(v) - Y(0)) > 14)); // labels must not run into the zero line's

  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'chart'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', points.map((p) => p.tip).join('; '));
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  svg.innerHTML = `${[...new Set(ticks)].map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="${v === 0 ? 'zero' : 'grid'}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="ax">${fmt(v).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`).join('')}
    <path d="${d}" class="ln"/><circle cx="${X(points.length - 1)}" cy="${Y(points.at(-1).y)}" r="4.5" class="end"/>
    <line class="xh" y1="${T}" y2="${H - B}" x1="0" x2="0" visibility="hidden"/><circle class="hov" r="5" visibility="hidden"/>`;
  const tipEl = h('div', { class: 'tip', hidden: true });
  const box = h('div', { class: 'chartbox' }, svg, tipEl);
  const show = (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = points.length === 1 ? 0 : Math.max(0, Math.min(points.length - 1, Math.round(((px - L) / (W - L - R)) * (points.length - 1))));
    const xh = svg.querySelector('.xh'), hov = svg.querySelector('.hov');
    xh.setAttribute('x1', X(i)); xh.setAttribute('x2', X(i)); xh.setAttribute('visibility', 'visible');
    hov.setAttribute('cx', X(i)); hov.setAttribute('cy', Y(points[i].y)); hov.setAttribute('visibility', 'visible');
    tipEl.hidden = false; tipEl.textContent = points[i].tip;
    const left = (X(i) / W) * r.width;
    tipEl.style.left = `${Math.min(Math.max(left, 90), r.width - 90)}px`;
  };
  const hide = () => { tipEl.hidden = true; svg.querySelectorAll('.xh,.hov').forEach((el) => el.setAttribute('visibility', 'hidden')); };
  svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show); svg.addEventListener('pointerleave', hide);
  return box;
}

// Win/loss bars: length is the size of the result, color and sign say which way.
export function barPanel(title, rows, hint) {
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.profit)));
  return h('div', { class: 'panel' }, h('h3', {}, title), h('div', { class: 'brows' }, rows.map((r) =>
    h('div', { class: 'brow', title: `${r.label || r.key}: ${M(r.profit, { sign: true })} over ${r.count} played, ${fixed(r.hours)} hours` },
      h('span', { class: 'bl' }, r.label || r.key),
      h('span', { class: 'bt' }, h('span', { class: `bf ${r.profit < 0 ? 'neg' : 'pos'}`, style: `width:${Math.max(2, (100 * Math.abs(r.profit)) / max)}%` })),
      h('span', { class: 'bv' }, h('b', { class: tone(r.profit) }, M(r.profit, { sign: true })), ` · ${r.count}`)))),
  hint ? h('p', { class: 'hint' }, hint) : null);
}
