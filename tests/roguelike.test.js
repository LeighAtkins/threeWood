import test from 'node:test';
import { Game } from '../src/game.js';
import assert from 'node:assert/strict';
import { RELICS, SYNERGIES, RARITY_COLORS, bounceOffWater, createRunState, shouldDraftAfterHole, rollRelicDraft, activeSynergies, computeRelicMods } from '../src/core/relics.js';
import { CARDS, SHOP, deal, dealCards, combine, applyCards } from '../src/core/cards.js';
import { soloTwistFor, withEvent } from '../src/core/events.js';
import { nextFairwayStreak } from '../src/core/progression.js';

test('each supported round offers a choice before its final hole', () => {
  for (const [total, expected] of [[3, [0, 1]], [9, [0, 2, 5]], [18, [0, 2, 5, 8, 11, 14]]]) {
    assert.deepEqual(Array.from({ length: total }, (_, i) => i).filter(i => shouldDraftAfterHole(i, total)), expected);
  }
});

test('offers replay after serialization, respect ownership and exhaust fresh choices first', () => {
  const state = createRunState('RUN');
  const initial = structuredClone(state);
  const first = rollRelicDraft('RUN', 0, state);
  assert.deepEqual(first, rollRelicDraft('RUN', 0, JSON.parse(JSON.stringify(state))));
  assert.deepEqual(state, initial);
  assert.equal(new Set(first.map(r => r.id)).size, 3);
  state.relics.push(first[0].id);
  state.seen = first.map(r => r.id);
  const pool = rollRelicDraft('RUN', 2, state, 50);
  assert.equal(pool.length, Object.keys(RELICS).length - 1);
  assert.equal(new Set(pool.map(r => r.id)).size, pool.length);
  assert.ok(pool.every(r => r.id !== state.relics[0] && RARITY_COLORS[r.rarity]));
  assert.ok(pool.slice(0, -2).every(r => !state.seen.includes(r.id)));
  assert.deepEqual(new Set(pool.map(r => r.rarity)), new Set(['common', 'rare', 'legendary']));
  assert.deepEqual(rollRelicDraft('RUN', 2, { relics: Object.keys(RELICS) }), []);
});

test('rerolls replay across reloads and exclude the discarded cards', () => {
  const run = createRunState('DRAFT');
  assert.equal(run.rerolls, 1);
  assert.deepEqual(run.relicStats.byRelic, {});
  run.excluded = rollRelicDraft('DRAFT', 2, run).map(r => r.id);
  run.seen = Object.keys(RELICS);
  const fresh = rollRelicDraft('DRAFT', 2, run, 3, 1);
  assert.equal(new Set([...run.excluded, ...fresh.map(r => r.id)]).size, 6);
  assert.deepEqual(fresh, rollRelicDraft('DRAFT', 2, JSON.parse(JSON.stringify(run)), 3, 1));
  assert.notDeepEqual(fresh, rollRelicDraft('DRAFT', 2, run, 3, 0));
});

test('an owned wind relic increases offers of its synergy partner', () => {
  let baseline = 0, matching = 0;
  for (let seed = 0; seed < 2000; seed++) {
    const offered = relics => rollRelicDraft(seed, 2, { relics, excluded: ['windWhisperer'] }, 1)[0].id === 'rainTamer';
    baseline += offered([]);
    matching += offered(['windWhisperer']);
  }
  assert.ok(matching > 1.8 * baseline && baseline > 0);
});

test('each synergy requires two distinct matching relics', () => {
  assert.deepEqual(activeSynergies(['windWhisperer', 'windWhisperer', 'unknown']), []);
  for (const synergy of SYNERGIES) {
    const pair = Object.keys(RELICS).filter(id => RELICS[id].tags.includes(synergy.tag)).slice(0, 2);
    assert.deepEqual(activeSynergies(pair), [synergy]);
  }
});

test('shot effects combine multiplicatively and reward consecutive fairways', () => {
  const ids = ['glassCannon', 'featherTee', 'glassCannon', 'birdieFever', 'fairwayStreak'];
  const shot = computeRelicMods(ids, { shotType: 'tee', streak: 2, previousToPar: -1 });
  assert.ok(Math.abs(shot.powerMul - 1.18 * 1.08 * 1.08 * 1.1 * 1.1) < 1e-12);
  assert.equal(shot.tightMul, 1.2);
  assert.equal(shot.bonusPts, 600);
  assert.deepEqual(shot.bonusByRelic, { fairwayStreak: 300, birdieFever: 300 });
  assert.equal(shot.shockwave, true);
  assert.equal(computeRelicMods(['featherTee']).powerMul, 1);
  assert.equal(nextFairwayStreak(1, true), 2);
  assert.equal(nextFairwayStreak(2, false), 0);
});

test('resource awards, weather, water skips and green bonuses respect context', () => {
  const camp = ['mulliganPocket', 'luckyCollar', 'albatrossFeather'];
  const third = computeRelicMods(camp, { holeIndex: 2 });
  assert.equal(third.extraTreats, 2);
  assert.equal(third.freeMulligans, 2);
  assert.equal(third.bonusPts, 100);
  assert.equal(computeRelicMods(camp, { holeIndex: 3 }).extraTreats, 1);
  const wind = computeRelicMods(['rainTamer', 'windWhisperer']);
  assert.ok(wind.windBoost && wind.wetImmune);
  assert.equal(wind.crosswindMul, 0.5);
  assert.equal(computeRelicMods(['bouncyCork']).waterSkipChance, 0.5);
  assert.equal(computeRelicMods(['bouncyCork'], { waterSkipUsed: true }).waterSkipChance, 0);
  const putter = ['goldenPutter', 'uphillGoat'];
  assert.equal(computeRelicMods(putter, { shotType: 'putt' }).cupMul, 1.15 * 1.25);
  assert.equal(computeRelicMods(putter).cupMul, 1);
});

test('card aliases preserve legacy results and solo events can use the existing spec transformer', () => {
  assert.equal(dealCards, deal);
  assert.equal(applyCards, combine);
  assert.ok(!Object.hasOwn(combine([]), 'treats'));
  assert.equal(combine(['treatbag', 'treatbag']).treats, 6);
  assert.ok(SHOP.some(item => item.id === 'treatbag') && CARDS.treatbag.shop);
  const spec = { biome: 'cave', green: {} };
  assert.equal(soloTwistFor('X', 0, spec), null);
  const twists = Array.from({ length: 60 }, (_, i) => soloTwistFor('X', i, spec));
  assert.ok(twists.some(Boolean));
  for (const [i, twist] of twists.entries()) {
    assert.deepEqual(soloTwistFor('X', i, spec), twist);
    assert.notEqual(twist?.id, 'gale');
    if (twist) assert.notDeepEqual(withEvent(spec, twist), spec);
  }
});

test('relic contributions start at zero and persist independently for each run', () => {
  const first = createRunState('ONE');
  const next = createRunState('TWO');
  first.relicStats.waterSkips++;
  first.relicStats.bonusPoints += 150;
  first.relicStats.byRelic.fairwayStreak = 150;
  assert.deepEqual(next.relicStats, { byRelic: {}, bonusPoints: 0, waterSkips: 0, mulligansSaved: 0, lipSaves: 0, extraTreats: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(first)).relicStats, { ...next.relicStats, byRelic: { fairwayStreak: 150 }, waterSkips: 1, bonusPoints: 150 });
});

test('Cork rebounds at impact with forward momentum and a minimum lift', () => {
  for (const [vy, lift] of [[-20, 12.4], [0, 4.5]]) {
    const ball = { x: 7, z: -2, vx: 10, vy, vz: -5, mode: 'water' };
    bounceOffWater(ball, 3, 0.1);
    assert.deepEqual(ball, { x: 7, y: 3.1, z: -2, vx: 10 * 0.78, vz: -5 * 0.78, vy: lift, mode: 'air' });
  }
});


test('run scoring credits synergy stars separately from direct relic rewards', () => {
  const game = Object.create(Game.prototype);
  const run = createRunState('CREDIT');
  run.relics = ['sweetSpot', 'spinDoctor', 'luckyCollar', 'mulliganPocket', 'fairwayStreak', 'featherTee'];
  game.round = { run, points: 0 };
  game.relicMods = computeRelicMods(run.relics, { shotType: 'tee', streak: 2 });
  game.dog = { getTreatBuff: () => ({ starBonusMul: 1 }) };
  game.hud = { setPoints() {} };
  game.bonuses = [];
  game.holePoints = 0;

  game.creditStartBonus(game.relicMods.bonusPts * game.relicMods.bonusPtsMul);
  game.award('Pure strike', 100, false, game.relicMods.perfectBonusMul);
  assert.equal(game.round.points, 188);
  assert.deepEqual(run.relicStats.bySynergy, { bestFriends: 100, laserSight: 50 });
  assert.deepEqual(run.relicStats.byRelic, { fairwayStreak: 300, luckyCollar: 138 });
});
