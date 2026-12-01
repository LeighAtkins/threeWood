import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { CameraRig } from '../src/render/cameraRig.js';
import { Gimmicks } from '../src/render/gimmicks.js';
import { pickWeatherForBiome } from '../src/render/weather.js';

for (const [width, height, minHeight] of [[1280, 800, .20], [390, 844, .16]]) {
  test(`long dogleg keeps a readable address over a crest at ${width}x${height}`, () => {
    const rig = new CameraRig(new PerspectiveCamera(48, width / height, .3, 1600));
    const previousWindow = globalThis.window;
    try {
      globalThis.window = { innerWidth: width, innerHeight: height };
      rig.setAspect(width / height);
    } finally {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
    }
    const ball = new Vector3(0, .13, 0), cup = new Vector3(220, 5, 15);
    rig.setWorld({ tee: ball, cup, spec: { par: 4, archetype: 'doglegL', green: cup },
      trees: [], heightAt: x => x === 45 ? 2 : 0 });
    rig.aim(ball, 1, 0, 180);
    rig.frameHuman(ball, 1, 0, { x: 0, y: 0, z: -1.45, scale: 1.78 });
    const foot = rig.ndc(0, 0, -1.45).y;
    assert.ok((rig.ndc(0, 1.78 * .96, -1.45).y - foot) / 2 >= minHeight);
    assert.ok(rig.wantPos.y * (180 - 45) / (180 - rig.wantPos.x) >= 3.25 - 1e-6);
    assert.ok(rig.ndc(220, 9.1, 15).y <= (width < height ? .76001 : .72001));
  });
}

test('natural mist stays spaced across a mixed-biome round', () => {
  const biomes = ['parkland', 'tropics', 'desert'];
  for (let seed = 0; seed < 512; seed++) {
    let lastMist = -3;
    for (let i = 0; i < 9; i++) {
      if (pickWeatherForBiome(biomes[i % 3], seed, i) === 'mist') {
        assert.ok(i - lastMist >= 3);
        lastMist = i;
      }
    }
  }
});

test('each sky ring has a fog-resistant bronze rim that fades on collection', () => {
  const toys = new Gimmicks(new Scene());
  toys.group = new Group();
  toys.kind = 'rings';
  toys.hangRings(Array.from({ length: 60 }, (_, i) => i % 3 === 0 ? i : 0));
  assert.equal(toys.rings.length, 3);
  for (const ring of toys.rings) {
    assert.ok(ring.mesh.children.some(child => child.material === ring.rim));
    assert.equal(ring.rim.color.getHex(), 0x3a2a14);
    assert.equal(ring.rim.fog, false);
    ring.hit = true;
  }
  toys.update(.2, 1);
  for (const ring of toys.rings) assert.equal(ring.rim.opacity, ring.mat.opacity);
});
