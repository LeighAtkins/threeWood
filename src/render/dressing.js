/**
 * Dressing for the holes that play like something else: the bunting and
 * flower pots that make the crazy-golf lane read as crazy golf, and the gold
 * ring and tall flag that let you find the bucket's giant cup from the tee.
 * Decoration only: nothing here touches the ball.
 */

import * as THREE from 'three';
import { pathLength, pointAlongPath, pathInfo } from '../course/shapes.js';
import { bakeStatic } from './bake.js';

const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

export function buildDressing(world) {
  const group = new THREE.Group();
  const { spec } = world;
  const channel = spec.green.channel;
  if (channel) {
    const pts = channel.pts, len = pathLength(pts);
    const post = lambert(0xc9573f);
    // The hump is marked with bunting on short posts either side: low, so the
    // camera following a putt never has to pass through anything
    const hump = pointAlongPath(pts, spec.shape.at * len);
    const flags = [0xffd23f, 0x5fb3e6, 0xff7a9a, 0x7bd152];
    const flagMats = flags.map((c) => lambert(c, { side: THREE.DoubleSide }));
    const bloomMats = flags.map((c) => lambert(c));
    const tubMat = lambert(0xc9734a);
    const legGeo = new THREE.CylinderGeometry(0.08, 0.1, 1.1, 8);
    const flagGeo = new THREE.ConeGeometry(0.16, 0.3, 3);
    const flatten = (sub) => {
      sub.updateMatrixWorld(true);
      for (const ch of [...sub.children]) {
        ch.applyMatrix4(sub.matrix);
        ch.castShadow = true;
        group.add(ch);
      }
    };
    for (const s of [-1, 1]) {
      const marker = new THREE.Group();
      const x = hump.x - hump.dirZ * s * (channel.half + 2.4), z = hump.z + hump.dirX * s * (channel.half + 2.4);
      marker.position.set(x, world.heightAt(x, z), z);
      marker.rotation.y = Math.atan2(-hump.dirZ, hump.dirX);
      for (const along of [-1.4, 1.4]) {
        const leg = new THREE.Mesh(legGeo, post);
        leg.position.set(along, 0.55, 0);
        marker.add(leg);
      }
      for (let i = 0; i < 5; i++) {
        const f = new THREE.Mesh(flagGeo, flagMats[i % 4]);
        f.position.set(-1.1 + i * 0.55, 0.88, 0);
        f.rotation.x = Math.PI;
        marker.add(f);
      }
      flatten(marker);
    }

    // Flower pots at the bends
    if (pts.length > 2) {
      const tubGeo = new THREE.CylinderGeometry(0.75, 0.55, 0.8, 10);
      const bloomGeo = new THREE.SphereGeometry(0.26, 8, 6);
      const marked = pts.some(p => p.bend);
      for (let i = 1; i < pts.length - 1; i++) {
        if (marked && !pts[i].bend) continue;
        const a = pts[i - 1], b = pts[i], c = pts[i + 1];
        const ox = (b.x - a.x) / Math.hypot(b.x - a.x, b.z - a.z) - (c.x - b.x) / Math.hypot(c.x - b.x, c.z - b.z);
        const oz = (b.z - a.z) / Math.hypot(b.x - a.x, b.z - a.z) - (c.z - b.z) / Math.hypot(c.x - b.x, c.z - b.z);
        const ol = Math.hypot(ox, oz) || 1;
        const x = b.x + (ox / ol) * (channel.half + 3.4), z = b.z + (oz / ol) * (channel.half + 3.4);
        if (pathInfo(pts, x, z).dist < world.lane.side + .85) continue;
        const pot = new THREE.Group();
        pot.position.set(x, world.heightAt(x, z), z);
        const tub = new THREE.Mesh(tubGeo, tubMat);
        tub.position.y = 0.4;
        pot.add(tub);
        for (let k = 0; k < 6; k++) {
          const bloom = new THREE.Mesh(bloomGeo, bloomMats[(k + i) % 4]);
          bloom.position.set(Math.cos(k * 1.1) * 0.4, 0.95 + (k % 2) * 0.15, Math.sin(k * 1.1) * 0.4);
          pot.add(bloom);
        }
        flatten(pot);
      }
    }
  }

  const cup = world.cup;
  if (cup.r) {
    // The bucket: a gold ring round the giant cup and a tall flag, seen from the tee
    const ring = new THREE.Mesh(new THREE.RingGeometry(cup.r * 1.25, cup.r * 1.6, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    ring.position.set(cup.x, cup.y + 0.03, cup.z);
    ring.renderOrder = 2;
    group.add(ring);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(cup.r * 1.4, cup.r * 1.4, 14, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }));
    beacon.position.set(cup.x, cup.y + 7, cup.z);
    group.add(beacon);
    group.userData.beacon = beacon;
  }
  bakeStatic(group, new Set([group.userData.beacon].filter(Boolean)));
  return group;
}
