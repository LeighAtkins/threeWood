import test from 'node:test';
import assert from 'node:assert/strict';
import { activeSynergies, draftOpportunities, rollRelicDraft } from '../src/core/relics.js';
import { designHole } from '../src/course/holeDesigner.js';

test('putting-lane draft contains a course pick and distinct playstyles across reloads', () => {
  const state = { relics: ['windWhisperer'], seen: [] };
  const opportunities = draftOpportunities(designHole('LANE', 2), 'water');
  const context = { opportunities, remainingGimmicks: [] };
  for (let seed = 0; seed < 60; seed++) {
    const draw = rollRelicDraft(seed, 0, state, 3, 0, context);
    assert.ok(['magneticLip', 'goldenPutter'].includes(draw[0].id));
    assert.equal(draw[0].opportunity, opportunities[draw[0].id]);
    assert.ok(activeSynergies([...state.relics, draw[1].id]).length > 0);
    assert.equal(new Set(draw.map(r => r.tags[0])).size, 3);
    const discarded = draw.map(r => r.id);
    const saved = { ...state, excluded: discarded, seen: discarded };
    const fresh = rollRelicDraft(seed, 0, saved, 3, 1, context);
    assert.ok(fresh.every(r => !discarded.includes(r.id)));
    assert.deepEqual(fresh, rollRelicDraft(seed, 0, JSON.parse(JSON.stringify(saved)), 3, 1, context));
  }
});

test('course tips respect water type, terrain and actual ring placement', () => {
  const layout = { green: {}, water: [{}], bunkers: [], par: 4 };
  assert.deepEqual(draftOpportunities(layout, 'lava'), {});
  const tips = draftOpportunities({ ...layout, gimmick: { kind: 'rings' } }, 'water');
  assert.deepEqual(Object.keys(tips).sort(), ['bouncyCork', 'ringMagnet']);
});
