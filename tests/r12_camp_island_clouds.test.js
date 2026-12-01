import test from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, PerspectiveCamera } from 'three';
import { BIOMES } from '../src/course/biomes.js';
import { buildWorld } from '../src/course/courseWorld.js';
import { designHole } from '../src/course/holeDesigner.js';
import { CameraRig } from '../src/render/cameraRig.js';
import { Grill } from '../src/render/grill.js';
import { buildScenery, disposeGroup } from '../src/render/scenery.js';

test('camp selection clears the orbit around trees and scaled rocks', () => {
  const world = {
    cup: { x: 0, z: 0 }, tee: { x: -60, z: 0 },
    heightAt: () => 0, surfaceAt: () => 'rough', trees: [],
  };
  const first = Grill.place(world);
  const tree = { x: first.x, z: first.z + 6, cr: 2 };
  world.trees.push(tree);
  const second = Grill.place(world);
  const rock = { x: second.x, z: second.z + 8, r: 2, scale: 2, type: 'prop' };
  let cleared;
  world.clearCampArea = (x, z) => { cleared = { x, z }; };
  const spot = Grill.place(world, [rock]);
  assert.deepEqual(spot, cleared);
  assert.ok(Math.hypot(spot.x - tree.x, spot.z - tree.z) > 5.2 + tree.cr);
  assert.ok(Math.hypot(spot.x - rock.x, spot.z - rock.z) > 5.2 + rock.r * rock.scale);
  const rig = new CameraRig(new PerspectiveCamera());
  rig.setWorld({ trees: [] }, [{ ...rock, y: 0, h: 2 }]);
  assert.equal(rig.clearLine(rock.x - 5, 1, rock.z, rock.x + 5, 1, rock.z), false);
});

test('camp clearing hides baked desert dressing and restores it when camp moves', () => {
  const world = buildWorld(designHole('COVE-76', 9, { biome: 'desert' }));
  const scenery = buildScenery(world, { lowDetail: true });
  try {
    const prop = scenery.placed.find(p => p.type === 'prop');
    const positions = scenery.group.getObjectByName('props').geometry.attributes.position.array;
    const original = positions.slice();
    scenery.clearCampArea(prop.x, prop.z);
    assert.ok(positions.some((n, i) => n !== original[i]));
    const cover = scenery.groundCover.children.find(mesh => mesh.count);
    const matrix = new Matrix4();
    cover.getMatrixAt(0, matrix);
    const pose = matrix.clone();
    scenery.clearCampArea(matrix.elements[12], matrix.elements[14]);
    cover.getMatrixAt(0, matrix);
    assert.equal(matrix.getMaxScaleOnAxis(), 0);
    scenery.clearCampArea(1e5, 1e5);
    cover.getMatrixAt(0, matrix);
    assert.deepEqual(matrix.elements, pose.elements);
    assert.deepEqual(positions, original);
  } finally {
    disposeGroup(scenery.group);
  }
});

test('water-carry par threes lift the tee five metres in every biome', () => {
  for (const biome of Object.keys(BIOMES)) for (const archetype of ['islandGreen', 'overWater']) {
    const spec = designHole('COVE-76', 9, { biome, archetype, par: 3 });
    assert.equal(spec.archetype, archetype);
    const world = buildWorld(spec);
    const flat = buildWorld({ ...spec, shape: null });
    assert.ok(Math.abs(world.tee.y - flat.tee.y - 5) < .001);
    assert.ok(world.tee.y > world.cup.y);
  }
});
