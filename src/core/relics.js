import { hashSeed, mulberry32 } from './rng.js';

export const RARITY_COLORS = { common: '#9bdbbd', rare: '#80bfff', legendary: '#ffc857' };

function relic(label, rarity, tags, blurb, mods = {}) {
  return { label, rarity, tags, blurb, mods };
}

export const RELICS = {
  featherTee: relic('Feather Tee', 'common', ['power', 'wind'], 'Tee shots carry 8% farther.'),
  windWhisperer: relic('Wind Whisperer', 'common', ['wind'], 'Halve crosswind drift.', { crosswindMul: 0.5 }),
  sweetSpot: relic('Sweet-Spot Charm', 'common', ['precision'], 'Widen the strike window by 35%.', { tightMul: 1 / 1.35 }),
  magneticLip: relic('Magnetic Lip', 'rare', ['shortgame'], 'Widen the cup by 28%.', { cupMul: 1.28 }),
  sandMaster: relic('Sand Wedge Master', 'common', ['shortgame'], 'Halve rough and bunker penalties.', { liePenaltyMul: 0.5 }),
  spinDoctor: relic('Spin Doctor', 'rare', ['precision', 'chaos'], 'Add 40% spin to shot shaping and iron or wedge backspin.', { spinMul: 1.4 }),
  fairwayStreak: relic('Fairway Streak', 'rare', ['power'], 'Each fairway in your streak adds 4% carry and 150 stars.'),
  glassCannon: relic('Glass Cannon', 'rare', ['power'], 'Gain 18% carry with 20% tighter timing.', { powerMul: 1.18, tightMul: 1.2 }),
  luckyCollar: relic("Kuri's Lucky Collar", 'common', ['camp'], 'Gain 25% more stars and a treat every third hole.', { bonusPtsMul: 1.25 }),
  rainTamer: relic('Rain Tamer', 'rare', ['wind'], 'Ignore rain slickness and rain headwind.', { wetImmune: true }),
  mulliganPocket: relic('Mulligan Pocket', 'rare', ['camp'], 'Earn a free mulligan every third hole.'),
  goldenPutter: relic('Golden Putter', 'legendary', ['shortgame'], 'Putting widens the cup by 15% and adds 45% lip-out forgiveness.'),
  uphillGoat: relic('Uphill Goat', 'common', ['shortgame', 'camp'], 'Halve the uphill slope penalty.', { uphillPenaltyMul: 0.5 }),
  birdieFever: relic('Birdie Fever', 'rare', ['power'], 'After birdie or better, gain 10% carry and 300 stars on the next hole.'),
  bouncyCork: relic('Bouncy Cork', 'rare', ['chaos'], 'The first water landing each hole has a 50% chance to skip.'),
  albatrossFeather: relic('Albatross Feather', 'legendary', ['power'], 'Gain 14% carry, a 30% wider cup and one run mulligan.', { powerMul: 1.14, cupMul: 1.3 }),
  moonStone: relic('Moon Stone', 'legendary', ['chaos'], 'Reduce gravity by 20%.', { gravityMul: 0.8 }),
  steadyGlove: relic('Steady Glove', 'common', ['precision'], 'Slow the swing meter by 8%.', { swingSpeedMul: 0.92 }),
  ricochetBark: relic('Woodland Bounce', 'rare', ['chaos'], 'Tree hits ricochet toward the fairway and award 250 stars.'),
  bunkerRocket: relic('Sand Blaster', 'rare', ['shortgame'], 'Bunker escapes fly 20% farther and earn 300 stars on the green.'),
  ringMagnet: relic('Ring Seeker', 'rare', ['precision'], 'Sky Rings widen by 35% and award 50% more stars.'),
  tailwindSail: relic('Tailwind Sail', 'common', ['wind'], 'Tailwinds grant 35% extra carry.'),
  campfireCocoa: relic('Campfire Cocoa', 'rare', ['camp'], 'Start each hole warmed up: +150 stars whenever Kuri is happy.'),
  eagleEye: relic('Eagle Eye', 'legendary', ['power'], 'Eagles and better award double stars and +1 draft reroll.'),
};

export const RELIC_HINTS = {
  featherTee: 'tee off', windWhisperer: 'play in crosswind', sweetSpot: 'time your strike',
  magneticLip: 'edge putt saves', sandMaster: 'recover rough/sand', spinDoctor: 'shape or land an iron',
  fairwayStreak: 'chain fairway hits', glassCannon: 'take a full swing', luckyCollar: 'earn stars',
  rainTamer: 'play in rain', mulliganPocket: 'use a free mulligan', goldenPutter: 'take a putt',
  uphillGoat: 'aim uphill', birdieFever: 'follow a birdie', bouncyCork: 'skip off water',
  albatrossFeather: 'take a full swing', moonStone: 'launch the ball', steadyGlove: 'time your swing',
  ricochetBark: 'hit a tree', bunkerRocket: 'escape sand to green', ringMagnet: 'fly sky rings',
  tailwindSail: 'ride a tailwind', campfireCocoa: 'pet or treat Kuri', eagleEye: 'score eagle or better',
};

for (const [id, item] of Object.entries(RELICS)) item.hint = RELIC_HINTS[id];

function synergy(id, tag, label, blurb) {
  return { id, tag, label, blurb, threshold: 2 };
}

export const SYNERGIES = [
  synergy('stormSurfer', 'wind', 'Storm Surfer', 'Turn headwinds into tailwinds.'),
  synergy('laserSight', 'precision', 'Laser Sight', 'Slow the swing meter by 15% and earn 50% more perfect-hit stars.'),
  synergy('bestFriends', 'camp', 'Best Friends', 'Kuri finds a treat and 100 stars every hole.'),
  synergy('longDrive', 'power', 'Long Drive', 'Gain 10% carry and a drive shockwave.'),
  synergy('upAndDown', 'shortgame', 'Up & Down', 'Chips and putts widen the cup by 25%.'),
  synergy('softLanding', 'chaos', 'Soft Landing', 'Reduce gravity by a further 10%.'),
];

export function createRunState(seed) {
  // The round already owns the seed. Keep the serializable inventory independent.
  return { relics: [], seen: [], streak: 0, treats: 3, mulligansUsed: 0, holesDrafted: [], rerolls: 1,
    relicStats: { byRelic: {}, bonusPoints: 0, waterSkips: 0, mulligansSaved: 0, lipSaves: 0, extraTreats: 0 } };
}

// Keep byRelic numeric for score settlement and previously saved rounds.
export function recordRelicTrigger(state, id, bonusOrOpts = 0) {
  const stats = state.relicStats ??= {};
  const { bonusPoints = 0, count = 1 } = typeof bonusOrOpts === 'number'
    ? { bonusPoints: bonusOrOpts } : bonusOrOpts;
  const triggers = stats.triggersByRelic ??= {};
  triggers[id] = (triggers[id] || 0) + Math.max(1, Math.floor(count));
  if (bonusPoints) {
    const stars = stats.byRelic ??= {};
    stars[id] = (stars[id] || 0) + bonusPoints;
    stats.bonusPoints = (stats.bonusPoints || 0) + bonusPoints;
  }
}

const impactPhrases = {
  ricochetBark: 'tree rebound',
  bunkerRocket: 'sand blast',
  ringMagnet: 'ring boost',
  tailwindSail: 'tailwind surge',
  campfireCocoa: 'cozy bonus',
  eagleEye: 'eagle surge',
  glassCannon: 'boosted shot', rainTamer: 'wet hole| tamed',
  windWhisperer: 'windy shot| calmed', bouncyCork: 'water skip', uphillGoat: 'climb| eased',
  spinDoctor: 'shaped spin', sweetSpot: 'wider window', sandMaster: 'rough save', magneticLip: 'cup save',
  goldenPutter: 'assisted putt', featherTee: 'tee boost', albatrossFeather: 'long boost',
  moonStone: 'low-G flight', steadyGlove: 'steady swing', mulliganPocket: 'mulligan',
  fairwayStreak: 'streak boost', birdieFever: 'birdie boost', luckyCollar: 'collar reward',
};

export function describeRelicImpact(relic, stat) {
  const id = relic?.id ?? relic;
  const n = (id === 'magneticLip' ? stat?.edgeSaves ?? stat?.triggers : stat?.triggers) || 0;
  if (stat?.bonusPoints > 0) {
    return `+${Math.round(stat.bonusPoints).toLocaleString()} ★${n > 1 ? ` · ${n}×` : ''}`;
  }
  if (!n) return relic?.hint ?? (stat && RELIC_HINTS[id]) ?? 'ready';
  const phrase = impactPhrases[id];
  if (!phrase) return `${n}× active`;
  const [noun, suffix = ''] = phrase.split('|');
  const plural = noun.endsWith('bonus') ? 'es' : 's';
  return `${n} ${noun}${n === 1 ? '' : plural}${suffix}`;
}

/** Resume flight at the point of impact, keeping the horizontal heading. */
export function bounceOffWater(ball, surfaceY, radius) {
  ball.y = surfaceY + radius;
  ball.vy = Math.max(4.5, Math.abs(ball.vy) * 0.62);
  ball.vx *= 0.78;
  ball.vz *= 0.78;
  ball.mode = 'air';
}

export function shouldDraftAfterHole(holeIndex, totalHoles) {
  if (totalHoles === 3) return holeIndex === 0 || holeIndex === 1;
  return (totalHoles === 9 || totalHoles === 18) && holeIndex < totalHoles - 1 &&
    [0, 2, 5, 8, 11, 14].includes(holeIndex);
}

/** Opportunities come from the same generated layout that will be played. */
export function draftOpportunities(spec, liquid) {
  const tips = {};
  if (spec.green.channel) {
    tips.magneticLip = tips.goldenPutter = 'Next hole · Putt through the walled lane.';
  } else {
    if (spec.gimmick?.kind === 'rings') tips.ringMagnet = 'Next hole · Aim your flight through the Sky Rings.';
    if (spec.water.length && liquid === 'water') tips.bouncyCork = 'Next hole · Risk a line over water for a chance to skip.';
    if (spec.bunkers.length) {
      tips.sandMaster = 'Next hole · Recover distance if you find sand.';
      tips.bunkerRocket = 'Next hole · Aim a bunker escape at the green.';
    }
    if (spec.par === 5) tips.featherTee = 'Next hole · Use the longer drive on this par 5.';
  }
  return tips;
}

/** Pure offer. Record shown ids in seen and the chosen id in relics when committing the draft. */
export function rollRelicDraft(seed, holeIndex, runState, count = 3, rerollCount = 0, context) {
  const rng = mulberry32(hashSeed(`${seed}:relics:${holeIndex}${rerollCount ? `:${rerollCount}` : ''}`));
  const owned = new Set(runState?.relics);
  const seen = new Set(runState?.seen);
  const excluded = new Set(runState?.excluded);
  if (context?.remainingGimmicks != null && !new Set(context.remainingGimmicks).has('rings')) {
    excluded.add('ringMagnet');
    excluded.add('ringSeeker');
  }
  const pool = Object.keys(RELICS).filter(id => !owned.has(id) && !excluded.has(id));
  const weights = { common: 6, rare: 3, legendary: 1 };
  const ownedTags = new Set([...owned].flatMap(id => RELICS[id]?.tags || []));
  const weight = id => weights[RELICS[id].rarity] * (RELICS[id].tags.some(tag => ownedTags.has(tag)) ? 2.8 : 1);
  const result = [];
  while (pool.length && result.length < Math.floor(count)) {
    const unseen = pool.filter(id => !seen.has(id));
    let candidates = unseen.length ? unseen : pool;
    const focus = new Set(result.map(item => item.tags[0]));
    const different = candidates.filter(id => !focus.has(RELICS[id].tags[0]));
    if (different.length) candidates = different;
    if (!result.length && context?.opportunities) {
      const suited = candidates.filter(id => context.opportunities[id]);
      if (suited.length) candidates = suited;
    }
    if (result.length === 1 && context?.opportunities && owned.size) {
      const active = activeSynergies(owned).length;
      const unlockers = candidates.filter(id => activeSynergies([...owned, id]).length > active);
      if (unlockers.length) candidates = unlockers;
    }
    let draw = rng() * candidates.reduce((sum, id) => sum + weight(id), 0);
    const id = candidates.find(id => (draw -= weight(id)) < 0);
    const item = { id, ...RELICS[id] };
    if (context?.opportunities?.[id]) item.opportunity = context.opportunities[id];
    result.push(item);
    pool.splice(pool.indexOf(id), 1);
  }
  return result;
}

export function pickRelicChoices(owned, seed, count = 3, context) {
  return rollRelicDraft(seed, 0, { relics: owned }, count, 0, context);
}

export function activeSynergies(relicIds) {
  const ids = [...new Set(relicIds)].filter(id => Object.hasOwn(RELICS, id));
  return SYNERGIES.filter(s => ids.filter(id => RELICS[id].tags.includes(s.tag)).length >= s.threshold);
}

/** Snapshot, safe to recompute per shot. holeIndex is zero-based. extraTreats and
 * bonusPts are awards for this hole (settle once). freeMulligans is the total
 * entitlement so far, before subtracting runState.mulligansUsed.
 * streak counts consecutive fairways; previousToPar is the last hole's strokes minus par.
 * shotType: 'tee', 'chip', 'putt' or other. waterSkipUsed consumes this hole's attempt.
 */
export function computeRelicMods(relicIds, context = {}) {
  const ids = new Set(relicIds);
  const synergies = activeSynergies(ids);
  const mods = {
    powerMul: 1, cupMul: 1, windMul: 1, crosswindMul: 1, liePenaltyMul: 1, tightMul: 1,
    gravityMul: 1, wetImmune: false, waterSkip: false, waterSkipChance: 0, spinMul: 1,
    bonusPtsMul: 1, bonusPts: 0, bonusByRelic: {}, bonusBySynergy: {}, freeMulligans: 0, extraTreats: 0, swingSpeedMul: 1,
    uphillPenaltyMul: 1, lipForgivenessMul: 1, perfectBonusMul: 1, shockwave: false,
    windBoost: false, synergies,
  };
  for (const id of ids) {
    if (!Object.hasOwn(RELICS, id)) continue;
    for (const [key, value] of Object.entries(RELICS[id].mods)) {
      if (value === true) mods[key] = true;
      else mods[key] *= value;
    }
  }
  const hole = (context.holeIndex ?? 0) + 1;
  if (ids.has('featherTee') && context.shotType === 'tee') mods.powerMul *= 1.08;
  if (ids.has('fairwayStreak')) {
    const streak = Math.max(0, context.streak || 0);
    mods.powerMul *= 1 + 0.04 * streak;
    mods.bonusByRelic.fairwayStreak = 150 * streak;
  }
  if (ids.has('birdieFever') && context.previousToPar < 0) {
    mods.powerMul *= 1.1;
    mods.bonusByRelic.birdieFever = 300;
  }
  if (ids.has('luckyCollar') && hole % 3 === 0) mods.extraTreats++;
  if (ids.has('albatrossFeather')) mods.freeMulligans++;
  if (ids.has('mulliganPocket')) mods.freeMulligans += Math.floor(hole / 3);
  if (ids.has('bouncyCork') && !context.waterSkipUsed) {
    mods.waterSkip = true;
    mods.waterSkipChance = 0.5;
  }
  if (ids.has('goldenPutter') && context.shotType === 'putt') {
    mods.cupMul *= 1.15;
    mods.lipForgivenessMul *= 1.45;
  }
  for (const { tag } of synergies) {
    switch (tag) {
      case 'wind': mods.windBoost = true; break;
      case 'precision':
        mods.swingSpeedMul *= 0.85;
        mods.perfectBonusMul *= 1.5;
        break;
      case 'camp':
        mods.extraTreats++;
        mods.bonusBySynergy.bestFriends = 100;
        break;
      case 'power': mods.powerMul *= 1.1; mods.shockwave = true; break;
      case 'shortgame':
        if (['chip', 'putt'].includes(context.shotType)) mods.cupMul *= 1.25;
        break;
      case 'chaos': mods.gravityMul *= 0.9; break;
    }
  }
  mods.bonusPts = [...Object.values(mods.bonusByRelic), ...Object.values(mods.bonusBySynergy)].reduce((sum, pts) => sum + pts, 0);
  return mods;
}
