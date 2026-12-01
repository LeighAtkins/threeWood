/**
 * A camper: the golfer you built, drawn from primitives in an anime key.
 *
 * Long legs in tights, an open puffer over a bright shirt, a head that is
 * mostly eyes, and hair with a fringe and strands — cel shaded so the clothes
 * read as flat blocks of colour. Everything comes from core/camp.js. The model
 * is one unit tall with its feet at y = 0 and faces +z; scale and place the
 * group.
 *
 * Poses are procedural: pass a name to update() and the limbs ease there.
 *   idle | walk | address | sit | warm | perch | perchWarm | cheer | peace | wave | hello
 */

import * as THREE from 'three';
import { SKINS, HAIR_COLORS, EYE_COLORS, outfitById, cleanLook } from '../core/camp.js';
import { bakeStatic, unifyMaterials } from './bake.js';
import { createAki, disposeAki } from './aki.js';
import { createGolfer, disposeGolfer, getAvailablePoses as golferPoses, GOLFER_GRIP, GOLFER_SCALE, GOLFER_BALL } from './golfer.js';

/** Where the hands meet in the address pose, in model units. */
export const GRIP = { y: 0.43, z: 0.21 };

const HIP = 0.45, KNEE = 0.22, SHOULDER = 0.685, HEAD = 0.84;

// Three flat tones: light, mid, shade
let ramp = null;
function toon(color, opts = {}) {
  if (!ramp) {
    ramp = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
    ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
    ramp.needsUpdate = true;
  }
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...opts });
}
const flat = (color, opts = {}) => new THREE.MeshBasicMaterial({ color, ...opts });
const ball = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
const tube = (rt, rb, h, seg = 12, open = false, start = 0, len = Math.PI * 2) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open, start, len);

// Each pose: left arm, right arm [swing x, raise z, elbow], left leg, right leg [hip, knee], lean, drop
const P = (aL, aR, lL, lR, lean = 0, drop = 0) => [...aL, ...aR, ...lL, ...lR, lean, drop];
const POSES = {
  idle:      P([0, -0.12, -0.18], [0, 0.12, -0.18], [0, 0], [0, 0]),
  watch:     P([-0.25, -0.15, -0.45], [-0.9, 0.38, -1.7], [-0.12, 0.17], [0, 0], -0.06),
  oops:      P([0.14, -0.08, -0.22], [0.18, 0.09, -0.18], [-0.15, 0.24], [-0.12, 0.2], 0.24, 0.015),
  puttRead:  P([0, -.11, -.24], [-.08, .12, -.36], [-.06, .12], [0, .06], .09),
  puttFist:  P([0, -.12, -.18], [-.35, .32, -1.95], [0, 0], [-.06, .12]),
  walk:      P([0, -0.1, -0.6], [0, 0.1, -0.6], [0, 0], [0, 0], 0.08),
  address:   P([-0.85, 0.38, -0.1], [-0.85, -0.38, -0.1], [-0.16, 0.3], [-0.16, 0.3], 0.38, 0.012),
  sit:       P([-0.45, -0.2, -0.5], [-0.45, 0.2, -0.5], [-1.5, 0.1], [-1.5, 0.1], -0.12, 0.4),
  warm:      P([-1.15, -0.05, -0.25], [-1.15, 0.05, -0.25], [-1.5, 0.1], [-1.5, 0.1], 0.14, 0.4),
  perch:     P([-0.55, -0.1, -0.7], [-0.55, 0.1, -0.7], [-1.5, 1.45], [-1.5, 1.45], 0.05),
  perchWarm: P([-1.2, -0.05, -0.2], [-1.2, 0.05, -0.2], [-1.5, 1.45], [-1.5, 1.45], 0.18),
  pet:       P([-0.45, -0.22, -0.65], [-0.64, 0.24, -0.12], [-0.67, 1.32], [-0.70, 1.32], 0.58, 0.095),
  treat:     P([-0.15, -0.2, -0.74], [-0.2, 0.24, -0.35], [-0.12, 0.22], [-0.16, 0.28], 0.09, 0.006),
  cheer:     P([0, -2.75, -0.15], [0, 2.75, -0.15], [0, 0], [0, 0], -0.06),
  peace:     P([0, -0.35, -0.9], [-1.9, 0.35, -1.5], [0, 0], [-0.1, 0.25], 0),
  wave:      P([0, -0.12, -0.2], [0, 2.55, -0.2], [0, 0], [0, 0]),
  hello:     P([-0.5, -0.3, -1.3], [0, 2.7, -0.15], [-0.15, 0.1], [0.45, 1.7], 0.1),
};

// The face each pose wears, unless a passing mood says otherwise
const POSE_FACE = { watch: 'focus', oops: 'oops', pet: 'joy', treat: 'joy', cheer: 'joy', hello: 'joy', wave: 'joy', peace: 'cheeky', address: 'focus', sit: 'calm', warm: 'calm', perch: 'calm', perchWarm: 'calm' };
// Per mood: how open the eyes are (0 = shut in a happy arch), brow lift and
// inner-end drop, and the mouth
const FACES = {
  neutral: { open: 1, brow: [0, 0], mouth: 'smile' },
  joy: { open: 0, brow: [0.008, -0.1], mouth: 'grin' },
  cheeky: { open: 0.9, brow: [0.004, -0.06], mouth: 'cat', wink: true },
  focus: { open: 0.7, brow: [-0.005, 0.24], mouth: 'flat' },
  calm: { open: 0.58, brow: [-0.002, -0.06], mouth: 'smile' },
  oops: { open: 1.15, brow: [0.01, -0.32], mouth: 'o' },
};

const IDENTITY = new THREE.Quaternion();

/** Place the shared radial shadow under the feet independently of the Creator pose. */
export function updateCreatorContactShadow(shadow, caster, world, creator) {
  const material = shadow.material;
  if (!creator) {
    if (material.userData.beforeCreator) {
      Object.assign(material, material.userData.beforeCreator);
      delete material.userData.beforeCreator;
      shadow.scale.setScalar(1);
    }
    return;
  }

  material.userData.beforeCreator ??= {
    opacity: material.opacity, polygonOffset: material.polygonOffset,
    polygonOffsetFactor: material.polygonOffsetFactor, polygonOffsetUnits: material.polygonOffsetUnits,
  };
  const { x, y, z } = caster.position;
  const ground = world.heightAt(x, z);
  const lift = Math.max(0, y - ground);
  shadow.visible = caster.visible;
  shadow.position.set(x, ground + .015, z);
  shadow.rotation.z = Math.atan2(world.heightAt(x + .15, z) - world.heightAt(x - .15, z), .3);
  shadow.rotation.x = -Math.atan2(world.heightAt(x, z + .15) - world.heightAt(x, z - .15), .3);
  shadow.scale.setScalar(1.15 + .25 * Math.min(lift, 1));
  // The radial texture has .78 alpha at its center.
  material.opacity = (.40 / .78) / (1 + 2 * lift);
  material.polygonOffset = true;
  material.polygonOffsetFactor = material.polygonOffsetUnits = -2;
}

export class Camper {
  constructor(look, { renderer = null } = {}) {
    this.renderer = renderer;
    this.group = new THREE.Group();
    this.group.rotation.order = 'YXZ'; // (yaw first: a tumble tips over in the camper's own frame)
    this.fallT = 0;     // seconds into a tumble (knockOver), 0 when on their feet
    this.wobbly = false; // The Wobbles card: they sway
    this.t = Math.random() * 10;
    this.cur = [...POSES.idle];
    this.poseVelocity = new Float64Array(this.cur.length);
    this.poseAge = 0;
    this.pose = 'idle';
    this.twist = 0;
    this.setLook(look);
  }

  getAvailablePoses() { return this.look.model === 'golfer' ? golferPoses() : Object.keys(POSES); }

  get presentationScale() { return this.look.model === 'golfer' ? GOLFER_SCALE : null; }
  get ballOffset() { const h = this.imported?.height || 1.68; return { x: GOLFER_BALL.x / h, z: GOLFER_BALL.z / h }; }

  get grip() { return this.look.model === 'golfer' ? GOLFER_GRIP : GRIP; }

  attachCrown(head, height, scale = 1) {
    const crown = this.crown = new THREE.Group();
    const gold = toon(0xffd23f);
    crown.add(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.05, 10, 1, true), toon(0xffd23f, { side: THREE.DoubleSide })));
    for (let i = 0; i < 5; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.05, 4), gold);
      const a = (i / 5) * Math.PI * 2;
      spike.position.set(Math.cos(a) * 0.07, 0.05, Math.sin(a) * 0.07);
      crown.add(spike);
    }
    crown.position.set(0, height, -0.01);
    crown.rotation.z = 0.12;
    crown.visible = !!this.crowned;
    crown.scale.setScalar(scale);
    head.add(crown);
  }

  setCrown(on) { this.crowned = !!on; if (this.crown) this.crown.visible = this.crowned; }

  /** After dark the clothes keep some of their colour (0 = day .. 1 = night). */
  setGlow(night) {
    if (this.glow === night && !this.glowDirty) return;
    this.glow = night;
    this.glowDirty = false;
    if (this.imported?.type === 'golfer') { this.imported.setNight(night); return; }
    // (shared materials: their colour is white and the glow takes each piece's vertex colour)
    this.group.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.userData.aki || m.userData.golfer) {
        m.emissive.copy(m.color);
        if (m.userData.aki) m.emissive.multiply(new THREE.Color(1, 1 - night * 0.09, 1 - night * 0.20));
        m.emissiveIntensity = m.userData.baseGlow + night * 0.38;
      } else if (m.isMeshToonMaterial) m.emissive.copy(m.color).multiplyScalar(night * 0.38);
      }
    });
  }

  dispose() {
    this.lookVersion = (this.lookVersion || 0) + 1;
    const golfer = this.imported?.type === 'golfer';
    if (golfer) disposeGolfer(this.imported);
    this.imported = null;
    this.group.traverse((o) => { if (o.isMesh) { if (!o.userData.sharedGeometry) o.geometry.dispose(); if (!golfer) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (!m.userData.shared) m.dispose(); } });
    this.group.clear();
  }

  setLook(look) {
    this.look = cleanLook(look);
    if (this.look.model === 'golfer' && this.imported?.type === 'golfer') {
      this.imported.applyLook(this.look);
      return;
    }
    this.dispose();
    this.glowDirty = true;
    this.rig = null;
    this.ready = Promise.resolve();
    this.assetError = null;
    if (this.look.model === 'golfer') {
      const version = this.lookVersion;
      this.ready = createGolfer({ renderer: this.renderer, look: this.look }).then((asset) => {
        if (version !== this.lookVersion) { disposeGolfer(asset); return; }
        this.imported = asset;
        this.group.add(asset.scene);
        this.faceParts = []; this.eyes = []; this.mouths = {}; this.glowDirty = true;
        // Hair crest is 23.5 cm above the head joint in bind space.
        this.attachCrown(asset.head, .252, .95);
        this.update(0.016, this.pose);
      }).catch((error) => {
        if (version !== this.lookVersion) return;
        this.assetError = error.message;
        console.warn('Golfer could not load; using the built-in camper.', error);
        this.buildClassic();
      });
      return;
    }
    if (this.look.model === 'aki') {
      const version = this.lookVersion;
      this.ready = createAki(this.look).then((asset) => {
        if (version !== this.lookVersion) { disposeAki(asset); return; }
        this.imported = asset;
        this.group.add(asset.scene);
        for (const key of ['rig', 'upper', 'head', 'armRig', 'arms', 'legs']) this[key] = asset[key];
        this.drapes = []; this.splay = 0.025;
        this.faceParts = []; this.eyes = []; this.mouths = {};
        this.attachCrown(asset.head, 0.14, 0.72);
        this.glowDirty = true;
        this.blinkT = 3; this.blink = 0;
        this.update(0, this.pose);
      }).catch((error) => {
        if (version !== this.lookVersion) return;
        this.assetError = error.message;
        console.warn('Aki could not load; using the built-in camper.', error);
        this.buildClassic();
      });
      return;
    }
    this.buildClassic();
  }

  buildClassic() {
    const { body, hair, hairColor, skin, eyes } = this.look;
    const fit = outfitById(this.look.outfit);
    const girl = body === 'girl';
    const skinMat = toon(SKINS[skin]);
    skinMat.userData.glow = 0.35; // (after dark: faces and hands glow less than clothes, so they stay apart)
    const hairMat = toon(HAIR_COLORS[hairColor]);
    const jacket = toon(fit.jacket, { side: THREE.DoubleSide });
    const trim = toon(fit.trim);
    const shirt = toon(fit.shirt);
    const seam = flat(new THREE.Color(fit.jacket).multiplyScalar(0.72));

    const add = (parent, geo, material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const rig = this.rig = new THREE.Group(); // bobs and drops
    this.group.add(rig);

    // ---- Legs: thigh, knee, shin, sneaker ---------------------------------------
    const pants = fit.bottoms === 'pants';
    const legMat = toon(pants ? fit.bottomColor : fit.legs ?? SKINS[skin]);
    const shoeMat = toon(fit.shoes);
    const sole = toon(0xfbf7ee);
    const bottomMat = toon(fit.bottomColor);
    this.legs = [-1, 1].map((side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.046, HIP, 0);
      add(hip, tube(0.044, 0.037, KNEE, 10), legMat, 0, -KNEE / 2, 0);
      // Shorts and trousers are worn on the legs, so they go where the legs go:
      // a ball at the hip joint and (for shorts) a leg of cloth round the thigh
      if (fit.bottoms !== 'skirt') add(hip, ball(pants ? 0.047 : 0.056, 10, 8), bottomMat);
      if (fit.bottoms === 'shorts') add(hip, tube(0.056, 0.052, 0.1, 12), bottomMat, 0, -0.05, 0);
      const knee = new THREE.Group();
      knee.position.y = -KNEE;
      add(knee, ball(0.037, 8, 6), legMat);
      add(knee, tube(0.036, 0.03, 0.19, 10), legMat, 0, -0.095, 0);
      if (!pants && fit.legs == null) add(knee, tube(0.034, 0.033, 0.05, 10), sole, 0, -0.165, 0); // socks
      // Sneaker: a rounded upper on a thick, rounded sole, a pale toe cap and a lace strip
      const shoeStart = knee.children.length;
      add(knee, ball(1, 12, 8), shoeMat, 0, -0.198, 0.02, 0.039, 0.033, 0.066);
      add(knee, tube(0.5, 0.5, 1, 14), sole, 0, -0.222, 0.022, 0.07, 0.016, 0.126);
      add(knee, ball(0.021, 10, 6), sole, 0, -0.209, 0.064, 1, 0.7, 0.8); // toe cap
      add(knee, new THREE.BoxGeometry(0.018, 0.006, 0.04), sole, 0, -0.17, 0.034).rotation.x = 0.5; // laces
      hip.add(knee);
      rig.add(hip);
      // Only the sagittal outline matters for a shoe rotating about the knee.
      const profile = new Map();
      for (const piece of knee.children.slice(shoeStart)) {
        piece.updateMatrix();
        const points = piece.geometry.attributes.position;
        for (let i = 0; i < points.count; i++) {
          const v = new THREE.Vector3().fromBufferAttribute(points, i).applyMatrix4(piece.matrix);
          const key = v.y.toFixed(6);
          const row = profile.get(key) || { y: v.y, front: -Infinity, back: Infinity };
          row.front = Math.max(row.front, v.z);
          row.back = Math.min(row.back, v.z);
          profile.set(key, row);
        }
      }
      return { hip, knee, soleProfile: [...profile.values()] };
    });

    // ---- Upper body: leans from the hips -------------------------------------------
    const upper = this.upper = new THREE.Group();
    upper.position.y = HIP;
    rig.add(upper);
    const Y = (y) => y - HIP;
    // The waistband rides with the body; the rest of the bottoms are on the legs
    add(upper, tube(0.076, 0.082, 0.06, 12), bottomMat, 0, Y(0.475), 0);
    // A skirt (and a long coat's tails) hang from the waist and swing forward
    // over the knees when sitting, rather than the thighs going through them
    // (in halves: the front lies over the lap, the back hangs behind)
    this.drapes = [];
    const hinge = (front) => { const g = new THREE.Group(); g.position.y = Y(0.47); g.userData.front = front; upper.add(g); this.drapes.push(g); return g; };
    const lap = hinge(true), seat = hinge(false);
    const drape = (r0, r1, h, opening, material, y) => {
      const piece = (g, start, len) => { if (len > 0.01) add(g, tube(r0, r1, h, 10, true, start, len), material, 0, y, 0); };
      const q = Math.PI / 2;
      piece(lap, opening / 2, q - opening / 2);                 // front, one side of the opening
      piece(lap, 3 * q, q - opening / 2);                       // front, the other side
      piece(seat, q, 2 * q);                                    // back
    };
    if (fit.bottoms === 'skirt') drape(0.075, 0.128, 0.14, 0, bottomMat, -0.07);
    add(upper, tube(0.058, 0.076, 0.25, 12), shirt, 0, Y(0.575), 0);
    add(upper, tube(0.03, 0.032, 0.05, 8), skinMat, 0, Y(0.715), 0); // neck

    const top = fit.top;
    const open = top === 'coat' || top === 'long';
    const gap = top === 'long' ? 1.05 : open ? 0.85 : 0;
    const hem = top === 'long' ? 0.37 : 0.47;      // where the top ends
    const height = 0.705 - hem;
    const mid = Y(hem + height / 2);
    const rTop = top === 'vest' ? 0.068 : open ? 0.08 : 0.074, rBot = top === 'long' ? 0.128 : top === 'vest' ? 0.088 : open ? 0.11 : 0.098;
    // Radius of the top at height y, so things worn on it sit on its surface
    const rAt = (y) => rBot + (rTop - rBot) * Math.max(0, Math.min(1, (y - hem) / height));
    if (top === 'long') {
      // Above the waist on the body, the tails on a hinge at the waist
      const waist = 0.47, rW = rAt(waist);
      add(upper, tube(rTop, rW, 0.705 - waist, 18, true, gap / 2, Math.PI * 2 - gap), jacket, 0, Y((0.705 + waist) / 2), 0);
      drape(rW, rBot, waist - hem, gap, jacket, -(waist - hem) / 2 + 0.002);
    } else {
      add(upper, tube(rTop, rBot, height, 18, true, gap / 2, Math.PI * 2 - gap), jacket, 0, mid, 0);
    }
    if (!open) add(upper, tube(rTop, rTop * 0.6, 0.012, 18), jacket, 0, Y(0.705), 0); // shoulders closed over
    // Quilting on a puffer; a check on flannel; a pocket on a hoodie
    if (open || fit.check) {
      const rows = top === 'long' ? 4 : 3;
      for (let i = 1; i < rows; i++) {
        const y = hem + height * (i / rows), r = rAt(y) + 0.003;
        if (top === 'long' && y < 0.47) drape(r, r, 0.007, gap, fit.check ? trim : seam, y - 0.47);
        else add(upper, tube(r, r, 0.007, 18, true, gap / 2, Math.PI * 2 - gap), fit.check ? trim : seam, 0, Y(y), 0);
      }
    }
    if (top === 'hoodie') add(upper, new THREE.BoxGeometry(0.09, 0.045, 0.012), trim, 0, Y(0.52), rAt(0.52) + 0.002);
    if (fit.apron) {
      // Lies on the slope of the front, top to bottom
      const a = add(upper, new THREE.BoxGeometry(0.12, 0.2, 0.01), toon(fit.apron), 0, Y(0.555), rAt(0.555) + 0.008);
      a.rotation.x = -Math.atan2(rBot - rTop, height);
    }
    if (fit.collar || top === 'hoodie') {
      if (!fit.scarf) add(upper, new THREE.TorusGeometry(0.062, 0.028, 8, 16), fit.collar ? trim : jacket, 0, Y(0.705), -0.01).rotation.x = Math.PI / 2 - 0.25;
      // The hood, folded down the back (long hair falls where it would be)
      // (flat against the back, below the collar: it used to be a lump that stuck out when bending)
      if (hair !== 'long') add(upper, ball(1, 12, 8), fit.collar ? trim : jacket, 0, Y(0.672), -rAt(0.672) + 0.014, 0.092, 0.028, 0.045);
    }
    if (fit.scarf) {
      const scarf = toon(fit.scarf);
      add(upper, new THREE.TorusGeometry(0.056, 0.034, 8, 14), scarf, 0, Y(0.725), 0.004).rotation.x = Math.PI / 2;
      add(upper, tube(0.025, 0.03, 0.13, 8), scarf, 0.04, Y(0.65), 0.088, 1, 1, 0.42).rotation.z = -0.15;
    }
    if (fit.pack) {
      const pack = toon(fit.pack);
      const back = -rAt(0.59) - 0.027;
      add(upper, new THREE.BoxGeometry(0.14, 0.18, 0.075), pack, 0, Y(0.59), back);
      add(upper, new THREE.BoxGeometry(0.1, 0.07, 0.03), toon(new THREE.Color(fit.pack).multiplyScalar(0.8)), 0, Y(0.56), back - 0.045);
      for (const side of [-1, 1]) {
        const x = side * 0.045, r = Math.sqrt(Math.max(0, rAt(0.6) ** 2 - x * x));
        const strap = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x, Y(0.53), r + 0.01), new THREE.Vector3(x, Y(0.66), r),
          new THREE.Vector3(x, Y(0.707), 0.042), new THREE.Vector3(x, Y(0.709), -0.028),
          new THREE.Vector3(x, Y(0.665), back + 0.01),
        ]);
        add(upper, new THREE.TubeGeometry(strap, 14, 0.009, 6, false), pack);
      }
    }

    // ---- Arms: sleeve, elbow, hand ----------------------------------------------------
    const sleeve = top === 'vest' ? shirt : jacket;
    const puff = open ? 0.046 : 0.037;
    // Hanging arms must clear the widest part of the top beside the hand
    const shoulderX = rTop + 0.016, reach = 0.27, handY = SHOULDER - 0.012 - reach;
    const clear = Math.max(rAt(handY), rAt(handY + 0.08)) + 0.034;
    this.splay = Math.max(0, Math.asin(Math.min(1, Math.max(0, clear - shoulderX) / reach)) - 0.12);
    // Both arms hang from one rig at the middle of the shoulders, which turns
    // as a piece in a golf swing (see update: opts.arms)
    const armRig = this.armRig = new THREE.Group();
    armRig.position.set(0, Y(SHOULDER) - 0.012, 0);
    upper.add(armRig);
    this.arms = [-1, 1].map((side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * (rTop + 0.016), 0, 0);
      add(shoulder, ball(puff, 10, 8), sleeve);
      add(shoulder, tube(puff, puff * 0.92, 0.13, 10), sleeve, 0, -0.065, 0);
      const elbow = new THREE.Group();
      elbow.position.y = -0.13;
      add(elbow, ball(puff * 0.92, 8, 6), sleeve);
      add(elbow, tube(puff * 0.92, puff * 0.8, 0.11, 10), sleeve, 0, -0.055, 0);
      add(elbow, tube(puff * 0.86, puff * 0.79, 0.02, 10), open ? seam : trim, 0, -0.105, 0); // cuff
      // A mitten of a hand with a thumb
      add(elbow, ball(0.028, 12, 8), skinMat, 0, -0.134, 0, 0.85, 1.15, 0.7);
      add(elbow, ball(0.011, 8, 6), skinMat, -side * 0.009, -0.123, 0.016, 1, 1.4, 1).rotation.z = -side * 0.3;
      shoulder.add(elbow);
      armRig.add(shoulder);
      return { shoulder, elbow };
    });

    // ---- Head -----------------------------------------------------------------------------
    const head = this.head = new THREE.Group();
    head.position.y = Y(HEAD) - 0.012;
    head.scale.setScalar(0.88); // a little bigger than life, as anime draws it: about five heads tall
    upper.add(head);
    const R = 0.125;
    add(head, ball(R, 24, 18), skinMat, 0, 0, 0, 1, 0.97, 0.98);
    // A softer jaw: the chin tucks in a little
    add(head, ball(0.085, 16, 12), skinMat, 0, -0.06, 0.035, 1, 0.7, 0.9);
    // Ears, mostly hidden by hair
    for (const side of [-1, 1]) add(head, ball(0.024, 8, 6), skinMat, side * 0.122, -0.02, 0.005, 0.5, 1, 0.8);

    // ---- Face: eyes (shape from the look, openness from the mood), brows, mouth --------
    const shape = this.look.eyeShape;
    const dark = flat(0x2a1c22);
    const white = flat(0xffffff);
    const iris = flat(EYE_COLORS[eyes]);
    const irisDeep = flat(new THREE.Color(EYE_COLORS[eyes]).multiplyScalar(0.55));
    const lineGeo = new THREE.TorusGeometry(0.034, 0.0055, 5, 14, Math.PI * 0.82);
    // Per shape: [width, height, tilt at the outer corner, iris size]
    const EYE = { round: [1, 1, 0, 1], soft: [1.05, 1.1, -0.05, 1.12], sharp: [1.08, 0.74, 0.2, 0.9], sleepy: [1.02, 0.62, -0.08, 1], smiley: [1, 1, 0, 1] }[shape];
    this.eyes = [];
    this.faceParts = []; // hidden when far away (setFar)
    for (const side of [-1, 1]) {
      const eye = new THREE.Group();
      const ex = side * 0.046, ey = -0.008;
      eye.position.set(ex, ey, Math.sqrt(R * R - ex * ex - ey * ey) * 0.97);
      eye.rotation.y = side * 0.42;
      eye.scale.setScalar(0.74); // bright, but not the whole face
      head.add(eye);
      // The open eye squashes towards a line to blink
      const open = new THREE.Group();
      open.rotation.z = side * -EYE[2];
      open.scale.set(EYE[0], EYE[1], 1);
      eye.add(open);
      const disc = (r, material, x, y, z, sx = 1, sy = 1) => add(open, ball(r, 14, 10), material, x, y, z, sx, sy, 0.16);
      disc(0.0405, dark, 0, 0.005, -0.002, 1.04, 1.2); // lid line: a dark rim, thickest on top
      disc(0.036, white, 0, 0, 0, 1, 1.22);
      disc(0.029 * EYE[3], irisDeep, 0, -0.002, 0.003, 1, 1.3);
      disc(0.025 * EYE[3], iris, 0, -0.008, 0.005, 1, 1.15);
      disc(0.013 * EYE[3], dark, 0, 0, 0.007, 1, 1.35);
      disc(0.0095, white, side * 0.011, 0.017, 0.01);
      disc(0.005, white, side * -0.01, -0.016, 0.01);
      if (shape === 'sleepy') add(open, new THREE.BoxGeometry(0.085, 0.012, 0.004), dark, 0, 0.034, 0.004); // heavy lid
      // Lashes: a flick at the outer corner
      if (girl) add(open, new THREE.BoxGeometry(0.02, 0.006, 0.003), dark, side * 0.04, 0.036, 0.004).rotation.z = side * 0.55;
      // Closed: a happy arch (^) or a resting curve (‿)
      const arch = add(eye, lineGeo, dark, 0, -0.012, 0.004);
      arch.rotation.z = Math.PI * 0.09;
      const rest = add(eye, lineGeo, dark, 0, 0.022, 0.004, 1, 0.55, 1);
      rest.rotation.z = Math.PI + Math.PI * 0.09;
      // Brows sit on the head, not the eye, so they can move on their own
      const brow = add(head, new THREE.BoxGeometry(girl ? 0.032 : 0.04, girl ? 0.0055 : 0.0095, 0.004), hairMat, side * 0.047, 0.047, 0);
      brow.position.z = Math.sqrt(R * R - 0.047 ** 2 - 0.047 ** 2) + 0.002;
      brow.rotation.y = side * 0.42;
      this.eyes.push({ open, arch, rest, brow, side, base: EYE[1] });
      const cheek = add(head, ball(0.026, 10, 8), flat(0xff8f98, { transparent: true, opacity: 0.55 }), side * 0.083, -0.05, 0.088, 1, 0.6, 0.2);
      cheek.rotation.y = side * 0.75;
      this.faceParts.push(eye, brow, cheek);
    }
    this.blinkT = 2 + Math.random() * 3;
    this.blink = 0;
    this.mood = null; // { name, t }: a passing feeling over the pose's own face
    // Mouths: one shows at a time
    const mz = 0.1235;
    const mouth = (geo, material, y, z = mz) => { const m = add(head, geo, material, 0, y, z); m.visible = false; return m; };
    const lip = flat(0x8a3a34);
    this.mouths = {
      smile: mouth(new THREE.TorusGeometry(0.014, 0.003, 4, 10, Math.PI), lip, -0.05),
      grin: mouth(new THREE.CircleGeometry(0.022, 14, Math.PI, Math.PI), flat(0xb2413c), -0.05),
      flat: mouth(new THREE.BoxGeometry(0.018, 0.0045, 0.002), lip, -0.058),
      o: mouth(new THREE.CircleGeometry(0.008, 10), flat(0xb2413c), -0.058),
      cat: mouth(new THREE.TorusGeometry(0.007, 0.0028, 4, 8, Math.PI), lip, -0.054),
    };
    this.mouths.smile.rotation.z = Math.PI;
    this.mouths.grin.add(new THREE.Mesh(new THREE.CircleGeometry(0.011, 10, Math.PI, Math.PI), flat(0xf08a8a)));
    this.mouths.grin.children[0].position.set(0, -0.008, 0.001);
    // The cat mouth (:3) is two small arcs
    this.mouths.cat.rotation.z = Math.PI;
    this.mouths.cat.position.x = -0.007;
    const cat2 = new THREE.Mesh(this.mouths.cat.geometry, lip);
    cat2.position.x = 0.014;
    this.mouths.cat.add(cat2);

    // Extras
    const extra = this.look.extra;
    if (extra === 'glasses' || extra === 'sunglasses') {
      const frame = flat(extra === 'sunglasses' ? 0x272b40 : 0x5a3a2a);
      for (const side of [-1, 1]) {
        const ring = add(head, new THREE.TorusGeometry(0.03, 0.0045, 6, 20), frame, side * 0.046, -0.006, 0.124);
        if (extra === 'sunglasses') add(head, ball(0.03), dark, side * 0.046, -0.006, 0.124, 1, 0.86, 0.14).rotation.y = side * 0.4;
        ring.rotation.y = side * 0.4;
        ring.scale.y = 0.86;
        const rim = new THREE.Vector3(side * 0.074, -0.006, 0.112);
        const ear = new THREE.Vector3(side * 0.126, -0.004, 0);
        const temple = add(head, new THREE.CylinderGeometry(0.0026, 0.0026, rim.distanceTo(ear), 6), frame);
        temple.position.lerpVectors(rim, ear, 0.5);
        temple.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ear.sub(rim).normalize());
      }
      add(head, new THREE.BoxGeometry(0.03, 0.004, 0.004), frame, 0, 0.002, 0.128);
    } else if (extra === 'flower') {
      const petal = toon(0xffb9ca);
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 2 / 5;
        add(head, ball(0.013, 8, 6), petal, 0.11 + Math.sin(a) * 0.018, 0.072 + Math.cos(a) * 0.018, 0.092, 1, 1.1, 0.48);
      }
      add(head, ball(0.011, 8, 6), toon(0xffcf68), 0.11, 0.072, 0.1);
    } else if (extra === 'visor') {
      add(head, tube(0.145, 0.15, 0.023, 24, true), jacket, 0, 0.061, -0.006).rotation.x = -0.14;
      add(head, ball(1), trim, 0, 0.065, 0.13, 0.12, 0.009, 0.085).rotation.x = 0.12;
    } else if (extra === 'freckles') {
      const dot = flat(0xb5703f);
      for (const side of [-1, 1]) for (const [dx, dy] of [[0.07, -0.03], [0.085, -0.04], [0.064, -0.045], [0.08, -0.025]]) {
        const d = add(head, new THREE.CircleGeometry(0.0035, 6), dot, side * dx, dy, 0);
        d.position.z = Math.sqrt(Math.max(0, R * R - dx * dx - dy * dy)) + 0.001;
        d.rotation.y = side * Math.asin(dx / R);
      }
    } else if (extra === 'plaster') {
      const p = add(head, new THREE.BoxGeometry(0.034, 0.014, 0.004), toon(0xf1d2a6), 0.075, -0.05, 0.1);
      p.rotation.set(0, 0.62, 0.35);
      for (const dx of [-0.006, 0.006]) add(p, new THREE.CircleGeometry(0.0018, 5), flat(0xc9a273), dx, 0, 0.0025);
    }

    // ---- Hair: a cap, a fringe, side locks, then the style ---------------------------
    const hat = extra === 'visor' ? 'none' : fit.hat;
    const hatted = hat !== 'none' && hat !== 'bandana';
    const short = ['short', 'spiky', 'messy', 'parted', 'curly', 'buzz'].includes(hair);
    // Points on the scalp: elevation (0 = level with the eyes, up is +), angle round
    // from the front (+ to the left of the face as you look at it)
    const onScalp = (el, az, r = R + 0.012) => new THREE.Vector3(Math.sin(az) * Math.cos(el) * r, Math.sin(el) * r, Math.cos(az) * Math.cos(el) * r);
    const tuft = (geo, at, out, s = [1, 1, 1]) => {
      const m = add(head, geo, hairMat, at.x, at.y, at.z, ...s);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), out.clone().normalize());
      return m;
    };
    // (under a hat the crown is the hat's: only the fringe and the lengths show)
    const close = hair === 'buzz';
    const capR = R + (close ? 0.007 : 0.02), capY = 0.006, capZ = close ? -0.004 : -0.01;
    if (!hatted) {
      const shell = add(head, new THREE.SphereGeometry(capR, 22, 14, 0, Math.PI * 2, 0, Math.PI * (close ? 0.56 : 0.6)), hairMat, 0, capY, capZ, 1.04, 1, 1);
      shell.rotation.x = close ? -0.62 : -0.52;
      if (hair !== 'curly') {
        const seam = Math.PI * (close ? 0.56 : 0.6);
        const nape = add(head, new THREE.SphereGeometry(capR, 11, 8, Math.PI, Math.PI, seam, Math.PI * 0.87 - seam), hairMat, 0, capY, capZ, 1.04, 1, 1);
        nape.rotation.x = shell.rotation.x;
      }
    } else if (hair !== 'curly') {
      add(head, ball(R + 0.012, 16, 12), hairMat, 0, -0.016, -0.034, 1.05, 0.9, 0.95); // the back of the head under a hat
    }
    const fringeY = hatted ? 0.066 : 0.09;
    const strand = (x, drop, lean, sy = 2.0, w = 0.95) => {
      const z = Math.sqrt(Math.max(0.001, (R + 0.012) ** 2 - x * x - 0.05 * 0.05));
      const s = add(head, ball(0.034, 10, 8), hairMat, x, fringeY - drop, z - 0.012, w, hatted ? Math.min(sy, 1.35) : sy, 0.46);
      s.rotation.set(-0.35, x * 4, lean);
      return s;
    };
    if (hair === 'parted') {
      // Swept across from a side parting: one big lock and a shorter one
      const sweep = add(head, ball(0.06, 14, 10), hairMat, 0.025, fringeY - 0.006, 0.09, 1.75, hatted ? 0.6 : 0.85, 0.55);
      sweep.rotation.set(-0.5, 0.12, -0.38);
      if (!hatted) {
        // Lifted on the parting side, and a line where it parts
        add(head, ball(0.055, 12, 8), hairMat, -0.055, 0.1, 0.05, 1.1, 0.8, 1.2);
        const part = add(head, new THREE.BoxGeometry(0.004, 0.003, 0.08), flat(new THREE.Color(HAIR_COLORS[hairColor]).multiplyScalar(0.6)), -0.03, R + 0.016, 0.0);
        part.rotation.x = -0.25;
      }
      strand(-0.083, 0.03, 0.3, 1.6);
      strand(0.094, 0.035, -0.35, 1.7);
    } else if (hair === 'spiky') {
      for (const [x, drop, lean] of [[-0.075, 0.02, 0.45], [-0.035, 0.03, 0.15], [0.005, 0.035, -0.05], [0.045, 0.028, -0.25], [0.085, 0.02, -0.5]]) {
        const z = Math.sqrt(Math.max(0.001, (R + 0.012) ** 2 - x * x - 0.04 * 0.04));
        const c = add(head, new THREE.ConeGeometry(0.026, 0.075, 6), hairMat, x, fringeY - drop - 0.01, z - 0.006);
        c.rotation.set(Math.PI - 0.4, 0, lean);
      }
    } else if (hair === 'curly') {
      for (const [x, drop] of [[-0.08, 0.035], [-0.04, 0.022], [0, 0.018], [0.04, 0.022], [0.08, 0.035]]) {
        const z = Math.sqrt(Math.max(0.001, (R + 0.01) ** 2 - x * x - 0.05 * 0.05));
        add(head, ball(0.03, 10, 8), hairMat, x, fringeY - drop + 0.012, z - 0.012, 1, 1, 0.8);
      }
    } else if (hair === 'buzz') {
      // (the close cap's own edge is the hairline)
    } else {
      const messy = hair === 'messy';
      const strands = messy
        ? [[-0.086, 0.02, 0.45], [-0.05, 0.035, 0.35], [-0.012, 0.01, -0.3], [0.028, 0.035, 0.1], [0.066, 0.015, -0.45], [0.094, 0.04, -0.55]]
        : [[-0.084, 0.03, 0.3], [-0.052, 0.022, 0.2], [-0.012, 0.012, -0.1], [0.03, 0.022, -0.25], [0.07, 0.03, -0.3], [0.094, 0.04, -0.36]];
      for (const [x, drop, lean] of strands) strand(x, drop, lean, messy ? 1.7 : 2.0);
    }
    const long = hair === 'long' || hair === 'twintails';
    for (const side of [-1, 1]) {
      // Locks framing the face (short cuts get sideburns)
      if (hair === 'buzz') { add(head, ball(0.02, 8, 6), hairMat, side * 0.118, -0.0, 0.03, 0.5, 1.6, 0.8); continue; }
      if (hair === 'curly') continue;
      // (their tops stay under the cap: they used to poke above it like horns from behind)
      const lock = add(head, ball(0.034, 10, 8), hairMat, side * 0.114, long ? -0.09 : short ? -0.035 : -0.045, 0.04, 0.52, long ? 3.8 : short ? 1.4 : 2.4, 0.9);
      lock.rotation.z = side * -0.06;
    }
    if (hair === 'spiky' && !hatted) {
      // Spikes over the crown and down the back, pointing out from the scalp
      for (const [el, az, len] of [[1.2, 0, 1.1], [0.95, 0.6, 1], [0.95, -0.6, 1], [0.75, 1.3, 0.9], [0.75, -1.3, 0.9], [0.8, 2.2, 1.1], [0.8, -2.2, 1.1], [0.9, Math.PI, 1.2], [0.4, 2.5, 1.1], [0.4, -2.5, 1.1], [0.35, Math.PI, 1.15], [0.05, 2.7, 0.9], [0.05, -2.7, 0.9]]) {
        const p = onScalp(el, az, R + 0.005);
        // Swept back and down the head, the way gel would have it
        const back = Math.abs(az) > 1.5;
        const out = p.clone().normalize().add(new THREE.Vector3(0, back ? -0.45 : -0.15, back ? -0.9 : -0.55)).normalize();
        tuft(new THREE.ConeGeometry(0.044, 0.1 * len, 6), p.addScaledVector(out, 0.035), out);
      }
    }
    if (hair === 'messy' && !hatted) {
      for (const [el, az, tilt] of [[1.3, 0.4, 0.9], [1.05, -0.9, -0.8], [0.95, 1.2, 1.0], [0.75, 2.3, 0.6], [0.8, -2.2, -0.7], [0.5, Math.PI, 0.3], [1.15, -2.9, -0.4], [0.9, 2.9, 0.5], [1.35, -0.3, -1.2]]) {
        const p = onScalp(el, az, R + 0.012);
        // Mostly along the scalp (down and back), lifted a little at the tip
        const n = p.clone().normalize();
        const along = new THREE.Vector3(Math.sin(az + tilt), -0.6, Math.cos(az + tilt) - 0.6).projectOnPlane(n).normalize();
        const out = along.multiplyScalar(0.8).addScaledVector(n, 0.55).normalize();
        tuft(ball(0.034, 8, 6), p.addScaledVector(out, 0.022), out, [1.2, 2.0, 0.5]);
      }
    }
    if (hair === 'curly') {
      // A head of soft curls spread evenly over the cap (a golden-angle spiral)
      const n = hatted ? 0 : 46;
      for (let i = 0; i < n; i++) {
        const y = 1 - ((i + 0.5) / n) * 1.25, az = i * 2.39996;
        if (y < 0.5 && Math.cos(az) > 0.25) continue; // keep the face clear
        const el = Math.asin(Math.max(-1, Math.min(1, y)));
        const p = onScalp(el, az, R + 0.022);
        add(head, ball(0.03, 8, 6), hairMat, p.x, p.y, p.z);
      }
      for (const side of [-1, 1]) for (const y of [0.0, -0.05]) add(head, ball(0.03, 8, 6), hairMat, side * 0.118, y, -0.02);
      if (hatted) for (let i = 0; i < 9; i++) { const p = onScalp(-0.15, Math.PI / 2 + i * (Math.PI / 8), R + 0.012); add(head, ball(0.032, 8, 6), hairMat, p.x, p.y, p.z); }
      for (let i = 0; i < 7; i++) { const p = onScalp(-0.45, Math.PI * 0.62 + i * 0.25, R + 0.01); add(head, ball(0.032, 8, 6), hairMat, p.x, p.y, p.z); }
    }
    if (hair === 'bob') {
      add(head, ball(R, 16, 12), hairMat, 0, -0.045, -0.025, 1.12, 0.95, 0.95);
      // The ends turn in under the jaw
      for (const side of [-1, 1]) add(head, ball(0.04, 10, 8), hairMat, side * 0.115, -0.1, 0.02, 0.7, 0.9, 1.4).rotation.y = side * 0.3;
    }
    if (hair === 'bun') {
      if (hatted) add(head, ball(0.05, 10, 8), hairMat, 0, -0.07, -0.125);
      else { add(head, ball(0.062, 12, 10), hairMat, 0, 0.15, -0.03); add(head, new THREE.TorusGeometry(0.03, 0.01, 5, 10), trim, 0, 0.115, -0.025).rotation.x = Math.PI / 2; }
    }
    if (hair === 'long') {
      // A fall of hair down the back that ends in soft points, not one blob
      add(head, ball(0.1, 14, 12), hairMat, 0, -0.12, -0.085, 1.12, 1.8, 0.5);
      for (const [x, len, tilt] of [[-0.075, 3.9, 0.1], [-0.026, 4.5, 0.03], [0.026, 4.3, -0.03], [0.075, 3.8, -0.1]]) {
        add(head, ball(0.04, 10, 8), hairMat, x, -0.24, -0.1, 1, len, 0.55).rotation.z = tilt;
      }
      for (const side of [-1, 1]) add(head, ball(0.04, 10, 8), hairMat, side * 0.09, -0.2, -0.05, 0.8, 3.6, 0.7).rotation.z = side * 0.08;
    }
    if (hair === 'short' || hair === 'bun' || hair === 'ponytail' || hair === 'spiky' || hair === 'messy' || hair === 'parted') {
      // A tidy nape: one soft wedge tapering down the back of the neck
      add(head, ball(0.03, 10, 8), hairMat, 0, -0.098, -0.092, 2.1, 1.3, 0.55);
    }
    if (hair === 'twintails') {
      for (const side of [-1, 1]) {
        // Tied high and behind the ears, falling behind the shoulders
        const tail = add(head, ball(0.045, 10, 8), hairMat, side * 0.15, -0.15, -0.075, 0.8, 3.3, 0.8);
        tail.rotation.set(0.3, 0, side * 0.14);
        add(head, ball(0.022, 6, 6), trim, side * 0.12, -0.005, -0.07);
      }
    }
    if (hair === 'ponytail') {
      // Tied at the back of the crown, hanging down the back
      add(head, ball(0.045, 10, 8), hairMat, 0, -0.1, -0.155, 0.85, 3.0, 0.75).rotation.x = -0.08;
      add(head, ball(0.022, 6, 6), trim, 0, 0.03, -0.135);
    }

    // ---- A crown, for whoever won the last hole's contest (hidden until then) -------
    this.attachCrown(head, hat === 'none' || hat === 'bandana' ? 0.17 : 0.2);

    // ---- Hats ---------------------------------------------------------------------------
    const hatMat = toon(fit.hatColor ?? fit.trim);
    const dome = (sy = 1, len = 0.5) => {
      const d = add(head, new THREE.SphereGeometry(R + 0.03, 22, 12, 0, Math.PI * 2, 0, Math.PI * len), hatMat, 0, 0.02, -0.008, 1, sy, 1);
      d.rotation.x = -0.2;
      return d;
    };
    if (hat === 'beanie' || hat === 'pom' || hat === 'earflap') {
      dome(1.18);
      const cuff = add(head, tube(R + 0.036, R + 0.036, 0.05, 22, true), toon(fit.hatColor ?? fit.trim, { side: THREE.DoubleSide }), 0, 0.04, -0.006);
      cuff.rotation.x = -0.2;
      if (hat === 'pom') add(head, ball(0.038, 10, 8), trim, 0, 0.19, -0.04);
      if (hat === 'earflap') for (const side of [-1, 1]) add(head, ball(0.04, 8, 8), hatMat, side * 0.152, -0.03, -0.02, 0.45, 1.6, 1);
    } else if (hat === 'cap' || hat === 'flat') {
      dome(hat === 'flat' ? 0.72 : 1, 0.46);
      add(head, tube(0.085, 0.085, 0.012, 16), hatMat, 0, 0.058, 0.135, 1, 1, 0.85).rotation.x = 0.12;
    } else if (hat === 'bucket') {
      dome(1, 0.46);
      add(head, tube(R + 0.03, R + 0.085, 0.045, 22, true), toon(fit.hatColor, { side: THREE.DoubleSide }), 0, 0.045, -0.008).rotation.x = -0.12;
    } else if (hat === 'bandana') {
      add(head, new THREE.TorusGeometry(R + 0.008, 0.02, 6, 22), hatMat, 0, 0.06, -0.006).rotation.x = Math.PI / 2 - 0.32;
      add(head, ball(0.026, 6, 6), hatMat, 0.03, 0.0, -0.14, 1, 1.7, 0.6);
    }

    // Merge the pieces of each rigid part into one mesh per material: a few
    // dozen draw calls instead of a hundred-odd. Everything that moves on its
    // own (brows, the mouths, the closed-eye lines) is kept as it is.
    const keep = new Set([...Object.values(this.mouths), ...this.eyes.flatMap((e) => [e.brow, e.arch, e.rest])]);
    unifyMaterials(this.group);
    bakeStatic(this.group, keep);
    // Tiny details cast no shadow worth the second draw
    this.group.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingSphere();
      if (o.geometry.boundingSphere.radius < 0.03) o.castShadow = false;
    });
  }

  /**
   * @param {number} dt
   * @param {string} pose
   * @param {object} [o]
   * @param {number} [o.twist] address: how far through the swing (-1 back .. +1 through)
   */
  update(dt, pose = 'idle', { twist = 0, arms = null, gazeYaw = 0, gazePitch = 0, engagement = 0 } = {}) {
    const gazeEase = pose === 'address' ? 1 : 1 - Math.exp(-16 * dt);
    this.gazeYaw = THREE.MathUtils.lerp(this.gazeYaw || 0, gazeYaw, gazeEase);
    this.gazePitch = THREE.MathUtils.lerp(this.gazePitch || 0, gazePitch, gazeEase);
    this.t += dt;
    this.poseAge = pose === this.pose ? this.poseAge + dt : 0;
    this.pose = pose;
    if (this.imported?.type === 'golfer') {
      if (this.mood) { this.mood.t -= dt; if (this.mood.t <= 0) this.mood = null; }
      this.imported.update(dt, pose, { twist, arms, mood: this.mood?.name,
        gazeYaw: this.gazeYaw, gazePitch: this.gazePitch, engagement });
      if (pose === 'address' && arms) {
        const club = this.imported.club;
        if (club.active) arms.attachAuthored(club.grip, club.head, club.side, this.imported.environment);
        else arms.hide();
      }
      (this.shoulderWorld ||= new THREE.Vector3()).copy(this.imported.shoulder);
      this.tumble(dt);return;
    }
    if (!this.rig) return;
    const want = POSES[pose] || POSES.idle;
    // Exact critically damped spring preserves velocity when a gesture is interrupted.
    const decay = Math.exp(-20 * dt);
    for (let i = 0; i < want.length; i++) {
      const offset = this.cur[i] - want[i];
      const impulse = this.poseVelocity[i] + 20 * offset;
      this.cur[i] = want[i] + (offset + impulse * dt) * decay;
      this.poseVelocity[i] = (this.poseVelocity[i] - 20 * impulse * dt) * decay;
    }
    this.twist += (twist - this.twist) * Math.min(1, dt * 18);
    const t = this.t;
    let [alx, alz, ale, arx, arz, are, llh, llk, lrh, lrk, lean, drop] = this.cur;
    let bob = Math.sin(t * 2.4) * 0.004;
    let tilt = Math.sin(t * 1.3) * 0.04;
    if (pose === 'walk') {
      const s = Math.sin(t * 12);
      llh += s * 0.7; lrh -= s * 0.7;
      llk += Math.max(0, -s) * 1.1; lrk += Math.max(0, s) * 1.1;
      alx -= s * 0.6; arx += s * 0.6;
      bob = Math.abs(Math.cos(t * 12)) * 0.022;
    } else if (pose === 'pet') {
      const pat = Math.sin(this.poseAge * 6);
      arx += pat * 0.14;
      are -= pat * 0.10;
    } else if (pose === 'treat') {
      const toss = Math.sin(this.poseAge * 4);
      arx += toss * (toss > 0 ? 0.46 : 1.05);
      are += toss * 0.26;
    } else if (pose === 'cheer') {
      bob = Math.abs(Math.sin(t * 7)) * 0.06;
      alz -= Math.sin(t * 14) * 0.15; arz += Math.sin(t * 14) * 0.15;
      llk += Math.max(0, Math.sin(t * 7)) * 0.5; lrk += Math.max(0, Math.sin(t * 7)) * 0.5;
    } else if (pose === 'wave' || pose === 'hello') {
      arz += Math.sin(t * 9) * 0.3;
      tilt = 0.12;
      if (pose === 'hello') bob = Math.abs(Math.sin(t * 5)) * 0.03;
    } else if (pose === 'peace') {
      tilt = -0.14;
    } else if (pose === 'warm' || pose === 'perchWarm') {
      alx += Math.sin(t * 3) * 0.05; arx += Math.sin(t * 3 + 1) * 0.05;
    }
    // Arms that hang by the sides keep clear of a wide coat
    const hangL = Math.max(0, Math.cos(alx)) * Math.max(0, 1 - Math.abs(alz) / 0.6);
    const hangR = Math.max(0, Math.cos(arx)) * Math.max(0, 1 - Math.abs(arz) / 0.6);
    alz -= this.splay * hangL; arz += this.splay * hangR;
    const [L, Rr] = this.arms;
    L.shoulder.rotation.set(alx, 0, alz); L.elbow.rotation.x = ale;
    Rr.shoulder.rotation.set(arx, 0, arz); Rr.elbow.rotation.x = are;
    // Skirts and coat tails hang with the thighs, not the leaning body: they
    // drop straight when bending over and swing forward over the knees to sit
    const thigh = Math.min(0, (llh + lrh) / 2);
    for (const d of this.drapes) d.rotation.x = (d.userData.front ? thigh * 0.85 : Math.max(-0.3, thigh * 0.15)) - lean;
    this.legs[0].hip.rotation.x = llh; this.legs[0].knee.rotation.x = llk;
    this.legs[1].hip.rotation.x = lrh; this.legs[1].knee.rotation.x = lrk;
    this.rig.position.y = bob - drop;
    if (!this.imported) {
      for (const leg of this.legs) leg.hip.position.y = HIP;
      if (['walk', 'sit', 'warm', 'pet', 'address'].includes(pose)) {
        const soles = this.legs.map(({ hip, knee, soleProfile }) => {
          const angle = hip.rotation.x + knee.rotation.x, c = Math.cos(angle), s = Math.sin(angle);
          let bottom = Infinity;
          for (const row of soleProfile) bottom = Math.min(bottom, c * row.y - s * (s >= 0 ? row.front : row.back));
          return HIP - KNEE * Math.cos(hip.rotation.x) + bottom + this.rig.position.y;
        });
        if (pose === 'address' || pose === 'pet') {
          // Preserve the height of the grip or patting hand while planting both feet.
          this.legs.forEach((leg, i) => { leg.hip.position.y -= soles[i]; });
        } else {
          this.rig.position.y -= Math.min(...soles);
        }
      }
    }
    // The swing turns the shoulders; the head stays on the ball until it has gone
    const addr = pose === 'address';
    // (the arms carry most of the swing now; the shoulders turn a little)
    const idle = pose === 'idle';
    this.rig.position.x = idle ? Math.sin(t * 1.1) * 0.004 : 0;
    if (!this.imported) this.upper.position.y = HIP + (idle ? Math.sin(t * 2.4) * 0.003 : 0);
    const glance = idle ? Math.max(0, Math.sin(t * 0.76)) ** 5 * Math.sin(t * 0.4) * 0.19 : 0;
    this.upper.rotation.set(lean, addr ? -this.twist * 0.3 : 0, 0);
    this.head.rotation.set(addr ? 0.15 : pose === 'oops' ? 0.32 : pose === 'watch' ? -0.12 : 0, addr ? this.twist * 0.3 : pose === 'watch' ? 0.48 : glance, tilt);
    this.head.rotation.y += this.gazeYaw;
    this.head.rotation.x += this.gazePitch;
    // The swing: arms turned as a piece about the club's swing axis (given in
    // world space by the club), so the hands stay on the grip all the way round
    this.shoulderWorld ||= new THREE.Vector3();
    if (arms && addr) {
      this.group.updateMatrixWorld(true);
      const q = this.upper.getWorldQuaternion(this._uq ||= new THREE.Quaternion()).invert();
      const axis = (this._ax ||= new THREE.Vector3()).copy(arms.axis).applyQuaternion(q).normalize();
      this.armRig.quaternion.setFromAxisAngle(axis, arms.armAngle);
    } else {
      this.armRig.quaternion.slerp(IDENTITY, Math.min(1, dt * 8));
    }
    this.armRig.getWorldPosition(this.shoulderWorld);
    this.face(dt, pose);
    this.imported?.animateEarsAndTail(t, pose, dt);
    this.tumble(dt);
  }

  /**
   * Far away (a friend down the fairway), the face is a few pixels: eyes,
   * brows, cheeks and mouth are hidden and not animated. Eight or so draw
   * calls saved per camper, which in a room of eight is most of the crowd.
   */
  setFar(far) {
    if (this.far === far || !this.faceParts) return;
    this.far = far;
    for (const m of this.faceParts) m.visible = !far;
    if (far) for (const m of Object.values(this.mouths)) m.visible = false;
  }

  /** Hit by a ball: over they go (backwards), a moment flat out, and up again. */
  knockOver() {
    if (this.fallT > 0) return;
    this.fallT = 1e-6;
    this.feel('oops', 3);
  }

  /** The tumble and the wobble, laid over whatever pose they are in. */
  tumble(dt) {
    const lean = this.pose === 'puttRead' ? -.075 : 0;
    this.rollLean = this.pose === 'address' ? 0 : THREE.MathUtils.lerp(this.rollLean || 0, lean, 1 - Math.exp(-6 * dt));
    let tip = 0;
    if (this.fallT > 0) {
      this.fallT += dt;
      const t = this.fallT;
      // over in a third of a second (with a little bounce), lie there, get up
      if (t < 0.35) tip = (t / 0.35) ** 2 * 1.5;
      else if (t < 0.5) tip = 1.5 - Math.sin(((t - 0.35) / 0.15) * Math.PI) * 0.12;
      else if (t < 2.0) tip = 1.5;
      else if (t < 2.6) tip = 1.5 * (1 - (t - 2.0) / 0.6);
      else { this.fallT = 0; tip = 0; }
    }
    this.group.rotation.x = -tip;
    this.group.rotation.z = this.wobbly && !tip ? Math.sin(this.t * 4.2) * 0.12 + Math.sin(this.t * 7.3) * 0.04 : 0;
    this.group.rotation.z += this.rollLean;
  }

  /** A passing feeling for a few seconds: joy | oops | focus | calm | cheeky */
  feel(name, seconds = 1.5) { if (FACES[name]) this.mood = { name, t: seconds }; }

  face(dt, pose) {
    if (this.mood) { this.mood.t -= dt; if (this.mood.t <= 0) this.mood = null; }
    const name = this.mood?.name || POSE_FACE[pose] || 'neutral';
    const f = FACES[name];
    if (this.imported) {
      this.blinkT -= dt;
      if (this.blinkT <= 0) { this.blink = 0.13; this.blinkT = 2.5 + Math.random() * 3; }
      this.blink = Math.max(0, this.blink - dt);
      const openness = this.blink > 0 ? 0.035 : Math.max(0.09, f.open);
      for (const eye of this.imported.eyes) eye.scale.y = openness;
      return;
    }
    if (!this.eyes || this.far) return;
    // A blink every few seconds
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blink = 0.14; this.blinkT = 2.2 + Math.random() * 3.6; }
    this.blink = Math.max(0, this.blink - dt);
    // Smiley eyes are happy arches unless something is up
    const smiley = this.look.eyeShape === 'smiley' && name !== 'oops' && name !== 'focus';
    const want = smiley ? 0 : f.open;
    this.openK = (this.openK ?? want) + (want - (this.openK ?? want)) * Math.min(1, dt * 14);
    const k = Math.min(1, dt * 12);
    for (const e of this.eyes) {
      // The cheeky face winks the left eye
      const wink = f.wink && e.side < 0;
      const shut = this.blink > 0 || wink;
      const o = shut ? 0 : this.openK;
      e.open.scale.y = e.base * Math.max(0.05, o);
      e.open.visible = o > 0.12;
      e.arch.visible = !e.open.visible && (want === 0 || wink) && !(this.blink > 0 && want !== 0);
      e.rest.visible = !e.open.visible && !e.arch.visible;
      const [lift, drop] = f.brow;
      e.brow.position.y += ((0.047 + lift) - e.brow.position.y) * k;
      e.brow.rotation.z += (e.side * drop - e.brow.rotation.z) * k;
    }
    for (const [key, m] of Object.entries(this.mouths)) m.visible = key === f.mouth;
  }
}
