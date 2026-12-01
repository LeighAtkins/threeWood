import test from 'node:test';
import assert from 'node:assert/strict';
import { Color, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three';
import { aimTarget, buildWorld } from '../src/course/courseWorld.js';
import { designHole } from '../src/course/holeDesigner.js';
import { CameraRig } from '../src/render/cameraRig.js';
import { Effects } from '../src/render/effects.js';
import { buildScenery, updateScenery } from '../src/render/scenery.js';

for (const [w, h, minimum] of [[1280, 800, .20], [390, 844, .16]]) {
  test(`lakeside tee holds golfer size and upper-ring clearance at ${w}x${h}`, () => {
    const camera = new PerspectiveCamera(48, w / h, .3, 1600);
    const rig = new CameraRig(camera);
    const previous = globalThis.window;
    try {
      globalThis.window = { innerWidth: w, innerHeight: h };
      rig.setAspect(w / h);
    } finally {
      if (previous === undefined) delete globalThis.window;
      else globalThis.window = previous;
    }
    for (const seed of ['1', '4', '7']) {
      const world = buildWorld(designHole(seed, 6));
      rig.setWorld(world);
      const ball = new Vector3(world.tee.x, world.tee.y + .13, world.tee.z);
      const target = aimTarget(world, ball.x, ball.z);
      const dist = Math.hypot(target.x - ball.x, target.z - ball.z);
      const dx = (target.x - ball.x) / dist, dz = (target.z - ball.z) / dist;
      const feet = new Vector3(ball.x + dz * 1.45, world.tee.y, ball.z - dx * 1.45);
      rig.aim(ball, dx, dz, 180);
      rig.frameHuman(ball, dx, dz, { x: feet.x, y: feet.y, z: feet.z, scale: 1.78 });
      rig.cut();
      rig.update(1 / 60);
      camera.updateMatrixWorld();
      const foot = feet.clone().project(camera);
      const head = feet.clone().add(new Vector3(0, 1.78 * .96, 0)).project(camera);
      assert.ok((head.y - foot.y) / 2 >= minimum);
      assert.ok(foot.y >= -.68 && head.y < 1);
      if (w < h) {
        const ring = new Vector3(ball.x + dx * 90 - dz * 2.6, ball.y + 21,
          ball.z + dz * 90 + dx * 2.6).project(camera);
        assert.ok(ring.x > -.8 && ring.x < .15 && ring.y > .5 && ring.y < .9);
      }
    }
  });
}

test('both moving chevron strokes stay above the local tangent plane', () => {
  const fx = new Effects(new Scene());
  const world = {
    cup: { x: 5, z: 4 }, surfaceAt: () => 'green',
    heightAt: (x, z) => .02 * x * z + .08 * z,
    gradAt(x, z, g) { g[0] = .02 * z; g[1] = .02 * x + .08; },
  };
  fx.beads.layout(world, { x: 0, z: 0 });
  const { mesh } = fx.beads;
  assert.ok(mesh.count > 0);
  assert.equal(mesh.material.polygonOffset, true);
  assert.equal(mesh.material.polygonOffsetFactor, -2);
  assert.equal(mesh.material.polygonOffsetUnits, -2);
  const matrix = new Matrix4(), p = new Vector3();
  for (const time of [.3, 1.7]) {
    fx.beads.update(time);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const { x, y, z } = new Vector3().setFromMatrixPosition(matrix);
      assert.ok(Math.abs(y - world.heightAt(x, z) - .05) < 1e-5);
      const normal = new Vector3(-.02 * z, 1, -.02 * x - .08).normalize();
      assert.ok(p.setFromMatrixColumn(matrix, 1).normalize().dot(normal) > .99999);
      assert.ok(p.setFromMatrixColumn(matrix, 2).y < 0);
      const vertices = mesh.geometry.attributes.position;
      for (let j = 0; j < vertices.count; j++) {
        p.fromBufferAttribute(vertices, j).applyMatrix4(matrix);
        assert.ok(p.y > world.heightAt(p.x, p.z));
      }
    }
  }
  fx.dispose();
});

test('sky dome owns cloud cover in clear and overcast weather', () => {
  const scenery = buildScenery(buildWorld(designHole('4', 6)), { lowDetail: true });
  const { clouds } = scenery;
  const white = new Color(0xffffff);
  const sky = { night: 0, dim: 1, tint: white, lightDir: new Vector3(), lightColor: white,
    look: { horizon: white, cloud: white, cloudLit: white },
    uniforms: { uCover: { value: .7 } }, weather: { skyDarken: 0 } };
  const update = () => updateScenery(scenery, 1, .016, sky);
  for (const cover of [0, .775, 1, .5]) {
    sky.weather.cloudCover = cover;
    update();
    assert.equal(clouds.visible, false);
    assert.equal(clouds.children.length, 0);
    assert.equal(clouds.geometry, undefined);
  }
});
