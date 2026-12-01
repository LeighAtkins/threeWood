import test from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, PerspectiveCamera, Scene } from 'three';
import { BALL_R, createBall, placeBall, puttBall, simulate } from '../src/core/ballSim.js';
import { PUTTER } from '../src/core/clubs.js';
import { Game } from '../src/game.js';
import { designHole } from '../src/course/holeDesigner.js';
import { buildWorld } from '../src/course/courseWorld.js';
import { pathInfo, pathLength, pointAlongPath } from '../src/course/shapes.js';
import { buildTerrainMesh } from '../src/render/terrainMesh.js';
import { Effects } from '../src/render/effects.js';
import { CameraRig } from '../src/render/cameraRig.js';

test('the continuous curb follows the collision boundary through bends and around both ends', () => {
  const world = buildWorld(designHole('MINI-4', 2));
  const { pts, side } = world.lane;
  const curb = buildTerrainMesh(world).getObjectByName('putting lane curb');
  const pos = curb.geometry.getAttribute('position'), faces = curb.geometry.index.array;
  const belowTurf = [], edges = new Map();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const edge = pathInfo(pts, x, z).dist - side;
    assert.ok(edge >= -.025 && edge <= .35, 'curb follows the same offset as the simulator');
    belowTurf.push(pos.getY(i) < world.heightAt(x, z));
  }
  for (let i = 0; i < faces.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = faces[i + j], b = faces[i + (j + 1) % 3];
      const key = Math.min(a, b) * pos.count + Math.max(a, b);
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  }
  for (const [key, count] of edges) {
    if (count === 2) continue;
    assert.equal(count, 1);
    assert.ok(belowTurf[Math.floor(key / pos.count)] && belowTurf[key % pos.count], 'no open seams above ground');
  }
  for (const [distance, sign] of [[0, -1], [pathLength(pts), 1]]) {
    const cap = pointAlongPath(pts, distance);
    const dx = sign * (.8 * cap.dirX - .6 * cap.dirZ), dz = sign * (.8 * cap.dirZ + .6 * cap.dirX);
    const ball = createBall();
    // A saved ball from a square end must resume on the new felt.
    placeBall(ball, world, cap.x + dx * (side + .5), cap.z + dz * (side + .5));
    assert.equal(ball.surface, 'green');
    assert.ok(Math.abs(pathInfo(pts, ball.x, ball.z).dist - (side - BALL_R)) < 1e-6);
    puttBall(ball, { dirX: dx, dirZ: dz, speed: 6 });
    const { events } = simulate(ball, world, null, { maxTime: .15 });
    assert.ok(events.some(e => e.type === 'wall'));
    assert.ok(ball.vx * dx + ball.vz * dz < 0, 'rounded end banks the ball back onto the lane');
  }
});

test('putt-putt arrows track the playable downhill grades on both faces of the hump', t => {
  const fx = new Effects(new Scene());
  t.after(() => fx.dispose());
  const spec = designHole('MINI-4', 2), world = buildWorld(spec);
  const pts = world.lane.pts, crest = pathLength(pts) * spec.shape.at;
  const matrix = new Matrix4(), grade = [0, 0];
  fx.beads.layout(world, world.tee);
  assert.equal(fx.beads.mesh.count, 2);
  const faces = new Set();
  for (const time of [0, .6, 1.3, 2]) {
    fx.beads.update(time);
    for (let i = 0; i < fx.beads.mesh.count; i++) {
      fx.beads.mesh.getMatrixAt(i, matrix);
      const m = matrix.elements, x = m[12], z = m[14];
      const info = pathInfo(pts, x, z);
      assert.ok(info.dist < world.lane.side - 1);
      assert.ok(Math.abs(info.along - crest) < 9);
      world.gradAt(x, z, grade);
      assert.ok(grade[0] * m[8] + grade[1] * m[10] < 0, 'tip points downhill');
      faces.add(Math.sign(info.along - crest));
    }
  }
  assert.deepEqual(faces, new Set([-1, 1]));
  const level = buildWorld({ ...spec, shape: { ...spec.shape, hump: 0 } });
  fx.beads.layout(level, level.tee);
  assert.equal(fx.beads.mesh.count, 0, 'the outer bank never creates arrows on level felt');
});

test('a long bank stays in frame even when most simulation samples are near its endpoint', () => {
  const ball = { x: 0, y: 1, z: 0 };
  const points = [0, 1, 0, 18, 1, -23, -10, 1, -42];
  for (let i = 0; i < 150; i++) points.push(-10, 1, -42 - .04 * i);
  for (const [width, height] of [[1600, 900], [390, 844], [844, 390]]) {
    const camera = new PerspectiveCamera(width < height ? 64 : 48, width / height, .3, 1600);
    const rig = new CameraRig(camera);
    rig.birdseye(ball, 0, -1, points);
    for (let i = 0; i < points.length; i += 3) {
      const v = rig.ndc(points[i], points[i + 1], points[i + 2]);
      assert.ok(Math.abs(v.x) <= .82 && v.y >= -.39 && v.y <= .82, 'path stays above the pace controls');
    }
  }
});


test('the putter readout names the waypoint whose distance it displays', () => {
  let shown;
  const game = Object.assign(Object.create(Game.prototype), {
    world: buildWorld(designHole('MINI-4', 2)), club: PUTTER,
    lie: { name: 'Green', id: 'green', speedFactor: 1 }, targetDist: 10,
    hud: { setClub(readout) { shown = readout; }, setLandTag() {}, setAction() {} },
  });
  game.target = { isPin: false };
  game.refreshClubHud();
  assert.equal(shown.yards, '30 ft to next bend');
  assert.equal(shown.canChange, false);
  game.target = { isPin: true };
  game.refreshClubHud();
  assert.equal(shown.yards, '30 ft to hole');
});
