import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCamp } from '../src/core/camp.js';
import * as THREE from 'three';
import { Dog, DogModel, DOG_NAME } from '../src/play/dog.js';

function fixture(t, xp = 0) {
  t.mock.method(globalThis, 'setTimeout', () => 0);
  const previous = globalThis.document;
  globalThis.document = { createElement: () => ({
    style: {}, classList: { toggle() {}, add() {} }, remove() {},
  }) };
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  const game = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), camper: { group: new THREE.Group() },
    hud: { root: { insertBefore() {} } }, camp: loadCamp({ dog: true, stats: { dogBondXp: xp } }),
    world: { tee: { x: 0, z: 0 }, cup: { x: 20, z: 0 }, heightAt: () => 0, surfaceAt: () => 'fairway', waterLevelAt: () => -1 },
    state: 'aim', net: { active: false }, ball: { x: 0, z: 0 }, round: { index: 2 }, sky: { night: 0 }, audio: {},
  };
  const dog = new Dog(game);
  dog.atHole();
  t.after(() => dog.dispose());
  return dog;
}

function assertFacesCamera(dog) {
  const cam = dog.g.camera.position;
  const yaw = Math.atan2(cam.x - dog.pos.x, cam.z - dog.pos.z);
  assert.ok(Math.cos(dog.group.rotation.y - yaw - 0.18) > 0.999);
}

function assertRewardHold(dog) {
  const settled = dog.pos.clone();
  dog.g.camera.position.set(-5, 2, 7);
  for (let i = 0; i < 269; i++) {
    dog.update(1 / 60);
    assertFacesCamera(dog);
    assert.deepEqual(dog.pos, settled);
  }
  dog.update(0.04);
  assert.equal(dog.rewardHold, 0);
}

test('Creator placement grounds the contact shadow and lift softens it', t => {
  const dog = fixture(t);
  dog.g.world.heightAt = () => 2;
  dog.pos.set(4, 2, -6);
  dog.group.position.copy(dog.pos);
  dog.updateShadow();
  assert.deepEqual(dog.shadow.position.toArray(), [4, 2.025, -6]);
  assert.equal(dog.shadow.visible, true);
  assert.equal(dog.shadow.material.uniforms.opacity.value, 0.54);
  dog.group.position.y += 0.5;
  dog.updateShadow();
  assert.equal(dog.shadow.position.y, 2.025);
  assert.ok(dog.shadow.material.uniforms.opacity.value < 0.54);
});

function until(dog, state) {
  for (let i = 0; dog.state !== state && i < 600; i++) dog.update(1 / 60);
  assert.equal(dog.state, state);
}

test('Kuri is immediately placed on hole entry and sits camera-right on the title', t => {
  const dog = fixture(t);
  assert.equal(dog.group.visible, true);
  assert.ok(dog.canInteract());
  assert.deepEqual(dog.group.position, dog.pos);
  dog.g.state = 'title';
  dog.g.titleSpot = { x: 2, z: 3, angle: 0 };
  for (const portrait of [true, false]) {
    dog.g.rig = { portrait };
    const plan = dog.plan();
    assert.equal(plan.z, 3 - (portrait ? 0.85 : 1.4));
    assert.equal(plan.x, 2 + (portrait ? 0.3 : 0.15));
  }
});

test('Kuri trots over, accepts pats, and saves cumulative bond XP', t => {
  const dog = fixture(t, 15);
  const events = [];
  dog.g.camera.position.set(3, 1, 4);
  assert.ok(dog.pet({ onPetStart: () => events.push('pet'), onHeart: p => events.push(p),
    onBondUp: bond => events.push(bond.label), onBark: () => events.push('bark') }));
  assert.equal(dog.state, 'approachPet');
  assert.equal(dog.pet(), false);
  until(dog, 'petting');
  assert.ok(dog.pos.distanceTo(dog.g.camper.group.position) < 1.4);
  while (dog.action.t < 1.4) {
    dog.update(1 / 60);
    assertFacesCamera(dog);
  }
  assertFacesCamera(dog);
  until(dog, 'idle');
  assertRewardHold(dog);
  assert.equal(loadCamp(JSON.parse(JSON.stringify(dog.g.camp))).stats.dogBondXp, 20);
  assert.equal(dog.bondLevel, 2);
  assert.equal(dog.getBondState().mood, 'happy');
  assert.deepEqual(events.filter(e => typeof e === 'string').sort(), ['Good Girl', 'bark', 'pet']);
  assert.equal(events.filter(e => e.isVector3).length, 4);
});

test('biscuit arcs, Kuri chases, munches and celebrates, bonus lasts one hole', t => {
  const dog = fixture(t, 195);
  let crumbs = 0;
  assert.ok(dog.giveTreat(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0),
    { onTreatCrumbs: p => { assert.ok(p.isVector3); crumbs++; } }));
  assert.equal(dog.state, 'chaseTreat');
  dog.update(0.25);
  assert.ok(dog.action.biscuit.position.y > 1);
  until(dog, 'eatTreat');
  assert.equal(dog.getTreatBuff().active, false);
  until(dog, 'happyHop');
  assertFacesCamera(dog);
  assert.equal(crumbs, 3);
  assert.equal(dog.getBondState().label, 'Golden Shiba');
  while (dog.action.t < 0.65) {
    dog.g.camera.position.x += 0.05;
    dog.update(1 / 60);
    assertFacesCamera(dog);
  }
  assertFacesCamera(dog);
  until(dog, 'idle');
  assertRewardHold(dog);
  assert.equal(dog.getTreatBuff().starBonusMul, 1.25);
  dog.atHole();
  assert.equal(dog.getTreatBuff().remainingHoles, 1);
  dog.consumeHoleBuff();
  assert.equal(dog.getTreatBuff().starBonusMul, 1);
  assert.equal(dog.consumeHoleBuff().active, false);
});

test('legacy fetch interrupts petting and preserves completion, model and picking', t => {
  const dog = fixture(t);
  assert.ok(dog.model instanceof DogModel);
  assert.equal(DOG_NAME, 'Kuri');
  dog.setBandana(0x22aaff);
  assert.equal(dog.model.bandana.color.getHex(), 0x22aaff);
  dog.startPetting(dog.pos);
  until(dog, 'petting');
  assert.ok(dog.effects.length);
  const center = dog.model.head.getWorldPosition(new THREE.Vector3());
  const ray = new THREE.Raycaster(center.clone().add(new THREE.Vector3(0, 0, 2)), new THREE.Vector3(0, 0, -1));
  assert.equal(dog.hitTestRay(ray), true);
  let complete = false;
  dog.hearts = () => {};
  dog.fetch({ x: dog.pos.x, z: dog.pos.z }, () => { complete = true; });
  assert.equal(dog.state, 'idle');
  for (let i = 0; !complete && i < 600; i++) dog.update(1 / 60);
  assert.ok(complete);
  dog.on('splash');
  assert.equal(dog.mood.pose, 'sad');
  for (const name of ['tapAt', 'grabStick', 'flickStick', 'throwStick', 'catchStick', 'befriend'])
    assert.equal(typeof dog[name], 'function');
});

function lowestVertex(root) {
  root.updateWorldMatrix(true, true);
  let lowest = Infinity;
  const vertex = new THREE.Vector3();
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const points = mesh.geometry.attributes.position;
    for (let i = 0; i < points.count; i++) {
      lowest = Math.min(lowest, vertex.fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld).y);
    }
  });
  return lowest;
}

test('Kuri settles her paws and belly on the ground and keeps sleeping eyes closed', t => {
  const { model } = fixture(t);
  for (const pose of ['sit', 'sniff', 'lie']) {
    model.update(5, pose, 0, pose === 'lie');
    for (const leg of model.legs) assert.ok(Math.abs(lowestVertex(leg)) < 0.004, pose);
  }
  assert.ok(model.body.children.filter(o => o.isMesh).every(mesh => lowestVertex(mesh) >= 0));
  assert.equal(model.eyes.visible, false);
  assert.equal(model.smileEyes.visible, true);
});

test('petting follows camper yaw and the carried stick follows the animated muzzle', t => {
  const dog = fixture(t);
  const camper = dog.g.camper.group;
  camper.rotation.y = -Math.PI / 2;
  assert.ok(dog.pet());
  assert.ok(Math.abs(dog.action.x + 0.85) < 1e-8 && Math.abs(dog.action.z) < 1e-8);
  dog.endInteraction();
  Object.assign(dog.stick, { phase: 'back', dropX: 20, dropZ: 20 });
  dog.update(1 / 60);
  const mouth = dog.model.mouth;
  assert.ok(mouth.getWorldPosition(new THREE.Vector3()).distanceTo(dog.stick.mesh.position) < 1e-8);
  const across = new THREE.Vector3(1, 0, 0).applyQuaternion(mouth.getWorldQuaternion(new THREE.Quaternion()));
  const shaft = new THREE.Vector3(0, 1, 0).applyQuaternion(dog.stick.mesh.quaternion);
  assert.ok(Math.abs(shaft.dot(across)) > 0.999);
  assert.equal(dog.shadow.position.y, 0.025);
});

test('roaming rejects paths across the putt, ball, or stance even with clear endpoints', t => {
  const dog = fixture(t);
  Object.assign(dog.g, { ball: { x: 0, z: 0 }, putting: true, aimAngle: 0 });
  dog.g.camper.group.position.set(-4, 0, 0);
  for (const x of [5, 0, -4]) {
    dog.pos.set(x, 0, -4);
    assert.equal(dog.clearRoamPath(x, 4), false);
  }
  dog.pos.set(5, 0, -4);
  assert.equal(dog.clearRoamPath(8, -4), true);
});

test('result pose sits camera-right within the frame as the camera orbits the cup', t => {
  const dog = fixture(t);
  const { camera, world } = dog.g;
  dog.g.state = 'result';
  for (const aspect of [0.55, 1.8]) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    for (const angle of [0, 1.3, 3.7]) {
      camera.position.set(world.cup.x + 9 * Math.cos(angle), 4, world.cup.z + 9 * Math.sin(angle));
      camera.lookAt(world.cup.x, 0, world.cup.z);
      camera.updateMatrixWorld();
      assert.equal(dog.plan().pose, 'sit');
      dog.update(1 / 60);
      for (const height of [0, 1.1]) {
        const point = dog.pos.clone();
        point.y += height;
        point.project(camera);
        assert.ok(point.x > 0.15 && point.x < 0.9);
        assert.ok(Math.abs(point.y) < 0.9);
      }
    }
  }
});


test('Golfer pats draw Kuri under the hand and a biscuit waits in that palm before launch', t => {
  const dog = fixture(t);
  const palm = new THREE.Group();
  palm.position.set(.36, .85, .36);
  dog.g.camper.group.add(palm);
  dog.g.camper.imported = { petPalm: palm };
  assert.ok(dog.pet());
  until(dog, 'petting');
  for (let i = 0; i < 70; i++) dog.update(1 / 60);
  const crown = dog.model.head.localToWorld(new THREE.Vector3(0, .11, 0));
  assert.ok(Math.hypot(crown.x - palm.position.x, crown.z - palm.position.z) < .12);
  assert.ok(Math.abs(crown.y - palm.position.y) < .15);
  until(dog, 'idle');
  let throws = 0;
  assert.ok(dog.giveTreat(palm.position, new THREE.Vector3(1, 0, 0), { palm, onThrow: () => throws++ }));
  palm.position.y += .15;
  dog.update(.15);
  assert.ok(dog.action.biscuit.position.distanceTo(palm.position) < 1e-6);
  assert.equal(throws, 0);
  until(dog, 'eatTreat');
  assert.equal(throws, 1);
});
