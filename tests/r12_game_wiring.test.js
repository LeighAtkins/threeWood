import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { CUP_R, SIM_DT, createBall, flatWorld, stepBall } from '../src/core/ballSim.js';
import { createRunState } from '../src/core/relics.js';
import { CARDS } from '../src/core/cards.js';

test('cup event distinguishes center, widened rim, and softened lip', () => {
  const world = flatWorld('green');
  world.cup = { x: 0, z: 0, baseRadius: CUP_R, r: CUP_R * 1.28 };
  for (const [x, softened, expectedEdge] of [[0, false, false], [CUP_R * 1.1, false, true], [0, true, false]]) {
    const ball = Object.assign(createBall(x, 0, 0), { mode: 'roll' });
    const events = [];
    stepBall(ball, world, {}, SIM_DT, events, softened);
    assert.equal(events[0].type, 'holed');
    assert.equal(events[0].edgeSave, expectedEdge);
    assert.equal(events[0].lipSave, softened);
  }
});

test('ring magnet captures an outer ring once and credits both star bonuses', () => {
  const run = createRunState(1);
  run.relics.push('ringMagnet');
  const noop = () => {};
  const ring = { p: { x: 5, y: 0, z: 0 }, hit: false };
  const awards = [];
  const game = Object.assign(Object.create(Game.prototype), {
    round: { run }, ball: { x: 0, y: 0, z: 0, mode: 'air', vx: 1, vz: 0 }, shot: {},
    gimmicks: { ringsHit: () => [], rings: [ring], get ringsDone() { return ring.hit; }, highlightRings: noop },
    dog: { on: noop }, camper: { feel: noop }, effects: { strikeFlash: noop }, audio: { fanfare: noop },
    hud: { callout: noop }, award: (_, stars) => awards.push(stars),
  });
  game.checkRings();
  game.checkRings();
  assert.deepEqual(awards, [225, 750]);
  assert.equal(run.relicStats.byRelic.ringMagnet, 325);
  assert.equal(run.relicStats.triggersByRelic.ringMagnet, 1);
});

test('solo shop gives rerolls immediately and preserves a scheduled draft after a crate', () => {
  const run = createRunState(1);
  const round = { run, index: 3, pendingDraft: 2, shopNext: [] };
  let shop, draft, started = false;
  const game = Object.assign(Object.create(Game.prototype), {
    round, seed: 1, net: { shopStock: () => ({ items: [{ id: 'mysteryRelic', ...CARDS.mysteryRelic }], targets: [] }),
      buy: id => { round.shopNext.push(id); return true; } },
    hud: { showShop: args => { shop = args; }, showRelicDraft: args => { draft = args; }, setRelics() {} },
    audio: { tap() {} }, saveRoundProgress() {}, setState() {}, dip: fn => fn(),
    startHole: () => { started = true; },
  });
  game.openShop();
  assert.equal(shop.onBuy('relicReroll'), true);
  assert.equal(run.rerolls, 3);
  assert.equal(shop.onBuy('mysteryRelic'), true);
  assert.deepEqual(round.shopNext, []);
  assert.equal(draft.choices.length, 3);
  draft.onSkip();
  assert.equal(started, false);
  assert.equal(round.pendingDraft, 2);
  draft.onSkip();
  assert.equal(started, true);
  assert.deepEqual(run.holesDrafted, [2]);
  round.net = true;
  game.openShop();
  assert.deepEqual(shop.items, []);
  assert.equal(shop.onBuy('mysteryRelic'), false);
});
