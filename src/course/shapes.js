/**
 * Shared course geometry — the single definition of every shape on a hole.
 * The designer's fairness checks, the height model, the surface classifier
 * and the minimap all call these, so they can never disagree about where a
 * pond or a green actually is. Pure module.
 */

export function smoothstep(a, b, x) {
  if (a === b) return x < a ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// --- Play path (tee -> ... -> green polyline) -------------------------------

export function pathLength(path) {
  let len = 0;
  for (let i = 1; i < path.length; i++) {
    len += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  }
  return len;
}

/** Point at distance `d` along the path, with the local direction. */
export function pointAlongPath(path, d) {
  let remaining = d;
  for (let i = 1; i < path.length; i++) {
    const dx = path[i].x - path[i - 1].x;
    const dz = path[i].z - path[i - 1].z;
    const segLen = Math.hypot(dx, dz);
    if (remaining <= segLen || i === path.length - 1) {
      const t = segLen > 0 ? Math.max(0, Math.min(1, remaining / segLen)) : 0;
      return {
        x: path[i - 1].x + dx * t,
        z: path[i - 1].z + dz * t,
        dirX: segLen > 0 ? dx / segLen : 1,
        dirZ: segLen > 0 ? dz / segLen : 0,
      };
    }
    remaining -= segLen;
  }
  const last = path[path.length - 1];
  return { x: last.x, z: last.z, dirX: 1, dirZ: 0 };
}

const _pathSegCache = new WeakMap();
function pathSegments(path) {
  let segs = _pathSegCache.get(path);
  if (segs) return segs;
  segs = [];
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    const ax = path[i - 1].x, az = path[i - 1].z;
    const dx = path[i].x - ax, dz = path[i].z - az;
    const segLen = Math.hypot(dx, dz);
    if (segLen === 0) continue;
    segs.push({ ax, az, ux: dx / segLen, uz: dz / segLen, segLen, walked });
    walked += segLen;
  }
  _pathSegCache.set(path, segs);
  return segs;
}

/** Zero-allocation nearest point on the path written into `out`. */
export function pathInfoInto(path, x, z, out) {
  const segs = pathSegments(path);
  let bestD2 = Infinity, along = 0, across = 0, nearestX = x, nearestZ = z;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const px = x - s.ax, pz = z - s.az;
    let proj = px * s.ux + pz * s.uz;
    if (proj < 0) proj = 0;
    else if (proj > s.segLen) proj = s.segLen;
    const rx = px - s.ux * proj, rz = pz - s.uz * proj;
    const d2 = rx * rx + rz * rz;
    if (d2 < bestD2) {
      bestD2 = d2;
      along = s.walked + proj;
      across = px * -s.uz + pz * s.ux;
      nearestX = s.ax + s.ux * proj;
      nearestZ = s.az + s.uz * proj;
    }
  }
  out.dist = Math.sqrt(bestD2);
  out.along = along;
  out.across = across;
  out.nearestX = nearestX;
  out.nearestZ = nearestZ;
  return out;
}

/** Nearest point on the path: distance to it, distance along, signed side. */
export function pathInfo(path, x, z) {
  return pathInfoInto(path, x, z, { dist: Infinity, along: 0, across: 0 });
}

// --- Organic blobs (ponds, bunkers) ----------------------------------------

/** Radius of a wobbly blob in direction `angle`. */
export function blobRadius(shape, angle) {
  const w = shape.wobble ?? 1;
  const p = shape.phase || 0;
  const f = 1 + w * (0.26 * Math.sin(angle * 2 + p) + 0.16 * Math.sin(angle * 3 + p * 2.3) + 0.1 * Math.sin(angle * 5 + p * 0.7));
  return shape.r * Math.max(0.45, f);
}

/** Normalised blob distance: < 1 inside, 1 on the edge. */
export function blobDistance(shape, x, z) {
  const dx = x - shape.x, dz = z - shape.z;
  const d2 = dx * dx + dz * dz;
  const lim = shape.r * 1.7;
  if (d2 > lim * lim) return Math.sqrt(d2) / shape.r; // far outside: skip the trig
  return Math.sqrt(d2) / blobRadius(shape, Math.atan2(dz, dx));
}

export function blobCovers(shape, x, z, margin = 0) {
  const dx = x - shape.x, dz = z - shape.z;
  const lim = shape.r * 1.7 + margin;
  const d2 = dx * dx + dz * dz;
  if (d2 > lim * lim) return false;
  return Math.sqrt(d2) < blobRadius(shape, Math.atan2(dz, dx)) + margin;
}

// --- The green --------------------------------------------------------------

/**
 * Kidney-shaped green, long axis along the approach. < 1 inside the putting
 * surface; FRINGE_EDGE marks the outside of the collar.
 */
export const FRINGE_EDGE = 1.13;

/**
 * The bumper's inner face is one radius from the centreline, including
 * the semicircles around the tee and the cup.
 */
export function laneRails(channel) {
  const radius = channel.half + 1.64;
  return { side: radius, end: radius };
}

const _greenTrig = new WeakMap();
export function greenDistance(green, x, z) {
  // Crazy golf: the putting surface is a lane along a winding path
  // (all of it, right up to the rails, is green)
  if (green.channel) {
    const out = pathInfoInto(green.channel.pts, x, z, _gTmp);
    return out.dist / laneRails(green.channel).side;
  }
  let trig = _greenTrig.get(green);
  if (!trig || trig.angle !== green.angle) {
    trig = { angle: green.angle, c: Math.cos(-green.angle), s: Math.sin(-green.angle) };
    _greenTrig.set(green, trig);
  }
  const dx = x - green.x, dz = z - green.z;
  const lx = dx * trig.c - dz * trig.s;
  const lz = dx * trig.s + dz * trig.c;
  const size = green.size;
  const invSize = 1 / size;
  const ex = lx / 1.35;
  const ellipse = Math.sqrt(ex * ex + lz * lz) * invSize;
  const bx = lx + size * 0.25, bz = lz - size * 1.25;
  const bite = Math.sqrt(bx * bx + bz * bz) / (size * 0.62);
  const k = 1 + (1 - bite) * 1.5;
  return ellipse > k ? ellipse : k;
}
const _gTmp = { dist: 0, along: 0, across: 0 };
