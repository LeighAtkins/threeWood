import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Effects } from '../src/render/effects.js';
import { Forage } from '../src/play/forage.js';

test('aim clears the stance and slope arrows flow down the gradient', () => {
  const fx = new Effects(new THREE.Scene());
  const points = [0, 0, 0, 1, 1, 0, 3, 3, 0];
  fx.showAim(points, 3, 0, 0, 12);
  for (const line of [fx.aimArc, fx.aimOutline]) {
    assert.ok(Math.abs(line.pos[0] - 1.4) < 1e-6);
    assert.ok(Math.abs(line.pos[1] - 1.4) < 1e-6);
  }
  const world = { cup: { x: 5, z: 0 }, surfaceAt: () => 'green',
    gradAt: (x, z, g) => { g[0] = 0.05; g[1] = 0; }, heightAt: x => 0.05 * x };
  fx.beads.layout(world, { x: 0, z: 0 });
  assert.ok(fx.beads.mesh.count > 0);
  fx.beads.update(0.1);
  const matrix = new THREE.Matrix4();
  fx.beads.mesh.getMatrixAt(0, matrix);
  const heading = new THREE.Vector3(0, 0, 1).transformDirection(matrix);
  assert.ok(heading.x < -0.99 && heading.y < 0);
  fx.dispose();
});

test('distant finds stay unmarked while boosted pickup reaches them and awards bonus stars', () => {
  const forage = Object.create(Forage.prototype);
  const it = { x: 48, z: 0, kind: 'golden', id: 1, mesh: { rotation: {} }, mark: { style: {} } };
  const awards = [];
  forage.g = { ball: { x: 0, z: 0 }, state: 'aim', round: { index: 0 }, time: 0,
    audio: { tap() {} }, hud: { callout() {} }, net: { happen() {} },
    award: (name, stars) => awards.push(stars), earn() {}, saveRoundProgress() {} };
  forage.items = [it];
  forage.group = {};
  forage.chip = { classList: { toggle() {} } };
  forage.screen = () => ({ x: 100, y: 100 });
  forage.paintChip = () => {};
  assert.equal(forage.checkPickup(100, 100), false);
  forage.update(0, true);
  assert.equal(it.mark.style.display, 'none');
  forage.g.ball.x = 25;
  forage.update(0);
  assert.equal(it.mark.style.display, 'block');
  assert.ok(it.mark.style.opacity > 0 && it.mark.style.opacity < 0.85);
  forage.g.ball.x = 0;
  assert.equal(forage.checkPickup(100, 100), true);
  assert.deepEqual(awards, [150]);
  assert.equal(forage.basket.golden, 1);
});
