import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { CameraRig } from '../src/render/cameraRig.js';

for (const [w, h] of [[1280, 800], [390, 844]]) {
  test(`elevated island flag and golfer fit at ${w}x${h}`, () => {
    const rig = new CameraRig(new PerspectiveCamera(48, w / h, .3, 1600));
    const oldWindow = globalThis.window;
    try {
      globalThis.window = { innerWidth: w, innerHeight: h };
      rig.setAspect(w / h);
    } finally {
      if (oldWindow === undefined) delete globalThis.window;
      else globalThis.window = oldWindow;
    }
    const ball = new Vector3(0, .13, 0);
    const golfer = { x: 0, y: 0, z: -1.45, scale: 1.78 };
    const cup = new Vector3(95, 16, 0);
    rig.setWorld({ trees: [], heightAt: () => 0, cup });
    rig.aim(ball, 1, 0, 95);
    rig.frameHuman(ball, 1, 0, golfer);
    assert.ok(rig.ndc(95, 20.1, 0).y <= (w < h ? .76001 : .72001));
    assert.ok(rig.ndc(0, 0, -1.45).y >= -.68);
    const addressDistance = rig.wantPos.distanceTo(ball);
    rig.aim(ball, 1, 0, 95, { swingZoom: 1 });
    rig.frameHuman(ball, 1, 0, golfer);
    assert.ok(rig.wantPos.distanceTo(ball) < addressDistance);
    const pos = new Vector3(1, 0, 0);
    rig.aim(ball, 1, 0, 95, { dogFocus: { camperPos: golfer, pos, weight: 1 } });
    rig.frameHuman(ball, 1, 0, golfer);
    assert.ok(Math.abs(rig.wantPos.y - 1.35) < 1e-8);
    for (const subject of [golfer, pos]) assert.ok(Math.abs(rig.ndc(subject.x, .8, subject.z).x) < .85);
  });
}
