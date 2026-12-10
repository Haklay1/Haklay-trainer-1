import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseCards } from '../src/engine/cards.js';
import { nutsOn, boardTexture } from '../src/engine/describe.js';

globalThis.fetch = async (url) => ({ json: async () => JSON.parse(await readFile(fileURLToPath(url), 'utf8')) });
const { loadData } = await import('../src/trainer/strategy.js');
const { DRILLS } = await import('../src/trainer/drills.js');
await loadData();

test('every drill generates and grades', () => {
  for (const table of [9, 8, 6]) {
    const settings = { table, stacks: [15, 25, 40, 60] };
    for (const [id, d] of Object.entries(DRILLS)) {
      for (let i = 0; i < 12; i++) {
        const q = d.make(settings);
        if (q.kind === 'builder') {
          const exact = q.grade(new Set(q.spot.target));
          assert.ok(exact.correct && exact.score === 1, 'builder exact');
          assert.ok(!q.grade(new Set()).correct, 'builder empty');
          continue;
        }
        assert.ok(q.options.length >= 2, id);
        assert.equal(new Set(q.options.map((o) => o.id)).size, q.options.length, `${id} duplicate options`);
        const g = q.grade(q.options[0].id);
        assert.ok(g.correctIds.every((c) => q.options.some((o) => o.id === c)), `${id}: answer ${g.correctIds} not among options ${q.options.map((o) => o.id)}`);
        const right = q.grade(g.correctIds[0]);
        assert.ok(right.correct, `${id}: correct answer graded wrong`);
      }
    }
  }
});

test('nuts and texture', () => {
  assert.equal(nutsOn(parseCards('AsKsQs'))[0].description, 'Royal flush');
  assert.equal(nutsOn(parseCards('2c7d9h'))[0].description, 'Three Nines');
  assert.equal(nutsOn(parseCards('2c7d7h'))[0].description, 'Four Sevens');
  assert.equal(boardTexture(parseCards('2c7d9h')).label, 'Rainbow, disconnected');
  assert.equal(boardTexture(parseCards('8c9cTh')).label, 'Two-tone, connected');
  assert.equal(boardTexture(parseCards('Ac2c3c')).label, 'Monotone, connected');
  assert.equal(boardTexture(parseCards('KhKd4s')).label, 'Rainbow, paired');
});

test('seeded drills replay identically', async () => {
  const { withSeed } = await import('../src/trainer/seed.js');
  const settings = { table: 9, stacks: [15, 25, 40, 60] };
  for (const [id, d] of Object.entries(DRILLS)) {
    const a = withSeed(12345, () => d.make(settings)), b = withSeed(12345, () => d.make(settings));
    assert.equal(a.prompt, b.prompt, id);
    assert.deepEqual(a.options.map((o) => o.id), b.options.map((o) => o.id), id);
    assert.deepEqual(JSON.stringify(a.scene || a.spot.title), JSON.stringify(b.scene || b.spot.title), id);
  }
});
