import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, PerspectiveCamera, Group, Vector3 } from 'three';
import { Game } from '../src/game.js';
import { createRunState, pickRelicChoices, RELICS } from '../src/core/relics.js';
import { WeatherSystem } from '../src/render/weather.js';
import { Dog } from '../src/play/dog.js';

test('ring offers follow the remaining itinerary and preserve the unrestricted draft', () => {
  const offers = context => pickRelicChoices([], 42, 100, context).map(item => item.id);
  const all = offers();
  assert.ok(all.includes('ringMagnet'));
  assert.ok(Object.values(RELICS).every(item => item.hint));
  for (const remainingGimmicks of [[], new Set(['bullseye'])]) {
    assert.deepEqual(offers({ remainingGimmicks }).sort(), all.filter(id => !['ringSeeker', 'ringMagnet'].includes(id)).sort());
  }
  assert.deepEqual(offers({ remainingGimmicks: new Set(['rings']) }), all);
});

test('Cocoa pays once for a happy, bonded, treated or newly petted dog', () => {
  for (const dog of [{ isHappy: () => true }, { mood: 'happy' }, { bondLevel: 2 },
    { getTreatBuff: () => ({ active: true }) }, {}]) {
    const run = createRunState(1);
    run.relics.push('campfireCocoa');
    const game = Object.assign(Object.create(Game.prototype), {
      round: { index: 0, run }, state: 'aim', dog, awards: [], saveRoundProgress() {},
      award(label, points) { this.awards.push(points); },
    });
    game.payCocoa();
    assert.equal(game.awards.length, Object.keys(dog).length ? 1 : 0);
    game.warmKuri();
    game.payCocoa();
    assert.deepEqual(game.awards, [150]);
    assert.equal(run.cocoaHole, 0);
    assert.equal(run.relicStats.triggersByRelic.campfireCocoa, 1);
  }
});

test('camp clears active storm layers and lightning until the next hole', () => {
  const weather = new WeatherSystem(new Scene());
  weather.setWeather('storm', { immediate: true });
  weather.state.lightningFlash = 1;
  weather.splashes.visible = true;
  assert.ok(weather.layers[0].visible);
  weather.calmForCamp();
  weather.update(120);
  assert.equal(weather.state.rain, 0);
  assert.equal(weather.state.lightningFlash, 0);
  assert.equal(weather.state.skyDarken, 0);
  assert.equal(weather.splashes.visible, false);
  assert.equal(weather.layers[0].visible, false);
  weather.forHole('parkland', 3, 0, { forcedRain: true });
  assert.ok(weather.layers[0].visible);
});

for (const interaction of ['pet', 'treat']) {
  test(`tee ${interaction} keeps Kuri out of the shot as play resumes`, t => {
    t.mock.method(globalThis, 'setTimeout', () => 0);
    const previous = globalThis.document;
    globalThis.document = { createElement: () => ({ style: {}, classList: { add() {}, toggle() {} }, remove() {} }) };
    t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
    const camera = new PerspectiveCamera(64, 390 / 844, .1, 100);
    camera.position.set(-7, 3, 0);
    camera.lookAt(0, .5, 0);
    camera.updateMatrixWorld();
    const golfer = new Group();
    golfer.position.z = -1.45;
    const tee = { x: 0, z: 0 };
    const dog = new Dog({ camper: { group: golfer }, camera, scene: new Scene(), hud: { root: { insertBefore() {} } },
      sky: { night: 0 }, net: {}, camp: { dog: true, stats: {} }, audio: {}, state: 'aim', onTee: true, aimAngle: 0,
      ball: tee, round: { index: 2 }, world: { tee, cup: { x: 20, z: 0 }, heightAt: () => 0,
        surfaceAt: () => 'tee', waterLevelAt: () => -1 } });
    t.after(() => dog.dispose());
    dog.atHole();
    const safe = dog.pos.clone();
    if (interaction === 'pet') assert.ok(dog.pet());
    else assert.ok(dog.giveTreat(golfer.position, new Vector3(1, 0, 0)));
    for (let i = 0; !dog.rewardHold && i < 400; i++) dog.update(1 / 60);
    assert.ok(dog.rewardHold > 0);
    const distance = dog.pos.distanceTo(golfer.position);
    if (interaction === 'pet') {
      assert.ok(distance >= 1.05 && distance <= 1.2);
      assert.ok(dog.pos.z < golfer.position.z);
    } else {
      assert.ok(dog.getTreatBuff().active);
      assert.ok(dog.pos.distanceTo(safe) < .4);
    }
    assert.ok(Math.hypot(dog.pos.x, dog.pos.z) > 2);
    dog.g.state = 'swing';
    for (let i = 0; i < 150; i++) dog.update(1 / 60);
    assert.ok(dog.pos.distanceTo(safe) <= (interaction === 'pet' ? .1 : .4));
  });
}

test('Spin Doctor boosts wedge backspin and credits the first clean green bounce once', () => {
  const run = createRunState(1);
  run.relics.push('spinDoctor');
  const game = Object.assign(Object.create(Game.prototype), {
    round: { run }, relicMods: { spinMul: 1.4 }, ball: { back: .4 },
    shot: { events: [], spinApproach: true }, effects: { puff() {} }, audio: { bounce() {} },
    hints: { spin: 4 }, boing() {},
  });
  assert.equal(game.approachSpinMultiplier({ id: 'sw' }), 1.4);
  assert.equal(game.approachSpinMultiplier({ id: 'driver' }), 1);
  for (const type of ['land', 'bounce', 'bounce']) game.handleBallEvent({ type, surface: 'green', speed: 15 });
  assert.equal(run.relicStats.triggersByRelic.spinDoctor, 1);
  game.shot = { events: ['tree'], spinApproach: true };
  for (const type of ['land', 'bounce']) game.handleBallEvent({ type, surface: 'green', speed: 15 });
  assert.equal(run.relicStats.triggersByRelic.spinDoctor, 1);
});
