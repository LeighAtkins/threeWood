import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AnimationMixer, LoopOnce, Matrix4, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

test('driver keeps the fingers on the moving grip between baked keys', async (t) => {
  const dir = new URL('../public/models/golfer/', import.meta.url);
  const blob = fs.readFileSync(new URL('driver.glb', dir));
  const { joints } = JSON.parse(fs.readFileSync(new URL('golfer.json', dir)));
  const { scene, animations, parser } = await new GLTFLoader().parseAsync(
    blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.length), '');
  const clip = animations[0];
  const { top, impact, finish } = parser.json.animations[0].extras;
  assert.ok(0 < top && top < impact && impact < finish);
  assert.ok(Math.abs(clip.duration - finish) < 1e-6);
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
  action.clampWhenFinished = true;
  const node = (key) => scene.getObjectByName(joints[key]);
  const grip = node('OBJECT|GolfGrip'), head = node('OBJECT|GolfHead'), side = node('OBJECT|GolfSide');
  const fingers = Object.keys(joints).filter(k => /\|(hand\.|.*(?:thumb|index|ring|pinky|middle))/.test(k)).map(node);
  const rest = [], inverse = new Matrix4(), x = new Vector3(), y = new Vector3(), z = new Vector3();
  const arms = ['l','r'].map(side => ['forearm_stretch', 'hand', 'middle1']
    .map(stem => node(`BlenderChan Rig_rig|${stem}.${side}`)));
  let maxDrift = 0;
  let maxWristAngle = 0;
  for (let i = 0; i <= Math.round(finish * 240); i++) {
    mixer.setTime(i / 240);
    for (const [elbow, wrist, knuckle] of arms) {
      const angle = x.subVectors(wrist.position, elbow.position)
        .angleTo(z.subVectors(knuckle.position, wrist.position));
      maxWristAngle = Math.max(maxWristAngle, angle);
    }
    y.subVectors(grip.position, head.position).normalize();
    z.subVectors(side.position, grip.position);
    x.crossVectors(y,z).normalize();
    z.crossVectors(x,y);
    inverse.makeBasis(x,y,z).setPosition(grip.position).invert();
    fingers.forEach((joint, j) => {
      const p = joint.position.clone().applyMatrix4(inverse);
      if (!i) rest.push(p);
      maxDrift = Math.max(maxDrift, p.distanceTo(rest[j]));
    });
  }
  t.diagnostic(`Maximum grip drift at 240 Hz: ${(maxDrift*1000).toFixed(3)} mm`);
  assert.ok(maxWristAngle < 55 * Math.PI / 180, `Driver wrist bends ${(maxWristAngle * 180 / Math.PI).toFixed(1)} degrees`);
  assert.ok(maxDrift < .002, `Grip drift ${(maxDrift*1000).toFixed(3)} mm`);
});
