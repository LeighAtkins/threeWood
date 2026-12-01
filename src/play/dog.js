/**
 * Kuri — a chestnut shiba who adopts you on the second hole.
 *
 * She is found asleep by a tee; a tap wakes her and from then on she comes
 * along on every round: sits by your ball while you line up, races after the
 * shot, waits wagging where it lands, runs rings round the cup, sniffs out
 * mushrooms, begs at the grill and curls up by the campfire. Tap her any time
 * for a pat.
 *
 * This file is the model (cel shaded like the campers, faces +z, about 0.55
 * model units tall) and the brain, which reads the game's state each frame.
 */

import * as THREE from 'three';
import { glyph } from '../ui/glyphs.js';
import { bakeStatic, unifyMaterials } from '../render/bake.js';

let ramp = null;
function toon(color) {
  if (!ramp) {
    ramp = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
    ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
    ramp.needsUpdate = true;
  }
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp });
}

const COAT = 0xd8873a, CREAM = 0xfff0d4, DARK = 0x2a1d17, COLLAR = 0xd2463c;
export const DOG_NAME = 'Kuri';
const SCALE = 1.45;

const ranks = ['Trail Pal', 'Good Girl', 'Caddie Pup', 'Best Friend', 'Golden Shiba'];
const thresholds = [0, 20, 60, 120, 200];

function bone(material) {
  const group = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.07), material);
  group.add(shaft);
  for (const x of [-0.11, 0.11]) {
    for (const y of [-0.035, 0.035]) {
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), material);
      knob.position.set(x, y, 0);
      group.add(knob);
    }
  }
  bakeStatic(group);
  return group.children[0];
}

function release(root) {
  root.removeFromParent();
  const materials = new Set();
  root.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    if (!o.material.userData.shared) materials.add(o.material);
  });
  for (const material of materials) material.dispose();
}

/** The model and its procedural poses. */
export class DogModel {
  constructor() {
    this.group = new THREE.Group();
    this.t = Math.random() * 10;
    this.p = { sit: 0, lie: 0, run: 0, hop: 0, sniff: 0, beg: 0, sad: 0, wag: 1, pant: 0, pet: 0, munch: 0, alert: 0 };
    this.want = { ...this.p };
    this.build();
  }

  build() {
    const coat = toon(COAT), cream = toon(CREAM), dark = new THREE.MeshBasicMaterial({ color: DARK });
    this.mats = [coat, cream];
    const sph = (r, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);
    const mesh = (geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.scale.set(sx, sy, sz);
      m.castShadow = true;
      return m;
    };

    // The body pivots at the back hips, so sitting is one rotation
    this.body = new THREE.Group();
    this.body.position.set(0, 0.27, -0.13);
    this.group.add(this.body);
    this.body.add(mesh(sph(1), coat, 0, 0.03, 0.13, 0.15, 0.14, 0.26));
    this.body.add(mesh(sph(1), cream, 0, -0.01, 0.27, 0.115, 0.12, 0.1));   // chest
    this.body.add(mesh(sph(1), cream, 0, -0.06, 0.12, 0.11, 0.07, 0.2));    // belly

    // Head on a neck pivot
    this.neck = new THREE.Group();
    this.neck.position.set(0, 0.12, 0.33);
    this.body.add(this.neck);
    const head = new THREE.Group();
    head.position.set(0, 0.08, 0.04);
    this.neck.add(head);
    this.head = head;
    head.add(mesh(sph(1, 14, 10), coat, 0, 0, 0, 0.135, 0.125, 0.13));
    head.add(mesh(sph(1), cream, 0, -0.045, 0.085, 0.085, 0.06, 0.085));   // muzzle
    this.eyes = new THREE.Group();
    this.smileEyes = new THREE.Group();
    head.add(this.eyes, this.smileEyes);
    for (const s of [-1, 1]) {
      const tuft = mesh(sph(1), cream, s * 0.096, -0.032, 0.045, 0.064, 0.031, 0.058);
      tuft.rotation.z = s * 0.35;
      head.add(tuft);
      const ruff = mesh(sph(1), cream, s * 0.062, 0.018, 0.307, 0.067, 0.108, 0.065);
      ruff.rotation.z = -s * 0.32;
      this.body.add(ruff);
      const arc = mesh(new THREE.TorusGeometry(0.017, 0.004, 5, 8, Math.PI), dark, s * 0.05, 0.022, 0.131);
      this.smileEyes.add(arc);
      head.add(mesh(sph(1), cream, s * 0.075, -0.035, 0.05, 0.06, 0.05, 0.05)); // cheeks
      head.add(mesh(sph(1), cream, s * 0.045, 0.06, 0.1, 0.022, 0.014, 0.012)); // brows
      const eye = mesh(sph(0.021, 8, 6), dark, s * 0.05, 0.022, 0.112);
      eye.scale.y = 1.15;
      this.eyes.add(eye);
      const glint = mesh(sph(0.007, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), s * 0.045 + 0.004, 0.032, 0.13);
      this.eyes.add(glint);
      // Ears: three-sided cones, cream inside
      const ear = new THREE.Group();
      ear.position.set(s * 0.072, 0.1, -0.01);
      ear.rotation.set(-0.15, 0, -s * 0.28);
      ear.add(mesh(new THREE.ConeGeometry(0.052, 0.1, 3), coat, 0, 0.04, 0));
      const inner = mesh(new THREE.ConeGeometry(0.03, 0.07, 3), toon(0xf1a59c), 0, 0.035, 0.016);
      ear.add(inner);
      head.add(ear);
      (this.ears ||= []).push(ear);
    }
    head.add(mesh(sph(0.022, 8, 6), new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.22 }), 0, -0.02, 0.17, 1.2, 0.85, 1)); // nose
    head.add(mesh(sph(1), dark, 0, -0.075, 0.122, 0.045, 0.021, 0.037));
    this.tongue = mesh(sph(1), new THREE.MeshBasicMaterial({ color: 0xf07a8a }), 0, -0.085, 0.13, 0.025, 0.012, 0.035);
    head.add(this.tongue);
    this.mouth = new THREE.Group();
    this.mouth.position.set(0, -0.075, 0.155);
    head.add(this.mouth);
    // Red collar with a little bell
    const collar = mesh(new THREE.TorusGeometry(0.085, 0.017, 6, 16), toon(COLLAR), 0, 0.02, 0.02);
    collar.rotation.x = Math.PI / 2 - 0.5;
    this.neck.add(collar);
    const tag = bone(toon(0xffcf58));
    tag.scale.setScalar(0.22);
    tag.position.set(0.018, -0.061, 0.123);
    this.neck.add(tag);

    // Legs: pivots at the shoulders and hips, cream socks
    this.legs = [];
    const legGeo = new THREE.CylinderGeometry(0.03, 0.026, 0.2, 6);
    const sockGeo = new THREE.CylinderGeometry(0.029, 0.029, 0.07, 6);
    const pawGeo = sph(0.034, 8, 6);
    for (const [x, z, front] of [[-0.075, 0.27, 1], [0.075, 0.27, 1], [-0.08, 0.02, 0], [0.08, 0.02, 0]]) {
      const leg = new THREE.Group();
      leg.position.set(x, -0.02, z);
      leg.add(mesh(legGeo, coat, 0, -0.1, 0));
      leg.add(mesh(sockGeo, cream, 0, -0.19, 0));
      leg.add(mesh(pawGeo, cream, 0, -0.235, 0.012, 1, 0.6, 1.25));
      leg.userData.front = front;
      this.body.add(leg);
      this.legs.push(leg);
    }

    // The curled tail: a fat ring sitting on the back
    this.tail = new THREE.Group();
    this.tail.position.set(0, 0.12, -0.08);
    this.body.add(this.tail);
    const points = [];
    for (let i = 0; i <= 32; i++) {
      const u = i / 32, angle = u * Math.PI * 3.65, radius = 0.084 - 0.054 * u;
      points.push(new THREE.Vector3(u * 0.054, 0.095 - Math.cos(angle) * radius, -Math.sin(angle) * radius));
    }
    for (const [curve, mat, radius] of [[points.slice(0, 24), coat, 0.039], [points.slice(23), cream, 0.031]]) {
      this.tail.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curve), curve.length, radius, 8, false), mat));
    }
    const tip = points.at(-1);
    this.tail.add(mesh(sph(0.031), cream, tip.x, tip.y, tip.z));

    unifyMaterials(this.group);
    bakeStatic(this.group, new Set([this.tongue]));
    this.bandana = toon(COLLAR);
    const scarf = mesh(new THREE.ConeGeometry(0.107, 0.126, 3), this.bandana, 0, -0.014, 0.096, 1, 1, 0.38);
    scarf.rotation.z = Math.PI;
    this.neck.add(scarf);
    this.mats = [];
    this.group.traverse((o) => { if (o.isMesh && o.material.isMeshToonMaterial && !this.mats.includes(o.material)) this.mats.push(o.material); });
    this.group.scale.setScalar(SCALE);
  }

  setGlow(night) {
    for (const m of this.mats) m.emissive.copy(m.color).multiplyScalar(night * 0.38);
  }

  /**
   * pose: stand | run | sit | lie | hop | sniff | beg | sad
   * speed: how fast she is moving (for the gait)
   */
  update(dt, pose, speed = 0, asleep = false) {
    this.t += dt;
    const w = this.want;
    for (const k of Object.keys(w)) w[k] = 0;
    w.wag = 1;
    if (pose === 'pet') { w.pet = 1; w.sit = 1; w.wag = 2; w.pant = 1; }
    else if (pose === 'watchTreat') { w.alert = 1; w.sit = 1; w.wag = 1.8; }
    else if (pose === 'munch') { w.munch = 1; w.sit = 1; w.pant = 1; }
    else if (pose === 'chaseTreat') { w.alert = 1; w.run = speed > 0 ? 1 : 0; w.wag = 1.7; }
    else if (pose === 'run') { w.run = 1; w.pant = 1; }
    else if (pose === 'sit') w.sit = 1;
    else if (pose === 'lie') { w.lie = 1; w.wag = 0.25; }
    else if (pose === 'hop') { w.hop = 1; w.pant = 1; w.wag = 2; }
    else if (pose === 'sniff') { w.sniff = 1; w.wag = 0.6; }
    else if (pose === 'beg') { w.sit = 1; w.beg = 1; w.pant = 1; w.wag = 1.6; }
    else if (pose === 'sad') { w.sit = 1; w.sad = 1; w.wag = 0; }
    const k = 1 - Math.exp(-dt * 9);
    for (const key of Object.keys(w)) this.p[key] += (w[key] - this.p[key]) * k;
    const p = this.p, t = this.t;

    // Gait: diagonal pairs, quicker with speed
    const stride = Math.sin(t * (10 + Math.min(10, speed))) * 0.8 * p.run;
    this.legs.forEach((leg, i) => {
      const pair = i === 0 || i === 3 ? 1 : -1;
      let rx = stride * pair;
      if (leg.userData.front) {
        rx += pair * Math.sin(t * 19) * 0.32 * p.pet + p.sit * 0.45 + p.lie * -1.2 - p.beg * 1.2 + Math.sin(t * 8) * 0.15 * p.beg;
      } else {
        rx += p.sit * -0.58 + p.lie * -1.2;
      }
      leg.rotation.x = rx;
      leg.position.y = -0.02 - (leg.userData.front ? 0 : 0.015 * p.sniff);
    });
    // Body: rear down to sit, flat to lie, a bounce when running or hopping
    const hop = Math.abs(Math.sin(t * 7)) * 0.12 * p.hop;
    const bob = Math.abs(Math.sin(t * (10 + Math.min(10, speed)))) * 0.025 * p.run;
    this.body.rotation.x = -0.45 * p.sit - 0.15 * p.beg + 0.06 * p.sniff;
    this.body.position.y = 0.275 - 0.12 * p.sit - 0.141 * p.lie + 0.016 * p.sniff + hop + bob; // seated: haunches on the grass
    this.body.position.z = -0.13 + 0.02 * p.lie;
    // Head: down to sniff, low when sad, a tilt now and then
    const tilt = Math.sin(t * 0.7) > 0.85 ? 0.3 : 0;
    this.neck.rotation.x = 0.45 * p.sit + 0.6 * p.sniff + 0.35 * p.sad - 0.1 * p.lie + Math.sin(t * 9) * 0.05 * p.sniff;
    this.head.rotation.z += ((tilt * (1 - p.run)) - this.head.rotation.z) * k * 0.5;
    this.head.rotation.x = -0.23 * p.alert - 0.2 * p.lie + Math.sin(t * 16) * 0.18 * p.munch;
    this.neck.rotation.z = p.pet * 0.28;
    this.body.position.y += Math.abs(Math.sin(t * 9)) * 0.028 * p.pet;
    this.smileEyes.visible = asleep || p.pet > 0.4 || t % 3.7 < 0.13;
    this.eyes.visible = !this.smileEyes.visible;
    for (const [i, ear] of this.ears.entries()) ear.rotation.x = -0.15 - 1.05 * p.pet + 0.38 * p.alert - 0.55 * p.sad + 0.25 * p.run - Math.sin(t * 3 + i) * 0.04;
    this.tongue.visible = p.pant > 0.4;
    this.tongue.position.y = -0.085 - Math.sin(t * 12) * 0.006;
    this.wagPhase = ((this.wagPhase || 0) + dt * (7 + 7 * p.wag)) % (2 * Math.PI);
    this.tail.rotation.y = Math.sin(this.wagPhase) * 0.55 * p.wag;
    this.tail.rotation.x = -0.5 * p.sad;
  }
}

/**
 * Her behaviour on the course. The game calls update() every frame; she
 * decides where to be from the game's state.
 */
export class Dog {
  constructor(game) {
    this.g = game;
    this.model = new DogModel();
    this.group = this.model.group;
    this.group.visible = false;
    const shadowMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { opacity: { value: 0.54 } },
      vertexShader: 'varying vec2 disc; void main(){ disc = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 disc; uniform float opacity; void main(){ gl_FragColor = vec4(0.06, 0.045, 0.03, opacity * (1.0 - smoothstep(0.15, 1.0, length(disc)))); }',
    });
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.05), shadowMaterial);
    this.shadow.rotation.order = 'YXZ';
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.visible = false;
    game.scene.add(this.group, this.shadow);
    this.pos = new THREE.Vector3();
    this.target = null;
    this.state = 'idle';
    this.action = null;
    this.effects = [];
    this.happyTimer = 0;
    this.rewardHold = 0;
    this.bondXp = Math.max(0, Number(game.camp?.stats?.dogBondXp) || 0);
    this.remainingHoles = 0;
    this.pose = 'sit';
    this.mood = null;     // { pose, t } — a reaction that overrides for a moment
    this.asleep = false;  // waiting on the tee to be found
    this.placed = false;
    this.fetching = null; // { item, phase: 'go' | 'back' }
    this.sniffAt = null;  // a mushroom she has found
    // A stick, for when there is a wait: she brings it, you throw it
    this.stick = { mesh: null, phase: 'none', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, throws: 0 };
    const stick = this.stick.mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.85, 6), toon(0x8a5a32));
    stick.rotation.z = Math.PI / 2;
    stick.castShadow = true;
    stick.visible = false;
    game.scene.add(stick);
    this.stickMark = document.createElement('div');
    this.stickMark.className = 'forage-mark stick';
    this.stickMark.innerHTML = '<i></i>';
    game.hud.root.insertBefore(this.stickMark, game.hud.layer);
    this.idle = 0; // seconds of nothing happening at the ball
    this.tag = document.createElement('div');
    this.tag.className = 'dog-tag hidden';
    game.hud.root.insertBefore(this.tag, game.hud.layer);
    this._v = new THREE.Vector3();
  }

  get friend() { return !!this.g.camp.dog; }

  /** A new hole: she comes along, or (hole two, first time) is asleep by the tee. */
  atHole() {
    const { world, round } = this.g;
    this.endInteraction();
    this.fetching = null;
    this.sniffAt = null;
    this.mood = null;
    this.dropStick();
    this.anchor = null;
    this.roamAt = null;
    this.asleep = !this.friend && round && round.index >= 1;
    const { tee, cup } = world;
    const d = Math.hypot(cup.x - tee.x, cup.z - tee.z) || 1;
    const fx = (cup.x - tee.x) / d, fz = (cup.z - tee.z) / d;
    const portrait = this.g.camera?.aspect < .78;
    const side = portrait ? 1.3 : 2.6, ahead = portrait ? 2.4 : 3.5;
    this.roamSide = 1;
    const x = tee.x + fx * ahead - fz * side, z = tee.z + fz * ahead + fx * side;
    this.pos.set(x, world.heightAt(x, z), z);
    if (portrait && ['water', 'lava'].includes(world.surfaceAt(x, z))) {
      this.pos.set(tee.x, world.heightAt(tee.x, tee.z), tee.z);
      for (const along of [1.9, 3, 1.5, 3.6]) {
        const px = tee.x + fx * along - fz * side, pz = tee.z + fz * along + fx * side;
        if (['water', 'lava'].includes(world.surfaceAt(px, pz))) continue;
        this.pos.set(px, world.heightAt(px, pz), pz);
        break;
      }
    }
    this.safeTeeSpot = this.pos.clone();
    this.returningToTee = false;
    this.group.rotation.y = Math.atan2(-fx, -fz) + 0.6;
    this.group.position.copy(this.pos);
    this.group.visible = this.placed = this.friend || this.asleep;
    this.say(this.asleep ? 'z z z' : null);
  }

  /** Wake her (and she is yours). */
  befriend() {
    const g = this.g;
    this.asleep = false;
    g.camp.dog = true;
    g.saveCamp();
    this.react('hop', 1.6);
    this.say(null);
    g.audio.yip?.();
    setTimeout(() => g.audio.yip?.(), 260);
    g.hud.callout(`${DOG_NAME.toUpperCase()} WANTS TO COME ALONG`, 'gold small');
    this.hearts(5);
  }

  react(pose, t = 1.2) { this.mood = { pose, t }; }

  /** The game's events, as she sees them. */
  on(event) {
    if (!this.placed || this.asleep) return;
    if (event === 'pure' || event === 'birdie' || event === 'ring' || event === 'boing') { this.react('hop', 1.4); this.g.audio.yip?.(); }
    else if (event === 'splash') this.react('sad', 2.5);
    else if (event === 'fish') { this.react('hop', 2); this.g.audio.yip?.(); }
  }

  say(text) {
    this.sayText = text;
    this.tag.innerHTML = text ? `<span>${text}</span>${this.asleep ? glyph('tap') : ''}` : '';
    this.tag.classList.toggle('hidden', !text);
  }

  /** Little hearts over her head (DOM, so they read on any phone). */
  hearts(n = 3) {
    const v = this.screenPos();
    if (!v) return;
    for (let i = 0; i < n; i++) {
      const h = document.createElement('div');
      h.className = 'dog-heart';
      h.style.left = `${v.x + (Math.random() - 0.5) * 40}px`;
      h.style.top = `${v.y - 10}px`;
      h.style.animationDelay = `${i * 0.12}s`;
      h.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.2 0 3.6 1.3 4.3 2.6.7-1.3 2.1-2.6 4.3-2.6 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" fill="#ff7a9a" stroke="#12261a" stroke-width="1.6"/></svg>';
      this.g.hud.root.appendChild(h);
      setTimeout(() => h.remove(), 1600 + i * 120);
    }
  }

  /** Where her head is on screen, or null if off screen. */
  screenPos() {
    const v = this._v.set(this.pos.x, this.pos.y + 0.75, this.pos.z).project(this.g.camera);
    if (Math.abs(v.z) > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  /** A tap at screen (x, y): was it on her? Then pat her. */
  tapAt(x, y) {
    const s = this.group.visible ? this.screenPos() : null;
    const onDog = s ? Math.hypot(s.x - x, s.y + 20 - y) : Infinity;
    // A stick at her feet and her head are close on screen: the nearer wins
    const st = this.stick.phase === 'ground' ? this.stickScreen() : null;
    const onStick = st ? Math.hypot(st.x - x, st.y - y) : Infinity;
    if (onStick < onDog && this.tapStick(x, y)) return true;
    let hit = false;
    if (this.group.visible && this.g.camera?.projectionMatrix && typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
      this._ray ||= new THREE.Raycaster();
      this._ndc ||= new THREE.Vector2();
      this._ndc.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
      this._ray.setFromCamera(this._ndc, this.g.camera);
      hit = this.hitTestRay(this._ray);
    } else if (s) {
      const dist = this.g.camera.position.distanceTo(this.pos);
      const r = Math.max(46, Math.min(120, 380 / Math.max(1, dist)));
      hit = onDog <= r;
    }
    if (!hit) return this.tapStick(x, y);
    if (this.asleep) { this.befriend(); return true; }
    if (this.stick.phase === 'tug') { this.stick.taps += 1; this.react('hop', 0.25); this.g.audio.tap(); return true; }
    if (typeof this.g.petDog === 'function') this.g.petDog();
    else this.pet();
    return true;
  }

  isHappy() { return this.happyTimer > 0; }

  get bondLevel() { return thresholds.filter(xp => this.bondXp >= xp).length; }

  getBondState() {
    return { bondXp: this.bondXp, bondLevel: this.bondLevel, label: ranks[this.bondLevel - 1],
      happyTimer: this.happyTimer, mood: this.happyTimer > 0 ? 'happy' : this.mood?.pose || 'calm' };
  }

  rewardBond(xp, callbacks) {
    const before = this.bondLevel;
    this.bondXp += xp;
    this.happyTimer = 8;
    (this.g.camp.stats ||= {}).dogBondXp = this.bondXp;
    this.g.saveCamp?.();
    if (this.bondLevel > before) callbacks.onBondUp?.(this.getBondState());
  }

  getTreatBuff() {
    const active = this.remainingHoles > 0;
    return { active, label: 'Happy Kuri', starBonusMul: active ? 1.25 : 1,
      forageBoost: active, luckyCupMul: active ? 1.08 : 1, remainingHoles: this.remainingHoles };
  }

  consumeHoleBuff() {
    this.remainingHoles = 0;
    return this.getTreatBuff();
  }

  setBandana(hex) { this.model.bandana.color.set(hex); }

  hitTestRay(raycaster) {
    if (!this.group.visible) return false;
    this.group.updateWorldMatrix(true, true);
    return raycaster.intersectObject(this.group, true).some(hit => hit.object.visible && hit.object.parent.visible);
  }

  endInteraction(completed = false) {
    const cancelled = !completed && (this.state === 'chaseTreat' || this.state === 'eatTreat') && this.action?.callbacks?.onCancel;
    if (this.action?.biscuit) release(this.action.biscuit);
    this.action = null;
    this.state = 'idle';
    this.rewardHold = completed ? 4.5 : 0;
    if (cancelled) cancelled();
  }

  canInteract() { return this.friend && this.placed && !this.asleep && !this.fetching && this.state === 'idle'; }

  pet(callbacks = {}) { return this.startPetting(this.g.camper.group.position, callbacks); }

  startPetting(camperPos, callbacks = {}) {
    if (!this.canInteract()) return false;
    this.dropStick();
    const a = this.g.camper.group.rotation.y;
    const spot = this.teeRewardSpot() ?? { x: camperPos.x + Math.sin(a) * 0.85, z: camperPos.z + Math.cos(a) * 0.85 };
    this.action = { callbacks, ...spot, t: 0, emitted: 0 };
    this.state = 'approachPet';
    return true;
  }

  bark(callbacks) {
    if (callbacks.onBark) callbacks.onBark(this.pos.clone());
    else this.g.audio.yip?.();
  }

  // A unit vector is a direction; { target: point } unambiguously names any world point.
  giveTreat(origin, dirOrTarget, callbacks = {}) {
    if (!this.canInteract()) return false;
    this.dropStick();
    const point = dirOrTarget?.target || dirOrTarget || this.pos;
    let x = point.x, z = point.z;
    if (dirOrTarget && !dirOrTarget.target && Math.abs(Math.hypot(x, point.y || 0, z) - 1) < 0.001) {
      if (this.g.onTee && this.g.state === 'aim' && this.safeTeeSpot) {
        ({ x, z } = this.safeTeeSpot);
      } else {
        x = origin.x + 3 * x; z = origin.z + 3 * z;
      }
    }
    const biscuit = bone(toon(0xd69b56));
    biscuit.position.set(origin.x, Math.max(origin.y ?? 0, this.g.world.heightAt(origin.x, origin.z) + 0.7), origin.z);
    this.g.scene.add(biscuit);
    this.action = { callbacks, biscuit, origin: biscuit.position.clone(), x, z, t: 0, emitted: 0 };
    this.state = 'chaseTreat';
    this.bark(callbacks);
    return true;
  }

  emitFeedback(heart, callbacks) {
    const origin = this.model.head.localToWorld(new THREE.Vector3(0, heart ? 0.22 : -0.065, 0.16));
    const callback = heart ? callbacks.onHeart : callbacks.onTreatCrumbs;
    if (callback) { callback(origin); return; }
    const shape = new THREE.Shape();
    if (heart) {
      shape.moveTo(0, -0.08);
      shape.bezierCurveTo(-0.19, 0.05, -0.07, 0.15, 0, 0.065);
      shape.bezierCurveTo(0.07, 0.15, 0.19, 0.05, 0, -0.08);
    }
    for (let i = 0; i < (heart ? 3 : 4); i++) {
      const geo = heart ? new THREE.ShapeGeometry(shape, 6) : new THREE.IcosahedronGeometry(0.023);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: heart ? 0xff779d : 0xe3b473, side: THREE.DoubleSide }));
      mesh.position.copy(origin);
      this.g.scene.add(mesh);
      this.effects.push({ mesh, heart, life: heart ? 0.95 : 0.42,
        velocity: new THREE.Vector3(Math.random() - 0.5, heart ? 0.8 : 0.5, Math.random() - 0.5) });
    }
  }

  updateEffects(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.life -= dt;
      if (e.life <= 0) { release(e.mesh); this.effects.splice(i, 1); continue; }
      if (e.heart) e.mesh.quaternion.copy(this.g.camera.quaternion);
      else e.velocity.y -= dt * 4;
      e.mesh.position.addScaledVector(e.velocity, dt);
      e.mesh.scale.setScalar(Math.min(1, e.life * 4));
    }
  }

  interactionPlan(dt) {
    const a = this.action;
    if (!a) return null;
    a.t += dt;
    const dist = Math.hypot(this.pos.x - a.x, this.pos.z - a.z);
    if (this.state === 'approachPet') {
      if (dist > 0.35) return { x: a.x, z: a.z, speed: 7, pose: 'run' };
      this.state = 'petting';
      a.t = 0;
      this.rewardBond(5, a.callbacks);
      this.g.earn?.('pets');
      a.callbacks.onPetStart?.(this.pos.clone());
      this.bark(a.callbacks);
    }
    if (this.state === 'petting') {
      if (a.t >= (this.g.camper.imported?.petPalm ? .30 : 0) + a.emitted * .4 && a.emitted < 4) { this.emitFeedback(true, a.callbacks); a.emitted++; }
      if (a.t >= 1.8) this.endInteraction(true);
      const palm = this.g.camper.imported?.petPalm;
      if (palm) {
        const hand = palm.getWorldPosition(this._v);
        const camper = this.g.camper.group.position;
        const crown = this.model.head.localToWorld(new THREE.Vector3(0, .11, 0));
        this.returningToTee = this.g.onTee;
        return { x: this.pos.x + hand.x - crown.x, z: this.pos.z + hand.z - crown.z,
          near: 0, speed: 3, pose: 'pet', face: camper };
      }
      return this.rewardPose();
    }
    if (this.state === 'chaseTreat') {
      const pos = a.biscuit.position;
      const windup = a.callbacks.palm ? .32 : 0;
      if (a.t < windup) {
        a.callbacks.palm.getWorldPosition(pos);
        a.origin.copy(pos);
        return { x: this.pos.x, z: this.pos.z, pose: 'watchTreat', face: pos };
      }
      if (!a.thrown) { a.thrown = true; a.callbacks.onThrow?.(); }
      const flightTime = a.t - windup, u = Math.min(flightTime / .85, 1);
      const ground = this.g.world.heightAt(a.x, a.z) + 0.065;
      pos.x = THREE.MathUtils.lerp(a.origin.x, a.x, u);
      pos.z = THREE.MathUtils.lerp(a.origin.z, a.z, u);
      const bounce = THREE.MathUtils.clamp((flightTime - 0.85) / 0.24, 0, 1);
      pos.y = Math.max(this.g.world.heightAt(pos.x, pos.z) + 0.065,
        THREE.MathUtils.lerp(a.origin.y, ground, u) + 5 * u * (1 - u)) + bounce * (1 - bounce) * 0.8;
      a.biscuit.rotation.z = Math.min(flightTime, 1.09) * 8;
      if (dist > 0.4 || u < 0.72 || (u < 1 && pos.y > this.pos.y + 0.8))
        return { x: a.x, z: a.z, near: 0.24, pose: 'chaseTreat', speed: 12 };
      this.state = 'eatTreat';
      a.t = 0;
      a.pickup = pos.clone();
    }
    if (this.state === 'eatTreat') {
      if (a.t < .27) return { x: this.pos.x, z: this.pos.z, pose: 'sniff', face: a.pickup };
      if (a.t >= .28 + a.emitted * 0.25 && a.emitted < 3) { this.emitFeedback(false, a.callbacks); a.emitted++; }
      if (a.t >= 0.9) {
        this.remainingHoles = 1;
        this.rewardBond(20, a.callbacks);
        this.emitFeedback(true, a.callbacks);
        a.callbacks.onTreatReward?.();
        this.state = 'happyHop';
        a.t = 0;
      } else {
        return this.rewardPose('munch', false);
      }
    }
    if (a.t >= 1.1) this.endInteraction(true);
    return this.rewardPose(a.t < 0.65 ? 'hop' : 'pet', false);
  }

  teeRewardSpot() {
    const g = this.g;
    if (g.state !== 'aim' || !g.onTee) return null;
    const a = g.aimAngle, golfer = g.camper.group.position;
    // Offer the pet on the side of the golfer facing away from the ball.
    const side = Math.sign((golfer.z - g.ball.z) * Math.cos(a) - (golfer.x - g.ball.x) * Math.sin(a)) || 1;
    return { x: golfer.x - side * Math.sin(a) * .92 + Math.cos(a) * .66,
      z: golfer.z + side * Math.cos(a) * .92 + Math.sin(a) * .66 };
  }

  rewardPose(pose = 'pet', besideGolfer = true) {
    const spot = besideGolfer && this.teeRewardSpot();
    if (spot) {
      this.returningToTee = true;
      return { ...spot, pose, near: 0, speed: 5, face: this.g.camera.position };
    }
    const cam = this.g.camera.position;
    this.group.rotation.y = Math.atan2(cam.x - this.pos.x, cam.z - this.pos.z) + 0.18;
    return { x: this.pos.x, z: this.pos.z, pose };
  }

  dispose() {
    this.endInteraction();
    this.effects.forEach(e => release(e.mesh));
    this.effects.length = 0;
    release(this.group);
    release(this.shadow);
    release(this.stick.mesh);
    this.tag.remove();
    this.stickMark.remove();
  }

  /** Send her for a mushroom; done() when she drops it at your feet. */
  fetch(item, done) {
    if (!this.friend || !this.placed) { done(); return; }
    this.dropStick();
    this.endInteraction();
    this.fetching = { item, done, phase: 'go', t: 0 };
    this.sniffAt = null;
  }

  // ---- The stick -----------------------------------------------------------------
  //
  // When it is quiet she brings a stick and drops it at your feet. Flick it
  // (from the stick, the way you want it to go: a longer, quicker flick throws
  // further) or just tap it for a gentle lob. She runs for where it will land
  // and, if she gets there first, leaps and catches it: each catch in a row
  // counts, and the further the catch the better. Now and then she will not
  // let go: tap her to win the tug.

  /** Nothing happening at the ball for a while: she goes and finds a stick. */
  maybeStick(dt) {
    const g = this.g, st = this.stick;
    if (!this.friend || this.asleep || g.state !== 'aim' || this.fetching || this.sniffAt) { this.idle = 0; return; }
    if (st.phase !== 'none') return;
    this.idle += dt;
    // Waiting on a friend: sooner
    const waiting = g.net.active && g.net.status.get(g.net.myId) === 'ready';
    if (this.idle < (waiting ? 3 : 8)) return;
    this.idle = 0;
    const cg = g.camper.group, a = (g.aimAngle ?? 0) + Math.PI + (Math.random() - 0.5) * 1.6;
    st.x = cg.position.x + Math.cos(a) * 9;
    st.z = cg.position.z + Math.sin(a) * 9;
    // Dropped where the camera can see it, and clear of the swing button and
    // the meter (bottom of the screen, and its right side): a stick under the
    // thumb that swings is a stick thrown by mistake, or a swing missed
    const { ball } = g, ax = Math.cos(g.aimAngle ?? 0), az = Math.sin(g.aimAngle ?? 0);
    const back = g.putting ? 1.6 : 2.4;
    const tries = [[-back, 0.9], [-back, -0.9], [1.4, 1.8], [1.4, -1.8], [3, 2.4], [3, -2.4]];
    let pick = null;
    for (const [along, side] of tries) {
      const x = ball.x + ax * along - az * side, z = ball.z + az * along + ax * side;
      const sc = this.toScreen(x, g.world.heightAt(x, z) + 0.2, z);
      if (sc && !this.inThumbZone(sc.x, sc.y, 40)) { pick = { x, z }; break; }
    }
    if (!pick) return; // (nowhere clear on screen this time: no stick)
    st.dropX = pick.x;
    st.dropZ = pick.z;
    st.phase = 'seek';
    st.t = 0;
  }

  dropStick() {
    const st = this.stick;
    st.phase = 'none';
    this.leap = 0;
    st.mesh.visible = false;
    this.stickMark.style.display = 'none';
    if (this.sayText && /TUG/.test(this.sayText)) this.say(null);
  }

  /** World point to screen px (null if behind or off screen). */
  toScreen(x, y, z) {
    const v = this._v.set(x, y, z).project(this.g.camera);
    if (v.z > 1 || Math.abs(v.x) > 0.92 || Math.abs(v.y) > 0.92) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  /** Is (x, y) on or near the swing button, or down among the meter and club pill? */
  inThumbZone(x, y, pad = 0) {
    const btn = this.g.hud.swingBtn?.getBoundingClientRect?.();
    if (btn && btn.width && x > btn.left - pad && x < btn.right + pad && y > btn.top - pad && y < btn.bottom + pad) return true;
    return y > window.innerHeight * 0.74;
  }

  stickScreen() {
    const st = this.stick, g = this.g;
    const v = this._v.set(st.x, st.y + 0.2, st.z).project(g.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  /** A finger down on the stick (so the drag throws it rather than turning the aim). */
  grabStick(x, y) {
    if (this.stick.phase !== 'ground' || this.g.state !== 'aim') return false;
    // (a press on the swing button is a swing, whatever lies under it)
    if (this.inThumbZone(x, y, 6) && this.g.hud.swingBtn?.contains?.(document.elementFromPoint?.(x, y))) return false;
    const s = this.stickScreen();
    return !!s && Math.hypot(s.x - x, s.y - y) < 70;
  }

  /** A tap on the stick: a gentle lob straight out. */
  tapStick(x, y) {
    if (!this.grabStick(x, y)) return false;
    const a = (this.g.aimAngle ?? 0) + (Math.random() - 0.5) * 0.6;
    this.throwStick(Math.cos(a), Math.sin(a), 7);
    return true;
  }

  /** A flick from the stick: screen px dx, dy (up is away) over ms. */
  flickStick(dx, dy, ms) {
    const g = this.g, cam = g.camera;
    cam.getWorldDirection(this._v);
    const fl = Math.hypot(this._v.x, this._v.z) || 1, fx = this._v.x / fl, fz = this._v.z / fl;
    // Screen up is away from the camera, screen right is the camera's right
    let wx = fx * -dy + -fz * dx, wz = fz * -dy + fx * dx;
    const wl = Math.hypot(wx, wz);
    if (wl < 20) return this.tapStick(...Object.values(this.stickScreen() || { x: -999, y: -999 }));
    wx /= wl; wz /= wl;
    const pace = wl / Math.max(60, ms); // px per ms
    this.throwStick(wx, wz, Math.max(4.5, Math.min(18, 4 + pace * 8)));
    return true;
  }

  throwStick(dirX, dirZ, speed) {
    const g = this.g, st = this.stick, { world } = g;
    st.vx = dirX * speed; st.vz = dirZ * speed; st.vy = 7;
    st.fromX = st.x; st.fromZ = st.z;
    st.y = world.heightAt(st.x, st.z) + 1.0;
    // Where it will come down, so she can run for it
    const t = (st.vy + Math.sqrt(st.vy * st.vy + 2 * 9.8 * 1.0)) / 9.8;
    st.landX = st.x + st.vx * t; st.landZ = st.z + st.vz * t;
    st.phase = 'flying';
    st.t = 0;
    st.throws += 1;
    this.stickMark.style.display = 'none';
    g.audio.whoosh();
    g.audio.yip?.();
  }

  /** She got there first: snatched out of the air. */
  catchStick() {
    const g = this.g, st = this.stick;
    const dist = Math.hypot(st.x - st.fromX, st.z - st.fromZ);
    st.streak = (st.streak || 0) + 1;
    st.phase = 'back'; st.t = 0;
    this.react('hop', 0.7);
    this.leap = 0.45;
    g.audio.pop?.(); g.audio.reward(Math.min(8, st.streak));
    const best = dist > (g.camp.stats.bestCatch || 0);
    if (best) { g.camp.stats.bestCatch = Math.round(dist); g.saveCamp(); }
    g.hud.callout(`NICE CATCH${st.streak > 1 ? ` ×${st.streak}` : ''} · ${Math.round(dist)}m${best && dist > 8 ? ' · BEST' : ''}`, st.streak >= 3 || best ? 'gold small' : 'small');
    if (st.streak % 3 === 0) g.earn('pets');
  }

  updateStick(dt) {
    const g = this.g, st = this.stick, { world } = g;
    if (st.phase === 'none') return;
    st.t += dt;
    const near = (x, z, r) => Math.hypot(this.pos.x - x, this.pos.z - z) < r;
    st.mesh.visible = st.phase !== 'seek';
    if (st.phase === 'seek' && (near(st.x, st.z, 0.6) || st.t > 6)) { st.phase = 'bring'; st.t = 0; g.audio.pop?.(); }
    else if ((st.phase === 'bring' || st.phase === 'back') && (near(st.dropX, st.dropZ, 0.6) || st.t > 8)) {
      // Every third time back, she will not let go without a tug
      if (st.phase === 'back' && st.throws % 3 === 0 && !st.tugged) { st.phase = 'tug'; st.t = 0; st.taps = 0; st.tugged = true; this.say('TUG! TAP HER'); g.audio.yip?.(); }
      else this.dropAtFeet();
    } else if (st.phase === 'tug') {
      if (st.taps >= 5) { g.hud.callout('YOU WIN THE TUG!', 'small'); this.hearts(3); this.dropAtFeet(); }
      else if (st.t > 3.5) { g.hud.callout(`${DOG_NAME.toUpperCase()} WINS… AND GIVES IT BACK`, 'small'); this.dropAtFeet(); }
    } else if (st.phase === 'flying') {
      st.vy -= 9.8 * dt;
      st.x += st.vx * dt; st.y += st.vy * dt; st.z += st.vz * dt;
      st.mesh.rotation.set(st.t * 9, st.t * 3, Math.PI / 2);
      const ground = Math.max(world.heightAt(st.x, st.z), world.waterLevelAt(st.x, st.z));
      // Close enough to snatch it before it lands?
      if (near(st.x, st.z, 1.15) && st.y - ground < 1.7 && st.t > 0.25) { this.catchStick(); }
      else if (st.y <= ground + 0.05) {
        st.y = ground + 0.05; st.phase = 'chase'; st.t = 0; g.audio.bounce(3, 'rough');
        if (st.streak) g.hud.callout('MISSED IT · TRY A SHORTER ONE', 'small');
        st.streak = 0;
      }
    } else if (st.phase === 'chase' && (near(st.x, st.z, 0.7) || st.t > 6)) {
      st.phase = 'back'; st.t = 0; g.audio.pop?.();
    }
    this.leap = Math.max(0, (this.leap || 0) - dt);
    if (st.phase === 'bring' || st.phase === 'back' || st.phase === 'tug') {
      this.model.mouth.getWorldPosition(st.mesh.position);
      this.model.mouth.getWorldQuaternion(st.mesh.quaternion);
      st.mesh.rotateZ(Math.PI / 2);
      st.mesh.visible = true;
    } else if (st.phase === 'ground' || st.phase === 'chase') { st.mesh.position.set(st.x, st.y, st.z); st.mesh.rotation.set(0, 0.6, Math.PI / 2); }
    else if (st.phase === 'flying') st.mesh.position.set(st.x, st.y, st.z);
    // A sparkle on it, to say "throw me"
    let shown = false;
    if (st.phase === 'ground' && g.state === 'aim') {
      const s = this.stickScreen();
      if (s && s.x > -20 && s.x < window.innerWidth + 20 && s.y > -20 && s.y < window.innerHeight + 20) {
        shown = true;
        this.stickMark.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
      }
    }
    this.stickMark.style.display = shown ? 'block' : 'none';
  }

  dropAtFeet() {
    const g = this.g, st = this.stick, yaw = this.group.rotation.y;
    st.phase = 'ground'; st.t = 0; st.tugged = st.tugged && st.throws % 3 === 0;
    st.x = this.pos.x + Math.sin(yaw) * 0.6; st.z = this.pos.z + Math.cos(yaw) * 0.6;
    st.y = g.world.heightAt(st.x, st.z) + 0.05;
    if (/TUG/.test(this.sayText || '')) this.say(null);
    g.audio.yip?.();
    if (!g.camp.stats.sticks) { g.camp.stats.sticks = 1; g.saveCamp(); g.hud.callout(`${DOG_NAME.toUpperCase()} BROUGHT A STICK · FLICK IT`, 'small'); }
  }

  // ---- Wandering -----------------------------------------------------------------

  clearRoamPath(x, z) {
    const { ball, camper, putting, state, aimAngle = 0 } = this.g;
    const start = this.pos, dx = x - start.x, dz = z - start.z;
    const clearPoint = (p, radius) => {
      const t = THREE.MathUtils.clamp(((p.x - start.x) * dx + (p.z - start.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      // If the stance moves over Kuri, allow a path directly out of it.
      return Math.hypot(x - p.x, z - p.z) >= radius &&
        (Math.hypot(start.x + t * dx - p.x, start.z + t * dz - p.z) >= radius || t === 0);
    };
    const liningUp = ['aim', 'charge', 'swing'].includes(state);
    const portrait = liningUp && !putting && this.g.camera.aspect < .78;
    if (!clearPoint(ball, portrait ? 1.3 : 2.2) || (camper.group.visible && !clearPoint(camper.group.position, portrait ? 1.5 : 2.6))) return false;
    if (!putting && !liningUp) return true;
    const ax = Math.cos(aimAngle), az = Math.sin(aimAngle);
    const along = (px, pz) => (px - ball.x) * ax + (pz - ball.z) * az;
    const side = (px, pz) => (pz - ball.z) * ax - (px - ball.x) * az;
    const a = along(start.x, start.z), b = along(x, z);
    const l = side(start.x, start.z), r = side(x, z);
    if (l * r < 0) return false;
    if (Math.max(a, b) < 0) return true;
    const atBall = a === b ? l : l + (r - l) * (-a / (b - a));
    const first = a < 0 ? atBall : l, last = b < 0 ? atBall : r;
    return first * last >= 0 && Math.abs(last) >= 1.2 &&
      (Math.abs(first) >= 1.2 || (a >= 0 && Math.abs(last) > Math.abs(first)));
  }

  /**
   * Pottering about near a spot: trot somewhere a few metres away (beside the
   * shot, never in its way or in front of the camera), sit or sniff or flop
   * for a few seconds, then pick somewhere else.
   */
  roam(anchor, rMin = 2.5, rMax = 6) {
    const g = this.g, { world } = g;
    let r = this.roamAt;
    if (r && !this.clearRoamPath(r.x, r.z)) r = this.roamAt = null;
    const moved = !r || Math.hypot(r.ax - anchor.x, r.az - anchor.z) > 6;
    const here = r && Math.hypot(this.pos.x - r.x, this.pos.z - r.z) < 0.45;
    if (here && r.t === null) r.t = 2.5 + Math.random() * 4;
    if (moved || (here && (r.t -= 1 / 60) <= 0)) {
      const aim = g.aimAngle ?? 0;
      const ax = Math.cos(aim), az = Math.sin(aim);
      const side = (this.pos.z - anchor.z) * ax - (this.pos.x - anchor.x) * az;
      this.roamSide = Math.sign(side) || this.roamSide || 1;
      const portrait = g.camera.aspect < .78 && !g.putting;
      const onTee = portrait && world.tee && Math.hypot(anchor.x - world.tee.x, anchor.z - world.tee.z) < 1;
      for (let i = 0; i < 28; i++) {
        let along, lateral;
        if (portrait) {
          along = (onTee ? 2.0 : -.65) + Math.random() * .85;
          lateral = 1.35 + Math.random() * .45;
        } else {
          const wide = i / 28;
          const angle = g.putting ? .5 + Math.random() * (.6 + wide * .6) : .4 + Math.random() * .9;
          const distance = (rMin + Math.random() * (rMax - rMin) * (1 + wide)) * (g.camera.aspect < .78 ? .65 : 1);
          along = Math.cos(angle) * distance;
          lateral = Math.sin(angle) * distance;
        }
        lateral *= this.roamSide;
        const x = anchor.x + ax * along - az * lateral, z = anchor.z + az * along + ax * lateral;
        if (world.surfaceAt(x, z) === 'water') continue;
        // Never right up against the lens, or under the golfer's feet
        if (Math.hypot(x - g.camera.position.x, z - g.camera.position.z) < 4.5) continue;
        if (!this.clearRoamPath(x, z)) continue;
        // In shot: a portrait screen is narrow, and a dog off its edge is no company
        if (portrait || i < 26) {
          const v = this._v.set(x, world.heightAt(x, z) + 0.4, z).project(g.camera);
          if (v.z > 1 || Math.abs(v.x) > 0.8 || v.y < -0.75 || v.y > 0.6) continue;
        }
        r = this.roamAt = { x, z, ax: anchor.x, az: anchor.z, t: null, pose: ['sit', 'sniff', 'sit', 'lie', 'sniff'][Math.floor(Math.random() * 5)] };
        break;
      }
    }
    if (!this.roamAt) return { x: this.pos.x, z: this.pos.z, pose: 'sit', roaming: true };
    r = this.roamAt;
    const far = Math.hypot(this.pos.x - r.x, this.pos.z - r.z) > 25;
    return { x: r.x, z: r.z, roaming: true, pose: r.pose, speed: far ? 9 : 2.4, near: 0.3 };
  }

  campSpot() {
    return this.g.campsite.localToWorld(this._v.set(1, 0, -.55));
  }

  settleAtCamp() {
    if (!this.friend) return;
    const spot = this.campSpot();
    this.pos.set(spot.x, this.g.world.heightAt(spot.x, spot.z), spot.z);
    this.group.position.copy(this.pos);
    const fire = this.g.campsite.position;
    this.group.rotation.y = Math.atan2(fire.x - spot.x, fire.z - spot.z);
    this.group.visible = this.placed = true;
    this.mood = null;
    this.model.update(0, 'sit', 0, false);
  }

  /** Where to be and what to do this frame, from the game's state. */
  plan() {
    const g = this.g, s = g.state, { ball, world } = g;
    const cg = g.camper.group;
    if (this.returningToTee) {
      const spot = this.safeTeeSpot;
      if ((g.onTee || s === 'flight') && ['aim', 'swing', 'flight'].includes(s) && spot && Math.hypot(this.pos.x - spot.x, this.pos.z - spot.z) > .1)
        return { x: spot.x, z: spot.z, near: 0, speed: 5, pose: 'sit' };
      this.returningToTee = false;
    }
    if (this.rewardHold > 0 && ['aim', 'swing', 'flight', 'settle', 'summary', 'title'].includes(s)) return this.rewardPose('pet', false);
    if (s === 'title' && world && g.titleSpot && this.friend) {
      // Beside the camper as the camera sees them, not in front
      const t = g.titleSpot, c = Math.cos(t.angle), s2 = Math.sin(t.angle);
      const side = g.rig?.portrait ? 0.85 : 1.4;
      const forward = g.rig?.portrait ? 0.3 : 0.15;
      return { x: t.x + s2 * side + c * forward, z: t.z - c * side + s2 * forward, pose: 'sit', face: { x: g.camera.position.x, z: g.camera.position.z } };
    }
    if (!world || !g.round && s !== 'summary') return null;
    if (this.asleep) return { x: this.pos.x, z: this.pos.z, pose: 'lie', face: null };
    if (!this.friend) return null;
    if (s === 'title' || s === 'intro' || s === 'fishing' || s === 'creator') return null;
    const st = this.stick;
    if (st.phase !== 'none' && s !== 'aim') this.dropStick();
    if (st.phase === 'seek') return { x: st.x, z: st.z, pose: 'run', speed: 8, near: 0.3 };
    if (st.phase === 'bring' || st.phase === 'back') return { x: st.dropX, z: st.dropZ, pose: 'run', speed: st.phase === 'back' ? 11 : 7, near: 0.4 };
    if (st.phase === 'flying') return { x: st.landX, z: st.landZ, pose: 'run', speed: 13.5, near: 0.3 }; // a sprint: a fair throw is catchable
    if (st.phase === 'chase') return { x: st.x, z: st.z, pose: 'run', speed: 11, near: 0.5 };
    if (st.phase === 'tug') return { x: this.pos.x, z: this.pos.z, pose: 'beg', face: { x: g.camera.position.x, z: g.camera.position.z } };
    if (st.phase === 'ground') return { x: st.dropX + 0.9, z: st.dropZ + 0.6, pose: 'beg', face: { x: st.x, z: st.z }, speed: 6 };
    if (this.fetching) {
      const f = this.fetching;
      if (f.phase === 'go') return { x: f.item.x, z: f.item.z, pose: 'run', speed: 11, near: 0.6 };
      return { x: cg.position.x + 0.8, z: cg.position.z + 0.4, pose: 'run', speed: 11, near: 0.9 };
    }
    if (s === 'summary') {
      if (g.campsite.visible === false) return null;
      // Across the fire from the camera, sitting up and facing it
      // (sitting reads as a dog from there; lying read as a cushion)
      const v = this.campSpot();
      return { x: v.x, z: v.z, pose: 'sit', face: { x: g.camera.position.x, z: g.camera.position.z }, speed: 6 };
    }
    if (s === 'cook' || s === 'nabe') {
      const v = s === 'cook' ? g.cookView : g.campView;
      if (!v) return null;
      // Across the fire from the camera, looking hopeful
      const a = s === 'cook' ? v.angle + 1.1 : v.angle + Math.PI + 1.05;
      const r = s === 'cook' ? 1.3 : 2.1;
      return { x: v.x + Math.cos(a) * r, z: v.z + Math.sin(a) * r, pose: 'beg', face: { x: v.x, z: v.z }, speed: 8 };
    }
    if (s === 'result') {
      const cam = g.camera, cup = world.cup;
      const right = this._v.set(1, 0, 0).applyQuaternion(cam.quaternion);
      right.y = 0;
      right.normalize();
      const rx = right.x, rz = right.z;
      // Prefer camera-right, keeping the whole dog inside the viewport on narrow phones.
      for (const side of [1, -1]) {
        for (const offset of [3.1, 2.6, 2, 1.5, 1]) {
          const x = cup.x + rx * side * offset - rz * 1.5;
          const z = cup.z + rz * side * offset + rx * 1.5;
          if (world.surfaceAt(x, z) === 'water') continue;
          const ground = world.heightAt(x, z);
          const feet = this._v.set(x, ground, z).project(cam);
          if (Math.abs(feet.x) > 0.86 || feet.y < -0.85) continue;
          const head = this._v.set(x, ground + 1.1, z).project(cam);
          if (Math.abs(head.x) > 0.86 || head.y > 0.9) continue;
          return { x, z, pose: 'sit', face: cam.position, frameResult: true };
        }
      }
      return { x: cup.x, z: cup.z, pose: 'sit', face: cam.position, frameResult: true };
    }
    if (s === 'holed') {
      // Bounding round by the camper, on the far side of the cup from the camera
      const cam = g.camera.position, c = world.cup;
      const a = Math.atan2(c.z - cam.z, c.x - cam.x) - 0.5;
      return { x: c.x + Math.cos(a) * 2.6, z: c.z + Math.sin(a) * 2.6, pose: 'hop', face: { x: cam.x, z: cam.z }, speed: 6 };
    }
    if (s === 'skip' && g.skip?.shore) {
      const sh = g.skip.shore;
      return { x: sh.x - sh.dx * 0.6 + sh.dz * 1.2, z: sh.z - sh.dz * 0.6 - sh.dx * 1.2, pose: 'sit', face: { x: sh.x + sh.dx * 8, z: sh.z + sh.dz * 8 } };
    }
    // While the ball flies she stays where she was: no chasing it across the screen
    if (s === 'flight' || s === 'settle' || ball.surface === 'water' || g.waterLost) return this.anchor ? this.roam(this.anchor) : null;
    if (this.sniffAt && (s === 'aim' || s === 'swing' || s === 'settle')) {
      return { x: this.sniffAt.x - 0.5, z: this.sniffAt.z - 0.4, pose: 'sniff', face: this.sniffAt, speed: 9 };
    }
    // Lining up: she potters about near the ball
    this.anchor = { x: ball.x, z: ball.z };
    return this.roam(this.anchor, g.putting ? 2.6 : 3.4, g.putting ? 5 : 7);
  }

  updateShadow(ground = this.g.world.heightAt(this.pos.x, this.pos.z)) {
    const lift = Math.max(0, this.group.position.y - ground)
      + Math.abs(Math.sin(this.model.t * 7)) * 0.12 * SCALE * this.model.p.hop;
    this.shadow.visible = this.group.visible;
    this.shadow.position.set(this.pos.x, ground + 0.025, this.pos.z);
    this.shadow.rotation.y = this.group.rotation.y;
    this.shadow.scale.setScalar(1 + lift * 0.25);
    this.shadow.material.uniforms.opacity.value = 0.54 / (1 + lift);
  }

  update(dt) {
    const g = this.g;
    this.updateEffects(dt);
    this.happyTimer = Math.max(0, this.happyTimer - dt);
    this.rewardHold = Math.max(0, this.rewardHold - dt);
    if (!this.action && !this.rewardHold) this.maybeStick(dt);
    const want = this.interactionPlan(dt) || this.plan();
    if (!want) { this.shadow.visible = this.group.visible = false; this.tag.classList.add('hidden'); this.placed = this.placed && g.state !== 'title'; return; }
    const { world } = g;
    if (g.state === 'title' && !this.placed) this.pos.set(want.x, world.heightAt(want.x, want.z), want.z);
    if (!this.group.visible || !this.placed) {
      // Arrive from just off camera rather than appear on the spot
      this.placed = true;
      if (Math.hypot(want.x - this.pos.x, want.z - this.pos.z) > 60 || !this.pos.lengthSq()) {
        const cam = g.camera.position;
        const dx = want.x - cam.x, dz = want.z - cam.z, d = Math.hypot(dx, dz) || 1;
        this.pos.set(want.x - (dx / d) * 6 + (dz / d) * 4, 0, want.z - (dz / d) * 6 - (dx / d) * 4);
      }
    }
    this.group.visible = true;
    if (want.frameResult) {
      this.pos.x = want.x;
      this.pos.z = want.z;
    }
    const dx = want.x - this.pos.x, dz = want.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const near = want.near ?? 0.25;
    let pose = want.pose, speed = 0;
    if (dist > near + 0.05 && (!want.roaming || this.clearRoamPath(want.x, want.z))) {
      // Trot when close, gallop when far, never slower than the camera
      speed = Math.min(want.speed || 9, Math.max(3, dist * 2.2));
      if (dist > 45) speed = Math.max(speed, dist * 0.9);
      const step = Math.min(dist - near, speed * dt);
      this.pos.x += (dx / dist) * step;
      this.pos.z += (dz / dist) * step;
      if (want.face && want.pose === 'pet') {
        const yaw = Math.atan2(want.face.x - this.pos.x, want.face.z - this.pos.z);
        const delta = yaw - this.group.rotation.y;
        this.group.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * Math.min(1, dt * 9);
      } else this.group.rotation.y = Math.atan2(dx, dz);
      pose = want.pose === 'pet' ? 'pet' : want.pose === 'chaseTreat' ? want.pose : 'run';
    } else if (want.face) {
      const fy = Math.atan2(want.face.x - this.pos.x, want.face.z - this.pos.z);
      let d = fy - this.group.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.group.rotation.y += d * Math.min(1, dt * 6);
    }
    // Not into the pond, however keen
    const ground = world.heightAt(this.pos.x, this.pos.z);
    const lvl = world.waterLevelAt(this.pos.x, this.pos.z);
    this.pos.y = Math.max(ground, lvl + 0.02);

    // Fetching: pick it up, bring it back
    const f = this.fetching;
    if (f) {
      f.t += dt;
      if (f.phase === 'go' && (dist <= near + 0.1 || f.t > 6)) { f.phase = 'back'; f.t = 0; f.item.carried = true; g.audio.pop?.(); }
      else if (f.phase === 'back' && (dist <= near + 0.15 || f.t > 6)) { this.fetching = null; f.done(); this.react('hop', 1); this.hearts(2); }

    }

    if (this.mood) {
      this.mood.t -= dt;
      if (this.mood.t <= 0) this.mood = null;
      else if (!this.action && (pose !== 'run' || this.mood.pose === 'hop')) pose = this.mood.pose;
    }
    this.group.position.copy(this.pos);
    const leap = this.leap > 0 ? Math.sin(this.leap / 0.45 * Math.PI) * 0.6 : 0;
    this.group.position.y += leap;
    this.model.update(dt, pose, speed, this.asleep);
    this.updateStick(dt);
    if (this.state === 'eatTreat') {
      const { biscuit, pickup, t } = this.action;
      const bite = THREE.MathUtils.smoothstep(t, .1, .28);
      const mouth = this.model.mouth.getWorldPosition(this._v);
      biscuit.position.lerpVectors(pickup, mouth, bite);
      biscuit.scale.setScalar(1 - THREE.MathUtils.smoothstep(t, .28, .54));
      biscuit.visible = t < .54;
    }
    if (this.fetching?.item.carried && this.fetching.item.mesh) {
      this.model.mouth.getWorldPosition(this.fetching.item.mesh.position);
    }
    this.updateShadow(ground);
    this.model.setGlow(g.sky.night);

    // zZz over her head while asleep
    if (this.sayText) {
      const s = this.screenPos();
      this.tag.classList.toggle('hidden', !s);
      if (s) this.tag.style.transform = `translate(${s.x}px, ${s.y - 18}px) translate(-50%, -100%)`;
    }
  }
}
