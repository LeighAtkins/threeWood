import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { CameraRig } from '../src/render/cameraRig.js';
import { Effects } from '../src/render/effects.js';
import { BALL_R } from '../src/core/ballSim.js';

test('portrait tee parallax keeps both bends and the straight landing in view', () => {
  const rig = new CameraRig(new PerspectiveCamera(64, 390 / 844, .3, 1600));
  rig.camera.setViewOffset(390, 844, 0, 844 * .15, 390, 844);
  const tee = new Vector3(), ball = new Vector3(0, BALL_R, 0);
  const golfer = { x: 0, y: 0, z: -1.45, scale: 1.78 };
  for (const [archetype, z] of [['straight', 0], ['doglegL', 40], ['doglegR', -40], ['cape', 32], ['lakeside', -35]]) {
    const cup = new Vector3(220, 6, z);
    const spec = { archetype, green: cup, water: archetype === 'lakeside' ? [{ x: 85, z }] : [] };
    rig.setWorld({ trees: [], heightAt: () => 0, tee, cup, spec });
    rig.aim(ball, 1, 0, 150);
    assert.ok(z === 0 ? rig.wantPos.z > .5 : rig.wantPos.z * z < 0);
    rig.frameHuman(ball, 1, 0, golfer);
    const landingX = rig.ndc(150, 0, 0).x;
    assert.ok(Math.abs(landingX) <= .9);
    assert.ok(Math.abs(rig.ndc(0, BALL_R, 0).x - landingX) > .06);
    const flag = rig.ndc(cup.x, cup.y + 4.1, cup.z);
    assert.ok(Math.abs(flag.x) <= .9 && flag.y <= .76001);
  }
});

test('address keeps the visible crest of a lofted tee approach above the golfer', () => {
  const ball = new Vector3(0, BALL_R, 0);
  const cup = new Vector3(108, 2, 0), crown = new Vector3(30, 23, 0);
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    const portrait = w < h;
    const rig = new CameraRig(new PerspectiveCamera(portrait ? 64 : 48, w / h, .3, 1600));
    rig.portrait = portrait;
    rig.camera.setViewOffset(w, h, 0, h * (portrait ? .15 : .1), w, h);
    rig.setWorld({ tee: ball, cup, spec: { par: 3, archetype: 'island' },
      trees: [], heightAt: () => 0 });
    rig.aim(ball, 1, 0, 108, { landing: cup, arcCrown: crown });
    rig.frameHuman(ball, 1, 0, { x: 0, y: 0, z: -1.45, scale: 1.78 });
    assert.ok(rig.ndc(crown.x, crown.y, crown.z).y <= .93);
    assert.ok(rig.ndc(0, 0, -1.45).y >= -.68);
    assert.ok(rig.ndc(0, 1.71, -1.45).y - rig.ndc(0, 0, -1.45).y >= .30);
  }
});

test('aim mask persists through preview refresh and the snow disc follows contact', () => {
  const scene = new Scene();
  const fx = new Effects(scene);
  fx.setAimVisible(false);
  fx.showAim([0, 0, 0, 3, 2, 0], 3, 0, 0, 10);
  for (const ribbon of [fx.aimArc, fx.aimOutline]) {
    assert.equal(ribbon.material.visible, false);
    assert.equal(ribbon.material.depthTest, true);
    assert.equal(ribbon.line.position.y, .08);
  }
  fx.setAimVisible(true);
  assert.equal(fx.ring.material.visible, true);
  assert.equal(fx.ghost.visible, false);
  fx.setBallContrast({ x: 2, y: 5 + BALL_R, z: 3 }, true);
  assert.deepEqual(fx.ballContrast.position.toArray(), [2, 5.012, 3]);
  fx.setBallContrast(null, false);
  assert.equal(fx.ballContrast.visible, false);
  fx.dispose();
  assert.equal(scene.children.length, 0);
});
