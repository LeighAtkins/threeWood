import * as THREE from 'three';
import { pathInfoInto } from '../course/shapes.js';

// Offset from the playable edge, height above the felt, and paint colour.
const profile = [
  [0, -.04, 0x254b43], [0, .14, 0x376c58], [.045, .225, 0xffe6ba],
  [.28, .225, 0xffefd1], [.34, .15, 0xc2c8aa], [.34, -.04, 0x466b57],
];

export function buildLaneCurb(world) {
  const { xs, zs, nx, nz, pathDist, lane } = world;
  const positions = [], colors = [], indices = [];
  const sections = new Map(), nearest = {};
  const paints = profile.map(([, , hex]) => new THREE.Color(hex));

  // Intersect the same terrain triangles used to colour the felt. Neighbouring
  // triangles share their cross-section, even where a turn crosses a grid corner.
  function section(i, j) {
    const a = Math.min(i, j), b = Math.max(i, j);
    const key = a * pathDist.length + b;
    if (sections.has(key)) return sections.get(key);
    const t = (lane.side - pathDist[a]) / (pathDist[b] - pathDist[a]);
    const x = THREE.MathUtils.lerp(xs[Math.floor(a / nz)], xs[Math.floor(b / nz)], t);
    const z = THREE.MathUtils.lerp(zs[a % nz], zs[b % nz], t);
    pathInfoInto(lane.pts, x, z, nearest);
    const ux = (x - nearest.nearestX) / nearest.dist, uz = (z - nearest.nearestZ) / nearest.dist;
    const row = { first: positions.length / 3, x, z, ux, uz };
    for (let k = 0; k < profile.length; k++) {
      const [offset, rise] = profile[k];
      const px = nearest.nearestX + ux * (lane.side + offset);
      const pz = nearest.nearestZ + uz * (lane.side + offset);
      positions.push(px, world.heightAt(px, pz) + rise, pz);
      colors.push(paints[k].r, paints[k].g, paints[k].b);
    }
    sections.set(key, row);
    return row;
  }

  function triangle(a, b, c) {
    const insideA = pathDist[a] < lane.side, insideB = pathDist[b] < lane.side, insideC = pathDist[c] < lane.side;
    if (insideA === insideB && insideB === insideC) return;
    // Only two edges cross. Put their common vertex first.
    if (insideA === insideB) [a, b, c] = [c, a, b];
    else if (insideA === insideC) [a, b, c] = [b, c, a];
    let p = section(a, b), q = section(a, c);
    if ((q.z - p.z) * p.ux - (q.x - p.x) * p.uz < 0) [p, q] = [q, p];
    for (let k = 0; k < profile.length - 1; k++) {
      const u = p.first + k, v = q.first + k;
      indices.push(u, v, u + 1, v, v + 1, u + 1);
    }
  }

  for (let ix = 0; ix < nx - 1; ix++) {
    for (let iz = 0; iz < nz - 1; iz++) {
      const a = ix * nz + iz, b = a + nz, c = a + 1, d = b + 1;
      const inside = pathDist[a] < lane.side;
      if ((pathDist[b] < lane.side) === inside && (pathDist[c] < lane.side) === inside && (pathDist[d] < lane.side) === inside) continue;
      triangle(a, c, b);
      triangle(b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'putting lane curb';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
