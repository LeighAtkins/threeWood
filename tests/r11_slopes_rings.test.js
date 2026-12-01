import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Matrix4, Scene, Vector3 } from 'three';
import { Effects } from '../src/render/effects.js';
import { Gimmicks } from '../src/render/gimmicks.js';

test('grazing-angle stretch follows the green tangent and preserves terrain clearance', () => {
  const fx = new Effects(new Scene());
  const world = {
    cup: { x: 5, z: 3 }, surfaceAt: () => 'green',
    heightAt: (x, z) => .025 * x * x + .015 * z * z,
    gradAt(x, z, g) { g[0] = .05 * x; g[1] = .03 * z; },
  };
  fx.beads.layout(world, { x: 0, z: 0 });
  fx.beads.update(.4);
  const { mesh } = fx.beads;
  const shader = {
    uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <color_fragment>',
  };
  mesh.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /abs\(dot\(eyeNormal, eyeCenter\)\) \/ max\(eyeDistance/);
  assert.match(shader.vertexShader, /transformed\.z \*= 1\.0 \+ \.20 \* grazing/);
  const closeScale = Number(shader.vertexShader.match(/clamp\(-eyeCenter\.z \/ 4\.5, ([.\d]+), 1\.0\)/)[1]);
  assert.ok(closeScale >= .80 && closeScale <= 1);
  assert.match(shader.vertexShader, /smoothstep\(\.22, \.55, distance\(center, ballCup\.xy/);
  assert.match(shader.vertexShader, /smoothstep\(\.23, \.40, distance\(center, ballCup\.zw/);
  assert.match(shader.fragmentShader, /fwidth\(vWing\)/);
  assert.equal(mesh.material.polygonOffset, true);
  assert.equal(mesh.material.polygonOffsetFactor, -2);
  assert.equal(mesh.material.polygonOffsetUnits, -2);
  const matrix = new Matrix4(), p = new Vector3();
  const vertices = mesh.geometry.attributes.position;
  assert.deepEqual(shader.uniforms.ballCup.value.toArray(), [0, 0, 5, 3]);
  assert.ok(mesh.count > 0);
  mesh.geometry.computeBoundingBox();
  const bounds = mesh.geometry.boundingBox;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    p.setFromMatrixPosition(matrix);
    assert.ok(Math.abs(p.y - world.heightAt(p.x, p.z) - .05) < 1e-5);
    const width = (bounds.max.x - bounds.min.x) * new Vector3().setFromMatrixScale(matrix).x;
    assert.ok(width * closeScale >= .30 && width * 1.17 <= .42);
    for (let j = 0; j < vertices.count; j++) {
      p.fromBufferAttribute(vertices, j);
      p.x *= 1.17;
      p.z *= 1.20; // Maximum shader stretch at grazing incidence.
      p.applyMatrix4(matrix);
      const gap = p.y - world.heightAt(p.x, p.z);
      assert.ok(gap > 0 && gap < .07);
    }
  }
  fx.dispose();
});

test('collecting each leading sky ring immediately promotes the next gold core', () => {
  const toys = new Gimmicks(new Scene());
  toys.group = new Group();
  toys.kind = 'rings';
  toys.hangRings(Array.from({ length: 90 }, (_, i) => i % 3 === 0 ? i : 0));
  const [first, second, third] = toys.rings;
  assert.deepEqual(toys.rings.map(r => r.mat.color.getHex()), [0xfff0a8, 0xe5a632, 0xd48f22]);
  toys.update(.016, 1);
  assert.ok(first.mat.opacity > second.mat.opacity);
  assert.equal(second.mat.opacity, .88);
  assert.deepEqual(toys.ringsHit(first.p), [first]);
  assert.equal(second.mat.color.getHex(), 0xfff0a8);
  assert.equal(second.mat.opacity, 1);
  assert.equal(third.mat.color.getHex(), 0xe5a632);
  assert.deepEqual(toys.ringsHit(second.p), [second]);
  assert.equal(third.mat.color.getHex(), 0xfff0a8);
});

test('the putt outline follows the predicted curve through resize and aim masking', () => {
  const fx = new Effects(new Scene());
  fx.resize(390, 844, 2);
  fx.showPutt([0, 0, 0, .1, .02, 1, .3, .03, 2], true, null);
  assert.deepEqual(fx.puttOutline.pos, fx.puttLine.pos);
  assert.deepEqual(fx.puttOutline.material.resolution.toArray(), [390, 844]);
  assert.ok(fx.puttOutline.material.linewidth > fx.puttLine.material.linewidth);
  assert.ok(fx.puttOutline.line.renderOrder < fx.puttLine.line.renderOrder);
  fx.setAimVisible(false);
  assert.equal(fx.puttOutline.material.visible, false);
  fx.hideAim();
  assert.equal(fx.puttOutline.line.visible, false);
  fx.dispose();
});

test('heavy turf contact exposes a wider divot that follows the lie and fades', () => {
  const fx = new Effects(new Scene());
  const heightAt = (x, z) => .12 * x - .04 * z;
  fx.divot(0, .05, 0, 1, 0, 0x779966, 'pure', 1, heightAt);
  const clean = fx.scar.scale.x;
  fx.divot(0, .05, 0, 1, 0, 0x779966, 'terrible', 1, heightAt);
  assert.ok(fx.scar.scale.x > clean);
  const up = new Vector3(0, 1, 0).applyQuaternion(fx.scar.quaternion);
  assert.ok(up.distanceTo(new Vector3(-.12, 1, .04).normalize()) < 1e-6);
  assert.ok(fx.scar.position.y > heightAt(fx.scar.position.x, fx.scar.position.z));
  fx.update(2);
  assert.equal(fx.scar.visible, false);
  fx.dispose();
});
