// Progress stored in this browser (localStorage). Safe when storage is blocked.
// - per drill: counts, last 30 results, per-spot tags   (key hl-progress-v1, unchanged)
// - meta: answer counter, hand history, spaced-repetition queue   (key hl-meta-v1)
const KEY = 'hl-progress-v1';
const META = 'hl-meta-v1';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch { return d; } };
let data = load(KEY, {});
let meta = load(META, { total: 0, history: [], review: {} });
const persist = () => {
  try { localStorage.setItem(KEY, JSON.stringify(data)); localStorage.setItem(META, JSON.stringify(meta)); } catch {}
};

// Spaced repetition: a missed hand comes back after 3 answers, then 12, then 40 once you get
// it right each time. A miss sends it back to the start; three right answers in a row retire it.
const GAPS = [3, 12, 40];
const HISTORY_MAX = 600;

// item: { seed, settings, prompt, answer, headline, reviewKey }
export function record(drillId, correct, tags = [], item = null) {
  const d = (data[drillId] ||= { n: 0, c: 0, recent: [], tags: {} });
  d.n++; if (correct) d.c++;
  d.recent.push(correct ? 1 : 0); if (d.recent.length > 30) d.recent.shift();
  for (const t of tags) { const s = (d.tags[t] ||= { n: 0, c: 0 }); s.n++; if (correct) s.c++; }
  meta.total++;
  if (item) {
    meta.history.push({ t: Date.now(), drill: drillId, correct, tags, seed: item.seed, settings: item.settings, prompt: item.prompt, answer: item.answer, headline: item.headline, review: !!item.reviewKey });
    if (meta.history.length > HISTORY_MAX) meta.history.splice(0, meta.history.length - HISTORY_MAX);
    const key = item.reviewKey || `${drillId}:${item.seed}`;
    const r = meta.review[key];
    if (r) {
      if (correct) {
        r.box++;
        if (r.box > GAPS.length) delete meta.review[key];
        else r.due = meta.total + GAPS[r.box - 1];
      } else { r.box = 1; r.due = meta.total + GAPS[0]; r.misses++; }
    } else if (!correct) {
      meta.review[key] = { key, drill: drillId, seed: item.seed, settings: item.settings, prompt: item.prompt, box: 1, due: meta.total + GAPS[0], misses: 1, t: Date.now() };
    }
  }
  persist();
}

// Next review item: for one drill, only if due; with drill = null, the earliest of all.
export function nextReview(drillId) {
  const items = Object.values(meta.review).filter((r) => (drillId ? r.drill === drillId && r.due <= meta.total : true));
  items.sort((a, b) => a.due - b.due);
  return items[0] || null;
}
export const reviewCount = () => Object.keys(meta.review).length;
export const history = () => meta.history;

export function stats(drillId) {
  const d = data[drillId];
  if (!d) return { n: 0, accuracy: null, recent: null };
  const recentAcc = d.recent.length ? d.recent.reduce((a, b) => a + b, 0) / d.recent.length : null;
  return { n: d.n, accuracy: d.c / d.n, recent: recentAcc, tags: d.tags };
}

// Weakest tagged spots across all drills (at least 4 attempts).
export function weakSpots(titles, limit = 3) {
  const rows = [];
  for (const [id, d] of Object.entries(data)) for (const [t, s] of Object.entries(d.tags || {})) {
    if (s.n >= 4) rows.push({ drill: titles[id] || id, drillId: id, tag: t, n: s.n, acc: s.c / s.n });
  }
  return rows.sort((a, b) => a.acc - b.acc).slice(0, limit).filter((r) => r.acc < 0.85);
}

export function reset() { data = {}; meta = { total: 0, history: [], review: {} }; persist(); }

// Backup: a JSON text the viewer copies, and pastes back on another device.
export function exportText(extra = {}) {
  return JSON.stringify({ app: 'holdem-lab', version: 1, exported: new Date().toString(), progress: data, meta, ...extra });
}
export function importText(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('That text is not a Hold\'em Lab backup. Copy the whole backup, from the first { to the last }.'); }
  if (!obj || obj.app !== 'holdem-lab' || typeof obj.progress !== 'object') throw new Error('That text is not a Hold\'em Lab backup.');
  data = obj.progress || {};
  meta = { total: 0, history: [], review: {}, ...(obj.meta || {}) };
  persist();
  return obj;
}
