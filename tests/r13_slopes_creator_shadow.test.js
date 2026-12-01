import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Matrix4, Mesh, MeshBasicMaterial, Scene, Vector3 } from 'three';
import { Effects } from '../src/render/effects.js';
import { updateCreatorContactShadow } from '../src/render/camper.js';

test('gentle cross-slopes retain a readable downhill cue between ball and cup', t => {
  const fx = new Effects(new Scene());
  t.after(() => fx.dispose());
  const { beads } = fx;
  const matrix = new Matrix4();
  const point = new Vector3(), scale = new Vector3();
  beads.mesh.geometry.computeBoundingBox();
  const size = beads.mesh.geometry.boundingBox.getSize(new Vector3());
  assert.ok(Math.abs(size.x - .34) < 1e-6 && Math.abs(size.z - .105) < 1e-6);
  assert.equal(beads.mesh.material.opacity, .94);
  for (const feet of [7, 14, 21]) {
    const distance = feet * .3048;
    const world = { cup: { x: 0, z: distance }, surfaceAt: () => 'green',
      heightAt: x => x * .01, gradAt(x, z, g) { g[0] = .01; g[1] = 0; } };
    beads.layout(world, { x: 0, z: 0 });
    for (const time of [0, .5, 1]) {
      beads.update(time);
      let interior = 0;
      for (let i = 0; i < beads.mesh.count; i++) {
        beads.mesh.getMatrixAt(i, matrix);
        point.setFromMatrixPosition(matrix);
        scale.setFromMatrixScale(matrix);
        assert.ok(scale.x >= .80 && size.x * scale.x >= .30 && size.x * scale.x <= .42);
        assert.ok(Math.abs(point.y - world.heightAt(point.x) - .05) < 1e-6);
        if (Math.abs(point.x) <= 1.2 && point.z >= .55 && point.z <= distance - .40) {
          assert.ok(new Vector3(0, 0, 1).transformDirection(matrix).x < -.99);
          interior++;
        }
      }
      assert.ok(interior > 0, feet + '-foot putt has a downhill cue clear of both endpoints');
    }
  }
});

test('Creator shadow stays on the turf and gradually softens as the character lifts', () => {
  const caster = new Group();
  const shadow = new Mesh(undefined, new MeshBasicMaterial({ opacity: .62, depthWrite: false }));
  const world = { heightAt: x => 2 + .1 * x };
  caster.position.set(4, 2.4, -6);
  let previous = Infinity;
  for (const lift of [0, .01, .25, .5]) {
    caster.position.y = 2.4 + lift;
    updateCreatorContactShadow(shadow, caster, world, true);
    assert.deepEqual(shadow.position.toArray(), [4, 2.4 + .015, -6]);
    assert.equal(shadow.visible, true);
    assert.ok(shadow.rotation.z > 0);
    assert.equal(shadow.material.polygonOffset, true);
    const alpha = .78 * shadow.material.opacity;
    if (!lift) assert.ok(alpha >= .36 && alpha <= .42);
    assert.ok(alpha > 0 && alpha < previous);
    previous = alpha;
  }
  updateCreatorContactShadow(shadow, caster, world, false);
  assert.equal(shadow.material.opacity, .62);
  assert.equal(shadow.material.polygonOffset, false);
});
