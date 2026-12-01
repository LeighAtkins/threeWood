import { createGameRng } from '../core/rng.js';
import { BIOMES, biomeForHole } from './biomes.js';
import { pathLength, pointAlongPath, pathInfo, blobCovers, greenDistance, laneRails } from './shapes.js';
import { courseTuning } from '../core/progression.js';

/**
 * The course generator.
 *
 * Holes are designed the way a level designer would, not by a noise function:
 * pick an archetype, lay tee -> corner -> green along a path, dress it with
 * hazards that create a decision, then check it for fairness and REJECT bad
 * layouts. Everything is deterministic from the round seed.
 *
 * Coordinates: one square tile per hole, world units ≈ yards. The hole is
 * laid out heading +X from the origin, then rotated and centred in the tile.
 */

export const TILE_HALF = 240;

function roundLaneBends(pts) {
  // Tangent arcs leave room for both sides of the bumper at the inside of a turn.
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const l1 = Math.hypot(b.x - a.x, b.z - a.z), l2 = Math.hypot(c.x - b.x, c.z - b.z);
    const ux = (b.x - a.x) / l1, uz = (b.z - a.z) / l1;
    const vx = (c.x - b.x) / l2, vz = (c.z - b.z) / l2;
    const turn = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
    const tangent = Math.tan(Math.abs(turn) / 2);
    const setback = Math.min(6.7 * tangent, l1 * .48, l2 * .48);
    const radius = setback / tangent, sign = Math.sign(turn);
    const rx = uz * radius * sign, rz = -ux * radius * sign;
    const cx = b.x - ux * setback - rx, cz = b.z - uz * setback - rz;
    const steps = 2 * Math.ceil(Math.abs(turn) / .38);
    for (let j = 0; j <= steps; j++) {
      const angle = turn * j / steps, cos = Math.cos(angle), sin = Math.sin(angle);
      const p = { x: cx + rx * cos - rz * sin, z: cz + rx * sin + rz * cos };
      if (2 * j === steps) p.bend = true;
      out.push(p);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Crazy golf: a long winding lane (90-130 m) of six to eight legs that snake
 * left and right, now and then doubling back, every bend rounded off. No
 * leg comes near another (the rails of two legs never touch), so the ball
 * can only bank round the way the lane goes. Null if no good one is found.
 */
function lanePath(rng) {
  const CLEAR = 12; // metres between the centre lines of any two legs that are not neighbours
  const segDist = (a, b, c, d) => {
    // shortest distance between segments ab and cd (sampled: legs are short)
    let m = Infinity;
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t;
      const dx = d.x - c.x, dz = d.z - c.z, l2 = dx * dx + dz * dz || 1;
      const u = Math.max(0, Math.min(1, ((px - c.x) * dx + (pz - c.z) * dz) / l2));
      m = Math.min(m, Math.hypot(px - c.x - dx * u, pz - c.z - dz * u));
    }
    return m;
  };
  for (let tries = 0; tries < 80; tries++) {
    const n = 6 + Math.floor(rng.rng() * 3);
    const pts = [{ x: 0, z: 0 }];
    let heading = 0, side = rng.sign(), total = 0, ok = true;
    for (let i = 0; i < n && ok; i++) {
      if (i > 0) {
        // Mostly the other way each time (a snake); sometimes the same way again (a hairpin)
        if (rng.rng() < 0.72) side = -side;
        heading += side * (rng.range(38, 92) * Math.PI) / 180;
      }
      const len = i === 0 ? rng.range(13, 17) : rng.range(10, 18);
      const p = pts[pts.length - 1];
      const q = { x: p.x + Math.cos(heading) * len, z: p.z + Math.sin(heading) * len };
      for (let j = 0; j < pts.length - 2 && ok; j++) if (segDist(p, q, pts[j], pts[j + 1]) < CLEAR) ok = false;
      pts.push(q);
      total += len;
    }
    if (!ok || total < 88 || total > 135) continue;
    return roundLaneBends(pts);
  }
  return null;
}   // half-width of the terrain tile
export const PLAY_HALF = 228;   // beyond this is out of bounds
const FEATURE_BOUND = 205;      // tee/green/hazards must sit inside this

export const ARCHETYPES = {
  straight:      { label: 'Straightaway',  blurb: 'Bunkers pinch the landing zone. Find the short grass.' },
  doglegL:       { label: 'Dogleg Left',   blurb: 'Cut the corner over the water for a short approach, or play round.' },
  doglegR:       { label: 'Dogleg Right',  blurb: 'Cut the corner over the water for a short approach, or play round.' },
  doubleDogleg:  { label: 'The Serpent',   blurb: 'Two turns, with a lake inside the first. Three good shots, or two brave ones.' },
  overWater:     { label: 'The Carry',     blurb: 'Water between you and the flag. Commit.' },
  waterApproach: { label: 'The Moat',      blurb: 'A pond guards the front of the green.' },
  lakeside:      { label: 'Lakeside',      blurb: 'Water all down one side. Bail out the other.' },
  cape:          { label: 'The Cape',      blurb: 'Bite off as much lake as you dare.' },
  bottleneck:    { label: 'The Chute',     blurb: 'A narrow gate of trees. Thread it.' },
  elevatedGreen: { label: 'The Tabletop',  blurb: 'A raised green. Short rolls all the way back.' },
  potBunkers:    { label: 'Postage Stamp', blurb: 'A tiny target ringed with sand.' },
  dunes:         { label: 'The Gauntlet',  blurb: 'Bunkers staggered all the way home.' },
  islandGreen:   { label: 'The Island',    blurb: 'Carry the water and land on the island green.' },
  // Holes shaped by the land itself (spec.shape, built in courseWorld.js)
  lookout:       { label: 'The Lookout',   blurb: 'Tee off from the cliff top. It hangs for ever.' },
  skiJump:       { label: 'Ski Jump',      blurb: 'Downhill all the way. Let it fly.' },
  ascent:        { label: 'The Ascent',    blurb: 'Every yard is uphill. Take more club.' },
  halfpipe:      { label: 'The Half-Pipe', blurb: 'Banked sides feed the ball back to the middle.' },
  hogsback:      { label: "Hog's Back",    blurb: 'The fairway is a ridge. Miss it and the ball runs away.' },
  terraces:      { label: 'The Terraces',  blurb: 'Three shelves down the hill. Land on one.' },
  gorge:         { label: 'The Gorge',     blurb: 'A creek at the bottom of a ravine. Carry it, or lay up short.' },
  punchbowl:     { label: 'The Punchbowl', blurb: 'Hit the bowl and it feeds to the flag.' },
  // Holes that play like something else entirely
  minigolf:      { label: 'Crazy Golf',    blurb: 'Bank your putt off the rails to get around the bends.' },
};

/** Toys on the hole: something to aim at besides the flag (render/gimmicks.js). */
export const GIMMICKS = {
  rings:    { label: 'Sky Rings',  blurb: 'Fly the ball through the rings. Swipe to steer.' },
  bullseye: { label: 'Bullseye',   blurb: 'Land the tee shot on the target.' },
  boing:    { label: 'Mushrooms',  blurb: 'Land on a mushroom. Boing!' },
};

// Par -> [min, max] hole length
// Par 5s are long enough that getting home in two takes two pure strikes
// (a driver carries ~200): a decision, not a formality
export const PAR_BANDS = { 3: [100, 165], 4: [250, 330], 5: [425, 475] };

/**
 * The 18-hole routing (par 72). Pacing is authored: a gentle open, a
 * signature hole in each third, and the island green at 17. Which world
 * each three-hole stretch is played in comes from the seed (biomes.js).
 */
// (par 70) The opening is where players decide whether to stay, so no two
// of the first holes play alike, and none is a plain drive down a fairway:
// a giant cup to ace, crazy golf, a ski jump through rings, a half-pipe of
// mushrooms, a cliff-top par 3, then the lake.
// (par 72) Laid out like a course: an easy, generous opening to learn the
// swing on, the first real decision by the third tee, a par 3 and a par 5
// in each half, water and the gorge in the middle, and the hardest asks
// (the island, the serpent) late. Each hole's risk/reward was checked with
// bots at three skills (docs/course-design.md).
export const ROUND_PLAN = [
  { par: 4, archetypes: ['skiJump'], gimmick: 'rings' },          // 1  downhill, confidence
  { par: 4, archetypes: ['minigolf'] },                           // 2  putting, the walls (a long winding lane)
  { par: 4, archetypes: ['doglegR', 'doglegL'] },                 // 3  cut the corner over water?
  { par: 5, archetypes: ['halfpipe'], gimmick: 'boing' },         // 4  long, forgiving sides
  { par: 3, archetypes: ['lookout'] },                            // 5  cliff-top, judge the drop
  { par: 4, archetypes: ['lakeside'], gimmick: 'rings' },         // 6  water down one side
  { par: 4, archetypes: ['bottleneck'] },                         // 7  thread the gate
  { par: 5, archetypes: ['terraces'] },                           // 8  land on a shelf
  { par: 4, archetypes: ['hogsback'], gimmick: 'bullseye' },      // 9  hold the ridge
  { par: 3, archetypes: ['dunes'] },                              // 10 bunkers all the way home (short: keeps the round par 72)
  { par: 4, archetypes: ['doglegL', 'doglegR'], gimmick: 'boing' }, // 11 the other dogleg
  { par: 5, archetypes: ['cape'] },                               // 12 bite off the lake
  { par: 4, archetypes: ['gorge'] },                              // 13 carry the creek, or lay up
  { par: 3, archetypes: ['potBunkers', 'overWater'], gimmick: 'bullseye' }, // 14 a tiny target
  { par: 5, archetypes: ['doubleDogleg'], gimmick: 'rings' },     // 15 two turns
  { par: 4, archetypes: ['ascent', 'waterApproach'] },            // 16 uphill, or the moat
  { par: 3, archetypes: ['islandGreen'] },                        // 17 all carry
  { par: 4, archetypes: ['punchbowl', 'minigolf'] },              // 18 a feed to the flag, or putt-putt (par 4 bowl)
];

/** Which course holes make up a round of the given length. */
export function roundHoles(length) {
  if (length >= 18) return ROUND_PLAN.map((_, i) => i + 1);
  if (length === 9) return [1, 2, 3, 4, 5, 6, 12, 13, 17];
  return [1, 2, 17].slice(0, length);
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

function layoutHole(rng, plan) {
  const { par, archetype } = plan;
  const biome = BIOMES[plan.biome];
  const band = PAR_BANDS[par];
  // The course tightens as the round goes on (core/progression.js)
  const tune = courseTuning(plan.number);
  let totalLen = rng.range(band[0], band[1]);
  if (archetype === 'islandGreen') totalLen = rng.range(100, 125);
  if (archetype === 'potBunkers') totalLen = rng.range(95, 120);
  if (archetype === 'overWater') totalLen = rng.range(120, 150);
  if (archetype === 'lookout') totalLen = rng.range(135, 160);
  if (archetype === 'punchbowl') totalLen = rng.range(125, 150);
  if (archetype === 'ascent') totalLen = rng.range(255, 285);
  const mini = archetype === 'minigolf';

  const tee = { x: 0, z: 0 };
  const at = (len, ang, from = tee) => ({ x: from.x + Math.cos(ang) * len, z: from.z + Math.sin(ang) * len });
  const rad = (deg) => (deg * Math.PI) / 180;

  let path;
  let dogleg = null;
  if (mini) {
    path = lanePath(rng) || (() => {
      // (the old lane, should the winding one never come right)
      const s = rng.sign(), a = rng.range(16, 20), b = rng.range(11, 15), c = rng.range(14, 18);
      return roundLaneBends([tee, { x: a, z: 0 }, { x: a + 10, z: s * b }, { x: a + 10 + c, z: s * (b + rng.range(-3, 3)) }, { x: a + 18 + c, z: s * 2.5 }]);
    })();
  } else if (archetype === 'doglegL' || archetype === 'doglegR' || archetype === 'cape') {
    const side = archetype === 'doglegL' ? 1 : archetype === 'doglegR' ? -1 : rng.sign();
    const angle = rad(rng.range(26, 44)) * side;
    const l1 = totalLen * rng.range(0.56, 0.64);
    const corner = at(l1, 0);
    path = [tee, corner, at(totalLen - l1, angle, corner)];
    dogleg = { corner, side, l1 };
  } else if (archetype === 'doubleDogleg') {
    // An S: out, a real turn one way, back the other. The straight line from
    // the tee to the green cuts well inside the first turn (over the lake)
    const side = rng.sign();
    const a1 = rad(rng.range(34, 42)) * side;
    const l1 = totalLen * 0.42, l2 = totalLen * 0.3;
    const c1 = at(l1, 0);
    const c2 = at(l2, a1, c1);
    path = [tee, c1, c2, at(totalLen - l1 - l2, a1 * -0.55, c2)];
    dogleg = { corner: c1, side, l1 };
  } else if (par > 3) {
    // "Straight" holes still drift a little so no two play the same line
    const mid = { x: totalLen * 0.5, z: rng.range(-9, 9) };
    path = [tee, mid, { x: totalLen, z: 0 }];
  } else {
    path = [tee, { x: totalLen, z: 0 }];
  }
  totalLen = pathLength(path);
  const greenPt = path[path.length - 1];
  const prev = path[path.length - 2];

  const green = {
    x: greenPt.x,
    z: greenPt.z,
    size: archetype === 'potBunkers' ? 11.5 : par === 3 ? rng.range(13, 15) : rng.range(14, 16.5),
    angle: Math.atan2(greenPt.z - prev.z, greenPt.x - prev.x),
    elev: archetype === 'elevatedGreen' ? rng.range(1.8, 2.8) : 0,
    tiltAngle: rng.range(0, Math.PI * 2),
    tilt: rng.range(0.008, 0.024) * tune.slope,
    undulation: biome.greenUndulation * rng.range(0.8, 1.25) * tune.slope,
  };

  if (mini) {
    // The whole hole is one green: a lane 5 yards wide with banked walls
    const cx = path.reduce((t, p) => t + p.x, 0) / path.length, cz = path.reduce((t, p) => t + p.z, 0) / path.length;
    const reach = Math.max(...path.map((p) => Math.hypot(p.x - cx, p.z - cz)));
    Object.assign(green, { x: cx, z: cz, size: (reach + 9) / 1.75, angle: 0, tilt: 0.004, undulation: 0, channel: { pts: path, w: 3.4, half: 2.5 } });
  }

  const fairwayHalf = (par === 5 ? 12 : 13) * tune.fairway;
  // Where the short grass starts: par 3s only get an apron near the green
  let fairwayStart = mini ? totalLen + 99 : par === 3 ? totalLen - green.size * 2.4 : rng.range(28, 40);

  const bunkers = [];
  const water = [];
  const trees = [];

  const offPath = (along, across) => {
    const p = pointAlongPath(path, along);
    return { x: p.x - p.dirZ * across, z: p.z + p.dirX * across };
  };
  const addBunker = (along, across, r, depth = 0.5) => {
    bunkers.push({ ...offPath(along, across), r, depth, phase: rng.range(0, 6.28), wobble: 0.9 });
  };
  const addPond = (center, r, wobble = 1) => {
    water.push({ x: center.x, z: center.z, r, wobble, phase: rng.range(0, 6.28) });
  };
  const greenside = () => {
    if (rng.rng() < 0.75) addBunker(totalLen - rng.range(2, 8), rng.sign() * (green.size + 5), rng.range(4.5, 6));
  };

  // The lie of the land, for the holes that are about it
  let shape = null;
  switch (archetype) {
    case 'islandGreen':
    case 'overWater': shape = { kind: 'drop', h: 5 }; break;
    case 'lookout': shape = { kind: 'drop', h: rng.range(13, 17) }; greenside(); greenside(); break;
    case 'skiJump': shape = { kind: 'drop', h: rng.range(10, 13) }; addBunker(totalLen * 0.72, rng.sign() * (fairwayHalf + 5), rng.range(6, 8)); greenside(); break;
    case 'ascent': shape = { kind: 'climb', h: rng.range(7, 9.5) }; addBunker(totalLen * 0.6, rng.sign() * (fairwayHalf + 5), rng.range(6, 7)); greenside(); break;
    case 'halfpipe': shape = { kind: 'halfpipe', h: rng.range(3, 3.8) }; greenside(); break;
    case 'hogsback': shape = { kind: 'hogsback', h: rng.range(2, 2.6) }; addBunker(totalLen * 0.66, fairwayHalf + 9, rng.range(6, 8)); addBunker(totalLen * 0.7, -(fairwayHalf + 9), rng.range(6, 8)); break;
    case 'terraces': shape = { kind: 'terraces', h: rng.range(9, 11), steps: 3 }; greenside(); break;
    case 'gorge': {
      shape = { kind: 'gorge', h: rng.range(4, 5), at: rng.range(0.6, 0.66), w: rng.range(20, 24) };
      // A creek along the bottom, across the whole fairway: short of a full
      // carry is wet. The lay-up before it leaves a mid-iron over.
      const at = shape.at * totalLen;
      for (const across of [-fairwayHalf - 6, 0, fairwayHalf + 6]) addPond(offPath(at, across), 9.5, 0.55);
      greenside();
      break;
    }
    case 'punchbowl': shape = { kind: 'punchbowl', h: rng.range(2.4, 3) }; break;
    case 'minigolf': shape = { kind: 'channel', hump: rng.range(0.35, 0.5), at: rng.range(0.42, 0.58) }; break;
    default: break;
  }

  switch (archetype) {
    case 'straight': {
      addBunker(totalLen * 0.64, fairwayHalf + 6, rng.range(6, 8));
      addBunker(totalLen * 0.70, -(fairwayHalf + 6), rng.range(6, 8));
      greenside();
      break;
    }
    case 'doglegL':
    case 'doglegR': {
      addBunker(dogleg.l1 + 10, -dogleg.side * (fairwayHalf + 5), rng.range(6, 8));
      addBunker(totalLen - 6, dogleg.side * (green.size + 5), rng.range(5, 6));
      // The short cut over the inside of the corner crosses a pond: carry it
      // and the approach is a wedge; come up short and it is a drop and a long
      // one. Trees behind the pond close the door on going round the inside.
      const r = rng.range(17, 22);
      addPond(offPath(dogleg.l1 - 6, dogleg.side * (fairwayHalf + 6 + r)), r, 0.75);
      const n = rng.int(5, 7);
      for (let i = 0; i < n; i++) {
        const along = dogleg.l1 + rng.range(-10, 14);
        const across = dogleg.side * (fairwayHalf + 2 * r + rng.range(8, 22));
        trees.push({ ...offPath(along, across), s: rng.range(1.0, 1.4) });
      }
      break;
    }
    case 'doubleDogleg': {
      addBunker(dogleg.l1 + 8, -dogleg.side * (fairwayHalf + 5), rng.range(6, 8));
      addBunker(totalLen * 0.72, dogleg.side * (fairwayHalf + 5), rng.range(6, 8));
      // The straight line from tee to green cuts inside the first turn: the
      // lake sits between that line and the corner, so going for it means
      // carrying water, and the fairway round the outside stays dry
      const c1 = dogleg.corner, gx = greenPt.x, gz = greenPt.z;
      const L = Math.hypot(gx - tee.x, gz - tee.z) || 1, ux = (gx - tee.x) / L, uz = (gz - tee.z) / L;
      const t = (c1.x - tee.x) * ux + (c1.z - tee.z) * uz;
      const foot = { x: tee.x + ux * t, z: tee.z + uz * t };   // nearest point on the chord to the corner
      const gap = Math.hypot(foot.x - c1.x, foot.z - c1.z);
      const r = Math.max(18, Math.min(30, gap * 0.6));
      // Centred on the chord where a driver comes down (195-235 yards out), so
      // the straight line has to carry it or go round
      addPond({ x: tee.x + ux * 232, z: tee.z + uz * 232 }, r, 0.7);
      greenside();
      break;
    }
    case 'cape': {
      // Lake fills the inside of the corner: the brave line carries it
      const r = rng.range(30, 38);
      const inside = offPath(dogleg.l1 - 8, dogleg.side * (fairwayHalf * 0.5 + r));
      addPond(inside, r, 0.7);
      addBunker(dogleg.l1 + 14, -dogleg.side * (fairwayHalf + 5), rng.range(6, 7));
      greenside();
      break;
    }
    case 'overWater': {
      const r = rng.range(24, 32);
      addPond(offPath(totalLen * rng.range(0.42, 0.52), 0), r);
      fairwayStart = totalLen - green.size * 2.2;
      greenside();
      break;
    }
    case 'waterApproach': {
      const r = rng.range(17, 22);
      addPond(offPath(totalLen - green.size * 1.5 - r - 6, rng.range(-6, 6)), r, 0.8);
      addBunker(totalLen + 2, rng.sign() * (green.size + 5), rng.range(5, 6));
      break;
    }
    case 'lakeside': {
      const side = rng.sign();
      const r = rng.range(30, 40);
      addPond(offPath(totalLen * rng.range(0.55, 0.68), side * (fairwayHalf * 0.55 + r)), r, 0.8);
      addBunker(totalLen * 0.62, -side * (fairwayHalf + 6), rng.range(6, 8));
      greenside();
      break;
    }
    case 'bottleneck': {
      const gateAlong = totalLen * rng.range(0.56, 0.64);
      const gap = rng.range(11, 13);
      for (const side of [1, -1]) {
        for (let i = 0; i < 4; i++) {
          const along = gateAlong - 16 + i * 10 + rng.range(-2, 2);
          trees.push({ ...offPath(along, side * (gap + 4.5 + rng.range(0, 3))), s: rng.range(1.1, 1.4) });
          trees.push({ ...offPath(along + 4, side * (gap + 14 + rng.range(0, 8))), s: rng.range(1.0, 1.4) });
        }
      }
      addBunker(totalLen * 0.84, rng.sign() * (fairwayHalf + 5), rng.range(5, 7));
      greenside();
      break;
    }
    case 'elevatedGreen': {
      addBunker(totalLen - 4, green.size + 5, rng.range(5, 6), 0.7);
      addBunker(totalLen - 4, -(green.size + 5), rng.range(5, 6), 0.7);
      if (par > 3) addBunker(totalLen * 0.66, rng.sign() * (fairwayHalf + 6), rng.range(6, 8));
      break;
    }
    case 'potBunkers': {
      const n = 5;
      const start = rng.range(0, 6.28);
      for (let i = 0; i < n; i++) {
        const a = start + (i / n) * Math.PI * 2 + rng.range(-0.25, 0.25);
        bunkers.push({
          x: green.x + Math.cos(a) * (green.size * 1.32 + 3),
          z: green.z + Math.sin(a) * (green.size * 1.2 + 3),
          r: rng.range(3.2, 4.2), depth: 0.95, phase: rng.range(0, 6.28), wobble: 0.5,
        });
      }
      break;
    }
    case 'dunes': {
      let side = rng.sign();
      for (let f = 0.34; f < 0.9; f += rng.range(0.13, 0.18)) {
        addBunker(totalLen * f, side * (fairwayHalf + rng.range(3, 7)), rng.range(5, 7.5), 0.7);
        side = -side;
      }
      greenside();
      break;
    }
    case 'islandGreen': {
      addPond({ x: green.x, z: green.z }, green.size * 2.7, 0.3);
      fairwayStart = totalLen; // no fairway: it's all carry
      break;
    }
  }

  // --- A fishing pond: somewhere to go in on purpose ---
  // Fishing is worth points, so most dry holes get a pond off to one side of
  // the fairway, out of the way of anyone playing golf but a short detour for
  // anyone who would rather catch dinner.
  let fishing = null;
  if (!water.length && par > 3 && rng.rng() < 0.85) {
    const side = rng.sign();
    const r = rng.range(9, 12);
    const at = totalLen * rng.range(0.3, 0.62);
    let spot = offPath(at, side * (fairwayHalf + 10 + r));
    // (crazy golf: the lane winds, so walk the pond out until it clears every
    // leg of the table with room to spare: the rails are walls, not a bank)
    const clear = (p) => !green.channel || pathInfo(green.channel.pts, p.x, p.z).dist - r * 1.7 > laneRails(green.channel).side + 2;
    for (let k = 1; k < 8 && !clear(spot); k++) spot = offPath(at, side * (fairwayHalf + 10 + r + k * 5));
    const pond = { x: spot.x, z: spot.z, r, wobble: 0.8, phase: rng.range(0, 6.28), fishing: true };
    if (clear(spot) && !bunkers.some((b) => Math.hypot(b.x - pond.x, b.z - pond.z) < b.r + r + 4)) {
      water.push(pond);
      fishing = { x: pond.x, z: pond.z, r, side };
    }
  }

  // --- Pin: somewhere honest on the putting surface ---
  // (crazy golf's cup is at the end of the lane)
  let pin = { x: green.x, z: green.z };
  if (mini) pin = { ...pointAlongPath(path, totalLen - 2) };
  for (let i = 0; i < (mini ? 0 : 30); i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(tune.pinNear, tune.pinFar) * green.size;
    const c = { x: green.x + Math.cos(a) * d, z: green.z + Math.sin(a) * d };
    if (greenDistance(green, c.x, c.z) < tune.pinEdge) { pin = c; break; }
  }

  // --- Scattered trees in the rough (never in the play corridor) ---
  const blocked = (x, z, pad) =>
    Math.hypot(x - tee.x, z - tee.z) < 16 + pad ||
    greenDistance(green, x, z) < 1.55 + pad / green.size ||
    water.some((w) => blobCovers(w, x, z, 5 + pad)) ||
    bunkers.some((b) => blobCovers(b, x, z, 4 + pad));

  for (let i = trees.length - 1; i >= 0; i--) {
    if (blocked(trees[i].x, trees[i].z, 0)) trees.splice(i, 1);
  }
  const corridor = fairwayHalf + 10;
  const span = totalLen * 0.5 + 95;
  const cx = (tee.x + greenPt.x) / 2, cz = (tee.z + greenPt.z) / 2;
  for (let i = 0; i < biome.treeCount * 5 && trees.length < biome.treeCount; i++) {
    const x = cx + rng.range(-span, span);
    const z = cz + rng.range(-span, span);
    const info = pathInfo(path, x, z);
    if (info.dist < corridor || info.dist > 120) continue;
    if (blocked(x, z, 2)) continue;
    if (trees.some((t) => Math.hypot(x - t.x, z - t.z) < 8)) continue;
    trees.push({ x, z, s: rng.range(0.8, 1.35) });
  }

  // --- Rotate the whole hole and centre it in the tile ---
  const theta = rng.range(0, Math.PI * 2);
  const cosT = Math.cos(theta), sinT = Math.sin(theta);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const rot = (p) => {
    const x = p.x * cosT - p.z * sinT, z = p.x * sinT + p.z * cosT;
    p.x = x; p.z = z;
  };
  const pathPts = path.map((p) => ({ ...p }));
  pathPts.forEach(rot);
  for (const p of pathPts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const ox = -(minX + maxX) / 2, oz = -(minZ + maxZ) / 2;
  const move = (p) => { rot(p); p.x += ox; p.z += oz; };
  pathPts.forEach((p) => { p.x += ox; p.z += oz; });
  [green, pin, ...bunkers, ...water, ...trees].forEach(move);
  if (fishing) move(fishing);
  green.angle += theta;
  green.tiltAngle += theta;
  if (green.channel) green.channel = { ...green.channel, pts: pathPts };

  const windSpeed = Math.round(rng.range(biome.wind[0], biome.wind[1]) * tune.wind);
  const windAngle = rng.range(0, Math.PI * 2);

  const spec = {
    seed: plan.seed,
    number: plan.number,
    par,
    archetype,
    biome: biome.id,
    length: Math.round(totalLen),
    path: pathPts,
    tee: { x: pathPts[0].x, z: pathPts[0].z },
    green,
    pin,
    fairwayHalf,
    fairwayStart,
    shape,
    fishing,
    gimmick: plan.gimmick ? buildGimmick(plan.gimmick, rng, { pathPts, totalLen, fairwayHalf, green, par, water, bunkers }) : null,
    bunkers,
    water,
    trees,
    difficulty: tune.difficulty,
    wind: { speed: windSpeed, x: Math.cos(windAngle) * windSpeed, z: Math.sin(windAngle) * windSpeed },
  };
  spec.carryRequired = computeCarry(spec);
  return spec;
}

/** Where a hole's toys stand (already in tile coordinates). Rings are hung at the tee, from the shot itself. */
function buildGimmick(kind, rng, { pathPts, totalLen, fairwayHalf, green, par, water, bunkers }) {
  const clear = (p, m) => !water.some((w) => blobCovers(w, p.x, p.z, m)) && !bunkers.some((b) => blobCovers(b, p.x, p.z, m));
  const off = (along, across) => {
    const p = pointAlongPath(pathPts, along);
    return { x: p.x - p.dirZ * across, z: p.z + p.dirX * across };
  };
  if (kind === 'bullseye') {
    // Where a good drive finishes; on a short hole, short of the green
    for (const along of par > 3 ? [178, 168, 158, 188] : [totalLen - green.size * 2.6]) {
      const p = off(Math.min(along, totalLen - green.size * 2.4), rng.range(-3, 3));
      if (clear(p, 13)) return { kind, x: p.x, z: p.z };
    }
    return null;
  }
  if (kind === 'boing') {
    const pads = [];
    const tries = [[150, fairwayHalf + 5], [172, -(fairwayHalf + 5)], [totalLen - green.size * 2.2 - 14, rng.sign() * 7], [120, -(fairwayHalf + 4)]];
    for (const [along, across] of tries) {
      if (along < 60 || along > totalLen - green.size * 1.8) continue;
      const p = off(along, across);
      if (clear(p, 6) && pads.length < 3) pads.push({ x: p.x, z: p.z, r: 2.6 });
    }
    return pads.length ? { kind, pads } : null;
  }
  return { kind };
}

/** Longest stretch of water the play line crosses. */
function computeCarry(spec) {
  if (!spec.water.length) return 0;
  const len = pathLength(spec.path);
  let maxCarry = 0, cur = 0;
  for (let d = 0; d <= len; d += 1) {
    const p = pointAlongPath(spec.path, d);
    const wet = greenDistance(spec.green, p.x, p.z) > 1.15 && spec.water.some((w) => blobCovers(w, p.x, p.z));
    cur = wet ? cur + 1 : 0;
    maxCarry = Math.max(maxCarry, cur);
  }
  return maxCarry;
}

// ---------------------------------------------------------------------------
// Fitness: fairness and readability. Bad holes are rejected and re-rolled.
// ---------------------------------------------------------------------------

function evaluateFitness(spec) {
  const checks = {};
  const { green, tee, pin } = spec;
  const wetAt = (x, z, m) => spec.water.some((w) => blobCovers(w, x, z, m));
  const sandAt = (x, z, m) => spec.bunkers.some((b) => blobCovers(b, x, z, m));

  checks.inBounds = [...spec.path, ...spec.water, ...spec.bunkers].every(
    (p) => Math.abs(p.x) + (p.r || 0) <= FEATURE_BOUND && Math.abs(p.z) + (p.r || 0) <= FEATURE_BOUND);
  checks.teeClear = !wetAt(tee.x, tee.z, 12) && !sandAt(tee.x, tee.z, 8);
  checks.pinClear = !sandAt(pin.x, pin.z, 4);
  checks.greenDry = spec.archetype === 'islandGreen' || !wetAt(green.x, green.z, green.size * 0.9);
  checks.carryOk = spec.carryRequired <= 120;
  checks.waterInPlay = !['overWater', 'islandGreen'].includes(spec.archetype) || spec.carryRequired >= 18;

  // The drive needs somewhere dry to land (par 4/5)
  if (spec.par > 3) {
    let ok = false;
    for (let d = 150; d <= 195; d += 5) {
      const p = pointAlongPath(spec.path, Math.min(d, spec.length - 30));
      if (!wetAt(p.x, p.z, 3) && !sandAt(p.x, p.z, 1)) { ok = true; break; }
    }
    checks.landingClear = ok;
  }

  const names = Object.keys(checks);
  const passed = names.filter((n) => checks[n]).length;
  return { checks, score: passed / names.length, pass: passed === names.length };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Design hole `holeNumber` (1..18) of the course grown from `seedString`.
 * Re-rolls with attempt sub-seeds until the fitness checks pass.
 */
export function designHole(seedString, holeNumber, request = {}) {
  const holeRng = createGameRng(`${seedString}:design-${holeNumber}`);
  const plan = ROUND_PLAN[(holeNumber - 1) % ROUND_PLAN.length];
  const archetype = request.archetype || holeRng.pick(plan.archetypes);
  const par = request.par || plan.par;
  const biome = request.biome || biomeForHole(seedString, holeNumber);

  let best = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const rng = holeRng.fork(`attempt-${attempt}`);
    const spec = layoutHole(rng, { seed: seedString, number: holeNumber, par, archetype, biome, gimmick: request.gimmick ?? plan.gimmick });
    const fitness = evaluateFitness(spec);
    spec.fitness = { ...fitness, attempts: attempt + 1 };
    if (fitness.pass) return spec;
    if (!best || fitness.score > best.fitness.score) best = spec;
  }
  best.fitness.bestEffort = true;
  return best;
}
