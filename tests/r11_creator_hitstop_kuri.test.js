import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { Game } from '../src/game.js';
import { Dog } from '../src/play/dog.js';
import { buildWorld } from '../src/course/courseWorld.js';
import { designHole } from '../src/course/holeDesigner.js';
import { buildScenery } from '../src/render/scenery.js';

test('creator hides the attached ground cover and restores it on exit', () => {
  const scenery = buildScenery(buildWorld(designHole('4', 6)), { lowDetail: true });
  const game = Object.assign(Object.create(Game.prototype), { scenery, state: 'creator' });
  assert.equal(scenery.groundCover.parent, scenery.group);
  game.updateCreatorVisibility();
  assert.equal(scenery.groundCover.visible, false);
  game.state = 'aim';
  game.updateCreatorVisibility();
  assert.equal(scenery.groundCover.visible, true);
});

test('pure strike holds the follow clock and club angle through the last frozen physics frame', () => {
  let angle;
  const game = Object.assign(Object.create(Game.prototype), {
    state: 'flight', hitStop: .08, follow: { t: 0 }, camera: { position: new Vector3() },
    ball: new Vector3(), world: { cup: { x: 20, z: 0 } }, shot: {}, plan: {},
    camper: { look: {}, group: new Group() },
    clubRig: { setProportions() {}, pose(f, dx, dz, theta) { angle = theta; } },
  });
  game.updateClub(.01);
  assert.equal(game.follow.t, 0);
  for (const dt of [.05, .03, Number.EPSILON]) {
    if (!game.hitStop) break;
    game.updateFlight(dt);
    game.updateClub(dt);
    assert.equal(game.follow.t, 0);
    assert.equal(angle, 0);
  }
  assert.equal(game.hitStop, 0);
  game.heldImpactFrame = false;
  game.updateClub(.016);
  assert.equal(game.follow.t, .016);
  assert.ok(angle > 0);
});

function dogFor(game) {
  return Object.assign(Object.create(Dog.prototype), { g: game, group: new Group(),
    pos: new Vector3(), _v: new Vector3(), model: { update(dt, pose) { this.pose = pose; } },
    endInteraction() {}, dropStick() {}, say() {} });
}

test('pitching summary camp snaps Kuri across the moat to her dry seated spot', () => {
  const world = { tee: { x: -55, z: 0 }, cup: { x: 0, z: 0 }, heightAt: () => 2,
    surfaceAt: x => x < -23 ? 'fairway' : 'water' };
  const game = Object.assign(Object.create(Game.prototype), { world, state: 'summary',
    camp: { dog: true }, campsite: new Group(), scenery: { placed: [] }, grill: { start() {} },
    setCampPose() {}, net: { campfire() {} }, weather: { getState: () => ({}) } });
  const dog = game.dog = dogFor(game);
  game.pitchCamp();
  const expected = game.campsite.localToWorld(new Vector3(1, 0, -.55));
  assert.equal(world.surfaceAt(expected.x, expected.z), 'fairway');
  assert.deepEqual(dog.pos, expected);
  assert.deepEqual(dog.group.position, expected);
  assert.equal(dog.group.visible && dog.placed, true);
  assert.equal(dog.model.pose, 'sit');
});

test('portrait tee keeps Kuri outside the aim corridor and clear of the right marker and screen edge', () => {
  const camera = new PerspectiveCamera(64, 390 / 844, .1, 100);
  camera.position.set(-7, 3, 0);
  camera.lookAt(0, .5, 0);
  camera.updateMatrixWorld();
  const world = { tee: { x: 0, z: 0 }, cup: { x: 50, z: 0 },
    heightAt: () => .2, surfaceAt: () => 'fairway' };
  const dog = dogFor({ world, camera, camp: { dog: true } });
  for (const wet of [false, true]) {
    world.surfaceAt = x => wet && x === 2.4 ? 'water' : 'fairway';
    dog.atHole();
    const { x, y, z } = dog.pos;
    assert.ok(z > 1.2 && x > 1.5);
    assert.ok(Math.hypot(x - .3, z - 1.6) > 1.5);
    assert.equal(world.surfaceAt(x, z), 'fairway');
    assert.equal(y, world.heightAt(x, z));
    const screenX = dog.pos.clone().project(camera).x;
    assert.ok(screenX > 0 && screenX < .8);
  }
});
