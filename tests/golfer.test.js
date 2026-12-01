import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { cleanLook, loadCamp, defaultLook } from '../src/core/camp.js';

test('new golfers are available without replacing existing saved characters', () => {
  assert.equal(defaultLook().model, 'golfer');
  assert.equal(loadCamp(null).look.model, 'golfer');
  assert.equal(loadCamp({ look: { body: 'boy' } }).look.model, 'classic');
  for (const model of ['classic', 'aki', 'golfer']) {
    assert.equal(cleanLook({ model }).model, model);
    assert.equal(loadCamp({ look: { model } }).look.model, model);
  }
  assert.equal(cleanLook({ model: '__proto__' }).model, 'classic');
});

test('playable asset contains a complete skin, cyclic walk and expression morphs', () => {
  const file = fs.readFileSync(new URL('../public/models/golfer/golfer.glb', import.meta.url));
  assert.equal(file.readUInt32LE(0), 0x46546c67);
  const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
  assert.ok(file.length < 12 * 1024 * 1024, `Mobile download too large: ${file.length}`);
  assert.ok(gltf.skins?.length > 0);
  for (const node of gltf.nodes) if (node.mesh !== undefined) assert.equal(node.skin, 0, `Unbound mesh: ${node.name}`);
  assert.ok(gltf.animations.some((a) => a.name === 'Idle'));
  for (const name of ['Walk', 'GolfSwing', 'GolfPutt', 'Watch', 'Pet', 'Treat']) assert.ok(gltf.animations.some((a) => a.name === name), `Missing ${name}`);
  for (const mesh of gltf.meshes) if (mesh.weights) assert.ok(mesh.weights.every((weight) => weight === 0), `${mesh.name} must start neutral`);
  const names = new Set(gltf.meshes.flatMap((m) => m.extras?.targetNames || []));
  for (const n of ['Focused', 'Pleased', 'Celebrate', 'Surprised', 'Disappointed', 'Frustrated', 'Tired', 'Blink_L', 'Blink_R']) assert.ok(names.has(n), `Missing ${n}`);
  const binaryStart = 28 + file.readUInt32LE(12);
  const iris = gltf.materials.find((m) => m.name === 'Golfer_Iris');
  const texture = gltf.textures[iris.pbrMetallicRoughness.baseColorTexture.index];
  const image = gltf.images[texture.source];
  assert.equal(image.mimeType, 'image/png');
  const png = binaryStart + gltf.bufferViews[image.bufferView].byteOffset;
  assert.equal(file.readUInt32BE(png + 16), 256);
  assert.equal(file.readUInt32BE(png + 20), 256);
  const accessorValues = (index) => {
    const a = gltf.accessors[index], view = gltf.bufferViews[a.bufferView];
    const sizes = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
    const bytes = { 5121: 1, 5123: 2, 5126: 4 }[a.componentType];
    const read = { 5121: 'readUInt8', 5123: 'readUInt16LE', 5126: 'readFloatLE' }[a.componentType];
    const width = sizes[a.type], stride = view.byteStride || width * bytes;
    return Array.from({ length: a.count }, (_, i) => Array.from({ length: width }, (_, c) => file[read](binaryStart + (view.byteOffset || 0) + (a.byteOffset || 0) + i * stride + c * bytes)));
  };
  // An attached skin with neutral fallback weights is still a broken avatar.
  const body = gltf.nodes.find((n) => n.name === 'Golf_Body Top');
  const bottom = gltf.nodes.find((n) => n.name === 'Golf_Body Bottom');
  const coveredSkin = gltf.meshes[bottom.mesh].primitives.flatMap((p) => accessorValues(p.attributes.POSITION));
  assert.ok(Math.max(...coveredSkin.map((p) => p[1])) < 1, 'Covered pelvis skin can protrude through the skirt');
  const bodyJoints = accessorValues(gltf.meshes[body.mesh].primitives[0].attributes.JOINTS_0).flat();
  assert.ok(new Set(bodyJoints).size > 10, 'Body lost its deformation weights');
  for (const mesh of gltf.meshes) for (const p of mesh.primitives) {
    for (const weights of accessorValues(p.attributes.WEIGHTS_0)) assert.ok(Math.abs(weights.reduce((a, b) => a + b) - 1) < 1e-4);
  }
  for (const name of ['Walk', 'Watch', 'Pet', 'Treat']) {
    for (const sampler of gltf.animations.find((a) => a.name === name).samplers) {
      const values = accessorValues(sampler.output), first = values[0], last = values.at(-1);
      assert.ok(first.every((v, i) => Math.abs(v - last[i]) < 1e-4), `${name} does not close`);
    }
  }
  const metadata = JSON.parse(fs.readFileSync(new URL('../public/models/golfer/golfer.json', import.meta.url)));
  assert.ok(metadata.vertices < 90000);
  for (const name of ['GolfGrip', 'GolfHead', 'GolfSide', 'GolfBall']) assert.ok(metadata.joints[`OBJECT|${name}`]);
  for (const side of ['l', 'r']) for (const part of ['arm_stretch', 'forearm_stretch', 'hand', 'foot', 'toes_01']) {
    const name = metadata.joints[`BlenderChan Rig_rig|${part}.${side}`];
    assert.ok(gltf.nodes.some((n) => n.name === name), `Missing ${part}.${side}`);
  }

  const putt = gltf.animations.find((a) => a.name === 'GolfPutt');
  const positions = (joint, clip = putt) => {
    const name = metadata.joints[joint];
    const channel = clip.channels.find(({ target }) =>
      target.path === 'translation' && gltf.nodes[target.node].name === name);
    assert.ok(channel, `Missing ${clip.name} translation for ${joint}`);
    return accessorValues(clip.samplers[channel.sampler].output).map((p) => new Vector3(...p));
  };
  for (const clip of [putt, gltf.animations.find(a => a.name === 'GolfSwing')]) {
    // The elbow, wrist and middle knuckle expose a folded hand even when
  // the skin quaternions are continuous and every fingertip holds the shaft.
  for (const [name, limit] of [['GolfSwing', 65], ['GolfPutt', 25]]) {
    const clip = gltf.animations.find(a => a.name === name);
    for (const side of ['l', 'r']) {
      const [elbows, wrists, knuckles] = ['forearm_stretch', 'hand', 'middle1']
        .map(stem => positions(`BlenderChan Rig_rig|${stem}.${side}`, clip));
      wrists.forEach((wrist, key) => {
        const forearm = wrist.clone().sub(elbows[key]);
        const palm = knuckles[key].clone().sub(wrist);
        assert.ok(forearm.angleTo(palm) < limit * Math.PI / 180,
          `${name} folds the ${side} wrist at key ${key}`);
      });
    }
  }
  const grips = positions('OBJECT|GolfGrip', clip);
    const heads = positions('OBJECT|GolfHead', clip);
    const clubSides = positions('OBJECT|GolfSide', clip);
    const frames = grips.map((grip, i) => {
      const down = heads[i].clone().sub(grip).normalize();
      const across = clubSides[i].clone().sub(grip);
      const forward = across.clone().cross(down).normalize();
      across.crossVectors(down, forward);
      return new Matrix4().makeBasis(forward, across, down).setPosition(grip).invert();
    });
    for (const side of ['l', 'r']) for (const joint of ['hand', 'c_thumb3', 'c_index3', 'c_middle3', 'c_ring3', 'c_pinky3']) {
      const points = positions(`BlenderChan Rig_rig|${joint}.${side}`, clip);
      const first = points[0].clone().applyMatrix4(frames[0]);
      if (joint !== 'hand') assert.ok(Math.hypot(first.x, first.y) < .032, `${clip.name} ${joint}.${side} starts off the grip`);
      points.forEach((p, i) => assert.ok(p.applyMatrix4(frames[i]).distanceTo(first) < .001,
        `${clip.name} ${joint}.${side} slips along or away from the grip at key ${i}`));
    }
    const atAddress = stem => positions('BlenderChan Rig_rig|' + stem, clip)[0];
    const shoulderAxis = atAddress('c_arm_twist_offset.l').sub(atAddress('c_arm_twist_offset.r')).normalize();
    const wristSeparation = atAddress('hand.l').sub(atAddress('hand.r'));
    assert.ok(wristSeparation.dot(shoulderAxis) > 0, `${clip.name} crosses wrists at address`);
  }
  // Measure the rotations blended by the GPU, including the exported inverse bind.
  const skin = gltf.skins[0];
  const inverseBind = accessorValues(skin.inverseBindMatrices);
  const skinRotations = (joint, clip = putt) => {
    const name = metadata.joints[joint];
    const node = gltf.nodes.findIndex((n) => n.name === name);
    const inverse = new Matrix4().fromArray(inverseBind[skin.joints.indexOf(node)]);
    const bindRotation = new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(inverse));
    const channel = clip.channels.find(({ target }) => target.node === node && target.path === 'rotation');
    return accessorValues(clip.samplers[channel.sampler].output)
      .map((q) => new Quaternion().fromArray(q).multiply(bindRotation).normalize());
  };
  // A level hem can still form a shelf if its pivot trails the bent hips.
  const garment = 'BlenderChan Rig_rig|GolfGarment';
  const hips = positions('BlenderChan Rig_rig|root.x');
  positions(garment).forEach((p, i) => {
    assert.ok(Math.hypot(p.x - hips[i].x, p.z - hips[i].z) < .001);
  });
  for (const name of ['GolfPutt', 'GolfSwing']) {
    const clip = gltf.animations.find(a => a.name === name);
    for (const rotation of skinRotations(garment, clip)) {
      const forward = new Vector3(0, 0, 1).applyQuaternion(rotation);
      assert.ok(Math.abs(forward.y) < .01, name + ' hem tilts with the pelvis');
    }
  }
  for (const side of ['l', 'r']) {
    for (const clip of gltf.animations) {
      const [upper, twist] = ['arm_stretch', 'c_arm_twist_offset']
        .map((stem) => skinRotations(`BlenderChan Rig_rig|${stem}.${side}`, clip));
      assert.equal(upper.length, twist.length);
      upper.forEach((rotation, i) => assert.ok(rotation.angleTo(twist[i]) < 0.001,
        `${clip.name} upper-arm twist diverges on ${side} at key ${i}`));
    }
    const bone = (stem) => positions(`BlenderChan Rig_rig|${stem}.${side}`);
    const shoulders = bone('arm_stretch');
    const elbows = bone('forearm_stretch');
    const wrists = bone('hand');
    const [forearm, twist, hand] = ['forearm_stretch', 'forearm_twist', 'hand']
      .map((stem) => skinRotations(`BlenderChan Rig_rig|${stem}.${side}`));
    elbows.forEach((elbow, frame) => {
      const largestTwist = Math.max(forearm[frame].angleTo(twist[frame]), twist[frame].angleTo(hand[frame]));
      assert.ok(largestTwist < 110 * Math.PI / 180, `Putt collapses the ${side} forearm at frame ${frame + 1}`);
      const shoulder = shoulders[frame];
      const axis = wrists[frame].clone().sub(shoulder).normalize();
      const bend = elbow.clone().sub(shoulder);
      bend.addScaledVector(axis, -bend.dot(axis));
      // The golfer faces +Z. Keep the bend behind the shoulder-to-wrist line.
      assert.ok(bend.z < 0, `Putt elbow ${side} bends forward at frame ${frame + 1}`);
    });

  }
});

test('first actionable putt frame fits the golfer, ball and cup inside the HUD margins', async () => {
  const THREE = await import('three');
  const { CameraRig } = await import('../src/render/cameraRig.js');
  for (const [width, height] of [[390, 844], [1280, 800]]) {
    const aspect = width / height;
    const camera = new THREE.PerspectiveCamera(60, aspect, .3, 1600);
    const rig = new CameraRig(camera);
    const previousWindow = globalThis.window;
    try {
      globalThis.window = { innerWidth: width, innerHeight: height };
      rig.setAspect(aspect);
    } finally {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
    }
    for (const scale of [1.2, 1.78, 3]) for (let feet = 2; feet <= 40; feet++) {
      const distance = feet * .3048, dx = Math.cos(feet), dz = Math.sin(feet);
      const ball = new THREE.Vector3(4, .13, -7);
      const golfer = { x: ball.x + dz * scale * .815, y: 0, z: ball.z - dx * scale * .815, scale };
      const cup = new THREE.Vector3(ball.x + dx * distance + dz * .2, .2, ball.z + dz * distance - dx * .2);
      rig.setWorld({ cup, trees: [], heightAt: () => 0 });
      rig.orbit(cup.x, cup.y, cup.z, 30, 10, 1);
      rig.update(1);
      rig.putt(ball, dx, dz, distance, 0, golfer);
      rig.frameHuman(ball, dx, dz, golfer);
      rig.cut();
      assert.ok(rig.pos.equals(rig.wantPos) && rig.look.equals(rig.wantLook));
      rig.update(1 / 60);
      camera.updateMatrixWorld();
      const points = [ball, cup];
      for (const x of [-.34, .34]) for (const y of [0, 1.04]) for (const z of [-.34, .34]) {
        points.push(new THREE.Vector3(golfer.x + x * scale, golfer.y + y * scale, golfer.z + z * scale));
      }
      for (const point of points) {
        const p = point.clone().project(camera);
        assert.ok(p.x >= -.56 && p.x <= .72 && p.y >= -.52 && p.y <= .72 && Math.abs(p.z) < 1,
          `${width}?${height}, ${feet} ft, scale ${scale}: ${p.toArray()}`);
      }
    }
  }
});

test('tee sightline clears each sampled crest after human framing', async () => {
  const { PerspectiveCamera } = await import('three');
  const { CameraRig } = await import('../src/render/cameraRig.js');
  for (const crest of [10, 20, 25, 35, 50, 65, 75, 80]) {
    const rig = new CameraRig(new PerspectiveCamera(48, 1.6, .3, 1600));
    const ball = { x: 0, y: .13, z: 0 };
    rig.setWorld({ trees: [], heightAt: x => x === crest ? 8 : 0 });
    rig.aim(ball, 1, 0, 100);
    rig.frameHuman(ball, 1, 0, { x: 0, y: 0, z: -1, scale: 1.78 });
    const sightlineY = rig.wantPos.y * (100 - crest) / (100 - rig.wantPos.x);
    assert.ok(sightlineY >= 9.25 - 1e-6);
  }
});

test('tee address frames the landing area and full golfer on desktop and mobile', async () => {
  const { PerspectiveCamera } = await import('three');
  const { CameraRig } = await import('../src/render/cameraRig.js');
  for (const [width, height] of [[1280, 800], [390, 844]]) {
    const camera = new PerspectiveCamera(60, width / height, .3, 1600);
    const rig = new CameraRig(camera);
    const previousWindow = globalThis.window;
    try {
      globalThis.window = { innerWidth: width, innerHeight: height };
      rig.setAspect(width / height);
    } finally {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
    }
    for (const yards of [105, 220]) {
      const reach = yards * .9144;
      const heightAt = x => yards === 105 && x > 8 && x < reach - 9 ? -2 : 0;
      rig.setWorld({ trees: [], heightAt });
      const ball = new Vector3(0, .13, 0);
      const scale = 1.78;
      const golfer = { x: 0, y: 0, z: -scale * .815, scale };
      rig.aim(ball, 1, 0, reach);
      rig.frameHuman(ball, 1, 0, golfer);
      rig.cut();
      rig.update(1 / 60);
      camera.updateMatrixWorld();
      const landing = new Vector3(reach, heightAt(reach), 0).project(camera);
      const context = [width, height, yards].join('/');
      assert.ok(Math.abs(landing.x) < 1 && Math.abs(landing.z) < 1 && landing.y >= .15 && landing.y <= .65,
        context + ' landing ' + landing.toArray());
      for (const x of [-.3, .3]) for (const z of [-.3, .3]) for (const y of [0, scale * 1.05]) {
        const p = new Vector3(golfer.x + x, golfer.y + y, golfer.z + z).project(camera);
        assert.ok(Math.abs(p.x) < 1 && Math.abs(p.z) < 1 && p.y >= -.68 && p.y < 1,
          context + ' golfer ' + p.toArray());
      }
    }
  }
});
