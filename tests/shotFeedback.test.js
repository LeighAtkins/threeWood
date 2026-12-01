import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';
import { CameraRig } from '../src/render/cameraRig.js';
import { Effects } from '../src/render/effects.js';

test('a bending shot has the same chase framing at 30, 60 and 120 Hz', () => {
  const targets = [30, 60, 120].map(fps => {
    const rig = new CameraRig(new PerspectiveCamera());
    const ball = { x: 30, y: 15, z: 5, vx: 25, vy: 3, vz: 0 };
    for (let i = 0; i < fps; i++) {
      if (i === fps / 2) ball.vz = 12;
      rig.chase(ball, 1 / fps);
    }
    return rig.wantPos;
  });
  for (const position of targets) assert.ok(position.distanceTo(targets[0]) < 1e-6);
});

test('only first ground contact marks the pitch and the mark fades', () => {
  const fx = new Effects(new Scene());
  fx.puff(4, 2, 3, 'green', 1, true);
  fx.puff(5, 2, 3, 'green', .5);
  fx.update(.03);
  assert.equal(fx.ripples.filter(r => r.visible).length, 1);
  assert.equal(fx.ripples[0].position.x, 4);
  fx.update(.6);
  fx.update(.01);
  assert.equal(fx.ripples[0].visible, false);
  fx.dispose();
});
