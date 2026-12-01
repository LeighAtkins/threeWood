import test from 'node:test';
import assert from 'node:assert/strict';
import { BONUS_KITS, OUTFITS, STARTER_JERSEY_COUNT, bump, cleanLook, isUnlocked, loadCamp } from '../src/core/camp.js';
import { SHOP } from '../src/core/cards.js';
import { RELICS, describeRelicImpact } from '../src/core/relics.js';
import '../src/ui/camperUi.js';
import { AKI_PALETTES } from '../src/render/aki.js';

test('fresh profiles start on Golfer and saved characters retain their look', () => {
  assert.equal(loadCamp(null).look.model, 'golfer');
  assert.equal(loadCamp({ look: { name: 'River' } }).look.model, 'classic');
  for (const model of ['aki', 'classic', 'golfer']) {
    const look = { model, name: 'River', jersey: 4, akiPalette: 'sunset' };
    const saved = loadCamp({ look }).look;
    for (const key of Object.keys(look)) assert.equal(saved[key], look[key]);
  }
});

test('each outfit milestone earns a distinct wearable Golfer jersey and Aki palette', () => {
  const goals = OUTFITS.filter(outfit => outfit.goal);
  assert.equal(BONUS_KITS.length, goals.length);
  assert.equal(new Set(BONUS_KITS.map(kit => kit.jersey)).size, goals.length);
  for (const outfit of goals) {
    const camp = loadCamp(null);
    const kit = BONUS_KITS.find(kit => kit.outfit === outfit.id);
    assert.ok(kit.jersey >= STARTER_JERSEY_COUNT);
    assert.equal(isUnlocked(camp, kit.outfit), false);
    assert.ok(bump(camp, ...outfit.goal).includes(outfit));
    assert.equal(isUnlocked(camp, kit.outfit), true);
    assert.equal(cleanLook(kit).jersey, kit.jersey);
    assert.equal(cleanLook({ akiPalette: kit.outfit }).akiPalette, kit.outfit);
    assert.equal(AKI_PALETTES[kit.outfit], kit.palette);
  }
});

test('shop prices reflect utility, power and premium spending tiers', () => {
  for (const { id, price } of SHOP) {
    const [min, max] = ['rocket', 'moon', 'magnet'].includes(id) ? [2600, 3600]
      : ['mulligan', 'treatbag', 'mysteryRelic'].includes(id) ? [3800, 5200] : [1400, 2000];
    assert.ok(price >= min && price <= max, id);
  }
});

test('every relic has a specific impact phrase', () => {
  const phrases = {
    ricochetBark: 'tree rebound',
    bunkerRocket: 'sand blast',
    ringMagnet: 'ring boost',
    tailwindSail: 'tailwind surge',
    campfireCocoa: 'cozy bonus',
    eagleEye: 'eagle surge',
    featherTee: 'tee boost', windWhisperer: 'windy shot calmed', sweetSpot: 'wider window',
    magneticLip: 'cup save', sandMaster: 'rough save', spinDoctor: 'shaped spin',
    fairwayStreak: 'streak boost', glassCannon: 'boosted shot', luckyCollar: 'collar reward',
    rainTamer: 'wet hole tamed', mulliganPocket: 'mulligan', goldenPutter: 'assisted putt',
    uphillGoat: 'climb eased', birdieFever: 'birdie boost', bouncyCork: 'water skip',
    albatrossFeather: 'long boost', moonStone: 'low-G flight', steadyGlove: 'steady swing',
  };
  assert.deepEqual(Object.keys(phrases).sort(), Object.keys(RELICS).sort());
  for (const [id, phrase] of Object.entries(phrases)) {
    assert.equal(describeRelicImpact(id, { triggers: 1 }), `1 ${phrase}`);
  }
});
