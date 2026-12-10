import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RFI_SPOTS, SOURCES } from '../src/data/ranges.js';
import { parseRange, rangePercent, HAND_CLASSES } from '../src/engine/hands.js';

test('RFI ranges parse, stay near benchmark, and widen by position', () => {
  for (const spot of RFI_SPOTS) {
    for (const s of spot.sources) assert.ok(SOURCES[s], `unknown source ${s}`);
    let prev = 0;
    for (const r of spot.ranges) {
      const pct = rangePercent(new Set([...parseRange(r.range), ...parseRange(r.jam || '')]));
      assert.ok(Math.abs(pct - r.benchmarkPct) <= 3.5, `${spot.id} ${r.position}: ${pct.toFixed(1)} vs ${r.benchmarkPct}`);
      if (r.position !== 'SB') { assert.ok(pct >= prev, `${spot.id} ${r.position} narrower than previous`); prev = pct; }
    }
  }
});

test('push/fold data sane', () => {
  const d = JSON.parse(readFileSync(new URL('../src/data/pushfold-nash.json', import.meta.url)));
  const s = d.solutions['2-no-ante-10'];
  assert.ok(Math.abs(s.pushPct.SB - 58) < 2);
  assert.ok(Math.abs(s.callPct['BB vs SB'] - 37) < 2);
  const aa = HAND_CLASSES.indexOf('AA'), o72 = HAND_CLASSES.indexOf('72o');
  for (const e of Object.values(d.solutions)) for (const str of Object.values(e.push)) {
    assert.equal(str.length, 169);
    assert.equal(str[aa], 'a');
  }
  assert.equal(d.solutions['9-bb-ante-15'].push.UTG[o72], '0');
});
