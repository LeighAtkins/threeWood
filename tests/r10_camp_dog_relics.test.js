import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Box3, AnimationMixer, Group, Vector3, PerspectiveCamera, Raycaster } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Game, ballLightIntensity } from '../src/game.js';
import { buildCampsite } from '../src/render/campsite.js';
import { golferNightLift, GOLFER_SCALE } from '../src/render/golfer.js';
import { Dog } from '../src/play/dog.js';

test('roam segments stay clear of full shots from either side throughout the swing', () => {
  const dog = Object.assign(Object.create(Dog.prototype), { pos: new Vector3(),
    g: { ball: { x: 1, z: 2 }, camper: { group: new Group() }, camera: { aspect: 1 }, aimAngle: Math.PI / 2 } });
  for (const state of ['aim', 'charge', 'swing']) {
    dog.g.state = state;
    for (const side of [-1, 1]) {
      dog.pos.set(1 + side * 4, 0, 7);
      assert.equal(dog.clearRoamPath(1 - side * 4, 7), false);
      assert.equal(dog.clearRoamPath(1 + side * 4, 9), true);
    }
  }
});

test('portrait tee spawn and roaming keep Kuri beside the ball on screen right', () => {
  const camera = new PerspectiveCamera(64, .55, .1, 100);
  camera.position.set(-7, 3, 0);
  camera.lookAt(0, .5, 0);
  camera.updateMatrixWorld();
  const camper = { group: new Group() };
  camper.group.position.z = -1.45;
  const world = { tee: { x: 0, z: 0 }, cup: { x: 100, z: 0 }, heightAt: () => 0, surfaceAt: () => 'tee' };
  const dog = Object.assign(Object.create(Dog.prototype), { pos: new Vector3(), _v: new Vector3(), group: new Group(),
    endInteraction() {}, dropStick() {}, say() {}, g: { world, ball: world.tee, camper, camera, state: 'aim', camp: { dog: true } } });
  dog.atHole();
  for (let i = 0; i < 10; i++) {
    const target = dog.roam(world.tee);
    assert.ok(dog.roamAt);
    for (const point of [target, dog.pos]) {
      assert.ok(point.z >= 1.3 && point.z <= 1.8 && point.x >= 2 && point.x <= 2.85);
      assert.ok(Math.hypot(point.x, point.z - camper.group.position.z) > 2.6);
      assert.ok(Math.abs(new Vector3(point.x, .4, point.z).project(camera).x) < .8);
    }
    dog.pos.set(target.x, 0, target.z);
    dog.roamAt = null;
  }
});

test('authored seated hem touches the bark and lowest sole touches turf', async t => {
  if (!globalThis.ProgressEvent) {
    globalThis.ProgressEvent = class extends Event {};
    t.after(() => { delete globalThis.ProgressEvent; });
  }
  // Load the skinned geometry and clips without decoding browser-only textures.
  const file = fs.readFileSync(new URL('../public/models/golfer/golfer.glb', import.meta.url));
  const length = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + length));
  for (const material of json.materials) delete material.pbrMetallicRoughness?.baseColorTexture;
  delete json.images;
  delete json.textures;
  json.buffers[0].uri = 'data:application/octet-stream;base64,' + file.subarray(28 + length).toString('base64');
  const { scene, animations } = await new GLTFLoader().parseAsync(JSON.stringify(json), '');
  const mixer = new AnimationMixer(scene);
  function pose(name) {
    mixer.stopAllAction();
    mixer.clipAction(animations.find(clip => clip.name === name)).play();
    mixer.update(0);
    scene.updateMatrixWorld(true);
  }
  pose('Idle');
  const idle = new Box3().setFromObject(scene, true);
  const scale = GOLFER_SCALE / (idle.max.y - idle.min.y);
  const game = Object.assign(Object.create(Game.prototype), { campsite: buildCampsite(), world: { heightAt: () => 3 },
    camper: { group: new Group(), imported: { type: 'golfer' }, presentationScale: GOLFER_SCALE },
    _pivot: new Vector3(), net: { setPose() {} } });
  game.campsite.position.set(2, 3.1, 4);
  game.campsite.rotation.y = .8;
  for (const [name, action] of [['CampSit', 'sit'], ['CampWarm', 'warm']]) {
    pose(name);
    game.setCampPose(action);
    game.campsite.updateMatrixWorld(true);
    const skirt = scene.getObjectByProperty('name', 'Golf_ThreeWood_•_Golf_skirt');
    const lowest = new Vector3(0, Infinity, 0), vertex = new Vector3();
    for (let i = 0; i < skirt.geometry.attributes.position.count; i++) {
      skirt.localToWorld(skirt.getVertexPosition(i, vertex));
      if (vertex.y < lowest.y) lowest.copy(vertex);
    }
    lowest.y -= idle.min.y;
    lowest.multiplyScalar(scale).applyQuaternion(game.camper.group.quaternion).add(game.camper.group.position);
    const ray = new Raycaster(lowest.clone().add(new Vector3(0, 1, 0)), new Vector3(0, -1, 0));
    const [hit] = ray.intersectObject(game.campsite.getObjectByName('seatLog'), false);
    assert.ok(hit && Math.abs(hit.point.y - lowest.y) < .004);
    let sole = Infinity;
    scene.traverse(o => { if (o.material?.name === 'Golfer_ShoeSole') sole = Math.min(sole, new Box3().setFromObject(o, true).min.y); });
    assert.ok(Math.abs(game.camper.group.position.y + (sole - idle.min.y) * scale - 3) < .001);
  }
});

test('cavern ball light is capped and pale materials retain their toon shading', () => {
  assert.equal(ballLightIntensity(.7, false, 'cave'), 2.5);
  assert.equal(ballLightIntensity(.7, true, 'cave'), .7 * 1.6);
  assert.equal(ballLightIntensity(.7, false, 'forest'), .7 * 7);
  assert.equal(golferNightLift({ userData: { isSkin: true } }), .12);
  assert.equal(golferNightLift({ name: 'Golfer_Trim', userData: {} }), .12);
});

test('owned Golden Putter credits each putt and Albatross Feather each full swing', () => {
  const run = { relics: ['goldenPutter', 'albatrossFeather'] };
  const game = Object.assign(Object.create(Game.prototype), { round: { run }, world: { spec: { wind: { x: 0, z: 0 } } },
    relicMods: {}, lie: { id: 'tee' }, weather: { getState: () => ({}) } });
  for (const par of [3, 4, 5]) {
    game.world.spec.par = par;
    game.creditLaunchRelics(false);
    game.creditLaunchRelics(true);
  }
  assert.deepEqual(run.relicStats.triggersByRelic, { goldenPutter: 3, albatrossFeather: 3 });
});
