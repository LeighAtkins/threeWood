/**
 * Nabe — a hot pot on the campfire at the end of the round.
 *
 * Whatever you foraged on the course (and any fish you caught) goes in, with
 * camp staples so there is always something to cook. Tap an ingredient to
 * drop it in. The fire keeps heating the pot; stir with your finger (any
 * circling drag) to keep it at a simmer. Let it roar and it boils over —
 * messy, not ruinous: nothing is ever lost, it just tastes less good. When
 * enough is cooked, EAT, and everyone round the fire (and Kuri) tucks in.
 *
 * With friends the pot is shared: what anyone drops in goes in everyone's
 * pot, and anyone stirring helps.
 *
 * The 3D pot sits on the campfire; the tray, the heat gauge and the EAT button
 * are DOM, made here.
 */

import * as THREE from 'three';
import { KINDS as MUSH, mushroomMesh } from './forage.js';
import { onPress } from '../ui/press.js';

export const STAPLES = { tofu: 'Tofu', negi: 'Negi', cabbage: 'Cabbage' };
const LABEL = { ...STAPLES, fish: 'Fish', ...Object.fromEntries(Object.entries(MUSH).map(([k, v]) => [k, v.name])) };

export const POT = {
  HEAT: 0.075,        // per second from the fire
  PER_PIECE: 0.004,   // a full pot heats a little faster
  STIR_COOL: 1.1,     // per screen-width of stirring
  LO: 0.45, HI: 0.8,  // the simmer
  BOIL: 0.88,         // above this it boils over
  COOK: 0.2,          // cook progress per second while hot enough
};

const ICONS = {
  tofu: '<rect x="5" y="7" width="14" height="11" rx="2" fill="#fbf6ea" stroke="#12261a" stroke-width="1.8"/>',
  negi: '<rect x="4" y="9" width="16" height="6" rx="3" fill="#e9f3d0" stroke="#12261a" stroke-width="1.8"/><rect x="13" y="9" width="7" height="6" rx="3" fill="#6fb84a" stroke="#12261a" stroke-width="1.8"/>',
  cabbage: '<path d="M4 15c2-8 14-8 16 0-5 3-11 3-16 0z" fill="#cfe9a5" stroke="#12261a" stroke-width="1.8"/><path d="M12 9v7" stroke="#12261a" stroke-width="1.2"/>',
  fish: '<path d="M3 12c4-5 10-5 14 0-4 5-10 5-14 0z" fill="#f0a58e" stroke="#12261a" stroke-width="1.8"/><path d="M17 12l4-3v6z" fill="#f0a58e" stroke="#12261a" stroke-width="1.6"/>',
  shiitake: '<path d="M4 13a8 6 0 0 1 16 0z" fill="#8a5a3a" stroke="#12261a" stroke-width="1.8"/><path d="M10 13v5h4v-5" fill="#f3e7d3" stroke="#12261a" stroke-width="1.6"/>',
  shimeji: '<g fill="#c9a77c" stroke="#12261a" stroke-width="1.5"><circle cx="8" cy="9" r="3"/><circle cx="15" cy="8" r="3"/><circle cx="12" cy="12" r="3"/></g><path d="M8 12v7M15 11v8M12 15v4" stroke="#12261a" stroke-width="1.6"/>',
  golden: '<path d="M5 8h14l-5 6v5h-4v-5z" fill="#f2b630" stroke="#12261a" stroke-width="1.8" stroke-linejoin="round"/>',
  glowcap: '<path d="M6 13a6 7 0 0 1 12 0z" fill="#5fd4ff" stroke="#12261a" stroke-width="1.8"/><path d="M11 13v6h2v-6" fill="#d8f6ff" stroke="#12261a" stroke-width="1.4"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24">${ICONS[k] || ''}</svg>`;

let ramp = null;
const toon = (color) => {
  if (!ramp) {
    ramp = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
    ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
    ramp.needsUpdate = true;
  }
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp });
};

/** Grade a finished pot. Pure, so it can be tested. */
export function gradePot({ cooked, kinds, simmer, boils }) {
  let stars = 0;
  if (cooked >= 3) stars = 1;
  if (stars && simmer >= 0.6 && boils <= 1) stars = 2;
  if (stars === 2 && kinds >= 2) stars = 3;
  return stars;
}

export class Nabe {
  constructor(game) {
    this.g = game;
    this.group = new THREE.Group();
    this.group.visible = false;
    game.scene.add(this.group);
    this.ray = new THREE.Raycaster();
    this.brothPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0));
    this.pointer = new THREE.Vector2();
    this.hit = new THREE.Vector3();
    this.build();
    this.pieces = [];
    this.ingredientModels = new Map();
    this.active = false;   // the pot is on the fire
    this.cooking = false;  // the hot pot screen is open
    this.hud = document.createElement('div');
    this.hud.className = 'nabe hidden';
    game.hud.root.insertBefore(this.hud, game.hud.layer);
    const activate = el => {
      if (el.dataset.k) { this.add(el.dataset.k); return; }
      if (el.dataset.a === 'back') { this.g.audio.tap(); this.close(); this.back?.(); }
      if (el.dataset.a === 'fire' && this.canAdjustFire) {
        this.lowFire = !this.lowFire;
        el.textContent = this.lowFire ? 'Fire: low' : 'Fire: high';
        el.setAttribute('aria-pressed', String(this.lowFire));
        this.g.audio.tap();
      }
      if (el.dataset.a === 'stir') {
        this.stir(0.12);
        this.ladleAngle += 1;
      }
      if (el.dataset.a === 'eat') this.g.eatNabe();
    };
    onPress(this.hud, '[data-k], [data-a]', activate);
    this.hud.addEventListener('click', e => {
      const button = e.target.closest('button');
      if (e.detail !== 0 || !button || button.disabled) return;
      e.stopImmediatePropagation();
      activate(button);
    }, true);
    this.reset();
  }

  build() {
    const g = this.group;
    // A donabe: wide clay pot, glazed dark brown, cream rim
    const pts = [[0, 0], [0.2, 0], [0.29, 0.04], [0.34, 0.12], [0.345, 0.2], [0.33, 0.25], [0.315, 0.25]].map(([x, y]) => new THREE.Vector2(x, y));
    const pot = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), toon(0x5c3a2a));
    pot.material.side = THREE.DoubleSide;
    pot.castShadow = true;
    g.add(pot);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.022, 6, 28), toon(0xeadcc0));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.25;
    g.add(rim);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.018, 5, 10, Math.PI), toon(0x5c3a2a));
      ear.position.set(s * 0.355, 0.2, 0);
      ear.rotation.set(0, Math.PI / 2, s * Math.PI / 2);
      g.add(ear);
    }
    const ring = (radius, thickness, height, color, parent) => {
      const band = new THREE.Mesh(new THREE.TorusGeometry(radius, thickness, 6, 40), toon(color));
      band.rotation.x = Math.PI / 2;
      band.position.y = height;
      parent.add(band);
    };
    ring(0.338, 0.009, 0.14, 0xc56b40, g);
    ring(0.34, 0.004, 0.155, 0xe8aa67, g);
    this.ladle = new THREE.Group();
    const scoop = new THREE.Mesh(new THREE.SphereGeometry(0.047, 14, 8), new THREE.MeshBasicMaterial({color: 0x9e5f32}));
    scoop.scale.set(1, 0.38, 1.2);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.009, 0.33, 8), new THREE.MeshBasicMaterial({color: 0x87512d}));
    handle.rotation.z = -0.75;
    handle.position.set(0.11, 0.116, 0);
    const cup = new THREE.Mesh(new THREE.CircleGeometry(0.036, 14), new THREE.MeshBasicMaterial({color: 0x754523}));
    cup.rotation.x = -Math.PI / 2;
    cup.position.y = 0.016;
    cup.scale.y = 1.2;
    this.ladle.add(scoop, cup, handle);
    g.add(this.ladle);
    this.dish = new THREE.Group();
    const profile = [[0,0],[0.1,0],[0.12,0.025],[0.15,0.045],[0.21,0.12],[0.23,0.18],[0.218,0.18],[0.19,0.12],[0.08,0.065],[0,0.065]];
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([x,y]) => new THREE.Vector2(x,y)), 36), toon(0x277876));
    this.dish.add(bowl);
    ring(0.226, 0.009, 0.178, 0xffdf9c, this.dish);
    ring(0.166, 0.005, 0.07, 0x95d1bd, this.dish);
    this.servedBroth = new THREE.MeshBasicMaterial({color: 0xd99246});
    const soup = new THREE.Mesh(new THREE.CircleGeometry(0.209, 36), this.servedBroth);
    soup.rotation.x = -Math.PI / 2;
    soup.position.y = 0.156;
    this.dish.add(soup);
    const scallion = new THREE.TorusGeometry(0.016, 0.004, 5, 10);
    const scallionGreen = toon(0x32853c);
    for (let i = 0; i < 8; i++) {
      const slice = new THREE.Mesh(scallion, scallionGreen);
      const angle = i * 2.4;
      slice.rotation.x = Math.PI / 2 - 0.17;
      slice.position.set(Math.cos(angle) * 0.17, 0.164, Math.sin(angle) * 0.17);
      this.dish.add(slice);
    }
    for (let i = 0; i < 2; i++) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.003, 0.43, 8), toon(0x753c26));
      stick.rotation.z = -0.82 + i * 0.07;
      stick.position.set(0.16 + i * 0.028, 0.253, 0.034);
      this.dish.add(stick);
    }
    this.dish.visible = false;
    g.add(this.dish);
    // The broth
    // Painted concentric striations and floating oil give the liquid depth
    // while preserving its color under the campsite's bright point light.
    const surface = document.createElement('canvas');
    surface.width = surface.height = 256;
    const ctx = surface.getContext('2d');
    const depth = ctx.createRadialGradient(100, 100, 12, 128, 128, 128);
    depth.addColorStop(0, '#fff1bd');
    depth.addColorStop(0.7, '#e9bc84');
    depth.addColorStop(1, '#965431');
    ctx.fillStyle = depth;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 1; i <= 45; i++) {
      const a = i * 2.4, radius = Math.sqrt(i / 45) * 117;
      ctx.beginPath();
      ctx.ellipse(128 + radius * Math.cos(a), 128 + radius * Math.sin(a), 2 + i % 7, 1 + i % 3, a, 0, Math.PI * 2);
      ctx.strokeStyle = i % 3 ? '#fff6c36b' : '#9e532e66';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    const map = new THREE.CanvasTexture(surface);
    map.colorSpace = THREE.SRGBColorSpace;
    this.brothMat = new THREE.MeshBasicMaterial({ map, color: 0xf1af58 });
    this.servedBroth.map = map;
    this.broth = new THREE.Mesh(new THREE.CircleGeometry(0.31, 24), this.brothMat);
    this.broth.rotation.x = -Math.PI / 2;
    this.broth.position.y = 0.21;
    g.add(this.broth);
    // Foam for a boil-over
    this.foam = new THREE.Mesh(new THREE.SphereGeometry(0.31, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xfffaf0 }));
    this.foam.position.y = 0.2;
    this.foam.scale.y = 0.01;
    g.add(this.foam);
    // Bubbles and steam: small pools reused
    this.bubbles = [];
    const bubbleMat = new THREE.MeshLambertMaterial({ color: 0xfff3d6, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 10; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 4), bubbleMat);
      b.visible = false;
      b.userData = { t: Math.random(), x: 0, z: 0 };
      g.add(b);
      this.bubbles.push(b);
    }
    // Steam: soft round wisps (sprites with a feathered edge), each fading
    // as it rises, rather than solid balls
    this.steam = [];
    const px = new Uint8Array(32 * 32 * 4);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5) / 15.5;
      px.set([255, 255, 255, Math.round(Math.max(0, 1 - d) ** 1.8 * 255)], (y * 32 + x) * 4);
    }
    const wisp = new THREE.DataTexture(px, 32, 32, THREE.RGBAFormat);
    wisp.needsUpdate = true;
    for (let i = 0; i < 7; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: wisp, transparent: true, depthWrite: false, opacity: 0 }));
      s.userData.t = i / 7;
      g.add(s);
      this.steam.push(s);
    }
  }

  reset() {
    for (const p of this.pieces) p.mesh.removeFromParent();
    this.dish.visible = false;
    this.ladle.visible = true;
    this.ladleAngle = 0;
    this.ladleRadius = 0.21;
    this.grabbed = false;
    this.lowFire = false;
    this.servingTime = 0;
    this.pieces = [];
    this.heat = 0.25;
    this.time = 0;
    this.inBand = 0;
    this.boils = 0;
    this.boiling = false;
    this.stirred = 0;
    this.spin = 0;
    this.done = null;
    this.added = {};
  }

  /** What there is to put in: staples plus the round's haul. */
  pantry() {
    const r = this.practice ? { fishTotal: 2, basket: { shiitake: 2, glowcap: 1 } } : this.g.round || {};
    const left = (k, n) => Math.max(0, n - (this.added[k] || 0));
    const list = [];
    for (const k of Object.keys(STAPLES)) list.push([k, left(k, 2)]);
    if (r.fishTotal) list.push(['fish', left('fish', Math.min(4, r.fishTotal))]);
    for (const k of Object.keys(MUSH)) if (r.basket?.[k]) list.push([k, left(k, r.basket[k])]);
    return list;
  }

  /** Put the pot on the campfire (at the end of the round, or when a friend starts one). */
  place() {
    const site = this.g.grill.group;
    if (!site.visible) return false;
    this.group.position.set(site.position.x, site.position.y + 0.3, site.position.z);
    this.group.visible = true;
    this.active = true;
    return true;
  }

  /** Open the hot pot screen. back() returns to the summary. */
  open(back, practice = false) {
    this.practice = practice;
    if (!this.active) { this.reset(); if (!this.place()) return; }
    this.back = back;
    this.cooking = true;
    this.renderHud();
    this.hud.classList.remove('hidden');
  }

  close() {
    this.cooking = false;
    this.hud.classList.add('hidden');
  }

  /** Put the pot away (a new round). */
  stop() {
    this.close();
    this.active = false;
    this.practice = false;
    this.group.visible = false;
    this.reset();
  }

  /** Drop an ingredient in. from: a friend's name, or null for me. */
  add(kind, from = null) {
    if (!LABEL[kind] || (from && this.practice)) return;
    if (!this.active && !this.place()) return;
    if (this.done) return;
    if (!from) {
      const have = this.pantry().find(([k]) => k === kind);
      if (!have || have[1] <= 0) return;
      this.added[kind] = (this.added[kind] || 0) + 1;
      if (this.cooking) {
        const button = this.hud.querySelector(`[data-k="${kind}"]`);
        const hadFocus = button === document.activeElement;
        button.querySelector('small').textContent = have[1] - 1;
        button.disabled = have[1] === 1;
        if (hadFocus && button.disabled) {
          const next = this.hud.querySelector('.nabe-tray button:enabled') || this.hud.querySelector('[data-a="stir"]');
          next.focus({ preventScroll: true });
        }
      }
      if (!this.practice) this.g.net?.potAdd(kind);
    } else {
      this.g.hud.callout(`${from}: + ${LABEL[kind].toUpperCase()}`, 'small');
    }
    // Each portion moves independently, sharing its model's geometry and materials.
    if (!this.ingredientModels.has(kind)) this.ingredientModels.set(kind, this.pieceMesh(kind));
    const mesh = this.ingredientModels.get(kind).clone();
    const n = this.pieces.length;
    const a = n * 2.399, r = 0.07 + 0.17 * Math.sqrt((n % 12) / 12);
    const piece = { kind, mesh, a, r, cook: 0, drop: 0.45, from };
    mesh.position.set(Math.cos(a) * r, 0.75, Math.sin(a) * r);
    this.group.add(mesh);
    this.pieces.push(piece);
    this.g.audio.plop?.();
  }

  pieceMesh(kind) {
    let m;
    if (MUSH[kind]) { m = mushroomMesh(kind); m.scale.setScalar(0.3); return m; } // bite-sized in the pot
    m = new THREE.Group();
    const basic = color => new THREE.MeshBasicMaterial({color});
    const add = (geometry, material, x, y, z) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x,y,z);
      m.add(mesh);
      return mesh;
    };
    if (kind === 'tofu') {
      const edge = basic(0xcb9e6b), top = basic(0xffedd0), side = basic(0xe5c496);
      add(new THREE.BoxGeometry(0.107, 0.056, 0.09), [edge, side, top, edge, side, edge], 0, 0, 0);
      const pore = new THREE.CircleGeometry(0.003, 6);
      for (let i=0; i<6; i++) {
        add(pore, side, (i%3-1)*0.028, 0.0282, (Math.floor(i/3)-0.5)*0.04 + Math.sin(i)*0.007).rotation.x = -Math.PI/2;
      }
    } else if (kind === 'negi') {
      const section = add(new THREE.CylinderGeometry(0.028, 0.031, 0.115, 12), [basic(0x3c8542), basic(0xb6d972), basic(0xcbdf91)],0,0,0);
      section.rotation.z = 1.08;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017,0.003,5,14),basic(0x5d8e42));
      ring.rotation.x = -Math.PI/2;
      ring.position.y = 0.058;
      section.add(ring);
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.031,0.031,0.04,12), basic(0x81b65a));
      wrap.position.y = -0.021;
      section.add(wrap);
    } else if (kind === 'cabbage') {
      for (let i=0; i<3; i++) {
        const leaf = add(new THREE.SphereGeometry(0.056,9,5),basic([0x599848,0x8bb74e,0xb6cc69][i]),(i-1)*0.028, i*0.006,0);
        leaf.scale.set(0.64,0.45,1.25);
        leaf.rotation.y = (i-1)*0.38;
      }
      add(new THREE.BoxGeometry(0.009,0.007,0.085),basic(0xd3dda0),0,0.034,0);
    } else {
      const skin=basic(0x475d64), flesh=basic(0xf07b50), fat=basic(0xffca9c);
      const fillet=add(new THREE.CylinderGeometry(0.059,0.064,0.041,8),[skin,flesh,skin],0,0.003,0);
      fillet.scale.x=1.3;
      for(let i=-1;i<=1;i++) {
        const stripe=add(new THREE.BoxGeometry(0.006,0.003,0.076-Math.abs(i)*0.01),fat,i*0.027,0.024,0);
        stripe.rotation.y=0.38;
      }
    }
    return m;
  }

  moveLadle(x, y, begin = false) {
    if (!this.cooking || this.done || (!begin && !this.grabbed)) return;
    const rect = this.g.canvas.getBoundingClientRect();
    this.pointer.set(2 * (x - rect.left) / rect.width - 1, 1 - 2 * (y - rect.top) / rect.height);
    this.ray.setFromCamera(this.pointer, this.g.camera);
    this.brothPlane.constant = -(this.group.position.y + this.broth.position.y);
    if (!this.ray.ray.intersectPlane(this.brothPlane, this.hit)) return;
    this.hit.sub(this.group.position);
    const radius = Math.hypot(this.hit.x, this.hit.z);
    if (begin && radius > 0.39) return;
    const angle = Math.atan2(this.hit.z, this.hit.x);
    const nextRadius = Math.min(0.265, radius);
    if (!begin) {
      const distance = Math.hypot(Math.cos(angle)*nextRadius - Math.cos(this.ladleAngle)*this.ladleRadius,
        Math.sin(angle)*nextRadius - Math.sin(this.ladleAngle)*this.ladleRadius);
      const delta = Math.sin(angle - this.ladleAngle);
      this.stir(distance * 0.55, delta < 0 ? -1 : 1);
    }
    this.grabbed = true;
    this.ladleAngle = angle;
    this.ladleRadius = nextRadius;
  }

  /** A stirring drag: px moved, as a fraction of the screen width. */
  stir(amount, direction = 1) {
    if (!this.active || this.done) return;
    this.heat = Math.max(0.15, this.heat - amount * POT.STIR_COOL);
    this.spin += direction * amount * 6;
    this.stirred += amount;
    if (!this.practice) this.g.net?.potStir(amount);
  }

  /** A friend stirred their side of the pot. */
  friendStir(amount) { if (this.active && !this.practice && !this.done) { this.heat = Math.max(0.15, this.heat - amount * POT.STIR_COOL); this.spin += amount * 6; } }

  get canAdjustFire() { return this.practice || !this.g.net?.active; }

  get cookedCount() { return this.pieces.filter((p) => p.cook >= 1).length; }

  eat() {
    if (!this.cooking || this.done || this.cookedCount < 3) return;
    const cooked = this.pieces.filter((p) => p.cook >= 1);
    const kinds = new Set(cooked.filter((p) => MUSH[p.kind]).map((p) => p.kind)).size;
    const simmer = this.time > 0 ? this.inBand / this.time : 0;
    const stars = gradePot({ cooked: cooked.length, kinds, simmer, boils: this.boils });
    this.done = { stars, cooked: cooked.length, kinds, simmer, glow: cooked.some((p) => p.kind === 'glowcap'), gold: cooked.some((p) => p.kind === 'golden') };
    this.servedBroth.color.copy(this.brothMat.color);
    this.dish.visible = true;
    this.ladle.visible = false;
    cooked.slice(0, 9).forEach((piece, i) => {
      this.dish.add(piece.mesh);
      const radius = 0.04 + 0.125 * Math.sqrt(i / Math.max(1, Math.min(cooked.length, 9) - 1));
      piece.mesh.position.set(Math.cos(i * 2.4) * radius, 0.164, Math.sin(i * 2.4) * radius);
    });
    if (!this.practice) this.g.net?.potEat?.(stars);
    return this.done;
  }

  renderHud() {
    const items = this.pantry();
    this.hud.innerHTML = `
      <div class="nabe-gauge"><div class="track"><i class="band" style="left:${POT.LO * 100}%;width:${(POT.HI - POT.LO) * 100}%"></i><i class="boil" style="left:${POT.BOIL * 100}%"></i><b class="mark"></b></div><span class="label">SIMMER</span></div>
      <div class="nabe-cue"><span>Add three bites to the pot</span><progress aria-label="Cooking progress" max="3" value="0"></progress></div>
      <div class="nabe-tools"><button ${this.canAdjustFire ? '' : 'hidden'} data-a="fire" aria-pressed="${this.lowFire}">Fire: ${this.lowFire ? 'low' : 'high'}</button><button data-a="stir">Stir</button></div>
      <div class="nabe-tray">${items.map(([k, n]) => `<button data-k="${k}" ${n <= 0 ? 'disabled' : ''}>${icon(k)}<span>${LABEL[k]}</span><small>${n}</small></button>`).join('')}</div>
      <div class="btn-row"><button class="btn ghost" data-a="back">${this.practice ? 'CLUBHOUSE' : 'BACK'}</button><button class="btn" data-a="eat" disabled>SERVE · <span class="cooked">0</span>/3</button></div>`;
    this.cue = this.hud.querySelector('.nabe-cue span');
    this.progress = this.hud.querySelector('progress');
    this.status = this.hud.querySelector('.label');
    this.mark = this.hud.querySelector('.mark');
    this.eatBtn = this.hud.querySelector('[data-a="eat"]');
    this.cookedEl = this.hud.querySelector('.cooked');
    this.gaugeEl = this.hud.querySelector('.nabe-gauge');
  }

  update(dt) {
    if (!this.active) return;
    const t = (this.g.time || 0);
    // Heat: the fire never stops; stirring holds it back
    if (!this.done) {
      const heatRate = this.lowFire && this.canAdjustFire ? (0.39 - this.heat) * 0.28 : POT.HEAT + POT.PER_PIECE * this.pieces.length;
      this.heat = Math.min(1, this.heat + heatRate * dt);
      if (this.pieces.length) {
        this.time += dt;
        if (this.heat >= POT.LO && this.heat <= POT.HI) this.inBand += dt;
      }
      const boiling = this.heat > POT.BOIL;
      if (boiling && !this.boiling) { this.boils += 1; this.g.audio.sizzle?.(); if (this.cooking) this.g.hud.callout('BOILING OVER! STIR!', 'bad small'); }
      this.boiling = boiling;
      for (const p of this.pieces) if (this.heat > 0.4) p.cook = Math.min(1.2, p.cook + POT.COOK * (this.heat <= POT.HI ? 1.25 : 1) * dt);
    }
    this.spin *= Math.exp(-dt * 1.5);
    if (!this.grabbed) this.ladleAngle += this.spin * dt * 3;
    this.ladle.position.set(Math.cos(this.ladleAngle) * this.ladleRadius, 0.234 + 0.012 * Math.sin(t * 2), Math.sin(this.ladleAngle) * this.ladleRadius);
    this.ladle.rotation.y = -this.ladleAngle;
    if (this.done) {
      this.servingTime += dt;
      const rise = Math.min(1, this.servingTime / 0.85);
      this.dish.position.y = 0.18 + 0.38 * (1 - (1-rise)**3);
      this.dish.rotation.y += dt * 0.32;
      this.dish.scale.setScalar(0.22 + 1.05 * rise);
    }
    // Pieces: drop in, then bob and drift round with the stirring
    for (const p of this.pieces) {
      if (p.mesh.parent === this.dish) continue;
      p.a += (0.15 + this.spin) * dt;
      p.drop = Math.max(0, p.drop - dt * 1.6);
      const y = 0.215 + p.drop * p.drop * 2.4 + Math.sin(t * 3 + p.a * 3) * 0.006;
      p.mesh.position.set(Math.cos(p.a) * p.r, y, Math.sin(p.a) * p.r);
      p.mesh.rotation.y = p.a;
      const k = Math.min(1, p.cook);
      if (p.kind === 'tofu' || p.kind === 'cabbage') p.mesh.scale.setScalar(1 - 0.12 * k);
    }
    // Broth: richer with more in it; blue and glowing with a glowcap
    const glow = this.pieces.some((p) => p.kind === 'glowcap');
    const rich = Math.min(1, this.pieces.length / 9);
    this.brothMat.color.setHex(glow ? 0x76d0bc : 0xf4af61).multiplyScalar(1 - rich * 0.15);
    this.broth.rotation.z += this.spin * dt * 0.35;
    // Bubbles and foam with the heat
    const boil = Math.max(0, (this.heat - 0.35) / 0.65);
    this.bubbles.forEach((b, i) => {
      const u = b.userData;
      u.t += dt * (1 + boil * 3);
      if (u.t > 1) { u.t = 0; const a = Math.random() * 6.28, r = Math.random() * 0.26; u.x = Math.cos(a) * r; u.z = Math.sin(a) * r; }
      b.visible = i < boil * this.bubbles.length;
      b.position.set(u.x, 0.215, u.z);
      b.scale.setScalar(0.4 + u.t * 1.2);
    });
    const foam = this.boiling ? Math.min(1, (this.heat - POT.BOIL) / 0.1) : 0;
    this.foam.scale.y += ((0.01 + foam * 0.5) - this.foam.scale.y) * Math.min(1, dt * 4);
    this.foam.visible = this.foam.scale.y > 0.03;
    this.steam.forEach((s, i) => {
      const u = s.userData;
      u.t = (u.t + dt * (0.3 + boil * 0.5)) % 1;
      s.position.set(Math.sin(i * 2.1 + t * 0.7) * (0.06 + u.t * 0.12), 0.28 + u.t * 0.85, Math.cos(i * 1.3 + t * 0.5) * 0.08);
      s.scale.setScalar((0.12 + u.t * 0.38) * (0.6 + boil * 0.6));
      // In softly, out slowly, thicker the hotter it gets
      s.material.opacity = Math.sin(u.t * Math.PI) * (0.18 + boil * 0.3);
      s.visible = boil > 0.05;
    });
    // HUD
    if (this.cooking && this.mark) {
      this.mark.style.left = `${this.heat * 100}%`;
      this.gaugeEl.classList.toggle('hot', this.heat > POT.BOIL);
      this.gaugeEl.classList.toggle('ok', this.heat >= POT.LO && this.heat <= POT.HI);
      const n = this.cookedCount;
      this.progress.value = this.pieces.slice(0, 3).reduce((sum, piece) => sum + Math.min(1, piece.cook), 0);
      const cue = n >= 3 ? 'Dinner is ready · serve your bowl' : this.pieces.length < 3 ? 'Tap ingredients · add three bites' : this.heat > POT.HI ? (this.canAdjustFire ? 'Drag the ladle or lower the fire' : 'Drag the ladle to cool the broth') : this.heat < POT.LO ? (this.canAdjustFire ? 'Use high fire to warm the broth' : 'Let the fire warm the broth') : 'Drag the ladle to hold the simmer';
      if (this.cue.textContent !== cue) this.cue.textContent = cue;
      const status = this.heat > POT.HI ? 'TOO HOT' : this.heat < POT.LO ? 'WARMING' : 'SIMMER';
      if (this.status.textContent !== status) this.status.textContent = status;
      this.cookedEl.textContent = n;
      this.eatBtn.disabled = n < 3 || !!this.done;
    }
  }
}
