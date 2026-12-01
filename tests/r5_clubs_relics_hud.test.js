import test from 'node:test';
import assert from 'node:assert/strict';
import { CLUBS, distanceAt, powerForDistance, lieFor } from '../src/core/clubs.js';
import { BALL_R, createBall, launchBall, simulate, flatWorld } from '../src/core/ballSim.js';
import { buildLaunch } from '../src/core/shotPlanner.js';
import { createRunState, describeRelicImpact, recordRelicTrigger } from '../src/core/relics.js';

test('unboosted yardages match the original power table and interpolation', () => {
  for (const club of CLUBS.filter(c => c.table.length)) {
    let prev = { power: 0, total: 0 };
    for (const point of club.table) {
      const mid = (prev.power + point.power) / 2;
      assert.equal(distanceAt(club, mid, 1), prev.total + (point.total - prev.total) * 0.5);
      prev = point;
    }
    assert.equal(distanceAt(club, 100, 1), club.total);
  }
});

test('boosted yardages follow full-speed launch physics and invert across the meter', () => {
  const world = flatWorld('fairway');
  for (const club of CLUBS.filter(c => c.table.length)) {
    for (const speedFactor of [1.10, 1.15]) {
      const ball = createBall(0, BALL_R, 0);
      const lie = { ...lieFor('tee'), speedFactor };
      launchBall(ball, buildLaunch({ club, power: 100, dirX: 1, dirZ: 0, lie }));
      simulate(ball, world, null, { maxTime: 40 });
      assert.ok(distanceAt(club, 100, speedFactor) > club.total);
      assert.ok(Math.abs(distanceAt(club, 100, speedFactor) - ball.x) < 1, club.id);
      for (const power of [4, 48, 90, 99, 100]) {
        const distance = distanceAt(club, power, speedFactor);
        assert.ok(Math.abs(powerForDistance(club, distance, speedFactor) - power) < 0.001);
      }
    }
  }
});

test('numeric and batched star triggers add points once and count activations', () => {
  const run = createRunState();
  recordRelicTrigger(run, 'birdieFever', 300);
  recordRelicTrigger(run, 'birdieFever', { bonusPoints: 1500, count: 5 });
  const stats = run.relicStats;
  assert.equal(stats.bonusPoints, 1800);
  assert.equal(stats.byRelic.birdieFever, 1800);
  assert.equal(stats.triggersByRelic.birdieFever, 6);
  assert.equal(describeRelicImpact('birdieFever', { triggers: 6, bonusPoints: 1800 }), '+1,800 ★ · 6×');
});

test('utility activations count without stars and describe singular, plural and idle effects', () => {
  const run = createRunState();
  recordRelicTrigger(run, 'rainTamer', 0);
  recordRelicTrigger(run, 'rainTamer', { count: 2 });
  assert.equal(run.relicStats.triggersByRelic.rainTamer, 3);
  assert.equal(run.relicStats.bonusPoints, 0);
  assert.equal(describeRelicImpact({ id: 'rainTamer' }, { triggers: 3 }), '3 wet holes tamed');
  assert.equal(describeRelicImpact('bouncyCork', { triggers: 1 }), '1 water skip');
  assert.equal(describeRelicImpact('bouncyCork'), 'ready');
  assert.equal(describeRelicImpact('steadyGlove', { triggers: 2 }), '2 steady swings');
  assert.equal(describeRelicImpact('unknownRelic', { triggers: 2 }), '2× active');
});
