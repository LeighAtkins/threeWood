import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { clubById, distanceAt } from '../src/core/clubs.js';
import { Game } from '../src/game.js';
import { Grill } from '../src/render/grill.js';
import { buildCampsite } from '../src/render/campsite.js';

test('island green camp crosses the moat with every prop on the dry approach', () => {
  const world = {
    cup: { x: 0, z: 0 }, tee: { x: -55, z: -35 },
    heightAt: () => 1,
    surfaceAt(x, z) {
      if (Math.hypot(x, z) < 5) return 'green';
      if (Math.abs(Math.hypot(x, z) - 9) < .3) return 'rough'; // fire fits, tent cannot
      return x < -23 ? 'fairway' : 'water';
    },
  };
  const campsite = buildCampsite();
  const game = Object.assign(Object.create(Game.prototype), {
    world, campsite, scenery: { placed: [] }, grill: { start() {} },
    setCampPose() {}, net: { campfire() {} }, weather: { getState: () => ({ kind: 'clear' }) },
  });
  game.pitchCamp();
  campsite.updateMatrixWorld();
  for (const [dx, dz] of [[0, 0], [1.75, -2.35], [.5, -1.35], [-1.25, -.15], [1.3, .3], [1, -.55]]) {
    const at = campsite.localToWorld(new Vector3(dx, 0, dz));
    assert.equal(world.surfaceAt(at.x, at.z), 'fairway');
  }
  assert.equal(Grill.place({ ...world, heightAt: x => x }), null);
});

test('both authored seated poses place the Golfer at turf height', () => {
  const groundY = 3.25;
  const game = Object.assign(Object.create(Game.prototype), {
    campsite: buildCampsite(), camper: { group: new Group(), imported: { type: 'golfer' } },
    net: { setPose() {} }, _pivot: new Vector3(), world: { heightAt: () => groundY },
  });
  for (const pose of ['sit', 'warm']) {
    game.setCampPose(pose);
    assert.equal(game.camper.group.position.y, groundY);
  }
  game.camper.imported = null;
  game.setCampPose('sit');
  assert.equal(game.camper.group.position.y, groundY + game.campsite.userData.seat.y - .45 * 1.75);
});

test('club card labels the estimated finish distance for the planned shot', () => {
  let yards;
  const club = clubById('driver');
  const stock = Math.round(distanceAt(club, 100));
  const game = Object.assign(Object.create(Game.prototype), {
    club, lie: { name: 'tee', speedFactor: 1 }, ball: { x: 0, z: 0 },
    landing: { x: stock, z: 0 }, rest: { x: stock + 28, z: 0 },
    hud: { setClub(display) { yards = display.yards; }, setAction() {} },
  });
  game.refreshClubHud();
  assert.equal(yards, `Est. finish ${stock + 28} yd`);
  game.rest.x = stock;
  game.refreshClubHud();
  assert.equal(yards, `Est. finish ${stock} yd`);
  game.idealPower = 75;
  game.rest.x = 120;
  game.refreshClubHud();
  assert.equal(yards, 'Est. finish 120 yd');
  game.locked = { pad: { x: 90, z: 0 } };
  game.refreshClubHud();
  assert.equal(yards, 'Bounce pad 90 yd');
});
