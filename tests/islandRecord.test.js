import test from 'node:test';
import assert from 'node:assert/strict';
import { islandRecord, finishIslandRound } from '../src/core/islandRecord.js';

test('even par from older versions remains a target and can acquire hole scores on a tie', () => {
  assert.equal(islandRecord(null), null);
  assert.deepEqual(islandRecord(0), { score: 0, strokes: [] });
  const holes = [3, 5, 3].map(strokes => ({ strokes }));
  assert.deepEqual(finishIslandRound(0, 0, holes), { improved: false, record: { score: 0, strokes: [3, 5, 3] } });
});

test('hole targets come from one complete personal-best round', () => {
  const holes = [2, 4, 3].map(strokes => ({ strokes }));
  const first = finishIslandRound(null, -2, holes);
  assert.equal(first.improved, true);
  for (const score of [-2, 1]) {
    assert.deepEqual(finishIslandRound(first.record, score, [{ strokes: 1 }]), { improved: false, record: first.record });
  }
  assert.equal(finishIslandRound(first.record, -3, holes).record.score, -3);
});
