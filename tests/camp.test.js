import test from 'node:test';
import assert from 'node:assert/strict';
import { Color, Group } from 'three';
import { gradePot, Nabe } from '../src/play/nabe.js';
import { simulateStone, throwFromFlick } from '../src/play/skip.js';
import { loadCamp, bump } from '../src/core/camp.js';

test('hot pot: three cooked is a star; a steady simmer two; two wild kinds three', () => {
  assert.equal(gradePot({ cooked: 2, kinds: 3, simmer: 1, boils: 0 }), 0);
  assert.equal(gradePot({ cooked: 3, kinds: 0, simmer: 0.2, boils: 3 }), 1);
  assert.equal(gradePot({ cooked: 5, kinds: 1, simmer: 0.7, boils: 1 }), 2);
  assert.equal(gradePot({ cooked: 5, kinds: 2, simmer: 0.7, boils: 0 }), 3);
});

test('clubhouse cooking keeps its pantry and plated meal separate from a round and room', () => {
  const round = { fishTotal: 1, basket: { golden: 2 } };
  const nabe = Object.assign(Object.create(Nabe.prototype), {
    g: { round, audio: {}, net: { active: true, potAdd: assert.fail, potEat: assert.fail } },
    practice: true, active: true, time: 8, inBand: 6, boils: 0, heat: 0.6,
    pieces: [], added: {}, ingredientModels: new Map(), group: new Group(), dish: new Group(), ladle: new Group(),
    brothMat: { color: new Color() }, servedBroth: { color: new Color() },
  });
  nabe.add('tofu', 'another player');
  nabe.friendStir(0.2);
  assert.equal(nabe.pieces.length, 0);
  assert.equal(nabe.heat, 0.6);
  for (const kind of ['fish', 'shiitake', 'glowcap']) nabe.add(kind);
  assert.equal(nabe.pieces.length, 3);
  nabe.cooking = true;
  assert.equal(nabe.eat(), undefined);
  for (const piece of nabe.pieces) piece.cook = 1;
  assert.equal(nabe.eat().stars, 3);
  assert.equal(nabe.eat(), undefined);
  assert.ok(nabe.pieces.every(piece => piece.mesh.parent === nabe.dish));
  assert.deepEqual(round, { fishTotal: 1, basket: { golden: 2 } });
});

test('stones: a lazy flick plops, a quick straight one skims, a crooked one less', () => {
  const lazy = simulateStone(throwFromFlick(0, -80, 400)).skips;
  const quick = simulateStone(throwFromFlick(0, -300, 120)).skips;
  const crooked = simulateStone(throwFromFlick(150, -300, 120)).skips;
  assert.equal(lazy, 0);
  assert.ok(quick >= 8, `quick flick: ${quick}`);
  assert.ok(crooked < quick && crooked >= 3, `crooked: ${crooked}`);
});

test('camp: the dog and the new outfits survive a reload', () => {
  const camp = loadCamp({ look: {}, made: true, dog: true, unlocked: ['trail'], stats: {} });
  assert.equal(camp.dog, true);
  assert.deepEqual(bump(camp, 'nabe').map((o) => o.id), ['hanten']);
  assert.deepEqual(bump(camp, 'pets', 15).map((o) => o.id), ['walker']);
});

test('seeds: only letters, digits and dashes get in', async () => {
  const { cleanSeed, generateSeed } = await import('../src/core/rng.js');
  const fresh = generateSeed();
  assert.equal(cleanSeed(fresh), fresh);
  assert.equal(cleanSeed('DAILY-2026-10-09'), 'DAILY-2026-10-09');
  assert.equal(cleanSeed('<img src=x onerror=alert(1)>'), null);
  assert.equal(cleanSeed('A"B'), null);
  assert.equal(cleanSeed({ toString: () => 'X' }), null);
  assert.equal(cleanSeed('A'.repeat(40)), null);
});
