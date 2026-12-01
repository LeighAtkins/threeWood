import { reportPlay } from './core/engagement.js';
import * as THREE from 'three';
import { createGameRng, getSeedFromUrl, generateSeed, cleanSeed } from './core/rng.js';
import {
  createBall, copyBall, placeBall, launchBall, puttBall, stepBall, simulate, SIM_DT, BALL_R, CUP_R, CUP_CAPTURE_SPEED, flatWorld,
} from './core/ballSim.js';
import { classify } from './core/happenings.js';
import { RELICS, recordRelicTrigger, bounceOffWater, createRunState, shouldDraftAfterHole, draftOpportunities, rollRelicDraft, activeSynergies, computeRelicMods } from './core/relics.js';
import { WeatherSystem } from './render/weather.js';
import { CARDS } from './core/cards.js';
import { pathLength, pathInfo } from './course/shapes.js';
import { buildCave, updateCave } from './render/cave.js';
import { makeRainCloud, updateRainCloud } from './render/gags.js';
// (a mouse: a PC, with a keyboard to aim with)
const FINE_POINTER = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
import { eventFor, withEvent, soloTwistFor } from './core/events.js';
import { CLUBS, PUTTER, autoSelectClub, clubAllowed, distanceAt, lieFor, powerFor, speedAt } from './core/clubs.js';
import {
  createSwing, startSwing, swingClick, swingStep, strikeInGoodWindow, strikeFromTiming, describeStrike, markerToPercent, SWING,
} from './core/swing.js';
import {
  buildLaunch, powerForRest, powerForCarry, carryPoint, previewShot, previewPutt, puttSpeedFor, puttMeterMax, puttSpeedAt, slopeAlong,
} from './core/shotPlanner.js';
import { designHole, roundHoles, ARCHETYPES, ROUND_PLAN, GIMMICKS } from './course/holeDesigner.js';
import { buildWorld, aimTarget, teeSlot } from './course/courseWorld.js';
import { BIOMES } from './course/biomes.js';
import { buildTerrainMesh } from './render/terrainMesh.js';
import { buildScenery, updateScenery, updateFlag, disposeGroup, setSceneryViewport } from './render/scenery.js';
import { DriverRecording, createDriverReplay } from './render/driverReplay.js';
import { Effects } from './render/effects.js';
import { Sky } from './render/sky.js';
import { CameraRig } from './render/cameraRig.js';
import { ClubRig, CAMPER_CLUB_SIZE, CAMPER_SCALE } from './render/club.js';
import {
  playerLevel, assistsFor, nextFairwayStreak, nextHeat, difficultyPips, caddieTip, challengeFor, newHoleLog,
} from './core/progression.js';
import { Hud, scoreName } from './ui/hud.js';
import { Fishing } from './ui/fishing.js';
import { CookHud } from './ui/cookHud.js';
import { Grill } from './render/grill.js';
import { Camper, updateCreatorContactShadow } from './render/camper.js';
import { buildCampsite, campsiteYaw } from './render/campsite.js';
import { CamperUi } from './ui/camperUi.js';
import { DOG_BANDANAS, loadCamp, bump } from './core/camp.js';
import { NetPlay } from './net/netplay.js';
import { buildNightGlow, updateNightGlow } from './render/nightGlow.js';
import { buildDressing } from './render/dressing.js';
import { Gimmicks } from './render/gimmicks.js';
import { Dog } from './play/dog.js';
import { Forage } from './play/forage.js';
import { Nabe } from './play/nabe.js';
import { Skip } from './play/skip.js';
import { pixelTexture } from './render/textures.js';
import { Audio } from './audio.js';
import { Music } from './music.js';

import { islandRecord, finishIslandRound } from './core/islandRecord.js';

const SAVE_KEY = 'threewood.save.v2';
const BEST_KEY = 'threewood.best.v2';
const HINT_KEY = 'threewood.hints.v2';
const DAILY_KEY = 'threewood.daily.v1';
function glanceWeight(time, start, hold, end) {
  return THREE.MathUtils.smoothstep(time, start, start + .38) * (1 - THREE.MathUtils.smoothstep(time, hold, end));
}

function islandDate() {
  const invite = new URLSearchParams(location.search).get('island');
  return /^\d{4}-\d{2}-\d{2}$/.test(invite) ? invite : new Date().toISOString().slice(0, 10);
}

const CAMP_KEY = 'threewood.camp.v1';
const STEADY_KEY = 'threewood.steady.v1';

/** Everyone gets the same course each day. */
function dailySeed() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `DAILY-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const PUTT_METER_RATE = 82;   // meter units per second while holding PUTT
const INTRO_TIME = 4.6;

const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
  del(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
};

const feet = (yards) => Math.max(1, Math.round(yards * 3));

export function ballLightIntensity(night, green, biome) {
  return Math.min(night * (green ? 1.6 : 7), biome === 'cave' ? 2.5 : Infinity);
}

/**
 * The game: owns the scene, the round, and the per-shot state machine.
 *
 *   title -> intro -> aim -> swing -> flight -> (settle -> aim)* -> holed -> result -> intro ...
 */
export class Game {
  constructor(container) {
    this.container = container;
    this.coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.3, 1600);
    this.rig = new CameraRig(this.camera);
    this.initRenderer();
    this.initLights();
    this.sky = new Sky({ scene: this.scene, renderer: this.renderer, sun: this.sun, hemi: this.hemi, lowDetail: this.coarse });

    this.effects = new Effects(this.scene);
    // Mask the whole preview while preserving each object's current shot/putt visibility.
    this.aimOverlay = new THREE.Group();
    const fx = this.effects;
    this.aimOverlay.add(fx.aimArc.line, fx.aimOutline.line, fx.puttLine.line, fx.puttOutline.line, fx.rollLine.line,
      fx.ring, fx.ghost, fx.beads.mesh);
    this.scene.add(this.aimOverlay);
    this.clubRig = new ClubRig(this.scene);
    this._swingZoom = 0;
    this._dogFocusWeight = 0;
    this.follow = null; // follow-through animation after a strike
    this.audio = new Audio();
    this.weather = new WeatherSystem(this.scene, { coarse: this.coarse });
    this.weather.onThunder = delaySec => this.audio.playThunder(delaySec);
    this.music = new Music(this.audio);
    this.hud = new Hud({
      onPetDog: () => this.petDog(),
      onGiveTreat: () => this.giveDogTreat(),
      onUiClick: () => this.audio.playUiClick(),
      onUiHover: () => this.audio.playUiHover(),
      onSwingDown: () => this.swingDown(),
      onSwingUp: () => this.swingUp(),
      onClub: (dir) => this.cycleClub(dir),
      onShotPlan: () => this.toggleShotPlan(),
      onSteady: () => this.toggleSteadyMeter(),
      onPlanStep: dir => this.adjustLength(0, dir),
      onPuttContinue: () => this.continueAfterPutt(),
      onMenu: () => this.openMenu(),
      onStart: (choice) => this.startFromTitle(choice),
      onTeeOff: () => { if (this.state === 'intro') this.endIntro(); },
      onMusic: () => this.toggleMusic(),
    });
    this.fishing = new Fishing(this.hud.root, this.hud.layer);
    this.grill = new Grill(this.scene);
    // The player's camper, the things they have earned, and somewhere to sit
    this.camp = loadCamp(store.get(CAMP_KEY));
    this.camper = new Camper(this.camp.look, { renderer: this.renderer });
    this.camper.group.visible = false;
    this.camper.ready?.then(() => {
      if (!this.camper.imported) return;
      const was = this.camper.group.visible;
      this.camper.group.visible = true;
      try { this.renderer.compile(this.scene, this.camera); } catch { /* best effort */ }
      this.camper.group.visible = was;
    });
    this.campsite = buildCampsite();
    this.campsite.visible = false;
    this.scene.add(this.camper.group, this.campsite);
    this.camperUi = new CamperUi(this.hud.root, this.hud.layer);
    this.newOutfits = [];
    this._pivot = new THREE.Vector3();
    this.net = new NetPlay(this);
    // Big moments (gold callouts) are shared with the room
    const callout = this.hud.callout.bind(this.hud);
    this.hud.callout = (text, kind = '') => { callout(text, kind); if (/gold/.test(kind) && !/^\+/.test(text)) this.net.brag(text); };
    this.photoCount = document.createElement('div');
    this.photoCount.className = 'photo-count hidden';
    document.body.appendChild(this.photoCount);
    this.gimmicks = new Gimmicks(this.scene);
    this.cookHud = new CookHud(this.hud.root, this.hud.layer, () => this.eatFish());
    // Things to do between shots: a dog, mushrooms to gather, stones to skip,
    // and a hot pot at the end of the round
    this.camp.dog = true;
    this.dog = new Dog(this);
    this.dog.setBandana(DOG_BANDANAS[this.camp.look.dogBandana].color);
    window.addEventListener('pagehide', event => {
      this.audio.setAmbienceVisible(false);
      if (event.persisted) return;
      this.effects?.dispose?.();
      this.weather.dispose();
      this.dog.dispose();
      this.audio.stopAmbience();
    });
    window.addEventListener('pageshow', () => this.audio.setAmbienceVisible(!document.hidden));
    this.forage = new Forage(this);
    this.nabe = new Nabe(this);
    this.skip = new Skip(this);
    this.initBall();
    this.initInput();

    this.state = 'title';
    this.paused = false;
    this.time = 0;
    this.stateTime = 0;
    this.timeScale = 1;
    this.simAccumulator = 0;
    this.events = [];
    this.swing = createSwing();
    // Steady mode: for a jumpy bus. The meters pause where the tap belongs,
    // run slower, forgive more, and ignore the jitter of a bumped finger
    this.steady = !!store.get(STEADY_KEY);
    this.hud.setSteadyMeter(this.steady);
    this.hints = { swing: 0, putt: 0, spin: 0, fish: 0, cook: 0, ...(store.get(HINT_KEY) || {}) };

    this.seedPinned = !!getSeedFromUrl();
    this.seed = getSeedFromUrl() || cleanSeed(store.get(SAVE_KEY)?.seed) || generateSeed();
    this.round = null;

    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
    document.addEventListener('visibilitychange', () => {
      this.audio.setAmbienceVisible(!document.hidden);
      this.clock.getDelta();
      if (document.visibilityState !== 'visible') return;
      if (this.round) this.keepAwake();
      this.net.room?.wake();
      this.recover();
    });
    // A phone that was put away may hand back a fresh GL context
    this.canvas.addEventListener('webglcontextrestored', () => this.recover());

    this.showTitle();
    // Opened from a friend's link: straight to their room
    const room = new URLSearchParams(location.search).get('room');
    if (room) this.net.openLobby(room);
    this.clock = new THREE.Clock();
    this.frameTimes = [];
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);

    window.THREEWOOD = this; // debug + automated play-testing hook
  }

  // ===========================================================================
  // Setup
  // ===========================================================================

  initRenderer() {
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.qualityPixelCap = 2;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.qualityPixelCap);
    renderer.setPixelRatio(this.pixelRatio);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = this.coarse ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.container.appendChild(renderer.domElement);
    // A soft darkening at the edges of the frame, over the 3D, under the HUD
    const vignette = document.createElement('div');
    vignette.className = 'vignette';
    this.container.appendChild(vignette);
    this.fadeEl = document.createElement('div');
    this.fadeEl.className = 'fade';
    document.body.appendChild(this.fadeEl);
    this.renderer = renderer;
    this.canvas = renderer.domElement;
  }

  initLights() {
    this.sun = new THREE.DirectionalLight(0xffffff, 2.3);
    this.sun.castShadow = true;
    const size = this.coarse ? 1024 : 2048;
    this.sun.shadow.mapSize.set(size, size);
    const cam = this.sun.shadow.camera;
    cam.near = 20; cam.far = 700;
    cam.left = -95; cam.right = 95; cam.top = 95; cam.bottom = -95;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.35;
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x88aa66, 1);
    this.scene.add(this.hemi);
    // Colours, direction and fog distances all belong to the sky
    this.scene.fog = new THREE.Fog(0xffffff, 150, 640);
  }

  initBall() {
    this.ball = createBall();
    // A proper ball: round, dimpled, and marked so you can see it spin
    const skin = document.createElement('canvas');
    skin.width = 256; skin.height = 128;
    const ctx = skin.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#dfe3e6';
    for (let row = 0; row < 9; row++) {
      const v = (row + 0.5) / 9, count = Math.max(4, Math.round(22 * Math.sin(v * Math.PI)));
      for (let i = 0; i < count; i++) {
        ctx.beginPath();
        ctx.ellipse(((i + (row % 2) * 0.5) / count) * 256, v * 128, 3.4 / Math.max(0.35, Math.sin(v * Math.PI)), 3.4, 0, 0, 7);
        ctx.fill();
      }
    }
    ctx.fillStyle = '#ff4d4d';
    ctx.fillRect(96, 60, 64, 8);            // alignment stripe
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(220, 52, 14, 24);          // a second mark, so every spin axis shows
    const map = pixelTexture(skin, { colorSpace: THREE.SRGBColorSpace });
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R, 24, 16),
      new THREE.MeshStandardMaterial({ map, roughness: 0.4, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.42 }));
    this.ballMesh.castShadow = true;
    this.scene.add(this.ballMesh);
    // A glow that travels with the ball at night
    this.ballLight = new THREE.PointLight(0xcfeeff, 0, 11, 1.4);
    this.scene.add(this.ballLight);
    // Blob shadow: the depth cue that makes ball flight readable
    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
    this.blob.renderOrder = 2;
    this.scene.add(this.blob);
    const contactCanvas = document.createElement('canvas');
    contactCanvas.width = contactCanvas.height = 32;
    const pen = contactCanvas.getContext('2d'), gradient = pen.createRadialGradient(16,16,0,16,16,16);
    gradient.addColorStop(0,'rgba(6,18,12,.78)'); gradient.addColorStop(.32,'rgba(6,18,12,.66)'); gradient.addColorStop(1,'rgba(6,18,12,0)');
    pen.fillStyle = gradient; pen.fillRect(0,0,32,32);
    this.camperShadow = new THREE.Mesh(new THREE.PlaneGeometry(.95,.68).rotateX(-Math.PI/2),
      new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(contactCanvas),opacity:.62,transparent:true,depthWrite:false}));
    this.camperShadow.renderOrder = 2;
    this.scene.add(this.camperShadow);
    this.ballScale = 1.4;
    this.sink = 0;
    // A soft halo in flight, so a ball against the sky reads at 200 yards
    const g = new Uint8Array(64 * 64 * 4);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const d = Math.hypot(x - 31.5, y - 31.5) / 31.5, a = Math.max(0, 1 - d) ** 2.2;
      g.set([255, 250, 230, Math.round(a * 255)], (y * 64 + x) * 4);
    }
    const glowTex = new THREE.DataTexture(g, 64, 64, THREE.RGBAFormat);
    glowTex.needsUpdate = true;
    this.ballGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, opacity: 0 }));
    this.ballGlow.renderOrder = 5;
    this.scene.add(this.ballGlow);
  }

  initInput() {
    const c = this.canvas;
    let drag = null;
    c.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.state === 'aim') this.cancelDogFocus();
      if (this.state === 'nabe') this.nabe.moveLadle(e.clientX, e.clientY, true);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: 0, axis: null, len0: this.putting ? this.puttPct : this.wantDist };
      // A finger on Kuri's stick: this drag throws it, it does not turn the aim
      if (this.state === 'aim' && !this.paused && this.dog.grabStick(e.clientX, e.clientY)) drag.stick = true;
      try { c.setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
    });
    c.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x;
      const prevY = drag.y;
      drag.moved = Math.max(drag.moved, Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy));
      drag.x = e.clientX; drag.y = e.clientY;
      if (drag.stick) return;
      if (this.state === 'aim' && !this.paused) {
        // A drag is one thing or the other: sideways turns the aim, up and
        // down sets how far the shot goes. Decide on the first real movement.
        if (!drag.axis && drag.moved > 7) drag.axis = Math.abs(e.clientX - drag.sx) >= Math.abs(e.clientY - drag.sy) ? 'x' : 'y';
        if (drag.axis === 'y') { this.adjustLength(e.clientY - prevY); return; }
        if (drag.axis !== 'x') return;
        // Putts need a jeweller's touch; full shots a quicker turn
        const base = (this.putting ? 0.0011 : 0.003) * (this.steady ? 0.6 : 1);
        if (this.steady && Math.abs(dx) < 2) return; // a bump, not a drag
        this.aimAngle += dx * base * (420 / Math.max(320, Math.min(window.innerWidth, 900))) * (this.mods?.backwards ? -1 : 1); // (Backwards Day!)
        this.planDirty = true;
        if (drag.moved > 14) this.hud.demo(null); // they have got it
      } else if (this.state === 'flight' && !this.paused) {
        this.afterTouch(dx, e.clientY - prevY);
      } else if (this.state === 'creator') {
        // Turn the camper round to look at the back of the outfit
        this.camper.group.rotation.y += dx * 0.012;
        this.creatorTargetYaw = this.camper.group.rotation.y;
      } else if (this.state === 'nabe') {
        this.nabe.moveLadle(e.clientX, e.clientY);
      } else if (this.state === 'cook') {
        this.grill.turn(dx / Math.max(320, Math.min(window.innerWidth, 900)));
        if (this.grill.spin > 0.3) this.cookHud.hideCue();
      }
    });
    const end = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      if (this.state === 'nabe') {
        this.nabe.grabbed = false;
        drag = null;
        return;
      }
      const held = performance.now() - drag.t;
      const tap = drag.moved < 12 && held < 400;
      const dy = e.clientY - drag.sy, dx = e.clientX - drag.sx;
      // A quick flick up or down: fly to a friend's ball, or come back.
      // (While aiming a vertical drag sets the length; only a fast flick with
      // a friend's ball in the air, or a flick back from watching, is a swipe)
      const quick = Math.abs(dy) > 70 && Math.abs(dy) > Math.abs(dx) * 1.6;
      const flick = quick && (this.state !== 'aim' || (held < 260 && (this.net.watching || this.net.flyingFriend())));
      if (flick && this.state === 'aim') { if (this.putting) this.puttPct = drag.len0; else this.wantDist = drag.len0; this.planDirty = true; }
      const stick = drag.stick;
      drag = null;
      if (stick) { if (tap) this.dog.tapStick(e.clientX, e.clientY); else this.dog.flickStick(dx, dy, held); return; }
      if (this.state === 'skip') { if (!tap) this.skip.flick(dx, dy, held); return; }
      if (tap) this.tap(e.clientX, e.clientY);
      else if (flick && this.state !== 'flight') this.net.swipe(dy < 0);
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    // A mouse wheel does the same as the vertical drag (PC)
    c.addEventListener('wheel', (e) => {
      if (this.state !== 'aim' || this.paused) return;
      e.preventDefault();
      this.adjustLength(Math.sign(e.deltaY) * 36);
    }, { passive: false });
    for (const type of ['pointerdown', 'touchend', 'click']) {
      document.addEventListener(type, () => { this.audio.unlock(); this.music.wake(); }, { capture: true, passive: true });
    }

    this.keys = {};
    const nativeControl = 'input, textarea, .draft button, .kuri-dock button, .nabe button, .nabe-card button, .lake-game button, .round-title button, summary, .hole-flyover button, .card.result button, .summary-card button, .putt-continue, .meter-input';
    window.addEventListener('keydown', (e) => {
      if (e.target?.closest?.(nativeControl)) return;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code) && this.state === 'aim') e.preventDefault();
      if (e.repeat) return;
      this.keys[e.code] = true;
      this.audio.unlock();
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (this.state === 'intro') this.tap(); else this.swingDown();
      } else if (e.code === 'ArrowUp') this.cycleClub(-1);
      else if (e.code === 'ArrowDown') this.cycleClub(1);
      else if (e.code === 'Escape') { if (this.paused) this.closeMenu(); else this.openMenu(); }
    });
    // (a key let go in another window must not keep the aim turning)
    window.addEventListener('blur', () => { for (const k of Object.keys(this.keys)) this.keys[k] = false; });
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if ((e.code === 'Space' || e.code === 'Enter') && !e.target?.closest?.(nativeControl)) this.swingUp();
    });
  }

  /**
   * Compile every shader the hole will need now, while the hole card is up,
   * rather than the first time something appears mid-shot (a friend's club,
   * Kuri, a mushroom): each first appearance used to cost a visible hitch.
   */
  precompile() {
    const hidden = [];
    const show = (o) => { if (o && !o.visible) { o.visible = true; hidden.push(o); } };
    for (const o of this.net.others.map.values()) { show(o.camper.group); show(o.club.group); for (const c of o.club.group.children) c.traverse(show); show(o.ball); }
    show(this.dog.group); show(this.clubRig.group); show(this.camper.group);
    const restoredCounts = [];
    if (!this._fxPrecompiled) {
      this._fxPrecompiled = true;
      show(this.ballMesh); show(this.ballGlow); show(this.blob); show(this.nightGlow);
      const fx = this.effects;
      for (const rib of [fx.aimArc, fx.puttLine, fx.rollLine]) {
        show(rib.line);
        if (rib.geometry && rib.geometry.instanceCount === 0) {
          restoredCounts.push(rib.geometry);
          rib.geometry.instanceCount = 1;
        }
      }
      show(fx.comet.mesh); show(fx.beads.mesh); show(fx.ring); show(fx.ghost);
    }
    // A real draw, not just a compile: that also uploads every mesh's buffers.
    // (It is drawn over at once; the hole card hides it anyway.)
    try { this.renderer.compile(this.scene, this.camera); this.renderer.render(this.scene, this.camera); } catch { /* best effort */ }
    for (const g of restoredCounts) g.instanceCount = 0;
    for (const o of hidden) o.visible = false;
  }

  /** Title screen: the free strip of screen between the logo and the menu (px). */
  titleBand() {
    const logo = this.hud.layer.querySelector('.title .logo')?.getBoundingClientRect();
    const first = this.hud.layer.querySelector('.title-actions .btn')?.getBoundingClientRect();
    const H = window.innerHeight;
    const top = logo ? logo.bottom + 6 : H * 0.2, bottom = first ? first.top - 10 : H * 0.6;
    return { h: bottom - top, mid: (top + bottom) / 2 };
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const desiredRatio = Math.max(window.devicePixelRatio || 1, w < h ? 1.35 : 1);
    const ratio = Math.min(this.qualityPixelCap, desiredRatio);
    if (ratio !== this.pixelRatio) {
      this.pixelRatio = ratio;
      this.renderer.setPixelRatio(ratio);
    }
    this.renderer.setSize(w, h);
    this.rig.setAspect(w / h);
    if (this.state === 'creator' && this.camper?.look.model === 'golfer') { this.camera.fov = 35;this.camera.updateProjectionMatrix(); }
    this.effects.resize(w, h, this.pixelRatio);
    setSceneryViewport(h * this.pixelRatio);
  }

  // ===========================================================================
  // Title / round lifecycle
  // ===========================================================================

  showTitle() {
    this.driverRecording = this.lastDrive = null;
    this.setState('title');
    this.round = null;
    this.hud.setPlayVisible(false);
    this.dog.endInteraction();
    this.dog.consumeHoleBuff();
    this.dog.placed = false;
    this.mods = this.relicMods = null;
    this.gags({});
    this.loadWorld(designHole(this.seed, 1));
    const { kind } = this.weather.getState();
    this.weather.setWeather(['storm', 'rain'].includes(kind) ? 'breezy' : kind, { immediate: true, lock: true });
    this.ballMesh.visible = this.blob.visible = false;
    // Where the camper stands for the title shot: on the green, short of the flag
    {
      const { cup, tee } = this.world;
      const d = Math.hypot(tee.x - cup.x, tee.z - cup.z) || 1;
      const x = cup.x + ((tee.x - cup.x) / d) * 5.5, z = cup.z + ((tee.z - cup.z) / d) * 5.5;
      this.titleSpot = { x, z, y: this.world.heightAt(x, z), angle: Math.atan2(tee.z - cup.z, tee.x - cup.x) + 0.5 };
    }
    const saved = store.get(SAVE_KEY);
    const usable = saved && !saved.net && cleanSeed(saved.seed) && saved.index < saved.holes.length;
    this.hud.showTitle({
      islandDate: islandDate(),
      islandBest: islandRecord(store.get('threewood.island.best')?.[islandDate()])?.score,
      sharedCourse: this.seedPinned,
      saved: usable ? { hole: saved.index + 1, total: saved.scores.reduce((s, h) => s + h.strokes - h.par, 0) - 2 * (saved.gold || 0) } : null,
      best: store.get(BEST_KEY),
      daily: store.get(DAILY_KEY)?.[dailySeed()] ?? null,
      seed: this.seed,
      music: this.music.enabled,
      sky: this.sky.describe(),
      weather: this.weather.getState(),
    });
    this.rig.cut();
  }

  startFromTitle(choice, challengeDate = islandDate()) {
    this.audio.unlock();
    this.audio.tap();
    if (choice === 'fishing') { this.practiceFishing(() => this.showTitle()); return; }
    if (choice === 'hotpot') {
      this.pitchCamp(this.world.tee);
      this.startNabe(() => this.showTitle(), true);
      return;
    }
    if (choice === 'grill') { this.startCooking(() => this.showTitle()); return; }
    if (choice === 'camper') { this.openCreator(); return; }
    if (choice === 'friends') { this.net.openLobby(); return; }
    const saved = store.get(SAVE_KEY);
    if (choice === 'continue' && saved && cleanSeed(saved.seed)) {
      this.seed = saved.seed;
      this.round = saved;
    } else {
      if (choice === 'island') {
        this.seed = 'ISLAND-' + challengeDate;
      } else if (choice === 'daily') {
        this.seed = dailySeed();
      } else if (!this.seedPinned && saved && saved.seed === this.seed) {
        // Abandoning a round: grow a new course rather than replaying it
        this.seed = generateSeed();
      }
      const length = choice === 'daily' ? 18 : choice === 'island' ? 3 : Number(choice);
      this.round = {
        run: createRunState(this.seed),
        daily: choice === 'daily',
        island: choice === 'island' ? this.seed.slice(7) : null,
        seed: this.seed,
        length,
        holes: roundHoles(length),
        index: 0,
        scores: [],
        points: 0,
        pureStreak: 0,
        stats: { fairways: 0, fairwayChances: 0, gir: 0, putts: 0, longestDrive: 0, longestPutt: 0, pures: 0, swings: 0 },
      };
      store.set(SAVE_KEY, this.round);
      if (!this.manual) reportPlay('round-started', this.round);
    }
    if (this.round.island && this.round.islandTarget === undefined) {
      this.round.islandTarget = islandRecord(store.get('threewood.island.best')?.[this.round.island]);
    }
    this.rng = createGameRng(`${this.seed}:play:${Date.now()}`).rng;
    this.hud.clearLayer();
    this.keepAwake();
    this.round.run ||= createRunState(this.seed);
    this.saveRoundProgress();
    if (this.round.pendingDraft != null) this.openRelicDraft(() => this.dip(() => this.startHole()));
    else this.dip(() => this.startHole());
  }

  /**
   * A dip through dark green: fade out, do the cut (a new hole, a new scene)
   * while nothing can be seen, fade back in. Instant in manual (test) mode.
   */
  dip(cut) {
    if (this.manual || !this.fadeEl) { cut(); return; }
    this.fadeEl.classList.add('on');
    clearTimeout(this.dipTimer);
    this.dipTimer = setTimeout(() => {
      cut();
      this.rig.cut();
      // Two frames for the new scene to draw before it is revealed
      requestAnimationFrame(() => requestAnimationFrame(() => this.fadeEl.classList.remove('on')));
    }, 260);
  }

  /** A round with friends: everyone builds the same course from the host's seed. */
  startNetRound(seed, length) {
    this.audio.unlock();
    this.seed = seed;
    this.round = {
      net: true, daily: false, seed, length,
      holes: roundHoles(length), index: 0, scores: [], points: 0, pureStreak: 0,
      stats: { fairways: 0, fairwayChances: 0, gir: 0, putts: 0, longestDrive: 0, longestPutt: 0, pures: 0, swings: 0 },
    };
    this.rng = createGameRng(`${seed}:play:${Date.now()}`).rng;
    this.hud.clearLayer();
    this.keepAwake();
    this.startHole();
  }

  /** NEXT on the result card: with friends, the room moves on together. */
  pressNext() {
    if (this.net.active) this.net.pressNext(); else this.nextHole?.();
  }

  /**
   * Back from the background: anything the GPU may have dropped is marked for
   * re-upload, and the shadow map is rebuilt rather than trusted.
   */
  recover() {
    this.scene.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m) continue;
        m.needsUpdate = true;
        for (const key of ['map', 'emissiveMap', 'gradientMap', 'alphaMap', 'normalMap']) if (m[key]) m[key].needsUpdate = true;
      }
    });
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Keep the screen on during a round (it is a long time between taps on a putt read). */
  async keepAwake() {
    try {
      this.wakeLock = await navigator.wakeLock?.request('screen');
    } catch { /* not supported or denied: fine */ }
  }

  /** Swap in a new hole's world, mesh and scenery. */
  loadWorld(spec, mods = {}) {
    if (this.terrain) {
      this.scene.remove(this.terrain, this.scenery.group);
      disposeGroup(this.terrain);
      disposeGroup(this.scenery.group);
    }
    this.world = buildWorld(spec);
    this.weather.forHole(spec.biome, this.seed, this.round?.index ?? 0, { forcedRain: mods.rain, forcedFog: mods.fog });
    this.weatherNotifyAt = 0;
    this.weatherKey = null;
    this.baseSlick = this.world.slick;
    this.baseCupRadius = this.world.cup.r || CUP_R;
    this.terrain = buildTerrainMesh(this.world);
    this.scenery = buildScenery(this.world, { lowDetail: this.coarse });
    this.scene.add(this.terrain, this.scenery.group);
    if (this.nightGlow) { this.scene.remove(this.nightGlow); disposeGroup(this.nightGlow); }
    this.nightGlow = buildNightGlow(this.world);
    this.scene.add(this.nightGlow);
    if (this.cave) { this.scene.remove(this.cave); disposeGroup(this.cave); this.cave = null; }
    if (this.world.ceilingAt) { this.cave = buildCave(this.world); this.scene.add(this.cave); }
    if (this.dressing) { this.scene.remove(this.dressing); disposeGroup(this.dressing); }
    this.dressing = buildDressing(this.world);
    this.scene.add(this.dressing);
    this.gimmicks?.load(this.world);
    this.sky.setHole(this.world);
    this.rig.setWorld(this.world, this.scenery.placed);
    this.effects.hideAim();
    this.effects.beads.hide();
    this.effects.clearTrail();
    const dx = spec.pin.x - spec.tee.x, dz = spec.pin.z - spec.tee.z, length = Math.hypot(dx, dz) || 1;
    this.holeDirX = dx / length;
    this.holeDirZ = dz / length;
    this.env = { windX: spec.wind.x, windZ: spec.wind.z };
  }

  getRelicMods(shotType) {
    const { index, scores, run } = this.round;
    const last = scores[index - 1];
    return computeRelicMods(run.relics, { holeIndex: index, shotType, streak: run.streak,
      previousToPar: last ? last.strokes - last.par : 0, waterSkipUsed: this.waterSkipUsed });
  }

  openRelicDraft(onDone) {
    const round = this.round, run = round.run, holeIndex = round.pendingDraft;
    this.setState('draft');
    run.rerolls ??= 1;
    const discarded = round.discardedDraft;
    const rerollCount = discarded ? 1 : 0;
    const remainingGimmicks = round.holes?.slice(round.index).map(number => ROUND_PLAN[number - 1]?.gimmick);
    const number = round.holes?.[round.index];
    const next = number && designHole(round.seed, number);
    const opportunities = next && draftOpportunities(next, BIOMES[next.biome].liquid);
    const nextHole = next && `Up next · ${ARCHETYPES[next.archetype].label} · Par ${next.par}`;
    const choices = rollRelicDraft(this.seed, holeIndex, { ...run, excluded: discarded }, 3, rerollCount, { remainingGimmicks, opportunities });
    const purchased = !!round.mysteryDraft;
    const current = () => this.round === round && !!round.mysteryDraft === purchased && round.pendingDraft === holeIndex &&
      round.discardedDraft === discarded;
    const finish = id => {
      if (!current()) return;
      if (id && !choices.some(choice => choice.id === id)) return;
      run.seen = [...new Set([...run.seen, ...choices.map(choice => choice.id)])];
      if (id) {
        run.relics.push(id);
        this.audio.playRelicPick(RELICS[id].rarity);
        this.music.playStinger('relic');
      }
      if (purchased) {
        if (!round.mysteryDraft.scheduled) delete round.pendingDraft;
        delete round.mysteryDraft;
      } else {
        run.holesDrafted.push(holeIndex);
        delete round.pendingDraft;
      }
      delete round.discardedDraft;
      this.hud.setRelics(run.relics, activeSynergies(run.relics));
      this.saveRoundProgress();
      if (purchased && round.pendingDraft != null) this.openRelicDraft(onDone);
      else onDone();
    };
    this.hud.showRelicDraft({ holeIndex, nextHole, choices, activeRelics: run.relics,
      rerollsLeft: run.rerolls, onReroll: () => {
        if (!current() || !run.rerolls) return;
        run.rerolls--;
        round.discardedDraft = choices.map(choice => choice.id);
        run.seen = [...new Set([...run.seen, ...round.discardedDraft])];
        this.saveRoundProgress();
        this.openRelicDraft(onDone);
      }, activeSynergies: activeSynergies(run.relics), onPick: finish, onSkip: () => finish(null) });
  }

  applyWeatherPhysics(ws) {
    const { world, mods, relicMods: relic } = this;
    const wet = relic?.wetImmune ? 0 : ws.wetness;
    const prevSlick = world.slick;
    world.slick = this.baseSlick * (relic?.wetImmune ? 1 : mods?.slick ?? 1) * (1 + wet * 0.35);
    if (this.state === 'aim' && this.putting && Math.abs(world.slick - (this._lastPlanSlick ?? prevSlick)) > 0.03) {
      this._lastPlanSlick = world.slick;
      this.planDirty = true;
    }
    if (this.buffHoles !== this.dog.remainingHoles) {
      this.buffHoles = this.dog.remainingHoles;
      this.treatBuff = this.dog.getTreatBuff();
    }
    world.cup.baseRadius = this.baseCupRadius * this.treatBuff.luckyCupMul;
    world.cup.r = this.baseCupRadius * (relic?.cupMul ?? 1) * this.treatBuff.luckyCupMul;
    this.scenery?.setCupScale?.(world.cup.r / (this.baseCupRadius || CUP_R));
    const wind = world.spec.wind;
    const wx = wind.x * ws.windMul + ws.gustX, wz = wind.z * ws.windMul + ws.gustZ;
    const angle = this.aimAngle || 0, dx = Math.cos(angle), dz = Math.sin(angle);
    const along = wx * dx + wz * dz;
    const side = (wz * dx - wx * dz) * (relic?.crosswindMul ?? 1);
    const rainy = ws.kind === 'rain' || ws.kind === 'storm';
    const forward = relic?.windBoost ? Math.abs(along) : relic?.wetImmune && rainy ? Math.max(0, along) : along;
    const cardWind = (mods?.wind || 0) - (mods?.rain && relic?.wetImmune ? CARDS.rain.wind : 0);
    const mul = relic?.windMul ?? 1;
    this.env.windX = ((forward * dx - side * dz) + this.holeDirX * cardWind) * mul;
    this.env.windZ = ((forward * dz + side * dx) + this.holeDirZ * cardWind) * mul;
  }

  startHole() {
    this.arrivalReaction = null;
    const round = this.round;
    const run = round.run ||= createRunState(this.seed);
    run.relicStats ??= createRunState(this.seed).relicStats;
    run.relicStats.byRelic ??= {};
    run.relicStats.bySynergy ??= {};
    this.fairwayBonusCue = 0;
    this._kuriHappyThisHole = false;
    this._cocoaPaidThisHole = run.cocoaHole === round.index;
    this.waterSkipUsed = run.waterAttemptHole === round.index;
    this.relicMods = this.getRelicMods('tee');
    this.dog.remainingHoles = run.buffHole === round.index ? 1 : 0;
    const number = round.holes[round.index];
    // The crown passes first, and the cards are played: they can shape the
    // hole (a wider cup, a breeze) for me alone
    this.net.passCrown();
    // What was bought from Tabi after the last hole comes into play now
    if (round.shopFor !== round.index) { round.shopNow = round.shopNext || []; round.shopNext = []; round.shopFor = round.index; }
    const mods = this.net.holeMods();
    let spec = designHole(round.seed, number);
    // A room event shapes the hole for everyone (the same one on every phone)
    this.roomEvent = this.net.active && this.net.players.length > 1 ? eventFor(round.seed, round.index, spec) : null;
    if (!round.net) this.roomEvent = soloTwistFor(this.seed, round.index, spec);
    this.hud.setTwist?.(this.roomEvent);
    spec = withEvent(spec, this.roomEvent);
    if (mods.cup !== 1) spec = { ...spec, cupR: (spec.cupR || CUP_R) * mods.cup };
    if (mods.gravity !== 1) spec = { ...spec, gravity: (spec.gravity || 9.81) * mods.gravity };
    if (mods.bouncy !== 1) spec = { ...spec, bouncy: mods.bouncy };
    spec = { ...spec, gravity: (spec.gravity || 9.81) * this.relicMods.gravityMul };
    this.loadWorld(spec, mods);
    this.mods = mods;
    this.cardMulligans = mods.mulligan || 0;
    this.mulligans = this.cardMulligans + Math.max(0, this.relicMods.freeMulligans - run.mulligansUsed);
    this.lastFrom = null;
    this.gags(mods);
    this.applyWeatherPhysics(this.weather.getState());

    this.strokes = 0;
    this.strikeTip = '';
    this.putts = 0;
    this.bonuses = [];
    if (run.awardedHole !== round.index) {
      run.awardedHole = round.index;
      run.collarStarsAtHoleStart = run.relicStats.byRelic.luckyCollar || 0;
      run.treats += this.relicMods.extraTreats;
      run.startBonus = Math.round(this.relicMods.bonusPts * this.relicMods.bonusPtsMul);
      round.points += run.startBonus;
      this.creditStartBonus(run.startBonus);
      run.relicStats.extraTreats += this.relicMods.extraTreats;
      if (run.relics.includes('fairwayStreak')) this.fairwayBonusCue = Math.round(150 * run.streak * this.relicMods.bonusPtsMul);
      this.saveRoundProgress();
    }
    this.holePoints = run.startBonus || 0;
    if (this.holePoints) this.bonuses.push({ label: 'Relic bonus', points: this.holePoints });
    this.hud.setRelics(run.relics, activeSynergies(run.relics));
    // With friends, everyone tees off from their own seat's spot on the tee
    const seat = this.net.active ? this.net.seatOf(this.net.myId) : 0;
    const teeAt = seat ? teeSlot(this.world, seat) : this.world.tee;
    placeBall(this.ball, this.world, teeAt.x, teeAt.z);
    this.ballMesh.visible = this.blob.visible = true;
    this.sink = 0;

    this.hud.setPlayVisible(true);
    this.hud.setControlsVisible(false);
    this.hud.setHole({ index: round.index + 1, total: round.holes.length, par: spec.par, yards: spec.length, lane: !!this.world.lane });
    this.hud.setPoints(round.points);
    this.updateScoreHud();
    // Where this hole sits on the ramp: what help is left, and what it asks
    this.level = playerLevel(round.index, round.holes.length, round.heat || 0);
    this.assists = assistsFor(this.level);
    const seenOfPar = round.scores.filter((h) => h.par === spec.par).length;
    const seenOfKind = round.holes.slice(0, round.index).filter((n) => ROUND_PLAN[n - 1].archetypes.includes(spec.archetype)).length;
    this.challenge = challengeFor(spec.par, seenOfPar, spec.archetype, seenOfKind);
    this.holeLog = newHoleLog(spec.par);
    this.hud.setChallenge(this.challenge.text, null);
    this.net.atHole(); // (before the card: it names the hole's contest)
    this.hud.showIntro(this.introCard());
    this.forage.atHole(Boolean(this.dog.getTreatBuff()?.forageBoost));
    this.dog.atHole();
    this.precompile();
    this.landing = null;
    this.aimAngle = Math.atan2(this.world.cup.z - this.ball.z, this.world.cup.x - this.ball.x);
    this.hud.drawMinimap(this.world, this.ball, null);

    // Resuming mid-hole (the tab was closed on the 14th fairway): pick up
    // exactly where the ball was lying.
    const live = round.live;
    if (live && live.index === round.index && (live.strokes > 0 || this._cocoaPaidThisHole)) {
      this.strokes = live.strokes;
      this.putts = live.putts;
      this.bonuses = live.bonuses || [];
      this.holePoints = live.holePoints || 0;
      if (live.holeLog) this.holeLog = live.holeLog;
      this.lastFrom = live.lastFrom || null;
      if (typeof live.cardMulligans === 'number') {
        this.cardMulligans = live.cardMulligans;
        this.mulligans = this.cardMulligans + Math.max(0, this.relicMods.freeMulligans - run.mulligansUsed);
      }
      placeBall(this.ball, this.world, live.x, live.z);
      this.hud.clearLayer();
      this.beginAim();
      return;
    }
    this.setState('intro');
    this.rig.flyover(0);
    this.rig.cut();
    this.audio.whoosh();
  }

  introCard() {
    const { round } = this, spec = this.world.spec, arch = ARCHETYPES[spec.archetype];
    return {
      index: round.index + 1, total: round.holes.length,
      name: arch.label, blurb: arch.blurb, par: spec.par, yards: spec.length,
      biome: BIOMES[spec.biome].name,
      pips: difficultyPips(spec.difficulty ?? 0, this.level),
      target: round.islandTarget?.strokes[round.index],
      wind: spec.wind.speed,
      tip: caddieTip(round.index, this.level),
      challenge: this.challenge,
      toy: spec.gimmick ? GIMMICKS[spec.gimmick.kind] : null,
      pond: spec.fishing ? this.pondSide(spec.fishing) : null,
      crown: this.net.crownCard(),
      bought: (round.shopNow || []).map((id) => ({ ...CARDS[id], mine: true })),
      event: this.roomEvent,
    };
  }

  /** Which side of the first tee shot a pond sits, as the player sees it. */
  pondSide(pond) {
    const { tee, cup } = this.world;
    const dx = cup.x - tee.x, dz = cup.z - tee.z;
    const cross = dx * (pond.z - tee.z) - dz * (pond.x - tee.x);
    return cross > 0 ? 'right' : 'left';
  }

  roundTotal() {
    return this.round.scores.reduce((s, h) => s + h.strokes - h.par, 0) - 2 * (this.round.gold || 0);
  }

  updateScoreHud(label) {
    this.hud.setScore({ strokes: this.strokes, total: this.roundTotal(), shotLabel: label });
  }

  cardData() {
    const round = this.round;
    return {
      currentLabel: round.index + 1,
      holes: round.holes.map((n, i) => ({
        label: i + 1,
        par: ROUND_PLAN[n - 1].par,
        strokes: round.scores[i]?.strokes ?? null,
        current: i === round.index,
      })),
    };
  }

  setState(state) {
    if (state === 'aim') this.hud.clearCallouts();
    if (state !== 'swing') {
      this.puttStrike = null;
      this.fullStrike = null;
    }
    const normalFov = this.rig.portrait ? 64 : 48;
    if (state !== 'creator' && this.camera.fov !== normalFov) { this.camera.fov = normalFov;this.camera.updateProjectionMatrix(); }
    // (while lining up and swinging, the screen keeps out of the way of the shot: see styles)
    this.hud.root.classList.toggle('aiming', state === 'aim' || state === 'swing');
    // (the 'tap to speed it up' hint belongs to a flight only)
    if (this.state === 'flight' && state !== 'flight' && this.shot?.ffHinted) this.hud.hint('');
    if (state !== 'fishing' && this.fishing?.active) this.fishing.stop();
    const atFire = state === 'summary' || state === 'nabe';
    if (state !== 'cook' && !atFire && this.grill?.active) { this.grill.stop(); this.cookHud.hide(); }
    if (!atFire && this.campsite) { this.campsite.visible = false; this.camperUi.hidePoses(); }
    if (!atFire && this.nabe?.active) this.nabe.stop();
    // The title's framing slides the picture; nothing else does
    if (state !== 'title' && this.camera.view) { this.camera.clearViewOffset(); this.titleShift = 0; }
    this.state = state;
    this.hud.setPuttContinue(this.shot?.closePutt && state === 'holed' ? 'Scorecard'
      : this.shot?.closePutt && state === 'settle' && ['miss', 'rim'].includes(this.shot.reaction) ? 'Next shot' : '');
    this.shotPlanOpen = false;
    this.hud.setShotPlan(state === 'aim', false, this.putting);
    this.stateTime = 0;
    let scene = state;
    if (atFire || state === 'cook') scene = 'campfire';
    if (state === 'aim' && this.onTee) scene = 'tee';
    if ((state === 'aim' || state === 'swing') && this.putting) scene = 'putting';
    this.music.setScene(scene);
    this.syncDogHud();
    // The flyover is the hole's title sequence: no play HUD over it
    this.hud.root.classList.toggle('cinematic', state === 'intro');
  }

  // ===========================================================================
  // Aiming
  // ===========================================================================

  get putting() { return this.club === PUTTER; }

  clubKind() {
    if (this.putting) return 'putter';
    return this.club.id === 'driver' || this.club.id === 'wood3' ? 'wood' : 'iron';
  }

  get golferWatchingDog() {
    return this.state === 'aim' && this.camper.look.model === 'golfer' &&
      this._dogFocusWeight > .01 && !this._dogFocusCancelled;
  }

  /** Swing angle for the club model, read straight off the meter. */
  updateClub(dt) {
    if (this.dogPose || this.golferWatchingDog) { this.clubRig.hide(); return; }
    const { ball } = this;
    // Drawn large enough to read from the tee camera
    const camDist = Math.hypot(this.camera.position.x - ball.x, this.camera.position.y - ball.y, this.camera.position.z - ball.z);
    // (smaller than it once was: there is a camper holding it now, and they
    // have to fit on a phone screen beside the ball)
    // One size for every golfer on the course (see CAMPER_CLUB_SIZE)
    const size = CAMPER_CLUB_SIZE;
    const native = this.camper.look.model === 'golfer';
    this.clubRig.setProportions(native);
    this.clubRig.driver = this.follow ? this.follow.driver === true : !this.putting && this.club?.id === 'driver';
    this.clubRig.strokePhase = 'address';this.clubRig.maxAngle = (this.club?.carry || 200) < 40 ? 1.3 : 2.7;
    void camDist;
    if (this.state === 'creator' && this.creatorPose === 'address') {
      this.clubRig.driver = false;
      const camper = this.camper.group;
      const yaw = camper.rotation.y;
      const previewSize = native ? size : size * camper.scale.y / CAMPER_SCALE;
      this.clubRig.pose(camper.position, Math.cos(yaw), -Math.sin(yaw), 0, 'iron', previewSize, 1);
      if (!native) {
        const grip = this.camper.grip;
        this.clubRig.group.position.copy(camper.localToWorld(this._pivot.set(0, grip.y, grip.z)));
      }
      return;
    }
    if (this.follow) {
      // Through the ball and up, then fade away
      const f = this.follow;
      if (!(this.hitStop > 0) && !this.heldImpactFrame) f.t += dt;
      const k = Math.min(1, f.t / 0.26);
      const ease = 1 - (1 - k) * (1 - k);
      const theta = (f.putt ? 0.55 : 2.5) * ease;
      // Hold the finish a moment before the club goes
      const hold = this.shot?.closePutt ? .34 : 1.1;
      const fade = Math.max(0, 1 - Math.max(0, f.t - hold) / 0.35);
      this.clubRig.strokePhase = 'follow';this.clubRig.strokeProgress = f.t / .7;
      this.clubRig.pose(f, f.dirX, f.dirZ, theta, f.kind, f.size, fade, this.camper.group.visible ? this.camper.shoulderWorld : null);
      if (fade <= 0) this.follow = null;
      return;
    }
    if (!this.round || (this.state !== 'aim' && this.state !== 'swing')) { this.clubRig.hide(); return; }
    const dirX = Math.cos(this.aimAngle), dirZ = Math.sin(this.aimAngle);
    let theta = Math.sin(this.time * 2.2) * 0.035; // waggle at address
    if (this.state === 'swing') {
      if (this.putting) {
        theta = -0.6 * (this.puttPower / 100);
        this.clubRig.strokePhase = this.puttStrike ? 'putt-down' : 'putt-back';
        if (this.puttStrike) { this.clubRig.strokeProgress = this.puttStrike.t / this.puttStrike.dur;this.clubRig.strokeCharge = this.puttStrike.charge; }
      } else if (this.fullStrike) {
        const strike = this.fullStrike;
        this.clubRig.strokePhase = 'down';
        const release = strike.t / .12;
        this.clubRig.downProgress = strike.progress + (1 - strike.progress) * release;
        theta = strike.theta * (1 - release) ** 2;
      } else {
        const sw = this.swing;
        const reach = this.club.carry < 40 ? 1.3 : 2.7;
        const top = (p) => -reach * (0.3 + 0.7 * p / 100);
        this.clubRig.strokePhase = sw.phase === 'power' ? 'back' : 'down';
        if (sw.phase === 'power') {
          const p = sw.marker / 100;
          theta = -reach * (0.3 * Math.min(1, p * 4) + 0.7 * p);
        } else if (sw.phase === 'accuracy') {
          // Down from the top: the head reaches the ball as the marker
          // reaches the line (and swings past it if you are late)
          const span = Math.max(1, sw.power - SWING.LINE);
          const k = (sw.marker - SWING.LINE) / span;
          this.clubRig.downProgress = 1 - Math.max(0, Math.min(1, k));
          theta = top(sw.power) * (k >= 0 ? k * k : k * 0.6);
        }
      }
    }
    this.clubSize = size;
    this.clubTheta = theta;
    // The club arrives with the camper: nothing floats at the ball while they walk up
    if (this.walkIn) { this.clubRig.hide(); return; }
    this.clubRig.pose(ball, dirX, dirZ, theta, this.clubKind(), size, 1, this.camper.group.visible && this.camper.shoulderWorld?.lengthSq() ? this.camper.shoulderWorld : null);
  }

  // ===========================================================================
  // The camper
  // ===========================================================================

  /** Count something toward the outfits; announce any that it earns. */
  earn(stat, by = 1) {
    const got = bump(this.camp, stat, by);
    store.set(CAMP_KEY, this.camp);
    if (stat === 'pets') {
      const bandana = DOG_BANDANAS.find(b => b.pets === this.camp.stats.pets);
      if (bandana) this.hud.callout(`NEW BANDANA · ${bandana.name.toUpperCase()}`, 'gold small');
    }
    for (const fit of got) {
      this.newOutfits.push(fit.name);
      this.hud.callout(`NEW OUTFIT · ${fit.name.toUpperCase()}`, 'gold small keep'); // (never cleared early)
      this.audio.reward(6);
    }
  }

  /** Where the camper stands to hold the club at the ball. */
  addressSpot(ball = this.ball) {
    const { world } = this;
    const grip = this.camper.grip;
    const dirX = Math.cos(this.aimAngle), dirZ = Math.sin(this.aimAngle);
    if (this.camper.presentationScale) {
      const scale = this.camper.presentationScale, offset = this.camper.ballOffset;
      const nx = dirZ, nz = -dirX, yaw = Math.atan2(-nx, -nz);
      const x = ball.x - (Math.cos(yaw) * offset.x + Math.sin(yaw) * offset.z) * scale;
      const z = ball.z - (-Math.sin(yaw) * offset.x + Math.cos(yaw) * offset.z) * scale;
      return { x, y: world.heightAt(ball.x, ball.z), z, scale, yaw, dirX, dirZ, nx, nz };
    }
    const p = ClubRig.pivot(ball, dirX, dirZ, this.clubKind(), this.clubSize || 1.3, this._pivot);
    // The golfer's side of the ball, facing it
    const nx = dirZ, nz = -dirX;
    let scale = (p.y - world.heightAt(p.x, p.z)) / grip.y, x = p.x, z = p.z, y = 0;
    for (let i = 0; i < 2; i++) {
      x = p.x + nx * grip.z * scale; z = p.z + nz * grip.z * scale;
      y = world.heightAt(x, z);
      scale = Math.max(1.2, Math.min(7, (p.y - y) / grip.y));
    }
    return { x, y, z, scale, yaw: Math.atan2(-nx, -nz), dirX, dirZ, nx, nz };
  }

  /** Stand a camper at a point given in another object's local space. */
  placeCamper(parent, lx, lz, yaw, scale, lift = 0) {
    const g = this.camper.group;
    parent.updateMatrixWorld();
    const v = this._pivot.set(lx, 0, lz).applyMatrix4(parent.matrixWorld);
    g.position.set(v.x, this.world.heightAt(v.x, v.z) + lift, v.z);
    g.rotation.y = yaw + parent.rotation.y;
    g.scale.setScalar(this.camper.presentationScale || scale);
  }

  updateCamper(dt) {
    const c = this.camper, g = c.group, { world, ball } = this;
    const s = this.state;
    let pose = 'idle', twist = 0, show = true;
    let attention = 0;
    if (s === 'creator') {
      pose = this.creatorPose || 'idle';
      const delta = this.creatorTargetYaw - g.rotation.y;
      g.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-10 * dt));
    } else if (s === 'cook' || s === 'summary' || s === 'nabe') {
      pose = this.preDogCampPose && s === 'summary' ? 'idle' : this.campPose || 'warm';
    } else if (s === 'skip') {
      // On the bank, facing the water; the arm goes up for a throw
      const sh = this.skip.shore;
      const x = sh.x - sh.dx * 0.4 + sh.dz * 0.6, z = sh.z - sh.dz * 0.4 - sh.dx * 0.6;
      const dx = x - g.position.x, dz = z - g.position.z, d = Math.hypot(dx, dz);
      if (d > 0.2) {
        const step = Math.min(d, Math.max(6, d * 1.5) * dt);
        g.position.set(g.position.x + (dx / d) * step, 0, g.position.z + (dz / d) * step);
        g.position.y = Math.max(world.heightAt(g.position.x, g.position.z), sh.pond.level);
        g.rotation.y = Math.atan2(dx, dz);
        pose = 'walk';
      } else {
        g.rotation.y = Math.atan2(sh.dx, sh.dz);
        pose = this.skip.throwT > 0 ? 'wave' : 'idle';
      }
      g.scale.setScalar(c.presentationScale || CAMPER_SCALE);
    } else if (s === 'title' && this.titleSpot) {
      // On the title screen: on the green, waving now and then at the camera
      const t = this.titleSpot;
      g.position.set(t.x, t.y, t.z);
      g.scale.setScalar(c.presentationScale || CAMPER_SCALE);
      g.rotation.y = Math.PI / 2 - t.angle - .90;
      const beat = this.stateTime % 9.7;
      attention = glanceWeight(beat, .22, 2.65, 3.48);
      pose = beat >= .75 && beat < 2.75 ? 'wave' : 'idle';
    } else if (!this.round || s === 'title' || s === 'intro' || s === 'fishing') {
      show = false;
    } else if (s === 'aim' || s === 'swing') {
      const spot = this.addressSpot();
      const w = this.walkIn;
      if (w && s === 'aim' && w.t < w.dur) {
        if (w.x === undefined) {
          // Walk in from behind the ball, past the camera
          w.x = spot.x - spot.dirX * 2.6 * spot.scale + spot.nx * 0.4 * spot.scale;
          w.z = spot.z - spot.dirZ * 2.6 * spot.scale + spot.nz * 0.4 * spot.scale;
        }
        w.t += dt;
        const k = Math.min(1, w.t / w.dur);
        // Shorten the last step while turning into address.
        const travel = k + k * k * (1 - k);
        const x = w.x + (spot.x - w.x) * travel, z = w.z + (spot.z - w.z) * travel;
        const settle = THREE.MathUtils.smoothstep(k, .75, 1);
        const terrainY = world.heightAt(x, z);
        const stanceOffset = spot.y - world.heightAt(spot.x, spot.z);
        g.position.set(x, terrainY + settle * stanceOffset, z);
        const heading = Math.atan2(spot.x - w.x, spot.z - w.z);
        const turn = Math.max(0, (k - .65) / .35);
        g.rotation.y = heading + Math.atan2(Math.sin(spot.yaw-heading), Math.cos(spot.yaw-heading)) * turn * turn * (3-2*turn);
        g.scale.setScalar(spot.scale);
        pose = 'walk';
        if (this.onTee && !this.photo) {
          attention = .42 * glanceWeight(k, .24, .67, .95);
        }
        if (w.reaction === 'splash') attention = .70 * glanceWeight(k, .08, .58, .93);
      } else {
        this.walkIn = null;
        g.position.set(spot.x, spot.y, spot.z);
        g.rotation.y = spot.yaw;
        g.scale.setScalar(spot.scale);
        pose = 'address';
        twist = Math.max(-1, Math.min(1, (this.clubTheta || 0) / 2.2));
      }
    } else if (this.shot?.closePutt && ['flight', 'settle', 'holed'].includes(s)) {
      if (this.follow && !this.shot.reaction) { pose = 'address'; twist = 1; }
      else if (this.shot.reaction === 'made') pose = this.stateTime < .16 ? 'puttRead' : this.stateTime < 1.25 ? 'puttFist' : 'idle';
      else if (this.shot.reaction === 'rim') pose = this.time - this.shot.rimTime < .36 ? 'puttRead' : 'oops';
      else pose = this.shot.reaction === 'miss' ? 'oops' : 'puttRead';
    } else if (s === 'flight' || s === 'settle') {
      // Hold the finish, then watch it go
      if (this.follow) { pose = 'address'; twist = 1; }
      else if (this.shot?.reaction === 'splash') {
        pose = 'oops';
        attention = .55 * glanceWeight(this.stateTime, .10, .60, 1.10);
      } else if (this.shot?.reaction === 'carry') pose = 'idle';
      else if (c.look.model === 'golfer') pose = 'watch';
    } else if (s === 'holed' || s === 'result') {
      if (s === 'result' && window.innerWidth >= 960 && !this.cheerSpot?.result) {
        // Stand still on the left through the result camera's nine-second orbit.
        const angle = this.celebrateAngle + .36;
        const right = this._pivot.set(Math.sin(angle), 0, -Math.cos(angle));
        for (const side of [3.8, 3.1, 2.2]) {
          const x = world.cup.x - right.x * side - right.z * 1.5;
          const z = world.cup.z - right.z * side + right.x * 1.5;
          if (['water', 'lava'].includes(world.surfaceAt(x, z))) continue;
          this.cheerSpot = { x, z, result: true };
          g.scale.setScalar(c.presentationScale || CAMPER_SCALE);
          g.position.set(x, world.heightAt(x, z), z);
          break;
        }
      }
      if (!this.cheerSpot) {
        // Beyond the cup from where the camera starts, a step to the side: the
        // flag, the cup and the camper share the frame and she never blocks them
        const a = (this.celebrateAngle || 0) + Math.PI + 0.42;
        const x = world.cup.x + Math.cos(a) * 2.2, z = world.cup.z + Math.sin(a) * 2.2;
        this.cheerSpot = { x, z };
        g.position.set(x, world.heightAt(x, z), z);
        g.scale.setScalar(c.presentationScale || CAMPER_SCALE);
      }
      const cameraYaw = Math.atan2(this.camera.position.x - g.position.x, this.camera.position.z - g.position.z);
      this.cheerSpot.yaw ??= cameraYaw + .42;
      g.rotation.y = this.cheerSpot.yaw;
      attention = glanceWeight(this.stateTime % 8.4, .12, 1.7, 2.5);
      pose = this.strokes <= world.spec.par ? 'cheer' : (c.look.model === 'golfer' ? 'oops' : 'wave');
    }
    if (this.golferWatchingDog && !this.dogPose) {
      attention = 0;
      const toward = Math.atan2(this.dog.pos.x - g.position.x, this.dog.pos.z - g.position.z);
      const delta = toward - g.rotation.y;
      g.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * this._dogFocusWeight;
      if (c.mood?.name !== 'cheeky' || c.mood.t < .1) c.feel('cheeky', .25);
      pose = 'idle';
    }
    if (this.dogPose) {
      attention = 0;
      if (['aim', 'settle', 'summary', 'title'].includes(s)) {
        pose = this.dogPose.pose;
        g.rotation.y = this.dogPose.yaw;
      }
      this.dogPose.t -= dt;
      if (this.dogPose.t <= 0) {
        this.dogPose = null;
        this.restoreCampAfterDog();
        if (s === 'summary') pose = this.campPose;
      }
    }
    g.visible = show;
    const swinging = pose === 'address' && this.clubRig.group.visible;
    let gazeYaw = 0, gazePitch = 0;
    if (attention > 0) {
      const dx = this.camera.position.x - g.position.x, dz = this.camera.position.z - g.position.z;
      const delta = Math.atan2(dx, dz) - g.rotation.y;
      gazeYaw = attention * THREE.MathUtils.clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -1.06, 1.06);
      const eyeY = g.position.y + .9 * g.scale.y;
      const pitch = THREE.MathUtils.clamp(Math.atan2(eyeY - this.camera.position.y, Math.hypot(dx, dz)), -.22, .25);
      gazePitch = attention * pitch;
    }
    if (this.shot?.closePutt && ['puttRead', 'puttFist', 'oops'].includes(pose)) {
      const dx = ball.x - g.position.x, dz = ball.z - g.position.z;
      const delta = Math.atan2(dx, dz) - g.rotation.y;
      gazeYaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -.75, .75);
      gazePitch = .16;
    }
    if (show) c.update(dt, pose, { twist, arms: swinging ? this.clubRig : null, gazeYaw, gazePitch, engagement: attention });
    // The chase camera passes close by: get out of its way rather than fill
    // the lens with a hat
    if (show && s === 'flight' && !this.shot?.closePutt && !(c.presentationScale && ball.time < (this.shot?.putt ? .3 : .5))) {
      const head = this._pivot.set(g.position.x, g.position.y + g.scale.y * 0.9, g.position.z);
      // (the putting camera walks in right past her: a wider margin there)
      const margin = (this.shot?.putt ? 3.6 : 2.6) * (g.scale.y / 1.9);
      if (this.camera.position.distanceTo(head) < margin) {
        g.visible = false;
        this.clubRig.hide();
        if (!this.driverRecording) this.follow = null;
      }
    }
  }

  /**
   * The creator's camera: the whole camper, feet to hair, in the space ABOVE
   * the panel (on an upright phone the panel is most of the screen). The
   * panel's top is measured now and then, and the camera worked out to fit.
   */
  frameCreator(dt) {
    const v = this.creatorView;
    const native = this.camper.look.model === 'golfer';
    const viewportKey = `${window.innerWidth}:${window.innerHeight}:${this.camper.look.model}`;
    if (this.creatorViewport !== viewportKey) {
      this.creatorViewport = viewportKey;this.creatorR = null;this.creatorLookY = null;this.creatorShift = 0;this.creatorTop = null;this.creatorMeasure = 0;
    }
    const fov = native ? 35 : (this.rig.portrait ? 64 : 48);
    if (this.camera.fov !== fov) { this.camera.fov = fov;this.camera.updateProjectionMatrix(); }
    this.creatorMeasure = (this.creatorMeasure || 0) - dt;
    if (this.creatorMeasure <= 0 || this.creatorTop == null) {
      this.creatorMeasure = 0.4;
      const panel = document.querySelector('.camper-ui .panel');
      const r = panel ? panel.getBoundingClientRect() : null;
      // Beside the panel (landscape: it runs down the right) or above it
      this.creatorSide = !!r && r.left > window.innerWidth * 0.3;
      this.creatorLeft = r ? r.left : window.innerWidth;
      const top = r && !this.creatorSide ? r.top : window.innerHeight;
      this.creatorTop = Math.max(window.innerHeight * 0.18, Math.min(window.innerHeight, top));
    }
    // The band to fill, in screen units (-1 bottom .. 1 top), with a little room
    const hi = 1 - 2 * (Math.max(this.creatorSide ? 30 : 70, window.innerHeight * 0.09) / window.innerHeight);
    const lo = 1 - 2 * (this.creatorTop / window.innerHeight) + 0.06;
    // ...and across: the middle of the space left of the panel
    const wantX = this.creatorSide ? (-1 + (2 * this.creatorLeft / window.innerWidth - 1)) / 2 : 0;
    const s = this.camper.group.scale.x;
    const closeUp = native && this.creatorCloseUp;
    const feet = v.y + (closeUp ? .58 * s : 0), head = v.y + (closeUp ? 1.03 : 1.08) * s;
    let r = this.creatorR || 2.6, lookY = this.creatorLookY ?? v.y + 0.45, side = this.creatorShift || 0;
    const tanHalf = Math.tan((this.camera.fov * Math.PI) / 360);
    // (sideways: the camera's right, as it looks in at the camper)
    const rx = Math.sin(v.angle), rz = -Math.cos(v.angle);
    // (beside a landscape panel the camper is off to one side of the picture:
    // a level camera there, or looking down at them they lean like a tower)
    const place = () => {
      if (!native) { this.rig.orbit(v.x + rx * side, lookY - .3, v.z + rz * side, r, .35, v.angle);return; }
      this.rig.wantLook.set(v.x + rx * side, lookY, v.z + rz * side);
      this.rig.wantPos.set(v.x + rx * side + Math.cos(v.angle) * r, v.y + s * .88, v.z + rz * side + Math.sin(v.angle) * r);
    };
    for (let i = 0; i < 6; i++) {
      place();
      const a = this.rig.ndc(v.x, feet, v.z), ay = a.y, ax = a.x, b = this.rig.ndc(v.x, head, v.z).y;
      const span = b - ay, want = (hi - lo) * (this.creatorSide ? 0.72 : 0.92);
      if (span > 0.01) r = Math.max(closeUp ? .9 : 1.6, Math.min(14, r * span / want));
      const mid = (ay + b) / 2, wantMid = (hi + lo) / 2;
      lookY += (mid - wantMid) * tanHalf * r;
      side += (ax - wantX) * tanHalf * this.camera.aspect * r;
    }
    this.creatorR = r; this.creatorLookY = lookY; this.creatorShift = side;
    place();
  }

  /** The camper creator: build your golfer, try on what you have earned. */
  openCreator() {
    this.weather.setWeather('clear', { immediate: true, lock: true });
    const { world } = this;
    const spot = Grill.place(world, this.scenery.placed) ?? world.tee;
    const y = world.heightAt(spot.x, spot.z);
    const initial = Math.atan2(world.cup.z - spot.z, world.cup.x - spot.x);
    const obstacles = [...world.trees, ...this.scenery.placed];
    let angle = initial, best = Infinity;
    for (let i = 0; i < 24; i++) {
      const candidate = initial + i * Math.PI / 12;
      let obstruction = 0;
      for (const p of obstacles) {
        const dx = p.x - spot.x, dz = p.z - spot.z;
        const depth = -dx * Math.cos(candidate) - dz * Math.sin(candidate);
        const side = Math.abs(dx * Math.sin(candidate) - dz * Math.cos(candidate));
        if (depth < -9 || depth > 95) continue;
        const radius = p.cr ?? (p.type === 'feature' ? p.r * 2 : p.r) ?? 1;
        const cone = radius + 1.5 + Math.max(0, depth) * .22;
        if (side < cone) obstruction += (1 - side / cone) * radius / Math.max(1, depth + 5);
      }
      if (obstruction < best) { best = obstruction; angle = candidate; }
    }
    this.creatorView = { x: spot.x, y, z: spot.z, angle };
    this.creatorCloseUp = false;
    this.dog.endInteraction();
    this.creatorPose = 'idle'; this.creatorR = null; this.creatorLookY = null; this.creatorTop = null; this.creatorShift = 0;
    this.hud.clearLayer();
    this.setState('creator');
    const g = this.camper.group;
    g.position.set(spot.x, y, spot.z);
    g.scale.setScalar(this.camper.presentationScale || 1.75);
    g.rotation.y = Math.atan2(Math.cos(this.creatorView.angle), Math.sin(this.creatorView.angle));
    this.creatorFrontYaw = g.rotation.y;
    this.creatorTargetYaw = g.rotation.y;
    this.camper.setLook(this.camp.look);
    this.camperUi.open(this.camp, async (look) => {
      this.camper.setLook(look);
      this.dog.setBandana(DOG_BANDANAS[look.dogBandana || 0].color);
      await this.camper.ready;
      if (this.camper.assetError) throw new Error(this.camper.assetError);
    }, (look) => {
      this.camp.look = look;
      this.camp.made = true;
      store.set(CAMP_KEY, this.camp);
      this.camper.setLook(look);
      this.dog.setBandana(DOG_BANDANAS[look.dogBandana || 0].color);
      this.showTitle();
    }, action => {
      if (action === 'turn') this.creatorTargetYaw += Math.PI / 4;
      else {
        this.creatorCloseUp = action === 'portrait';
        this.creatorPose = action === 'portrait' || action === 'outfit' ? 'idle' : action;
        this.creatorTargetYaw = this.creatorFrontYaw + (action === 'address' ? 0.52 : 0);
        this.creatorMeasure = 0;
      }
    });
    this.frameCreator(0);
    this.rig.cut();
    this.rig.update(0);
  }

  /** The end of the round: pitch camp by the last green and sit by the fire. */
  pitchCamp(fallbackSpot = null) {
    const { world } = this;
    this.weather?.calmForCamp?.();
    const spot = Grill.place(world, this.scenery.placed) ?? fallbackSpot;
    if (!spot) {
      this.campView = null;
      this.campsite.visible = false;
      this.grill.stop();
      return;
    }
    this.scenery?.clearCampArea?.(spot.x, spot.z, 5.5);
    const y = world.heightAt(spot.x, spot.z);
    const view = Math.atan2(world.cup.z - spot.z, world.cup.x - spot.x);
    const facing = Math.atan2(-Math.cos(view), -Math.sin(view));
    this.campView = { x: spot.x, y, z: spot.z, angle: view };
    this.grill.start({ x: spot.x, y, z: spot.z, facing, fish: false });
    this.campsite.position.set(spot.x, y, spot.z);
    this.campsite.rotation.y = campsiteYaw(world.cup, spot.x, spot.z); // its front faces the camera
    this.campsite.visible = true;
    this.setCampPose('sit');
    this.dog?.settleAtCamp();
    this.net.campfire(this.campsite);
  }

  /** The pose bar by the fire, with the camera. back() returns to the summary card. */
  campPoses(back) {
    this.hud.clearLayer();
    const select = pose => {
      if (this.preDogCampPose) {
        this.dog.endInteraction();
        this.dogPose = this.preDogCampPose = null;
      }
      this.setCampPose(pose);
    };
    const selected = this.campPose === 'perch' ? 'sit' : this.campPose === 'perchWarm' ? 'warm' : this.campPose;
    this.camperUi.showPoses(select, () => { select('sit'); back(); },
      () => this.takePhoto(() => this.campPoses(back)), selected);
  }

  /**
   * A camp photo: the HUD goes away, 3-2-1, and the frame is saved to share.
   * then() brings the pose bar back afterwards.
   */
  takePhoto(then) {
    this.photo = { t: 0, then };
    this.hud.root.classList.add('photo');
    this.photoCount.classList.remove('hidden');
    this.audio.tap();
  }

  /**
   * The camp photo's camera: a little wider and higher than the fireside view,
   * stepped back until everyone round the fire (and Kuri) is in the picture,
   * feet to heads, whatever the screen's shape (an upright phone is narrow).
   */
  photoFrameCamp(v) {
    const pts = [this.camper.group.position];
    for (const o of this.net.others.map.values()) if (o.camp && o.camper.group.visible) pts.push(o.camper.group.position);
    if (this.dog?.group?.visible) pts.push(this.dog.group.position);
    let cx = 0, cz = 0;
    for (const p of pts) { cx += p.x; cz += p.z; }
    cx = (cx / pts.length + v.x) / 2; cz = (cz / pts.length + v.z) / 2;
    let r = 5.2;
    for (let i = 0; i < 12; i++) {
      this.rig.orbit(cx, v.y + 0.85, cz, r, 1.5 + (r - 5.2) * 0.25, v.angle - 0.3);
      let fits = true;
      for (const p of pts) {
        for (const up of [0.05, 2.0]) {
          const n = this.rig.ndc(p.x, p.y + up, p.z);
          if (n.z >= 1 || Math.abs(n.x) > 0.9 || n.y < -0.9 || n.y > 0.85) { fits = false; break; }
        }
        if (!fits) break;
      }
      if (fits) break;
      r *= 1.12;
    }
  }

  /** Runs after the frame is drawn: counts down, then grabs the canvas. */
  photoFrame(dt) {
    const p = this.photo;
    if (!p) return;
    p.t += dt;
    const left = Math.ceil(3 - p.t);
    if (left >= 1) { this.photoCount.textContent = left; return; }
    this.photoCount.textContent = '';
    if (p.t < 3.15) return; // one clean frame with no number on it
    this.photo = null;
    this.photoCount.classList.add('hidden');
    this.hud.root.classList.remove('photo');
    this.audio.reward(3);
    this.canvas.toBlob((blob) => {
      if (!blob) { p.then(); return; }
      const url = URL.createObjectURL(blob);
      const file = new File([blob], 'threewood-camp.png', { type: 'image/png' });
      const canShare = !!navigator.canShare?.({ files: [file] });
      this.hud.clearLayer();
      const node = document.createElement('div');
      node.className = 'overlay dim';
      node.innerHTML = `<div class="card photo-card"><img alt="Camp photo"><div class="btn-row">${canShare ? '<button class="btn" data-a="share">SHARE</button>' : ''}<a class="btn ${canShare ? 'ghost' : ''}" data-a="save" download="threewood-camp.png">SAVE</a></div><button class="btn ghost" data-a="close">BACK</button></div>`;
      node.querySelector('img').src = url;
      node.querySelector('[data-a="save"]').href = url;
      node.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'share') { try { await navigator.share({ files: [file], title: 'ThreeWood' }); } catch { /* cancelled */ } }
        if (a === 'close') { URL.revokeObjectURL(url); this.hud.clearLayer(); p.then(); }
      });
      this.hud.layer.appendChild(node);
    }, 'image/png');
  }

  setCampPose(pose) {
    const seated = pose === 'sit' || pose === 'warm';
    // On the log they perch, knees bent, rather than sit flat on the ground
    this.campPose = pose === 'sit' ? 'perch' : pose === 'warm' ? 'perchWarm' : pose;
    this.net.setPose(pose); // friends see it (they have no log: they sit on the ground)
    const at = this.campsite.userData[seated ? 'seat' : 'stand'];
    const scale = 1.75;
    const golfer = seated && this.camper.imported?.type === 'golfer';
    const forward = golfer ? .20 : 0; // rear hem is 20 cm behind the root
    this.placeCamper(this.campsite, at.x + Math.sin(at.yaw) * forward, at.z + Math.cos(at.yaw) * forward,
      at.yaw, scale);
    if (seated) {
      const avatar = this.camper.group, feet = avatar.position;
      const soleOffset = golfer ? .30 : 0;
      const turf = this.world.heightAt(feet.x + Math.sin(avatar.rotation.y) * soleOffset,
        feet.z + Math.cos(avatar.rotation.y) * soleOffset);
      const log = this.campsite.getObjectByName('seatLog');
      log.position.y = turf - this.campsite.position.y + at.y / 2;
      avatar.position.y = golfer ? turf : turf + at.y - .45 * scale;
    }
  }

  dogBondUp(bond) {
    this.audio.playDogBondUp();
    this.hud.callout(`KURI · ${bond.label.toUpperCase()}!`, 'gold');
  }

  standForDog() {
    if (this.state !== 'summary' || !this.campsite) return;
    this.preDogCampPose ??= this.campPose;
    const at = this.campsite.userData.stand;
    this.placeCamper(this.campsite, at.x, at.z, at.yaw, 1.75);
  }

  restoreCampAfterDog() {
    if (this.preDogCampPose && this.state === 'summary') {
      const pose = this.preDogCampPose;
      this.setCampPose(pose === 'perch' ? 'sit' : pose === 'perchWarm' ? 'warm' : pose);
    }
    this.preDogCampPose = null;
  }

  warmKuri() {
    if (!this.round?.run || !['aim', 'swing', 'flight', 'settle'].includes(this.state)) return;
    this._kuriHappyThisHole = true;
    this.payCocoa();
  }

  payCocoa() {
    const { run, index } = this.round;
    if (this._cocoaPaidThisHole || !run.relics.includes('campfireCocoa')) return;
    if (!(this._kuriHappyThisHole || this.dog?.getTreatBuff?.()?.active || this.dog?.isHappy?.() ||
        this.dog?.mood === 'happy' || this.dog?.bondLevel >= 2)) return;
    this._cocoaPaidThisHole = true;
    run.cocoaHole = index;
    this.awardOwnedRelic('campfireCocoa', 150);
    if (this.round.live?.index === index) this.round.live.holePoints = this.holePoints;
    this.saveRoundProgress();
  }

  petDog() {
    if (this.paused || !this.dog.canInteract()) return;
    this.standForDog();
    if (!this.dog.pet({
      onPetStart: () => { this.warmKuri(); this.dogPose = { pose: 'pet', t: 1.8, yaw: this.camper.group.rotation.y }; },
      onHeart: p => this.effects.hearts(p.x, p.y, p.z, 6),
      onBark: () => this.audio.playDogPet(),
      onBondUp: bond => this.dogBondUp(bond),
    })) return;
    this._dogFocusCancelled = false;
    this.syncDogHud();
  }

  giveDogTreat() {
    const run = this.round?.run;
    if (this.paused || (run && run.treats <= 0)) return;
    const g = this.camper.group;
    this.standForDog();
    const dir = new THREE.Vector3(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y));
    const palm = this.camper.imported?.petPalm;
    const origin = palm?.getWorldPosition(new THREE.Vector3()) ?? g.localToWorld(new THREE.Vector3(0.25, this.camper.look.model === 'golfer' ? 0.58 : 0.45, 0.32));
    let announced = false, bondLabel;
    const destination = this.state === 'summary' && this.campsite
      ? { target: this.campsite.localToWorld(new THREE.Vector3(.25, 0, 1.25)) } : dir;
    if (!this.dog.giveTreat(origin, destination, {
      palm,
      onThrow: () => this.audio.playDogTreatToss(),
      onBark: () => this.audio.playDogPet(),
      onTreatCrumbs: p => {
        this.audio.playDogCrunch();
        this.effects.treatCrumbs(p.x, p.y, p.z, 12);
      },
      onBondUp: bond => { bondLabel = bond.label; this.audio.playDogBondUp(); },
      onTreatReward: () => {
        announced = true;
        this.warmKuri();
        this.music.playStinger('treat');
        if (['aim', 'settle', 'title', 'summary'].includes(this.state)) {
          this.hud.callout(bondLabel ? `KURI · ${bondLabel.toUpperCase()}! (+25% ★)` : 'HAPPY KURI! +25% ★', 'gold');
        }
      },
      onCancel: () => {
        if (run && !announced) {
          run.treats++;
          this.saveRoundProgress();
          this.syncDogHud();
        }
      },
    })) {
      if (!this.dogPose) this.restoreCampAfterDog();
      return;
    }
    this._dogFocusCancelled = false;
    this.dogPose = { pose: 'treat', t: 1.2, yaw: g.rotation.y };
    if (run) {
      run.treats--;
      this.saveRoundProgress();
    }
    this.syncDogHud();
  }

  dogDockVisible() {
    const dog = this.dog;
    return dog.group.visible && ['aim', 'settle', 'summary', 'title'].includes(this.state) &&
      (this.state !== 'summary' || !this.hud.layer.firstElementChild) &&
      (this.state !== 'title' || dog.screenPos() !== null);
  }

  syncDogHud() {
    const dog = this.dog, run = this.round?.run;
    const visible = this.dogDockVisible();
    this.dogHudVisible = visible;
    this.dogHudInteractive = dog.canInteract();
    const dock = this.hud.dogDock;
    const panel = this.state === 'title' ? this.hud.layer.querySelector('.clubhouse-tools') : null;
    if (panel && dock.parentNode !== panel) panel.append(dock);
    else if (!panel && dock.parentNode !== this.hud.root) this.hud.root.insertBefore(dock, this.hud.layer);
    dock.style.position = panel ? 'static' : '';
    if (visible) dock.classList.remove('hidden');
    const { bondLevel, label, bondXp } = dog.getBondState();
    const levels = [0, 20, 60, 120, 200];
    const next = levels[bondLevel], previous = levels[bondLevel - 1];
    this.hud.setDogHud({ visible, treats: run?.treats ?? 3, bondLevel, bondTitle: label,
      bondProgress: next ? (bondXp - previous) / (next - previous) : 1,
      treatBuff: dog.remainingHoles > 0, busy: this.paused || !dog.canInteract() });
  }

  saveRoundProgress() {
    if (this.round && !this.round.net && this.round.index < this.round.holes.length) store.set(SAVE_KEY, this.round);
  }

  beginAim() {
    this.effects.clearTrail();
    const { ball, world } = this;
    placeBall(ball, world, ball.x, ball.z);
    this.sink = 0;
    this.timeScale = 1;
    this.fastForward = false;
    this.onTee = this.strokes === 0;
    this.relicMods = this.getRelicMods(this.onTee ? 'tee' : 'approach');
    this.lie = this.perkLie(lieFor(ball.surface));

    const toPin = Math.hypot(world.cup.x - ball.x, world.cup.z - ball.z);
    // (crazy golf is all green, but the line is round the next bend, not through the walls)
    this.target = this.lie.id === 'green' && !world.spec.green.channel ? { x: world.cup.x, z: world.cup.z, isPin: true } : aimTarget(world, ball.x, ball.z);
    this.targetDist = Math.hypot(this.target.x - ball.x, this.target.z - ball.z);
    this.aimAngle = Math.atan2(this.target.z - ball.z, this.target.x - ball.x);
    this.wantDist = null;
    this.puttPct = null;
    this.setClub(autoSelectClub(this.targetDist, this.lie, this.onTee));
    this.toPin = toPin;

    this.round.live = {
      index: this.round.index, x: ball.x, z: ball.z,
      strokes: this.strokes, putts: this.putts, bonuses: this.bonuses, holePoints: this.holePoints,
      holeLog: this.holeLog, lastFrom: this.lastFrom, cardMulligans: this.cardMulligans,
    };
    this.payCocoa();
    store.set(SAVE_KEY, this.round);

    this.blocked = false;
    this.effects.aimArc.material.color.setHex(0xffffff);
    this.setState('aim');
    this.swing.phase = 'idle';
    this.charging = false;
    this.hud.setControlsVisible(true);
    this.hud.setSwinging(false);
    this.hud.setCarry(null);
    this.updateScoreHud();
    this.rig.cut();
    this.ballScale = 1.4;
    this.walkIn = { t: 0, dur: 1.0, reaction: this.arrivalReaction };
    if (this.arrivalReaction) this.camper.feel(this.arrivalReaction === 'splash' ? 'oops' : 'cheeky', .9);
    this.arrivalReaction = null;
    this.cheerSpot = null;
    this.net.atAim();
    this.hud.setMulligan(this.mulligans > 0 && !!this.lastFrom, () => this.takeMulligan());
    this.forage.atAim();
    if (this.fairwayBonusCue) {
      this.hud.callout(`FAIRWAY STREAK · +${this.fairwayBonusCue}`, 'small');
      this.fairwayBonusCue = 0;
    }
    this.showHint();
  }

  setClub(club) {
    this.club = club;
    if (this.state === 'aim') this.hud.setShotPlan(true, !!this.shotPlanOpen, this.putting);
    this.relicMods = this.getRelicMods(this.putting ? 'putt' : this.onTee ? 'tee' : club.id);
    this.lie = this.perkLie(lieFor(this.ball.surface));
    this.applyWeatherPhysics(this.weather.getState());
    if (this.state === 'aim') this.music.setScene(this.putting ? 'putting' : this.onTee ? 'tee' : 'aim');
    this.planDirty = true;
    this.calStale = false;
    this.puttCal = null;
    this.puttCalStale = false;
    this.puttMax = null;
    if (!this.putting && this.wantDist != null) {
      const reach = distanceAt(club, 100, this.lie.speedFactor);
      this.wantDist = Math.max(reach * 0.15, Math.min(reach, this.wantDist));
    }
    if (this.putting) {
      // Putts always start aimed at the hole, whatever the path says (bar
      // crazy golf, where the path is the lane round the bends)
      if (!this.world.spec.green.channel) this.target = { x: this.world.cup.x, z: this.world.cup.z, isPin: true };
      this.targetDist = Math.hypot(this.target.x - this.ball.x, this.target.z - this.ball.z);
      this.effects.beads.layout(this.world, this.ball);
    } else {
      this.effects.beads.hide();
    }
    this.refreshClubHud();
  }

  availableClubs() {
    // Crazy golf is a putting challenge: the putter is the only club
    if (this.world?.spec.green.channel) return [PUTTER];
    return CLUBS.filter((c) => clubAllowed(c, this.lie, this.onTee));
  }

  cycleClub(dir) {
    if (this.state !== 'aim' || this.paused) return;
    this.cancelDogFocus();
    const list = this.availableClubs();
    const i = list.indexOf(this.club);
    const next = list[Math.max(0, Math.min(list.length - 1, i + dir))];
    if (next && next !== this.club) {
      this.audio.tap();
      const wasPutting = this.putting;
      this.setClub(next);
      if (wasPutting !== this.putting) this.aimAngle = Math.atan2(this.world.cup.z - this.ball.z, this.world.cup.x - this.ball.x);
    }
  }

  /**
   * How far the shot goes, by hand: drag up for more, down for less (or
   * the mouse wheel). The club follows the distance, the meter's marker
   * follows the club, and the preview line shows exactly what you asked for.
   * On the green the same drag sets the pace of the putt.
   */
  adjustLength(dyPx, fineStep = 0) {
    if (this.state !== 'aim' || this.paused || (!dyPx && !fineStep)) return;
    this.cancelDogFocus();
    const scale = 640 / Math.max(320, Math.min(window.innerHeight, 1000));
    if (this.putting) {
      const pct = this.puttPct ?? this.idealPct ?? 50;
      this.puttPct = Math.max(12, Math.min(96, pct + (fineStep || -dyPx * 0.22 * scale)));
    } else {
      const reach = distanceAt(this.club, 100, this.lie.speedFactor);
      const cur = this.wantDist ?? Math.min(reach, this.targetDist);
      const longest = this.availableClubs().filter((c) => c !== PUTTER).reduce((m, c) => Math.max(m, distanceAt(c, 100, this.lie.speedFactor)), 0);
      const want = Math.max(6, Math.min(longest || reach, cur + (fineStep || -dyPx * 0.3 * scale)));
      // Out of this club's range, or well inside it: move to the club that fits
      if (want > reach + 0.5 || want < reach * 0.5) {
        const pick = autoSelectClub(want, this.lie, this.onTee);
        if (pick && pick !== PUTTER && pick !== this.club && this.availableClubs().includes(pick)) { this.setClub(pick); this.audio.tap(); }
      }
      const now = distanceAt(this.club, 100, this.lie.speedFactor);
      this.wantDist = Math.max(now * 0.15, Math.min(now, want));
    }
    this.planDirty = true;
    this.hud.demo(null);
    this.hud.hint('');
  }

  toggleSteadyMeter() {
    this.steady = !this.steady;
    store.set(STEADY_KEY, this.steady);
    this.hud.setSteadyMeter(this.steady);
    return this.steady;
  }

  toggleShotPlan() {
    if (this.state !== 'aim' || this.paused) return;
    this.cancelDogFocus();
    this.shotPlanOpen = !this.shotPlanOpen;
    this.hud.setShotPlan(true, this.shotPlanOpen, this.putting);
    this.refreshClubHud();
  }

  refreshClubHud() {
    const lie = this.lie;
    if (this.shotPlanOpen) {
      this.hud.planValue.textContent = this.putting
        ? `Set pace · ${Math.round(this.puttPct ?? this.idealPct ?? 50)}%`
        : `Set distance · ${Math.round(this.wantDist ?? Math.min(distanceAt(this.club, 100, lie.speedFactor), this.targetDist))} yd`;
    }
    const penalty = Math.max(0, Math.round((1 - lie.speedFactor) * 100));
    const lieText = this.onTee && !this.world.spec.green.channel ? 'TEE' : penalty ? `${lie.name.toUpperCase()} −${penalty}%` : lie.name.toUpperCase();
    if (this.putting) {
      const toBend = this.world.lane && this.target && !this.target.isPin;
      const yards = `${feet(this.targetDist)} ft to ${toBend ? 'next bend' : 'hole'}`;
      this.hud.setClub({ name: 'Putter', yards, lie: this.world.lane ? '' : lieText, canChange: this.availableClubs().length > 1 });
      this.hud.setLandTag('', 0, 0, false);
      this.hud.setAction('hold');
    } else {
      const power = this.idealPower ?? 100;
      const at = this.locked?.pad || this.rest || this.landing;
      const predicted = at && Math.round(Math.hypot(at.x - this.ball.x, at.z - this.ball.z));
      const current = predicted ?? Math.round(distanceAt(this.club, power, lie.speedFactor));
      const yards = this.locked?.pad ? `Bounce pad ${current} yd` : `Est. finish ${current} yd`;
      this.hud.setClub({ name: this.club.name, yards, lie: lieText, lieBad: penalty > 0, canChange: true });
      this.hud.setAction('swing', this.fullPower);
    }
  }

  /** The shot needs everything the club has: power sets itself, two taps. */
  get fullPower() { return !this.putting && !this.idealPower; }

  /** Recompute the shot preview for the current aim/club. */
  updatePlan() {
    const { ball, world } = this;
    const dirX = Math.cos(this.aimAngle), dirZ = Math.sin(this.aimAngle);
    this.dirX = dirX; this.dirZ = dirZ;

    // A bounce mushroom near the line, and in reach: the shot locks on to it
    // (direction and distance), until the aim is swung well away again
    let lock = this.putting ? null : this.padLock();
    if (lock) { this.solveLock(lock); if (lock.power == null) { lock = null; this.padFar = true; this.dirX = dirX; this.dirZ = dirZ; } } // (out of reach after all)
    if (this.padFar && !lock && this.state === 'aim' && !this.farSaid) { this.farSaid = true; this.hud.callout('🍄 TOO FAR TO REACH FROM HERE', 'small'); }
    if (!this.padFar) this.farSaid = false;
    if (!!lock !== !!this.locked) {
      if (lock && this.state === 'aim') { this.hud.callout('🍄 LOCKED ON', 'small'); this.audio.tap(); }
      this.locked = lock;
    } else this.locked = lock;
    this.gimmicks.lockedPad = lock?.pad || null;
    if (this.putting) {
      this.calStale = false;
      // Pace for the cup, or (crazy golf) for the bend the putt is played to
      const to = this.target && !this.target.isPin ? this.target : world.cup;
      const dist = Math.hypot(to.x - ball.x, to.z - ball.z);
      const pKey = `${ball.x.toFixed(1)},${ball.z.toFixed(1)}|${to.x.toFixed(1)},${to.z.toFixed(1)}|${world.slick.toFixed(2)}`;
      this._lastPlanSlick = world.slick;
      const now = performance.now();
      const pTurned = this.puttCal && Math.abs(Math.atan2(Math.sin(this.aimAngle - this.puttCal.angle), Math.cos(this.aimAngle - this.puttCal.angle))) > 0.015;
      if (!this.puttCal || this.puttCal.key !== pKey || (pTurned && now - this.puttCal.at > 220)) {
        this.readSpeed = puttSpeedFor(world, ball, dirX, dirZ, dist);
        this.puttCal = { key: pKey, angle: this.aimAngle, at: now, speed: this.readSpeed };
        this.puttCalStale = false;
      } else {
        this.readSpeed = this.puttCal.speed;
        if (pTurned) this.puttCalStale = true;
      }
      if (!this.puttMax) {
        this.puttMax = puttMeterMax(this.readSpeed);
        // Crazy golf: a full putt should be a real smash, one that could roll
        // the whole rest of the lane on the flat and bank round the walls
        if (world.lane) {
          const pts = world.lane.pts, left = pathLength(pts) - pathInfo(pts, ball.x, ball.z).along;
          const flat = { ...flatWorld('green'), slick: world.slick };
          const smash = puttSpeedFor(flat, createBall(0, BALL_R, 0), 1, 0, Math.max(8, left * 1.05), 0);
          this.puttMax = Math.max(this.puttMax, smash);
        }
      }
      // The caddie's read is the pace to start from; a vertical drag sets your own
      this.readPct = Math.min(96, (this.readSpeed / this.puttMax) * 100);
      // Crazy golf: the caddie's pace is for the next bend, which is timid on
      // a lane made for banking. Along the line being aimed, try firmer paces
      // and start from the one that gets furthest round (or in)
      if (world.lane && this.puttPct == null) this.readPct = this.lanePace(dirX, dirZ, this.readPct);
      this.idealPct = this.puttPct ?? this.readPct;
      this.idealSpeed = puttSpeedAt(this.puttMax, this.idealPct);
      const preview = this.previewPutt(dirX, dirZ, this.idealSpeed);
      this.effects.aimArc.hide();
      this.effects.ring.visible = false;
      const a = this.assists;
      // The whole roll, like the line on a pool table: where it goes, how it
      // breaks, where it stops (or drops)
      this.effects.showPutt(preview.points, a.confirmLine && preview.holed, preview, !!world.lane);
      this.previewPts = preview.points;
      this.landing = null; this.rest = null;
      // Read the side slope near the ball relative to the current aim.
      const grade = [0, 0];
      world.gradAt(ball.x + dirX * .25, ball.z + dirZ * .25, grade);
      const crossfall = grade[0] * dirZ - grade[1] * dirX;
      this.hud.showPuttMeter(this.idealPct, world.lane ? null : crossfall);
      if (this.shotPlanOpen) this.refreshClubHud();
      // A tick when the read is right (while that help lasts)
      this.hud.setMeterCaption(a.confirmLine && preview.holed ? 'ok' : '');
      this.hud.setMeterFlag(this.idealPct, 'release');
      this.hud.setMeterSteps(null);
    } else {
      const reach = distanceAt(this.club, 100, this.lie.speedFactor);
      const aimDist = lock ? lock.dist : this.wantDist ?? this.targetDist;
      const dirX = this.dirX, dirZ = this.dirZ; // (the locked line, if a mushroom has it)
      this.slope = slopeAlong(world, ball, dirX, dirZ);
      if (this.slope > 0) this.slope *= this.relicMods.uphillPenaltyMul;
      // The power at which a perfect swing STOPS the ball at the target (or at
      // the length dragged), worked out by test shots in still air: the wind
      // is the player's to allow for, nothing else. Re-solved when the club,
      // length or line changes; while the aim is being swung round, the last
      // answer stands and it is solved again once the aim settles.
      const book = reach >= aimDist ? powerFor(this.club, aimDist, this.lie.speedFactor) : null;
      const key = `${this.club.id}|${Math.round(aimDist * 2)}|${this.lie.id}|${ball.x.toFixed(1)},${ball.z.toFixed(1)}|${lock ? 'pad' : ''}`;
      const now = performance.now();
      const turned = this.cal && Math.abs(Math.atan2(Math.sin(this.aimAngle - this.cal.angle), Math.cos(this.aimAngle - this.cal.angle))) > 0.015;
      if (!this.cal || this.cal.key !== key || (turned && now - this.cal.at > 220)) {
        // (locked on a mushroom: solveLock has worked out the shot, wind and all)
        const solved = lock ? lock.power : powerForRest(world, ball, { club: this.club, lie: this.lie, dirX, dirZ, slope: this.slope, want: aimDist, book });
        this.cal = { key, angle: this.aimAngle, at: now, power: solved };
        this.calStale = false;
      } else if (turned) this.calStale = true; // (solved again once the aim settles: see update)
      const want = this.cal.power;
      // Near enough to everything the club has counts as a full shot: asking
      // for a tap a hair before the bar tops out is a trap, not a skill
      // (locked on a mushroom, the exact power is shown however near the top it is)
      this.idealPower = want && (want < 96 || lock) ? want : null;
      const launch = this.relicLaunch({
        club: this.club, power: this.idealPower ?? 100, dirX, dirZ, lie: this.windAdjustedLie(dirX, dirZ, this.idealPower ?? 100), slope: this.slope,
      });
      const preview = previewShot(world, ball, launch);
      if (preview.blocked !== this.blocked) {
        this.blocked = preview.blocked;
        this.effects.aimArc.material.color.setHex(preview.blocked ? 0xff5a3c : 0xffffff);
        if (this.state === 'aim') {
          if (preview.blocked && !FINE_POINTER) this.hud.demo('drag', { warn: '🌲' });
          else this.showHint();
        }
      }
      this.effects.puttLine.hide();
      this.landing = { x: preview.landX, y: preview.landY, z: preview.landZ };
      // A lofted arc looks tallest before its world-space apex from the tee.
      // Keep that point with the shot plan so the camera can frame it at address.
      this.teeArcCrown = null;
      if (this.onTee) {
        let steepest = -Infinity;
        for (let i = 0; i < preview.points.length; i += 3) {
          const x = preview.points[i], y = preview.points[i + 1], z = preview.points[i + 2];
          const slope = (y - ball.y - 3) / (8 + Math.hypot(x - ball.x, z - ball.z));
          if (slope > steepest) {
            steepest = slope;
            this.teeArcCrown = { x, y, z };
          }
        }
      }
      const camDist = Math.hypot(preview.landX - this.camera.position.x, preview.landZ - this.camera.position.z);
      const surface = preview.restSurface === 'water' && world.biome.liquid === 'lava' ? 'lava' : preview.restSurface;
      this.rest = { x: preview.restX, z: preview.restZ, water: preview.water, surface };
      this.effects.showAim(preview.points, preview.landX, world.heightAt(preview.landX, preview.landZ), preview.landZ, camDist, preview.roll, this.rest);
      this.previewPts = preview.points.concat(preview.roll);
      if (this.state === 'aim' || this.state === 'swing') this.refreshClubHud();
      // Sky rings hang along the first tee shot the caddie lines up
      if (this.strokes === 0 && this.state === 'aim' && this.round) this.gimmicks.hangRings(preview.points);
      if (this.state === 'aim') {
        this.hud.hideMeter();
        this.hud.setAction('swing', this.fullPower);
        if (!this.hints.swing && !this.blocked) this.showHint();
      }
    }
    this.planDirty = false;
  }

  showHint() {
    if (!this.putting && this.strikeTip) {
      this.hud.demo(null);
      this.hud.hint(this.strikeTip);
      return;
    }
    if (this.putting) {
      if (this.toPin <= 5 && !this.world.lane) {
        this.hud.demo(null);
        this.hud.hint('');
        return;
      }
      this.hud.demo(!this.world.lane && !FINE_POINTER && this.hints.putt < 3 ? 'drag' : null, { high: true });
      // (crazy golf: say it out loud, a few putts a round: this lane is for smashing)
      if (this.world.lane && (this.round?.laneHints || 0) < 3) this.hud.hint('Bank off the rails. Arrows point downhill.');
      else if (!this.hints.putt) this.hud.hint('Arrows run downhill. Release on the pace mark.');
      else this.hud.hint(this.hints.putt < 3 ? (FINE_POINTER ? 'A D to aim · W S for pace' : 'Drag ← → to aim · ↑ ↓ for pace') : '');
    } else {
      if (!this.hints.swing) {
        this.hud.demo(null);
        const aim = FINE_POINTER ? 'A/D to aim · W/S for distance' : 'Drag sideways to aim, up or down for distance.';
        this.hud.hint(aim);
        return;
      }
      this.hud.demo(!FINE_POINTER && this.hints.swing < 3 ? 'drag' : null);
      this.hud.hint(this.hints.swing < 3 ? (FINE_POINTER ? 'A D to aim · W S for distance' : 'Drag ← → to aim · ↑ ↓ for distance') : '');
    }
  }

  // ===========================================================================
  // Swing input
  // ===========================================================================

  /** Tap on the course (not a button). */
  tap(x, y) {
    if (this.paused) return;
    if (this.continueAfterPutt()) return;
    // A mushroom to gather, or a dog to pat?
    if (x !== undefined && ['aim', 'settle', 'result', 'summary', 'cook', 'nabe'].includes(this.state)) {
      if (this.forage.tapAt(x, y) || this.dog.tapAt(x, y)) return;
    }
    // Watching friends from the result card: a tap moves on to the next one
    if (this.state === 'result' && this.spectName) { this.net.spectNext(); this.audio.tap(); return; }
    if (this.state === 'intro' && this.stateTime > 0.5) this.endIntro();
    else if (this.state === 'swing' && !this.putting) this.advanceSwing();
    else if (this.state === 'swing' && this.putting && this.puttLatched) this.releasePutt();
    else if (this.state === 'flight') this.fastForward = true;
    else if (this.state === 'result') this.pressNext();
  }

  cancelDogFocus() {
    this._dogFocusWeight = 0;
    this._dogFocusCancelled = true;
  }

  swingDown() {
    if (this.paused) return;
    if (this.continueAfterPutt()) return;
    if (this.state === 'fishing') { this.fishing.tap(); return; }
    if (this.state === 'intro') { if (this.stateTime > 0.5) this.endIntro(); return; }
    if (this.state === 'flight') { this.fastForward = true; return; }
    if (this.state === 'aim') {
      if (this.shotPlanOpen) { this.toggleShotPlan(); return; }
      this.cancelDogFocus();
      // With friends the first press says READY; the swing waits for GO
      if (!this.net.clearToSwing()) return;
      this.hud.clearCallouts();
      this.net.startSwing();
      this.walkIn = null; // swinging already: the camper is at the ball
      this.coachHeld = null;
      this.dwell = 0;
      if (this.calStale && this.cal) { this.cal.at = 0; this.planDirty = true; }
      if (this.puttCalStale && this.puttCal) { this.puttCal.at = 0; this.planDirty = true; }
      if (this.planDirty) this.updatePlan();
      this.hud.hint('');
      if (this.putting) {
        this.charging = true;
        this.coach = [ 'hold', 0.6 ][this.hints.putt] ?? null;
        this.puttLatched = false;
        this.puttPower = 0;
        this.puttDir = 1;
        this.puttHold = 0;
        this.setState('swing');
        this.hud.setAction('release');
        this.hud.setMeterFlag(this.idealPct, 'release');
        this.hud.setMeterSteps(null);
        this.hud.demo(null);
      } else {
        this.driverRecording = this.club.id === 'driver' && this.camper.imported?.type === 'golfer' ? new DriverRecording(this.camper.look) : null;
        startSwing(this.swing);
        this.lockGrace = 0;
        // First swings are coached: the meter waits for you, then runs slow
        this.coach = [ 'hold', 0.6, 0.8 ][this.hints.swing] ?? null;
        this.setState('swing');
        this.hud.setSwinging(true);
        this.hud.showSwingMeter(this.idealPower, 1 / this.swingTightness());
        this.hud.setMeterSteps(2);
        if (this.idealPower) {
          this.hud.setMeterCaption('');
          this.hud.setMeterFlag(markerToPercent(this.idealPower), 'tap');
          this.hud.setAction('power');
        } else {
          // Full power: the bar fills itself to MAX, no second tap needed.
          // The one tap still to come is already marked, dimmed, on the line
          this.hud.setMeterCaption('');
          this.hud.setMeterAuto(true);
          this.hud.setMeterFlag(markerToPercent(SWING.LINE), 'tap', false, true);
          this.hud.setAction('wait');
        }
        this.hud.demo(null);
        this.audio.tap();
      }
    } else if (this.state === 'swing') {
      if (this.putting) { if (this.puttLatched) this.releasePutt(); } else this.advanceSwing();
    }
  }

  swingUp() {
    if (this.state !== 'swing' || !this.putting || !this.charging || this.puttLatched) return;
    if (this.stateTime < 0.22 || this.puttPower < 12) {
      // A quick tap rather than a hold: keep the bar running and let the
      // next tap play the stroke, so both habits work.
      this.puttLatched = true;
      this.hud.setAction('tap');
      this.hud.setMeterFlag(this.idealPct, 'tap');
      return;
    }
    this.releasePutt();
  }

  releasePutt() {
    if (this.puttStrike) return;
    this.charging = false;
    this.puttLatched = false;
    if (this.camper.look.model === 'golfer') {
      this.puttStrike = { t: 0, dur: .18, power: Math.max(4, this.puttPower), charge: this.puttPower / 100 };
    } else this.hitPutt(Math.max(4, this.puttPower));
  }

  advanceSwing() {
    // Swallow the over-eager tap right after power locks (a double tap, or a
    // tap that arrives as the bar tops out) so it cannot ruin the strike.
    if (this.fullStrike || (this.swing.phase === 'power' && this.fullPower)) return;
    if (this.lockGrace > 0 && !strikeInGoodWindow(this.swing.marker, this.swingTightness())) return;
    const event = swingClick(this.swing);
    if (event) this.handleSwingEvent(event);
  }

  handleSwingEvent(event) {
    if (event.type === 'powerLocked') {
      this.lockGrace = this.steady ? 0.35 : 0.2;
      this.dwell = 0; // steady mode: a fresh pause at the line
      this.audio.powerLock(event.power);
      this.hud.setAction('strike', !this.idealPower);
      this.hud.setMeterCaption('');
      this.hud.setMeterFlag(markerToPercent(SWING.LINE), 'tap');
      this.hud.setMeterSteps(3);
    } else if (event.type === 'strike') {
      const progress = this.clubRig.downProgress ?? 1;
      if (this.camper.imported?.type === 'golfer' && progress < .999) {
        this.fullStrike = { timing: event.timing, progress, theta: this.clubTheta, t: 0 };
      } else this.hitShot(event.timing);
    }
  }

  /**
   * Swiping during a well-struck shot works the ball in the air: sideways
   * bends it, up/down takes spin off or puts it on. Something to do with your
   * thumb while the ball is flying.
   */
  afterTouch(dx, dy) {
    const { ball, shot } = this;
    if (!shot || shot.putt || !shot.shapeable || ball.mode !== 'air' || ball.landed) return;
    const k = (420 / Math.max(320, Math.min(window.innerWidth, 900))) * (this.steady ? 0.6 : 1);
    const side = Math.max(-1.3, Math.min(1.3, shot.bend + dx * 0.0045 * k));
    ball.side += (side - shot.bend) * this.relicMods.spinMul;
    const back = Math.max(-0.6, Math.min(0.9, shot.bite + dy * 0.004 * k));
    ball.back = Math.max(0, ball.back + (back - shot.bite) * this.relicMods.spinMul);
    if (!shot.spinCredited && (side !== shot.bend || back !== shot.bite) && this.relicMods.spinMul > 1) {
      this.triggerOwnedRelic('spinDoctor');
      shot.spinCredited = true;
    }
    shot.bend = side;
    shot.bite = back;
    shot.replan = true;
    if (!shot.shaped) {
      shot.shaped = true;
      this.hud.demo(null);
      if (this.hints.spin < 4) { this.hints.spin += 1; store.set(HINT_KEY, this.hints); }
    }
  }

  // ===========================================================================
  // Hitting
  // ===========================================================================

  beginFlight(wasPutt) {
    const { ball } = this;
    // (where it was, for a Mulligan: the stroke count before this shot, penalties and all)
    this.lastFrom = {
      x: ball.x, z: ball.z, strokes: this.strokes, putts: this.putts, streak: this.round.run.streak,
      holePoints: this.holePoints, roundPoints: this.round.points,
      bonuses: this.bonuses.map(b => ({ ...b })),
      holeLog: { ...this.holeLog },
      pureStreak: this.round.pureStreak || 0,
      roundStats: { ...this.round.stats },
      relicBonusPoints: this.round.run.relicStats.bonusPoints,
      synergyById: { ...this.round.run.relicStats.bySynergy },
      relicById: { ...this.round.run.relicStats.byRelic },
      triggersByRelic: { ...this.round.run.relicStats.triggersByRelic },
      rainTamedHole: this.round.run.rainTamedHole ?? null,
      cocoaPaid: this._cocoaPaidThisHole,
      campFairways: this.camp.stats.fairways || 0,
    };
    this.creditLaunchRelics(wasPutt);
    this.hud.setMulligan(false);
    this.shot = {
      putt: wasPutt,
      closePutt: wasPutt && !this.world.lane && this.toPin <= 5 && !this.net.active,
      fromX: ball.x, fromZ: ball.z,
      fromSurface: this.onTee ? 'tee' : ball.surface,
      toPin: this.toPin,
      treeCalled: false,
      events: [], // (for the room's feed: what the shot did)
      shapeable: false, bend: 0, bite: 0, replan: false, shaped: false,
    };
    this.follow = { t: 0, driver: !wasPutt && this.club.id === 'driver', putt: wasPutt, dirX: this.dirX, dirZ: this.dirZ, x: ball.x, y: ball.y, z: ball.z, kind: this.clubKind(), size: this.clubSize || 1.3 };
    this.hud.setMeterFlag(null);
    this.hud.setMeterSteps(null);
    this.hud.setSwinging(false);
    this.strokes += 1;
    this.round.stats.swings += 1;
    this.updateScoreHud(`SHOT ${this.strokes}`);
    this.hud.hideMeter();
    this.hud.demo(null);
    this.hud.setControlsVisible(false);
    this.effects.hideAim();
    this.effects.beads.hide();
    this.setState('flight');
    this.simAccumulator = 0;
  }

  // The Golden Putter accepts a faster roll at the same impact angle. Slow
  // only a ball that will drop on this step, leaving all misses untouched.
  applyLipForgiveness(ball) {
    const factor = this.relicMods?.lipForgivenessMul;
    if (!(factor > 1) || ball.mode !== 'roll' || ball.cupLock) return;
    const cup = this.world.cup, dx = cup.x - ball.x, dz = cup.z - ball.z;
    if (dx * dx + dz * dz >= cup.r * cup.r) return;
    const speed = Math.hypot(ball.vx, ball.vz);
    if (!speed) return;
    const offset = (ball.vx * dz - ball.vz * dx) / (speed * cup.r);
    const limit = CUP_CAPTURE_SPEED * Math.sqrt(cup.r / CUP_R * Math.max(0, 1 - offset * offset));
    if (speed > limit && speed <= factor * limit) {
      ball.vx /= factor;
      ball.vz /= factor;
      return true;
    }
  }

  previewPutt(dirX, dirZ, speed) {
    if (this.relicMods.lipForgivenessMul === 1) return previewPutt(this.world, this.ball, dirX, dirZ, speed);
    const ball = copyBall(this.ball);
    puttBall(ball, { speed, dirX, dirZ });
    this.applyLipForgiveness(ball);
    const run = simulate(ball, this.world, null, { sample: 0.06, maxTime: 20, onStep: b => this.applyLipForgiveness(b) });
    return { points: run.points, holed: ball.mode === 'holed', endX: ball.x, endZ: ball.z };
  }

  /** Dry-run the shot so the camera knows where the ball will end up. */
  planShot() {
    const b = copyBall(this.ball);
    const events = [];
    let t = 0, landTime = b.landed ? b.time : null;
    while ((b.mode === 'air' || b.mode === 'roll') && t < 40) {
      this.applyLipForgiveness(b);
      stepBall(b, this.world, this.env, SIM_DT, events);
      t += SIM_DT;
      if (landTime === null && b.landed) landTime = b.time;
    }
    return {
      landTime: landTime ?? b.time,
      time: t,
      restX: b.x, restZ: b.z,
      landX: b.landed ? b.landX : b.x, landZ: b.landed ? b.landZ : b.z,
      holed: b.mode === 'holed',
      lipout: events.some((e) => e.type === 'lipout'),
    };
  }

  approachSpinMultiplier(club) {
    return club.id.startsWith('iron') || club.id === 'pw' || club.id === 'sw' ? this.relicMods.spinMul ?? 1 : 1;
  }

  relicLaunch(options) {
    const launch = buildLaunch(options);
    launch.back *= this.approachSpinMultiplier(options.club);
    return launch;
  }

  swingTightness() {
    return (this.coach ? 1 : this.assists.tight * (this.mods?.tight ?? 1) * this.relicMods.tightMul) * (this.steady ? 0.55 : 1);
  }

  hitShot(timing) {
    const { ball } = this;
    // Later in the round the same miss costs more
    const tight = this.swingTightness();
    let strike = strikeFromTiming(Math.max(-1, Math.min(1, timing * tight)), this.club.loft, this.rng);
    // Locked on a mushroom, the meter is forgiving: a tap near the flag counts
    // as on it, and only a truly mistimed strike pushes the ball off the line
    let power = this.swing.power;
    if (this.locked && this.idealPower && Math.abs(power - this.idealPower) <= 10) power = this.idealPower;
    if (this.locked && strike.grade !== 'terrible') strike = { ...strike, yawDeg: 0, sidespinAdd: 0, speedFactor: 1, loftDelta: 0 };
    const launchLie = this.windAdjustedLie(this.dirX, this.dirZ, power);
    const launch = this.relicLaunch({
      club: this.club, power, dirX: this.dirX, dirZ: this.dirZ,
      lie: launchLie, strike, scatter: this.locked ? 0 : this.rng() * 2 - 1, slope: this.slope,
    });
    this.beginFlight(false);
    if (launchLie !== this.lie) this.triggerOwnedRelic('tailwindSail');
    this.shot.spinApproach = this.approachSpinMultiplier(this.club) > 1;
    launchBall(ball, launch);
    this.net.shot({ kind: 'full', x: this.shot.fromX, z: this.shot.fromZ, launch });
    this.plan = this.planShot();
    this.shot.chase = this.plan.landTime > 2.1;
    // A decent strike can be worked in the air
    this.shot.strike = strike;
    this.strikeTip = '';
    if (strike.sidespinAdd && (strike.grade === 'poor' || strike.grade === 'terrible')) {
      this.strikeTip = strike.early
        ? 'Early contact. Let the marker reach the gold band.'
        : 'Late contact. Tap as the marker enters the gold band.';
    }
    this.shot.lockPad = this.locked?.pad || null; // (a locked shot homes in on its mushroom: see updateFlight)
    if (this.driverRecording) this.driverRecording.struck = true;
    this.shot.power = this.swing.power;
    this.shot.shapeable = strike.grade === 'pure' || strike.grade === 'good';

    const pure = strike.grade === 'pure';
    if (pure) {
      this.dog.on('pure'); this.camper.feel('joy', 1.6);
      // Hit-stop: the ball holds on the face for a blink, and the frame jolts
      this.hitStop = 0.08;
      this.rig.addShake(0.05);
    }
    else if (strike.grade === 'terrible') this.camper.feel('oops', 1.6);
    this.audio.strike(this.swing.power, strike.grade, this.club.id, this.lie.id, strike.contact);
    if (pure || (this.onTee && this.relicMods.shockwave)) this.effects.pureStrike(ball.x, ball.y, ball.z, this.dirX, this.dirZ);
    if (this.lie.id === 'bunker') this.effects.sandSpray(ball.x, ball.y, ball.z, this.dirX, this.dirZ, power / 100);
    else this.effects.divot(ball.x, ball.y, ball.z, this.dirX, this.dirZ, this.world.biome[this.lie.id], strike.grade, power / 100, this.world.heightAt);
    this.effects.strikeFlash(ball.x, ball.y, ball.z, pure);
    this.effects.startTrail(pure ? 0xffd84a : 0xffffff, pure || this.relicMods.shockwave);
    this.rig.addShake(pure ? 0.22 : 0.12);
    this.hud.callout(describeStrike(strike), pure ? 'gold' : strike.grade === 'good' ? '' : 'bad');

    const round = this.round;
    if (pure) {
      round.pureStreak += 1;
      this.holeLog.pures += 1;
      round.stats.pures += 1;
      this.award(round.pureStreak > 1 ? `Pure strike ×${round.pureStreak}` : 'Pure strike', 50 * Math.min(5, round.pureStreak), true, this.relicMods.perfectBonusMul);
    } else {
      round.pureStreak = 0;
    }
    if (this.hints.swing < 3) { this.hints.swing += 1; store.set(HINT_KEY, this.hints); }
  }

  hitPutt(power) {
    if (this.world.lane && this.round) this.round.laneHints = (this.round.laneHints || 0) + 1;
    const speed = puttSpeedAt(this.puttMax, power);
    this.beginFlight(true);
    this.putts += 1;
    this.round.stats.putts += 1;
    puttBall(this.ball, { speed, dirX: this.dirX, dirZ: this.dirZ });
    this.net.shot({ kind: 'putt', x: this.shot.fromX, z: this.shot.fromZ, speed, dirX: this.dirX, dirZ: this.dirZ });
    this.plan = this.planShot();
    this.audio.putt(speed);
    const off = (power - this.idealPct) / this.idealPct;
    if (Math.abs(off) < 0.06 && !this.shot.closePutt) this.hud.callout('PERFECT PACE', 'gold small');
    if (this.hints.putt < 3) { this.hints.putt += 1; store.set(HINT_KEY, this.hints); }
  }

  /**
   * The mischief made visible: rain falling on my screen and a cloud over my
   * head (Rain Cloud), my camper swaying and my swing meter shaking (The
   * Wobbles). Cleared at the next hole.
   */
  gags(mods) {
    if (this.myCloud) { this.scene.remove(this.myCloud); this.myCloud = null; }
    this.sky.gloom = mods.rain ? 1 : 0;
    if (mods.rain) {
      this.myCloud = makeRainCloud();
      this.scene.add(this.myCloud);
    }
    this.camper.wobbly = !!mods.wobble;
    this.hud.root.classList.toggle('wobbly', !!mods.wobble);
    this.sky.fogBank = mods.fog ? 1 : 0;
  }

  /**
   * The bounce mushroom the shot should lock on to, if any: ahead, within a
   * few metres of the line the player is aiming, and within the club's reach
   * (with a little spare). { angle, dist, pad } or null.
   */
  padLock() {
    const pads = this.gimmicks?.pads;
    if (!pads?.length) return null;
    if (this.state === 'swing') return this.locked || null; // (held through the swing)
    const { ball } = this;
    const reach = distanceAt(this.club, 100, this.lie.speedFactor) * 1.15;
    let best = null;
    this.padFar = false;
    for (const p of pads) {
      const dx = p.x - ball.x, dz = p.z - ball.z, d = Math.hypot(dx, dz);
      const a = Math.atan2(dz, dx);
      const off = Math.abs(Math.atan2(Math.sin(a - this.aimAngle), Math.cos(a - this.aimAngle)));
      // (aimed at, but the club cannot get there: say so, rather than nothing happening)
      if (d > reach && off < 0.6 && Math.sin(Math.min(off, 1.5)) * d < 7) this.padFar = true;
      if (d < 12 || d > reach) continue;
      // within about 4.5 m of the aim line at the mushroom (more while already locked: it is sticky)
      if (Math.sin(Math.min(off, 1.5)) * d > (this.locked?.pad === p ? 10 : 7) || off > 0.6) continue;
      if (!best || off < best.off) best = { angle: a, dist: d, pad: p, off };
    }
    return best;
  }

  /**
   * A locked shot really lands on the mushroom: the power that brings it down
   * through the cap's height at the mushroom, and the line turned into the
   * wind so the drift carries it on. Kept until the club, lie or ball moves.
   */
  solveLock(lock) {
    const { ball, world } = this;
    const key = `${lock.pad.x},${lock.pad.z}|${this.club.id}|${this.lie.id}|${ball.x.toFixed(1)},${ball.z.toFixed(1)}`;
    if (this.lockSolve?.key !== key) {
      let angle = lock.angle, power = null;
      const atY = lock.pad.top + 0.2;
      for (let i = 0; i < 3; i++) {
        const dx = Math.cos(angle), dz = Math.sin(angle);
        const slope = slopeAlong(world, ball, dx, dz);
        const o = { club: this.club, lie: this.lie, dirX: dx, dirZ: dz, slope, env: this.env, atY };
        power = powerForCarry(world, ball, { ...o, want: lock.dist, book: powerFor(this.club, lock.dist, this.lie.speedFactor) });
        if (power === null) break;
        const at = carryPoint(world, ball, { ...o, power });
        // sideways miss (+ left of the line to the mushroom), turned back the other way
        const ux = Math.cos(lock.angle), uz = Math.sin(lock.angle);
        const side = (at.x - lock.pad.x) * -uz + (at.z - lock.pad.z) * ux;
        angle -= Math.atan2(side, lock.dist);
      }
      this.lockSolve = { key, angle, power };
    }
    lock.power = this.lockSolve.power;
    this.dirX = Math.cos(this.lockSolve.angle); this.dirZ = Math.sin(this.lockSolve.angle);
  }

  /** The meter reading along (dirX, dirZ) that gets the ball furthest round the lane (or in). */
  lanePace(dirX, dirZ, read) {
    const { ball, world } = this;
    const key = `${ball.x.toFixed(1)},${ball.z.toFixed(1)}|${Math.round(this.aimAngle * 40)}`;
    if (this.paceCache?.key === key) return this.paceCache.pct;
    const pts = world.lane.pts, total = pathLength(pts);
    let best = null;
    for (const k of [1, 1.35, 1.75, 2.3, 3]) {
      const pct = Math.min(96, read * k);
      const pv = this.previewPutt(dirX, dirZ, puttSpeedAt(this.puttMax, pct));
      const left = pv.holed ? -1 : total - pathInfo(pts, pv.endX, pv.endZ).along + Math.hypot(pv.endX - world.cup.x, pv.endZ - world.cup.z) * 0.3;
      if (!best || left < best.left - 0.5) best = { pct, left };
      if (pct >= 96) break;
    }
    this.paceCache = { key, pct: best.pct };
    return best.pct;
  }

  windAdjustedLie(dirX, dirZ, power) {
    if (!this.round?.run?.relics.includes('tailwindSail')) return this.lie;
    const along = this.env.windX * dirX + this.env.windZ * dirZ;
    const speed = speedAt(this.club, power);
    if (along <= 2 || speed <= 0) return this.lie;
    // Convert mph to yards/sec and add 35% of the following wind to launch speed.
    return { ...this.lie, speedFactor: this.lie.speedFactor + 0.35 * along * (1760 / 3600) / speed };
  }

  /** This hole's cards and perk, applied to a lie: rough and sand may cost half. */
  perkLie(lie) {
    const p = this.mods;
    let sf = lie.speedFactor;
    if (lie.id === 'rough' || lie.id === 'bunker') sf = 1 - (1 - sf) * (this.relicMods?.liePenaltyMul ?? 1);
    if (p?.lieHalf && sf < 1) sf = 1 - (1 - sf) * 0.5;
    if (p?.power && p.power !== 1) sf *= p.power; // (the Rocket Ball)
    if (lie.id === 'bunker' && this.round?.run?.relics.includes('bunkerRocket')) sf *= 1.12;
    sf *= this.relicMods?.powerMul ?? 1;
    return sf === lie.speedFactor ? lie : { ...lie, speedFactor: sf };
  }

  awardOwnedRelic(id, points) {
    const run = this.round.run;
    if (!run.relics.includes(id)) return false;
    this.award(RELICS[id].label, points, true);
    recordRelicTrigger(run, id, points);
    return true;
  }

  triggerOwnedRelic(id) {
    const run = this.round.run;
    if (run.relics.includes(id)) recordRelicTrigger(run, id, 0);
  }

  creditLaunchRelics(putt) {
    const run = this.round.run;
    const weather = this.weather.getState();
    if (this.relicMods.wetImmune && run.rainTamedHole !== this.round.index &&
        (weather.wetness > 0 || weather.kind === 'rain' || weather.kind === 'storm' || this.mods?.rain)) {
      this.triggerOwnedRelic('rainTamer');
      run.rainTamedHole = this.round.index;
    }
    if (putt) {
      this.triggerOwnedRelic('goldenPutter');
      return;
    }
    this.triggerOwnedRelic('glassCannon');
    this.triggerOwnedRelic('moonStone');
    this.triggerOwnedRelic('steadyGlove');
    if (!this.coach) this.triggerOwnedRelic('sweetSpot');
    if (this.lie.id === 'rough' || this.lie.id === 'bunker') this.triggerOwnedRelic('sandMaster');
    if (this.onTee) this.triggerOwnedRelic('featherTee');
    this.triggerOwnedRelic('albatrossFeather');
    const wind = this.world.spec.wind;
    if (Math.hypot(wind.x * weather.windMul + weather.gustX, wind.z * weather.windMul + weather.gustZ) >= 5)
      this.triggerOwnedRelic('windWhisperer');
    if (this.slope > 0.025 * this.relicMods.uphillPenaltyMul) this.triggerOwnedRelic('uphillGoat');
  }

  creditStartBonus(total) {
    const mods = this.relicMods;
    for (const [id, points] of Object.entries(mods.bonusByRelic)) {
      this.creditRelic(id, points);
    }
    for (const [id, points] of Object.entries(mods.bonusBySynergy ?? {})) this.creditSynergy(id, points);
    this.creditRelic('luckyCollar', total - mods.bonusPts);
  }

  creditSynergy(id, points) {
    if (!points) return;
    this.round.run.relicStats.bonusPoints += points;
    const totals = this.round.run.relicStats.bySynergy ??= {};
    totals[id] = (totals[id] || 0) + points;
  }

  creditRelic(id, points) {
    if (!points) return;
    const run = this.round.run;
    if (id === 'luckyCollar') {
      const stats = run.relicStats;
      const previous = stats.byRelic.luckyCollar || 0;
      run.collarStarsAtHoleStart ??= previous;
      if (previous > run.collarStarsAtHoleStart) {
        stats.byRelic.luckyCollar = previous + points;
        stats.bonusPoints += points;
        return;
      }
    }
    recordRelicTrigger(run, id, points);
  }

  /** Add points; `now` pops it on screen immediately. */
  award(label, points, now = false, relicMultiplier = 1) {
    const baseAward = Math.round(points * this.dog.getTreatBuff().starBonusMul);
    const synergyAward = Math.round(points * relicMultiplier * this.dog.getTreatBuff().starBonusMul);
    this.creditSynergy('laserSight', synergyAward - baseAward);
    points = Math.round(points * relicMultiplier * (this.relicMods?.bonusPtsMul ?? 1) * this.dog.getTreatBuff().starBonusMul);
    this.creditRelic('luckyCollar', points - synergyAward);
    this.bonuses.push({ label, points });
    this.holePoints += points;
    this.round.points += points;
    this.hud.setPoints(this.round.points, true);
    if (now) {
      this.hud.callout(`+${points}`, 'pts');
      this.audio.reward(this.bonuses.length);
    }
  }

  // ===========================================================================
  // Flight
  // ===========================================================================

  updateFlight(dt) {
    const { ball, world, plan, shot } = this;
    if (!shot.putt && !shot.overWater && ball.mode === 'air' && ball.time >= (shot.nextWaterRead || 0)) {
      shot.nextWaterRead = ball.time + .12;
      shot.overWater = world.surfaceAt(ball.x, ball.z) === 'water';
    }

    // Drama: slow the last moment of a putt that is going to scare the hole
    let scale = 1;
    const cupDist = Math.hypot(world.cup.x - ball.x, world.cup.z - ball.z);
    if (this.fastForward) scale = ball.mode === 'air' ? 1.8 : 3;
    else if (shot.putt && cupDist < .65 && cupDist > .18) scale = .82;
    // A long roll speeds itself up: nobody should stand watching a ball crawl
    else if (ball.mode === 'roll' && ball.time > 6) scale = 2.5;
    this.timeScale += (scale - this.timeScale) * Math.min(1, dt * 10);
    // ...and a long flight says it can be hurried
    if (this.stateTime > 4 && !shot.closePutt && !shot.ffHinted && !this.fastForward) { shot.ffHinted = true; this.hud.hint('Tap to speed it up ⏩'); }

    // (a pure strike holds the ball on the face for a moment first)
    if (this.hitStop > 0) {
      this.heldImpactFrame = true;
      this.hitStop = Math.max(0, this.hitStop - dt);
      return;
    }
    if (!shot.shapeHintShown && shot.shapeable && shot.chase && !shot.shaped &&
        this.hints.spin < 4 && ball.time >= 0.5 && ball.mode === 'air' && !ball.landed) {
      shot.shapeHintShown = true;
      this.hud.demo('shape', { low: true });
    }
    this.simAccumulator += dt * this.timeScale;
    this.events.length = 0;
    let steps = 0;
    while (this.simAccumulator >= SIM_DT && steps < 40 && (ball.mode === 'air' || ball.mode === 'roll')) {
      const softenedLip = this.applyLipForgiveness(ball);
      stepBall(ball, world, this.env, SIM_DT, this.events, softenedLip);
      if (softenedLip && ball.mode === 'holed') {
        this.round.run.relicStats.lipSaves++;
        this.hud.callout('GOLDEN PUTTER · LIP SAVE!', 'small keep');
      }
      // Off a friend's head, or into a friend's ball: a new flight, so a new plan
      if (this.net.bonkCheck(ball, null, null, this.shot.putt)) { this.plan = this.planShot(); this.shot.events.push('bonk'); }
      if (this.net.knockCheck(ball)) { this.plan = this.planShot(); this.shot.events.push('knock'); }
      // A shot locked on a mushroom homes in as it comes down near it: a near
      // miss (a tap a hair early or late on the meter) still finds the cap
      const lp = this.shot.lockPad;
      if (lp && ball.mode === 'air' && ball.vy < 0 && ball.y > lp.top) {
        const hx = lp.x - ball.x, hz = lp.z - ball.z, hd = Math.hypot(hx, hz);
        if (hd < 12 && hd > 0.2) {
          // sideways only (across the ball's path): pulled along it, a short
          // ball would speed up and sail over the cap
          const vh = Math.hypot(ball.vx, ball.vz) || 1, px = -ball.vz / vh, pz = ball.vx / vh;
          const side = hx * px + hz * pz;
          const pull = Math.sign(side) * Math.min(Math.abs(side), 2.5) * 12 * SIM_DT;
          ball.vx += px * pull;
          ball.vz += pz * pull;
        }
      }
      // A ball coming down onto a mushroom's cap springs off it there (not on the grass beneath)
      if (ball.mode === 'air' && ball.vy < 0 && this.gimmicks.pads.length && !this.shot.putt) {
        const pad = this.gimmicks.padAt(ball.x, ball.z);
        // (a shot locked on this one is caught a little above the cap: the lock-on is generous)
        const catchAt = pad === this.shot.lockPad ? 1.6 : 0.15;
        if (pad && ball.y <= pad.top + catchAt && ball.y > pad.top - 1.2) { this.boing({ type: 'land' }); this.plan = this.planShot(); }
      }
      this.simAccumulator -= SIM_DT;
      steps++;
      if (this.gimmicks.rings.length) this.checkRings(); // every step: a fast ball must not skip a hoop
    }

    // A ball that will not stop rolling (a steep bowl, a seam in the grid)
    // must never hold the hole hostage: after a while it is simply down
    if (ball.mode === 'roll' && ball.time > 22) {
      ball.vx = ball.vz = ball.vy = 0;
      ball.mode = 'rest';
      this.events.push({ type: 'rest', x: ball.x, y: ball.y, z: ball.z, surface: ball.surface });
    }
    if (shot.replan && ball.mode === 'air') {
      shot.replan = false;
      this.plan = this.planShot();
    }
    if (!shot.putt) {
      // Live yardage: the number climbing is half the fun of a good drive
      let sub = this.strikeTip ? (shot.strike?.early ? 'EARLY · TAP LATER' : 'LATE · TAP SOONER') : '';
      if (shot.shaped) {
        const b = Math.round(Math.abs(shot.bend) / 1.3 * 100);
        const parts = [];
        if (b >= 5) parts.push(shot.bend < 0 ? `↶ DRAW ${b}%` : `FADE ${b}% ↷`);
        if (Math.abs(shot.bite) > 0.08) parts.push(shot.bite > 0 ? 'BACKSPIN' : 'RUN');
        sub = parts.join(' · ');
      } else if (shot.shapeable && ball.mode === 'air' && !ball.landed) {
        sub = 'SWIPE TO SHAPE';
      }
      if (ball.landed) {
        const carry = Math.round(Math.hypot(ball.landX - shot.fromX, ball.landZ - shot.fromZ));
        const run = Math.round(Math.hypot(ball.x - ball.landX, ball.z - ball.landZ));
        sub = run ? `${carry}y CARRY · ${run}y RUN` : `${carry}y CARRY`;
      }
      this.hud.setCarry(`${Math.round(Math.hypot(ball.x - shot.fromX, ball.z - shot.fromZ))}y`, sub);
    }

    if (ball.mode === 'roll') {
      this.audio.roll(Math.hypot(ball.vx, ball.vz), ball.surface);
      if (this.weather.getState().wetness > 0.3 && this.time >= (this.nextWetSpray || 0)) {
        this.effects.wetSpray(ball.x, ball.y, ball.z, ball.vx, ball.vz);
        this.nextWetSpray = this.time + 0.12;
      }
    }
    for (const e of this.events) this.handleBallEvent(e);
    if (this.state !== 'flight') return;

    // Keep the native stroke visible through contact and its first follow-through.
    const showStroke = this.camper.presentationScale && ball.time < (shot.putt ? .3 : .5);
    if (!shot.putt && this.stateTime < 0.45 && this.follow) {
      this.aimCamera(this.follow);
    } else if (shot.closePutt && cupDist <= 6) {
      // Keep the composed address view through the roll. The player sees the
      // golfer, the ball crossing the lip, and the response in the same shot.
      this.rig.stiffness = 7;
    } else if (showStroke) {
      this.rig.stiffness = 3;
    } else if (shot.putt) {
      // Walk in behind the ball as it tracks toward the hole
      const d = cupDist || 1;
      // (no controls on screen now, so frame the ball lower)
      this.rig.putt(ball, (world.cup.x - ball.x) / d, (world.cup.z - ball.z) / d, Math.max(1.2, cupDist), 0.9 + cupDist * 0.07);
      this.rig.stiffness = 2.2;
    } else if (shot.chase && ball.time < 0.32 && ball.mode === 'air') {
      // A beat on the strike: hold where we are and watch it leave the face,
      // rather than sweep through the golfer's head into the chase
      this.rig.watch(ball, 0.05);
      this.rig.stiffness = 3;
    } else if (shot.chase && Math.hypot(plan.landX - shot.fromX, plan.landZ - shot.fromZ) < (this.club.loft >= 40 ? 120 : 85) && ball.mode === 'air' && !ball.landed) {
      this.rig.approach(ball, plan);
    } else if (shot.chase) {
      if (ball.time > plan.landTime - 1.05 || ball.mode !== 'air') {
        this.rig.landing(ball, plan, shot.fromX, shot.fromZ, dt);
      } else {
        this.rig.chase(ball, dt);
      }
    } else {
      this.rig.watch(ball, 0.1);
    }
  }

  /** Mushrooms: anything that touches down on one springs away. */
  boing(e) {
    const { ball, shot } = this;
    if (shot.putt || (e.type !== 'land' && e.type !== 'bounce' && e.type !== 'roll')) return;
    const pad = this.gimmicks.padAt(ball.x, ball.z);
    if (!pad) return;
    this.gimmicks.bouncePad(pad);
    const speed = Math.hypot(ball.vx, ball.vz);
    const k = speed > 0.5 ? Math.max(1, 9 / speed) : 0; // always leaves with some pace
    ball.vx *= k; ball.vz *= k;
    if (!k) { ball.vx = this.dirX * 9; ball.vz = this.dirZ * 9; }
    ball.vy = 13;
    ball.y = Math.max(ball.y, pad.top + 0.1);
    ball.mode = 'air';
    shot.replan = true;
    this.hud.callout('BOING!', 'gold');
    this.dog.on('boing');
    this.camper.feel('joy', 1.5);
    this.award('Mushroom bounce', 100, true);
    this.audio.bounce(18, 'green');
    this.effects.puff(ball.x, ball.y, ball.z, 'green', 1.4);
  }

  /** Sky rings: points for each, more for a run, and a kick of speed for all three. */
  checkRings() {
    const { ball, shot } = this;
    if (shot.putt || ball.mode !== 'air') return;
    const magnet = this.round.run.relics.includes('ringMagnet');
    const hits = this.gimmicks.ringsHit(ball);
    if (magnet) {
      // Gimmicks uses a 3.6-yard hoop and 0.3 yards of capture tolerance.
      for (const ring of this.gimmicks.rings) {
        if (!ring.hit && Math.hypot(ball.x - ring.p.x, ball.y - ring.p.y, ball.z - ring.p.z) < 3.9 * 1.35) {
          ring.hit = true;
          hits.push(ring);
        }
      }
      if (hits.length) this.gimmicks.highlightRings();
    }
    for (const ring of hits) {
      shot.rings = (shot.rings || 0) + 1;
      this.hud.callout(shot.rings > 1 ? `RING ×${shot.rings}` : 'RING!', 'gold small');
      this.dog.on('ring');
      this.camper.feel('joy', 1.2);
      const base = 150 * shot.rings;
      this.award(`Sky ring ×${shot.rings}`, magnet ? base * 1.5 : base, true);
      this.effects.strikeFlash(ring.p.x, ring.p.y, ring.p.z, true);
      const complete = this.gimmicks.ringsDone && ring === hits[hits.length - 1];
      if (magnet) recordRelicTrigger(this.round.run, 'ringMagnet', (base + (complete ? 500 : 0)) * 0.5);
      if (complete) {
        ball.vx *= 1.06; ball.vz *= 1.06;
        shot.replan = true;
        this.hud.callout('RING MASTER!', 'gold');
        this.award('All three rings', magnet ? 750 : 500, true);
        this.audio.fanfare(2);
      }
    }
  }

  tryWaterSkip(e) {
    const { ball, world, relicMods } = this;
    if (!relicMods.waterSkip || this.waterSkipUsed || world.biome.liquid === 'lava') return false;
    this.waterSkipUsed = true;
    this.round.run.waterAttemptHole = this.round.index;
    if (this.rng() >= relicMods.waterSkipChance) {
      this.saveRoundProgress();
      return false;
    }
    bounceOffWater(ball, e.y, BALL_R);
    this.triggerOwnedRelic('bouncyCork');
    this.round.run.relicStats.waterSkips++;
    this.saveRoundProgress();
    this.plan = this.planShot();
    if (this.audio.skip) this.audio.skip(1);
    else this.audio.bounce(8, 'fairway');
    this.hud.callout('CORK SKIP!', 'gold');
    return true;
  }

  handleBallEvent(e) {
    const fx = this.effects;
    this.boing(e);
    this.shot?.events?.push(e.type);
    if (e.type === 'land' && this.shot.fromSurface === 'tee' && !this.shot.bull) {
      this.shot.bull = true;
      const hit = this.gimmicks.bullseye(e.x, e.z);
      if (hit) {
        this.hud.callout(hit === 3 ? 'BULLSEYE!' : hit === 2 ? 'ON TARGET' : 'TARGET', hit === 3 ? 'gold' : 'gold small');
        this.award(hit === 3 ? 'Bullseye' : 'On the target', [0, 100, 250, 500][hit], true);
        if (hit === 3) this.audio.fanfare(2);
      }
    }
    switch (e.type) {
      case 'land':
        if (this.shot.overWater && e.surface === 'green') {
          this.shot.reaction = this.arrivalReaction = 'carry';
          this.camper.feel('cheeky', 1.2);
        }
        if (this.hints.spin < 4) this.hud.demo(null);
        fx.puff(e.x, e.y, e.z, e.surface, Math.min(1.6, e.speed / 18), true);
        this.audio.bounce(e.speed * 0.5, e.surface);
        break;
      case 'bounce':
        if (this.shot.spinApproach && !this.shot.spinCredited && e.surface === 'green' &&
            this.ball.back > 0 && this.shot.events.length === 2 && this.shot.events[0] === 'land') {
          this.triggerOwnedRelic('spinDoctor');
          this.shot.spinCredited = true;
        }
        fx.puff(e.x, e.y, e.z, e.surface, Math.min(1, e.speed / 12));
        this.audio.bounce(e.speed, e.surface);
        break;
      case 'tree':
        if (this.awardOwnedRelic('ricochetBark', 250)) {
          const b = this.ball;
          const heading = Math.atan2(b.vz, b.vx);
          const target = Math.atan2(this.world.cup.z - e.z, this.world.cup.x - e.x);
          const delta = Math.atan2(Math.sin(target - heading), Math.cos(target - heading));
          const turned = heading + delta * 0.4;
          const speed = Math.hypot(b.vx, b.vz);
          b.vx = Math.cos(turned) * speed;
          b.vz = Math.sin(turned) * speed;
          this.shot.replan = true;
        }
        this.audio.tree();
        fx.puff(e.x, e.y, e.z, 'rough', 1.2);
        if (!this.shot.treeCalled) { this.hud.callout('TIMBER!', 'bad small'); this.shot.treeCalled = true; }
        break;
      case 'roof':
        // A cave's roof: a clonk, a puff of grit, and the bats are not pleased
        this.audio.tree();
        fx.puff(e.x, e.y, e.z, 'bunker', 1.2);
        if (!this.shot.roofCalled) { this.hud.callout('CLONK! MIND THE ROOF', 'bad small'); this.shot.roofCalled = true; }
        break;
      case 'wall':
        // Off the rail: a crazy-golf clack
        this.audio.bounce(Math.min(8, e.speed * 2), 'wall');
        break;
      case 'lipout':
        this.shot.reaction = 'rim';
        this.shot.rimTime = this.time;
        this.audio.lipOut();
        this.hud.callout('LIP OUT!', 'bad');
        break;
      case 'splash':
        fx.waterSplash(e.x, e.y, e.z, e.speed);
        if (this.tryWaterSkip(e)) break;
        this.shot.reaction = this.arrivalReaction = 'splash';
        this.audio.splash();
        this.reportShot('water');
        this.dog.on('splash');
        this.camper.feel('oops', 2.5);
        this.penalty(this.world.biome.liquid === 'lava' ? 'LAVA' : 'WATER');
        break;
      case 'oob':
        this.reportShot('oob');
        this.penalty('OUT OF BOUNDS');
        break;
      case 'holed':
        this.reportShot('holed');
        this.holed(e);
        break;
      case 'rest':
        this.reportShot('rest');
        this.atRest();
        break;
      default:
        break;
    }
  }

  /**
   * A friend's ball ran into mine while I was lining up: it rolls away (or
   * in!) at speed v, and no stroke is counted. Returns false if I was busy
   * (mid-swing): the knock is ignored here and my next shot puts it right.
   */
  knocked(vx, vz, by) {
    if (this.state !== 'aim' || this.paused || this.walkIn) return false;
    const { ball } = this;
    const speed = Math.hypot(vx, vz);
    if (!(speed > 0.05)) return false;
    this.shot = {
      putt: true, knocked: true, gimme: true, reported: true, by,
      fromX: ball.x, fromZ: ball.z, fromSurface: ball.surface, toPin: this.toPin, treeCalled: false, events: [],
      shapeable: false, bend: 0, bite: 0, replan: false, shaped: false,
    };
    this.follow = { t: 0, putt: true, dirX: vx / speed, dirZ: vz / speed, x: ball.x, y: ball.y, z: ball.z, kind: 'putter', size: this.clubSize || 1.3 };
    this.hud.setMeterFlag(null);
    this.hud.hideMeter();
    this.hud.demo(null);
    this.hud.setControlsVisible(false);
    this.effects.hideAim();
    this.effects.beads.hide();
    puttBall(ball, { speed, dirX: vx / speed, dirZ: vz / speed });
    this.plan = this.planShot();
    this.setState('flight');
    this.simAccumulator = 0;
    this.hud.callout(`🎱 KNOCKED BY ${by.toUpperCase()}!`, 'bad');
    this.camper.feel('oops', 2);
    this.audio.bounce(6, 'green');
    return true;
  }

  /** Tabi's shop, over the result card. */
  openShop() {
    const { items, targets } = this.net.shopStock();
    this.cardOpen = true; // (keep the result card from tucking away under it)
    this.hud.showShop({
      points: this.round.points, items: items.filter(item => !item.soloOnly || !this.round.net), targets,
      onBuy: (id, to) => {
        if (CARDS[id]?.soloOnly && this.round.net) return false;
        if (!this.net.buy(id, to)) return false;
        if (id === 'relicReroll' || id === 'mysteryRelic') {
          // NetPlay queued this purchase for the next hole. Both effects resolve now.
          this.round.shopNext.pop();
          if (id === 'relicReroll') this.round.run.rerolls = (this.round.run.rerolls ?? 1) + 2;
          else {
            this.round.mysteryDraft = { scheduled: this.round.pendingDraft != null };
            this.round.pendingDraft ??= this.round.index - 1;
            this.nextHole = null;
            this.openRelicDraft(() => this.dip(() => this.startHole()));
          }
        }
        if (id === 'treatbag') this.round.run.treats += CARDS[id].treats;
        this.saveRoundProgress();
        return true;
      },
      onClose: () => { const btn = this.hud.layer.querySelector('.shop-btn b'); if (btn) btn.textContent = `★ ${this.round.points.toLocaleString()}`; },
    });
    this.audio.tap();
  }

  /** A Mulligan (from Tabi's shop): the last shot never happened. */
  takeMulligan() {
    const f = this.lastFrom;
    if (this.state !== 'aim' || !f || !(this.mulligans > 0)) return;
    this.mulligans -= 1;
    const freeUndo = this.cardMulligans <= 0;
    if (freeUndo) {
      this.round.run.mulligansUsed++;
      this.round.run.relicStats.mulligansSaved++;
    } else this.cardMulligans--;
    if (f.synergyById) this.round.run.relicStats.bySynergy = { ...f.synergyById };
    if (f.relicById) this.round.run.relicStats.byRelic = { ...f.relicById };
    if (f.triggersByRelic) {
      this.round.run.relicStats.triggersByRelic = { ...f.triggersByRelic };
      this.round.run.rainTamedHole = f.rainTamedHole;
    }
    const run = this.round.run;
    if (f.cocoaPaid === false && this._cocoaPaidThisHole) {
      delete run.cocoaHole;
      this._cocoaPaidThisHole = false;
    }
    const featherUndo = run.relics.includes('albatrossFeather') && !run.featherUndoUsed;
    if (freeUndo) {
      this.triggerOwnedRelic(featherUndo ? 'albatrossFeather' : 'mulliganPocket');
      if (featherUndo) run.featherUndoUsed = true;
    }
    if (f.relicBonusPoints != null) this.round.run.relicStats.bonusPoints = f.relicBonusPoints;
    this.round.run.streak = f.streak;
    if (typeof f.holePoints === 'number') this.holePoints = f.holePoints;
    if (typeof f.roundPoints === 'number') { this.round.points = f.roundPoints; this.hud.setPoints(this.round.points); }
    if (Array.isArray(f.bonuses)) this.bonuses = f.bonuses.map(b => ({ ...b }));
    if (f.holeLog) this.holeLog = { ...f.holeLog };
    if (typeof f.pureStreak === 'number') this.round.pureStreak = f.pureStreak;
    if (f.roundStats) this.round.stats = { ...f.roundStats };
    if (typeof f.campFairways === 'number' && this.camp.stats.fairways > f.campFairways) {
      this.camp.stats.fairways = f.campFairways;
      store.set(CAMP_KEY, this.camp);
    }
    this.lastFrom = null;
    this.strokes = f.strokes;
    this.putts = f.putts;
    placeBall(this.ball, this.world, f.x, f.z);
    this.audio.whoosh();
    this.updateScoreHud();
    this.beginAim();
    const pocket = !featherUndo && run.relics.includes('mulliganPocket');
    this.hud.callout(freeUndo ? (pocket ? 'MULLIGAN POCKET · FREE UNDO!' : 'FREE RELIC UNDO!') : '↩️ MULLIGAN!', 'small');
  }

  /** Tell the room what my shot did, if it was anything worth hearing (once a shot). */
  reportShot(mode) {
    const { shot, ball, world } = this;
    if (shot?.fromSurface === 'tee' && !shot.knocked && !shot.streakCounted) {
      shot.streakCounted = true;
      this.round.run.streak = nextFairwayStreak(this.round.run.streak, mode === 'rest' && ball.surface === 'fairway');
    }
    if (!shot || shot.reported || !this.net.active) return;
    shot.reported = true;
    const h = classify({
      putt: shot.putt, fromSurface: shot.fromSurface, fromX: shot.fromX, fromZ: shot.fromZ,
      cupX: world.cup.x, cupZ: world.cup.z, mode, surface: ball.surface, x: ball.x, z: ball.z,
      events: shot.events, strokes: this.strokes, par: world.spec.par, lane: !!world.spec.green.channel,
    });
    if (h) this.net.happen(h);
  }

  penalty(label) {
    this.effects.endTrail();
    this.camper.feel('oops', 2.2);
    this.round.pureStreak = 0;
    this.holeLog.dirty = true;
    this.hud.setCarry(null);
    this.hud.callout(label, 'bad');
    this.ballMesh.visible = this.blob.visible = false;
    this.setState('settle');
    if (label === 'WATER') {
      // Water gives one chance to fish the ball out before the stroke is added
      this.settleFor = 0.9;
      this.afterSettle = () => this.goFishing();
    } else {
      this.takePenalty();
    }
  }

  /** The fishing minigame: hook the sinking ball and the penalty is forgiven. */
  goFishing() {
    const a = this.audio;
    this.setState('fishing');
    this.hud.setControlsVisible(false); // (the club and swing button come back with the ball)
    // Lose two balls running and the third trip is the
    // golden ball: catch it and those two strokes come back as well, so the
    // water has cost nothing. It can never give back more than it took.
    const round = this.round;
    round.stats.waters = (round.stats.waters || 0) + 1;
    const mode = (round.waterLost || 0) >= 2 ? 'gold' : 'rescue';
    this.fishing.start({
      mode,
      level: this.assists.level,
      sounds: {
        drop: () => a.whoosh(),
        hooked: () => a.tap(),
        catch: () => { a.reward(4); a.vibrate?.(30); },
        fish: () => a.reward(0),
        miss: () => a.penalty(),
      },
      onDone: (result) => {
        if (this.hints.fish < 6) { this.hints.fish += 1; store.set(HINT_KEY, this.hints); }
        this.setState('settle');
        // Only balls lost in a row count toward the golden one
        round.waterLost = result === 'ball' || mode === 'gold' ? 0 : (round.waterLost || 0) + 1;
        // Every fish in the basket is dinner later
        const caught = this.fishing.caught;
        if (caught) {
          this.round.fish = (this.round.fish || 0) + caught;
          this.round.fishTotal = (this.round.fishTotal || 0) + caught;
          this.dog.on('fish');
          this.camper.feel('joy', 2);
          this.earn('fish', caught);
          this.hud.callout(caught > 1 ? `${caught} FISH!` : 'A FISH!', 'small');
          this.award(caught > 1 ? `Caught ${caught} fish` : 'Caught a fish', 50 * caught, true);
          this.net.happen({ k: 'fish', v: caught });
        }
        if (result === 'gold') {
          // The golden ball: no stroke this time, and the last two are refunded
          this.round.gold = (this.round.gold || 0) + 1;
          this.earn('gold');
          this.round.stats.fished = (this.round.stats.fished || 0) + 1;
          this.hud.callout('GOLDEN BALL!', 'gold');
          this.hud.callout('3 STROKES SAVED', 'gold small');
          this.award('Golden ball', 1000, true);
          this.audio.fanfare?.(2);
          this.updateScoreHud();
          this.dropBall(1.6);
        } else if (result === 'ball') {
          this.round.stats.fished = (this.round.stats.fished || 0) + 1;
          this.hud.callout('SAVED!', 'gold');
          this.hud.callout('NO PENALTY', 'gold small');
          this.award('Fished it out', 150, true);
          this.dropBall(1.1);
        } else {
          this.takePenalty();
        }
      },
    });
  }

  takePenalty() {
    this.strokes += 1;
    this.hud.callout('+1 PENALTY', 'bad small');
    this.audio.penalty();
    this.updateScoreHud();
    this.dropBall(1.5);
  }

  /** Back on dry land after a hazard, once the callouts have had their moment. */
  dropBall(wait) {
    this.setState('settle');
    this.settleFor = wait;
    this.afterSettle = () => {
      const { ball, world, shot } = this;
      // Drop a touch back from where it last crossed dry land
      let x = ball.dryX, z = ball.dryZ;
      const dx = shot.fromX - x, dz = shot.fromZ - z;
      const d = Math.hypot(dx, dz);
      if (d > 3) { x += (dx / d) * 2; z += (dz / d) * 2; }
      if (world.surfaceAt(x, z) === 'water') { x = shot.fromX; z = shot.fromZ; }
      placeBall(ball, world, x, z);
      this.ballMesh.visible = this.blob.visible = true;
      if (!this.pickUpIfDone()) this.beginAim();
    };
  }

  /** Too many strokes: concede the hole so a bad one never stalls the round. */
  pickUpIfDone() {
    const limit = this.world.spec.par + 5;
    if (this.strokes < limit) return false;
    this.strokes = limit;
    this.hud.callout('PICKED UP', 'bad');
    this.finishHole();
    return true;
  }

  atRest() {
    const { ball, world, shot, round } = this;
    this.effects.endTrail();
    const toPin = Math.hypot(world.cup.x - ball.x, world.cup.z - ball.z);
    // Knocked by a friend's ball: no stroke, no fuss, line it up again
    if (shot.knocked) { this.hud.callout(`${feet(toPin)} ft left`, 'small'); this.beginAim(); return; }
    const carried = Math.hypot(ball.x - shot.fromX, ball.z - shot.fromZ);
    if (this.strokes === 1) this.holeLog.teeToPin = toPin; // the par-3 contest
    const surface = ball.surface;
    if (shot.fromSurface === 'bunker' && surface === 'green') this.awardOwnedRelic('bunkerRocket', 300);
    const par = world.spec.par;

    if (shot.putt) {
      if (toPin < this.assists.gimme) {
        // Conceded: knock it in without making the player line up a six-incher
        this.strokes += 1;
        this.putts += 1;
        round.stats.putts += 1;
        this.shot.gimme = true;
        this.hud.callout('TAP-IN', 'small');
        const d = toPin || 1;
        puttBall(ball, { speed: 1.1, dirX: (world.cup.x - ball.x) / d, dirZ: (world.cup.z - ball.z) / d });
        this.plan = this.planShot();
        this.updateScoreHud();
        return;
      }
      const ux = (world.cup.x - shot.fromX) / Math.max(.01, shot.toPin);
      const uz = (world.cup.z - shot.fromZ) / Math.max(.01, shot.toPin);
      const beyond = (ball.x-world.cup.x)*ux + (ball.z-world.cup.z)*uz;
      const miss = Math.abs(beyond) < toPin * .65 ? 'Missed the line' : beyond > 0 ? 'Rolled past' : 'Finished short';
      shot.reaction ??= 'miss';
      this.hud.callout(`${miss} · ${feet(toPin)} ft left`, 'small');
      if (shot.toPin > 8 && toPin < 1.2) this.award('Great lag putt', 100, true);
    } else {
      if (shot.fromSurface === 'tee' && par > 3) {
        round.stats.fairwayChances += 1;
        round.stats.longestDrive = Math.max(round.stats.longestDrive, Math.round(carried));
        this.holeLog.longestDrive = Math.round(carried);
        if (surface === 'fairway') {
          this.holeLog.fairway = true;
          this.earn('fairways');
          round.stats.fairways += 1;
          this.hud.callout('FAIRWAY!', '');
          this.award('Fairway hit', 100, true);
          if (carried >= 195) { this.hud.callout(`${Math.round(carried)}y BOMB`, 'gold small'); this.award('Big drive', 100); }
        }
      }
      if (surface === 'rough' || surface === 'bunker') this.holeLog.dirty = true;
      if (surface === 'green') {
        if (this.holeLog.onGreenIn === null) {
          this.holeLog.onGreenIn = this.strokes;
          this.holeLog.firstProximity = toPin;
        }
        if (shot.fromSurface !== 'green') {
          this.hud.callout('ON THE GREEN', '');
          this.award('Hit the green', 150, true);
          if (this.strokes <= par - 2) { round.stats.gir += 1; this.award('Green in regulation', 100); }
        }
        if (toPin * 3 <= 6) { this.hud.callout(`STONE DEAD · ${feet(toPin)} ft`, 'gold small'); this.award('Stone dead', 400); }
        else if (toPin * 3 <= 15) { this.hud.callout(`STUCK IT · ${feet(toPin)} ft`, 'gold small'); this.award('Stuck it close', 250); }
        else this.hud.callout(`${feet(toPin)} ft to the hole`, 'small');
      } else if (surface === 'bunker') {
        this.hud.callout('BUNKER', 'bad');
      } else if (surface === 'rough') {
        this.hud.callout('ROUGH', 'bad small');
      } else if (surface === 'fringe') {
        this.hud.callout('FRINGE', 'small');
      } else if (surface === 'fairway' && shot.fromSurface !== 'tee') {
        this.hud.callout(`${Math.round(toPin)}y to go`, 'small');
      }
    }

    this.setState('settle');
    this.settleFor = 1.0;
    this.afterSettle = () => { if (!this.pickUpIfDone()) this.beginAim(); };
  }

  // ===========================================================================
  // Holing out
  // ===========================================================================

  continueAfterPutt() {
    if (this.paused || !this.shot?.closePutt) return false;
    if (this.state === 'holed') this.finishHole();
    else if (this.state === 'settle' && ['miss', 'rim'].includes(this.shot.reaction)) this.afterSettle();
    else return false;
    return true;
  }

  holed(e) {
    const { shot, world, round } = this;
    if (shot.closePutt) shot.reaction = shot.gimme ? 'miss' : 'made';
    const par = world.spec.par;
    if (!shot.knocked && !shot.gimme && (e.edgeSave || e.lipSave)) {
      if (round.run.relics.includes('magneticLip')) {
        this.triggerOwnedRelic('magneticLip');
        const stats = round.run.relicStats;
        stats.magneticLipSaves = (stats.magneticLipSaves || 0) + 1;
      }
      if (shot.putt && round.run.relics.includes('goldenPutter')) {
        const stats = round.run.relicStats;
        stats.goldenPutterSaves = (stats.goldenPutterSaves || 0) + 1;
      }
    }
    if (shot.fromSurface === 'bunker') this.awardOwnedRelic('bunkerRocket', 300);
    this.holeLog.holed = true;
    this.net.holedOut();
    if (!shot.putt && this.holeLog.onGreenIn === null) { this.holeLog.onGreenIn = this.strokes; this.holeLog.firstProximity = 0; }
    this.effects.endTrail();
    this.hud.setCarry(null);
    const under = par - this.strokes;
    const style = this.strokes === 1 ? 'ace' : under >= 2 ? 'eagle' : under === 1 ? 'birdie' : 'par';
    this.audio.holed(this.strokes === 1 ? 4 : Math.max(0, Math.min(3, under + 1)));
    if (under > 0) this.music.playStinger(under >= 2 ? 'eagle' : 'birdie');
    else this.music.accent();
    this.sink = 0.001;
    this.timeScale = 1;
    this.effects.celebrate(world.cup.x, world.cup.y, world.cup.z, style);
    if (!shot.closePutt) this.rig.addShake(0.08);

    if (shot.knocked) {
      this.hud.callout(`KNOCKED IN! THANKS ${shot.by.toUpperCase()}`, 'gold');
    } else if (shot.putt && !shot.gimme) {
      const ft = feet(shot.toPin);
      round.stats.longestPutt = Math.max(round.stats.longestPutt, ft);
      if (ft >= 20) this.hud.callout(`${ft} FT BOMB!`, 'gold');
      this.award(`${ft} ft putt holed`, Math.min(600, 40 + ft * 14));
      if (this.putts === 1) this.award('One-putt', 150);
    } else if (!shot.putt) {
      if (this.strokes === 1) this.award('HOLE IN ONE', 10000);
      else if (shot.toPin > 60) this.award('Holed from the fairway', 3000);
      else this.award(e.dunk ? 'Slam dunk' : 'Chip-in', 1000);
      this.hud.callout(this.strokes === 1 ? 'ACE!!!' : 'HOLED IT!', 'gold');
    }

    const d = this.strokes - par;
    if (d < 0) this.dog.on('birdie');
    const scoreBonus = d <= -2 ? 1500 : d === -1 ? 600 : d === 0 ? 200 : d === 1 ? 50 : 0;
    if (d <= -2 && this.awardOwnedRelic('eagleEye', scoreBonus)) round.run.rerolls = (round.run.rerolls ?? 1) + 1;
    if (scoreBonus) this.award(scoreName(this.strokes, par).replace('!', ''), scoreBonus);

    this.setState('holed');
    this.celebrateAngle = Math.atan2(this.camera.position.z - world.cup.z, this.camera.position.x - world.cup.x);
    this.announced = false;
  }

  /**
   * Yakizakana: the camera swings over to a fire by the green and the fish
   * caught on this hole goes on it. then() runs when it has been eaten (or
   * burnt). Free play (practice) passes no round and scores nothing.
   */
  startCooking(then) {
    const { world } = this;
    const spot = Grill.place(world, this.scenery.placed) ?? fallbackSpot;
    if (!spot) { then(); return; }
    const y = world.heightAt(spot.x, spot.z);
    // Camera stands on the green side of the fire, the skewer across its view
    const view = Math.atan2(world.cup.z - spot.z, world.cup.x - spot.x);
    this.cookView = { x: spot.x, y, z: spot.z, angle: view };
    this.cookThen = then;
    this.cookEnd = null;
    this.hud.setPlayVisible(false);
    this.hud.clearLayer();
    this.ballMesh.visible = this.blob.visible = false;
    this.setState('cook');
    this.grill.start({
      x: spot.x, y, z: spot.z,
      facing: Math.atan2(-Math.cos(view), -Math.sin(view)),
      level: this.assists?.level ?? 0.3,
    });
    this.campPose = 'warm';
    this.placeCamper(this.grill.group, 1.3, -0.35, Math.atan2(-1.3, 0.35), 1.6);
    this.cookHud.show(this.hints.cook < 3);
    this.cookHud.update(this.grill);
    this.audio.whoosh();
  }

  /** The EAT button: take the fish off the fire as it is. */
  eatFish() {
    if (this.state !== 'cook' || this.cookEnd !== null || this.stateTime < 1.2) return;
    this.cookResult(this.grill.take());
  }

  cookResult(grade) {
    this.cookEnd = this.stateTime;
    this.cookHud.finish();
    if (this.hints.cook < 3) { this.hints.cook += 1; store.set(HINT_KEY, this.hints); }
    const scoring = !!this.round;
    if (grade === 'perfect') {
      this.hud.callout('PERFECT YAKIZAKANA!', 'gold');
      if (scoring) { this.award('Perfect yakizakana', 600, true); this.earn('perfectGrill'); }
      this.audio.fanfare(2);
    } else if (grade === 'cooked') {
      this.hud.callout('TASTY!', '');
      if (scoring) this.award('Yakizakana', 250, true);
      this.audio.reward(3);
    } else if (grade === 'raw') {
      this.hud.callout('STILL RAW…', 'bad small');
      if (scoring) this.award('Raw fish', 30, true);
      this.audio.reward(0);
    } else {
      this.hud.callout('BURNT!', 'bad');
      this.hud.callout('NOTHING TO EAT', 'bad small');
      this.audio.penalty();
    }
  }

  finishHole() {
    if (!Number.isFinite(this.celebrateAngle)) this.celebrateAngle = 0; // picked up before ever holing out
    // A fish caught on this hole is grilled before the card comes up
    // (one fish a time, up to three, so a big haul does not stall the round)
    if (this.round.fish) {
      this.round.cooked = (this.round.cooked || 0) + 1;
      this.round.fish = this.round.cooked > 3 ? 0 : this.round.fish - 1;
      this.startCooking(() => this.finishHole());
      return;
    }
    this.round.cooked = 0;
    const { round, world } = this;
    const par = world.spec.par;
    const log = this.holeLog;
    log.strokes = this.strokes; log.putts = this.putts;
    this.earn('holes');
    if (this.net.active && this.net.humans.length) this.earn('friends');
    if (log.holed && this.strokes < par) this.earn('birdies');
    const won = !!this.challenge.test(log);
    if (won) {
      this.award(`★ ${this.challenge.text}`, this.challenge.points);
      round.stars = (round.stars || 0) + 1;
    }
    this.hud.setChallenge(this.challenge.text, won);
    round.heat = nextHeat(round.heat || 0, this.strokes, par);
    round.scores[round.index] = { number: world.spec.number, par, strokes: this.strokes, putts: this.putts, star: won };
    const last = round.index >= round.holes.length - 1;
    if (!this.manual) {
      reportPlay('hole-completed', round, round.index);
      if (last) reportPlay('round-completed', round);
    }
    const card = this.cardData();
    const doneIndex = round.index;
    if (shouldDraftAfterHole(doneIndex, round.holes.length) && !round.run.holesDrafted.includes(doneIndex)) round.pendingDraft = doneIndex;
    this.dog.endInteraction();
    this.dog.consumeHoleBuff();
    delete round.run.buffHole;
    round.index += 1;
    round.live = null;
    store.set(SAVE_KEY, round);

    const d = this.strokes - par;
    this.hud.setPlayVisible(false);
    this.updateScoreHud();
    this.net.holeDone(this.strokes, this.roundTotal(), { putts: this.putts, drive: log.longestDrive || 0, pin: log.teeToPin ?? null, near: log.firstProximity ?? null });
    this.setState('result');
    this.spectName = undefined;
    this.cardOpen = false;
    this.nextHole = () => {
      this.nextHole = null;
      this.audio.tap();
      this.hud.clearLayer();
      if (last) this.dip(() => this.showSummary());
      else if (round.pendingDraft != null) this.openRelicDraft(() => this.dip(() => this.startHole()));
      else this.dip(() => this.startHole());
    };
    this.hud.showResult({
      title: scoreName(this.strokes, par),
      target: round.islandTarget?.strokes[doneIndex],
      kind: d < 0 ? 'gold' : '',
      strokes: this.strokes, par,
      bonuses: this.bonuses,
      holePoints: this.holePoints,
      challenge: { text: this.challenge.text, won },
      card, last,
      board: this.net.active && this.net.players.length > 1 ? this.net.board() : null,
      cards: last ? null : this.net.dealHand(),
      acorns: this.net.acorns,
      onCard: (id) => this.net.keep(id),
      onReroll: () => this.net.reroll(),
      onNext: () => this.pressNext(),
      onShop: last ? null : () => this.openShop(),
      points: round.points,
      onToggle: () => { this.cardOpen = !this.cardOpen; this.hud.miniResult(!!this.spectName && !this.cardOpen, this.spectName); },
    });
  }

  saveCamp() { store.set(CAMP_KEY, this.camp); }

  /** Back from the bank to the ball. */
  endSkip() {
    if (this.state !== 'skip') return;
    this.setState('aim');
    this.hud.setControlsVisible(true);
    this.walkIn = { t: 0, dur: 1.0 };
    this.planDirty = true;
  }

  /** The hot pot on the campfire. back() returns to the summary card. */
  startNabe(back, practice = false) {
    this.hud.clearLayer();
    this.camperUi.hidePoses();
    this.setState('nabe');
    this.setCampPose('warm');
    this.nabeBack = () => {
      if (!practice) {
        this.setState('summary');
        this.setCampPose('sit');
      }
      back();
    };
    this.nabe.open(this.nabeBack, practice);
    this.audio.whoosh();
  }

  eatNabe() {
    const res = this.nabe.eat();
    if (!res) return;
    this.nabe.close();
    if (!this.nabe.practice) {
      this.round.nabeDone = true;
      this.earn('nabe');
    }
    const names = res.glow ? 'MOONLIGHT NABE' : res.gold ? 'GOLDEN NABE' : res.kinds >= 2 ? 'FOREST NABE' : 'CAMP NABE';
    const stars = '★'.repeat(res.stars) + '☆'.repeat(3 - res.stars);
    this.hud.callout(res.stars === 3 ? `PERFECT ${names}!` : names, res.stars === 3 ? 'gold' : '');
    this.audio.fanfare(res.stars);
    this.dog.react('hop', 2.5);
    this.dog.hearts(4);
    this.setCampPose('cheer');
    const lines = [
      res.cooked ? `${res.cooked} things cooked through` : '',
      res.kinds ? `${res.kinds} kind${res.kinds > 1 ? 's' : ''} of wild mushroom` : 'Gather mushrooms on the course for a better pot',
      `At a simmer ${Math.round(res.simmer * 100)}% of the time`,
      this.nabe.boils > 1 ? `Boiled over ${this.nabe.boils} times` : this.nabe.boils ? 'Boiled over once' : 'Never boiled over',
    ].filter(Boolean);
    const node = document.createElement('div');
    node.className = 'overlay nabe-served';
    node.innerHTML = `<div class="card nabe-card"><h2>${names}</h2><h1 class="gold stars">${stars}</h1>${lines.map((l) => `<p>${l}</p>`).join('')}<button class="btn" data-a="ok">${this.nabe.practice ? 'BACK TO CLUBHOUSE' : 'BACK TO THE FIRE'}</button></div>`;
    node.querySelector('[data-a="ok"]').addEventListener('click', () => {
      this.audio.tap();
      this.nabe.dish.visible = false;
      this.hud.clearLayer();
      this.nabeBack?.();
    });
    setTimeout(() => { if (this.state === 'nabe') { this.hud.clearLayer(); this.hud.layer.appendChild(node); } }, 1400);
  }

  showSummary() {
    const round = this.round;
    const total = this.roundTotal();
    const strokes = round.scores.reduce((s, h) => s + h.strokes, 0) - 2 * (round.gold || 0);
    const par = round.scores.reduce((s, h) => s + h.par, 0);
    const st = round.stats;
    let best = false;
    if (round.length === 18) {
      const prev = store.get(BEST_KEY);
      if (!prev || total < prev.score || (total === prev.score && round.points > prev.points)) {
        store.set(BEST_KEY, { score: total, points: round.points, seed: round.seed });
        best = true;
      }
    }
    let islandBest = null;
    if (round.island) {
      const records = store.get('threewood.island.best') || {};
      const result = finishIslandRound(records[round.island], total, round.scores);
      best = result.improved;
      records[round.island] = result.record;
      islandBest = result.record.score;
      store.set('threewood.island.best', records);
    }
    if (round.daily) {
      const all = store.get(DAILY_KEY) || {};
      const prev = all[round.seed];
      if (!prev || total < prev.score) { all[round.seed] = { score: total, points: round.points }; best = true; }
      // Only today's (and a few recent) results are worth keeping
      for (const key of Object.keys(all).sort().slice(0, -7)) delete all[key];
      store.set(DAILY_KEY, all);
    }
    store.del(SAVE_KEY);
    if (!this.net.active) this.wakeLock?.release?.().catch(() => {}); // friends: stay up for the fire
    this.setState('summary');
    this.audio.fanfare(total <= 0 ? 3 : 1);
    this.earn('rounds');
    this.hud.setPlayVisible(false);
    this.pitchCamp();
    const card = this.cardData();
    card.holes.forEach((h) => { h.current = false; });
    const outfits = this.newOutfits;
    this.newOutfits = [];
    const stats = round.run.relicStats;
    // Older rounds counted putt attempts. Only confirmed saves qualify for MVP.
    const relicSummary = { ...stats, triggersByRelic: {
      ...stats.triggersByRelic,
      magneticLip: stats.magneticLipSaves || 0,
      goldenPutter: stats.goldenPutterSaves ?? stats.lipSaves ?? 0,
    } };
    const showCard = () => this.hud.showSummary({
      islandBest,
      onReplayIsland: round.island && !this.net.active ? () => this.startFromTitle('island', round.island) : null,
      run: round.run, relicSummary, ingredients: this.forage.total + Math.min(4, round.fishTotal || 0), island: round.island, total, par, strokes, points: round.points, best, seed: round.seed, card, outfits,
      board: this.net.active && this.net.players.length > 1 ? this.net.standings(total) : null,
      awards: this.net.active && this.net.players.length > 1 ? this.net.awards() : null,
      onCamp: this.campView && (() => this.campPoses(showCard)),
      onNabe: !this.campView || round.nabeDone ? null : () => this.startNabe(showCard),
      stats: [
        { label: 'FAIRWAYS', value: `${st.fairways}/${st.fairwayChances}` },
        { label: 'GREENS IN REG', value: `${st.gir}/${round.holes.length}` },
        { label: 'PUTTS', value: st.putts },
        { label: 'PURE STRIKES', value: st.pures },
        { label: 'LONGEST DRIVE', value: `${st.longestDrive}y` },
        { label: 'CHALLENGES', value: `★ ${round.stars || 0}/${round.holes.length}` },
      ],
      onRoom: this.net.room ? () => {
        // Same room, same friends (and bots): the host starts the next round from the lobby
        this.hud.clearLayer();
        this.seed = generateSeed();
        this.showTitle();
        this.net.backToRoom();
      } : null,
      onAgain: () => {
        this.net.leave();
        this.seedPinned = false;
        this.seed = generateSeed();
        history.replaceState(null, '', location.pathname);
        this.hud.clearLayer();
        this.showTitle();
      },
      onShare: async (button) => {
        const url = location.origin + location.pathname + (round.island ? '?island=' + round.island : '?seed=' + encodeURIComponent(round.seed));
        const text = round.island
          ? `Island Three - ${round.island}\n${round.scores.map(h => h.strokes === h.par ? 'E' : (h.strokes > h.par ? '+' : '') + (h.strokes - h.par)).join(' ')}\nMy score: ${total > 0 ? '+' : ''}${total}. Your turn!`
          : `I shot ${total === 0 ? 'even par' : total > 0 ? `+${total}` : total} on ThreeWood course ${round.seed}. Beat it:`;
        try {
          if (navigator.share) await navigator.share({ title: 'ThreeWood', text, url });
          else { await navigator.clipboard.writeText(`${text} ${url}`); button.textContent = 'LINK COPIED'; }
        } catch { /* cancelled */ }
      },
    });
    showCard();
    // Round the fire, each award over its winner's head in turn
    if (this.net.active && this.net.players.length > 1) {
      this.net.awards().forEach((a, i) => setTimeout(() => {
        if (this.state !== 'summary') return;
        if (a.me) { this.camper.feel('joy', 2.5); this.hud.callout(`${a.e} ${a.label.toUpperCase()}`, 'small'); } // (not gold: that is shared, and every phone pops its own)
        else { this.net.others.say(a.id, `${a.e} ${a.label}`); this.net.others.react(a.id, 'joy'); }
        this.audio.reward(i);
      }, 1800 + i * 1600));
    }
  }

  endIntro() {
    this.hud.clearLayer();
    this.audio.tap();
    this.beginAim();
  }

  // ===========================================================================
  // Menu
  // ===========================================================================

  openMenu() {
    if (!this.round || this.paused || this.state === 'result' || this.state === 'draft' || this.state === 'summary' || this.state === 'fishing' || this.state === 'nabe' || this.state === 'cook') return;
    this.paused = true;
    this.audio.playMenuOpen();
    this.hud.showMenu({
      muted: this.audio.muted,
      sfxVolume: Math.round(100 * this.audio.getSfxVolume()),
      musicVolume: Math.round(100 * this.music.getVolume()),
      music: this.music.enabled,
      card: this.cardData(),
      onReplay: this.lastDrive ? () => this.showDriverReplay() : null,
      onResume: () => this.closeMenu(),
      onMute: () => { this.audio.setMuted(!this.audio.muted); return this.audio.muted; },
      sky: this.sky.mode,
      onSky: () => this.sky.cycleMode(),
      steady: this.steady,
      onSteady: () => this.toggleSteadyMeter(),
      onMusic: () => this.toggleMusic(),
      onHelp: () => this.hud.showHelp(() => this.openMenuAgain()),
      onFishing: () => this.practiceFishing(() => this.openMenuAgain()),
      onQuit: () => { this.paused = false; this.net.leave(); this.hud.clearLayer(); this.showTitle(); },
    });
    this.hud.sfxVol?.addEventListener('input', e => this.audio.setSfxVolume(Number(e.target.value) / 100));
    this.hud.musicVol?.addEventListener('input', e => this.music.setVolume(Number(e.target.value) / 100));
  }

  toggleMusic() {
    this.audio.unlock();
    return this.music.setEnabled(!this.music.enabled);
  }

  openMenuAgain() { this.paused = false; this.openMenu(); }

  /** The pond reopens after each practice catch until the player chooses Done. */
  practiceFishing(onClose) {
    const a = this.audio;
    this.hud.clearLayer();
    const next = () => this.fishing.start({
      mode: 'practice',
      level: 0.3,
      sounds: {
        drop: () => a.whoosh(), hooked: () => a.tap(),
        catch: () => a.reward(4), fish: () => a.reward(0), miss: () => a.penalty(),
      },
      onDone: next,
      onClose,
    });
    next();
  }

  async showDriverReplay() {
    const token = this.replayToken = {};
    this.hud.clearLayer();
    const back = document.createElement('button');
    this.hud.root.classList.add('driver-review');
    back.className = 'btn replay-back';
    back.textContent = 'BACK TO MENU';
    back.onclick = () => {
      this.endDriverReplay();
      this.openMenuAgain();
    };
    this.hud.layer.append(back);
    try {
      const replay = await createDriverReplay(this.renderer, this.lastDrive);
      if (this.replayToken !== token) { replay.dispose(); return; }
      this.driverReplay = replay;
      const angle = document.createElement('button');
      angle.className = 'btn replay-angle';
      angle.textContent = 'FRONT VIEW';
      angle.onclick = () => { angle.textContent = replay.switchView() ? 'FRONT VIEW' : 'SIDE VIEW'; };
      const controls = document.createElement('div');
      controls.className = 'replay-controls';
      const play = document.createElement('button');
      play.className = 'btn';
      play.textContent = 'PAUSE';
      play.onclick = () => {
        replay.toggle();
        play.textContent = replay.playing ? 'PAUSE' : 'PLAY';
      };
      const scrub = document.createElement('input');
      scrub.type = 'range';
      scrub.min = '0';
      scrub.max = String(replay.duration);
      scrub.step = '0.008';
      scrub.value = '0';
      scrub.setAttribute('aria-label', 'Driver replay time');
      scrub.oninput = () => {
        replay.seek(Number(scrub.value));
        play.textContent = 'PLAY';
      };
      this.replayScrub = scrub;
      controls.append(play, scrub);
      this.hud.layer.append(angle, controls);
    } catch (error) {
      if (this.replayToken === token) back.textContent = 'REPLAY UNAVAILABLE · BACK';
      console.warn('Driver replay could not load', error);
    }
  }

  endDriverReplay() {
    this.hud.root.classList.remove('driver-review');
    this.replayToken = null;
    this.replayScrub = null;
    this.driverReplay?.dispose();
    this.driverReplay = null;
  }

  closeMenu() {
    this.audio.playMenuClose();
    this.endDriverReplay();
    this.paused = false;
    this.hud.clearLayer();
    if (this.state === 'intro') {
      // The menu replaced the intro card: put it back
      this.hud.showIntro(this.introCard());
    }
  }

  // ===========================================================================
  // Frame
  // ===========================================================================

  loop() {
    requestAnimationFrame(this.loop);
    if (this.manual) return;
    const raw = this.clock.getDelta();
    const dt = Math.min(raw, 0.05);
    if (this.driverReplay) {
      this.driverReplay.render(dt);
      this.replayScrub.value = this.driverReplay.time;
      return;
    }
    if (this.fishing.active) {
      // The course can stay paused during a visit to the practice pond.
      if (this.state !== 'fishing' || !this.paused) this.fishing.update(dt);
      return;
    }
    this.adaptQuality(raw);
    this.music.setMuffled(this.paused);
    if (!this.paused) this.update(dt);
    this.updateVisuals(this.paused && this.driverRecording ? 0 : dt);
    this.renderer.render(this.scene, this.camera);
    this.photoFrame(dt);
  }

  update(dt) {
    this.heldImpactFrame = false;
    this.time += dt;
    this.stateTime += dt;
    const committed = !this.putting && (this.state === 'charge' || this.state === 'swing' ||
      (this.state === 'flight' && !this.shot?.putt && this.stateTime < 0.45));
    this._swingZoom += (Number(committed) - this._swingZoom) * (1 - Math.exp(-8 * dt));
    const celebrating = ['petting', 'eatTreat', 'happyHop'].includes(this.dog.state) || this.dog.rewardHold > 2;
    const focus = celebrating && !this._dogFocusCancelled && this.dog.group.visible;
    this._dogFocusWeight += (Number(focus) - this._dogFocusWeight) * (1 - Math.exp(-5 * dt));
    if (this.puttStrike) {
      const strike = this.puttStrike;strike.t += dt;
      if (strike.t >= strike.dur) { this.puttStrike = null;this.hitPutt(strike.power); }
    }
    const { ball, world } = this;

    switch (this.state) {
      case 'creator': {
        this.frameCreator(dt);
        break;
      }
      case 'summary': {
        const v = this.campView;
        if (v) {
          // For the photo: a little wider and higher, with the friends in frame
          if (this.photo) this.photoFrameCamp(v);
          else {
            const camper = this.camper.group.position;
            const bias = this.rig.portrait ? .45 : .15;
            const angle = v.angle + Math.sin(this.time * .25) * .22;
            const side = window.innerWidth >= 960 ? 1.3 : 0;
            this.rig.orbit(v.x+(camper.x-v.x)*bias - Math.sin(angle)*side, v.y+.88,
              v.z+(camper.z-v.z)*bias + Math.cos(angle)*side,
              this.rig.portrait ? 4.8 : 4.3, .42, angle);
          }
          this.grill.update(dt);
          this.grill.light.intensity *= 1.22;
        }
        break;
      }
      case 'title': {
        // A slow turn round your camper and Kuri on the first green, low
        // enough to see the course behind them
        const t = this.titleSpot;
        const ang = t.angle + (this.camera.aspect < 1 ? 0.21 : window.innerWidth >= 960 && !this.rig.portrait ? 0.16 : 0) + Math.sin(this.time * 0.11) * 0.6;
        if (this.rig.portrait) {
          // Frame the camper and Kuri in the gap the menu actually leaves:
          // between the bottom of the logo and the top of the first button,
          // whatever the phone's shape and however many buttons there are
          const band = this.titleBand();
          const H = window.innerHeight;
          const tanHalf = Math.tan((this.camera.fov * Math.PI) / 360);
          // Far enough for the pair to fit the gap's height, and the screen's width
          const tall = (2.5 * H) / (Math.max(80, band.h) * 2 * tanHalf);
          const wide = 1.75 / (tanHalf * (window.innerWidth / H));
          const d = Math.max(4.5, Math.min(13, Math.max(tall, wide)));
          this.rig.orbit(t.x, t.y + 0.55, t.z, d, 0.45, ang);
          // Slide the picture so the middle of the camper sits in the middle of the gap
          this.titleShift = (this.titleShift ?? 0) + ((H / 2 - band.mid) - (this.titleShift ?? 0)) * Math.min(1, dt * 6);
          this.camera.setViewOffset(window.innerWidth, H, 0, this.titleShift, window.innerWidth, H);
        } else {
          // Landscape: wide clubhouse menu is on the left, so frame the pair right of centre
          const side = window.innerWidth >= 960 ? 1.85 : window.innerWidth >= 640 && window.innerHeight > 520 ? 1.55 : 0;
          const sx = -Math.sin(ang) * side, sz = Math.cos(ang) * side;
          this.rig.orbit(t.x + sx, t.y + 0.68, t.z + sz, 6.4, 0.75, ang);
        }
        break;
      }
      case 'intro': {
        this.rig.flyover(Math.min(1, this.stateTime / (INTRO_TIME - 0.6)));
        if (this.stateTime > INTRO_TIME && !this.hud.layer.querySelector('.hole-guide[open]')) this.endIntro();
        break;
      }
      case 'aim': {
        // (the aim has settled after a swing round: work the power out again for the new line)
        if (this.calStale && this.cal && performance.now() - this.cal.at > 220) { this.cal.at = 0; this.planDirty = true; }
        if (this.puttCalStale && this.puttCal && performance.now() - this.puttCal.at > 220) { this.puttCal.at = 0; this.planDirty = true; }
        // Keys on a PC: A D (or ← →) to aim, W S for distance (pace on a putt).
        // Held longer, the turn speeds up; Shift for the fine adjustments.
        const k = this.keys;
        const turn = (k.ArrowRight || k.KeyD ? 1 : 0) - (k.ArrowLeft || k.KeyA ? 1 : 0);
        this.turnHeld = turn ? (this.turnHeld || 0) + dt : 0;
        if (turn) {
          this.cancelDogFocus();
          const ramp = Math.min(3, 1 + this.turnHeld * 1.5) * (k.ShiftLeft || k.ShiftRight ? 0.25 : 1);
          this.aimAngle += turn * dt * (this.putting ? 0.12 : 0.7) * ramp * (this.mods?.backwards ? -1 : 1);
          this.planDirty = true;
        }
        const reach = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0);
        if (reach) this.adjustLength(-reach * dt * (this.putting ? 90 : 220) * (k.ShiftLeft || k.ShiftRight ? 0.3 : 1));
        if (this.planDirty) this.updatePlan();
        this.aimCamera();
        break;
      }
      case 'swing': {
        this.aimCamera();
        if (this.fullStrike) {
          // Keep the tap's scored timing. Finish the visible release before
          // launching physics and audio together on the next update.
          const strike = this.fullStrike;
          if (strike.t >= .12) this.hitShot(strike.timing);
          else strike.t = Math.min(.12, strike.t + dt);
          break;
        }
        if (this.putting) {
          if (this.charging) {
            const rate = PUTT_METER_RATE * (this.coach ? (this.coach === 'hold' ? 0.7 : this.coach) : this.assists.puttRate) * (this.steady ? 0.65 : 1);
            const pausing = this.coach === 'hold';
            this.puttPower += this.puttDir * rate * dt;
            if (pausing && this.puttDir > 0 && this.puttPower >= this.idealPct) {
              // Coached first putt (or steady mode): the bar stops on the mark and waits
              this.puttPower = this.idealPct;
              this.dwell += dt;
              if (!this.coachHeld) {
                this.coachHeld = true;
                this.hud.setMeterFlag(this.idealPct, this.puttLatched ? 'tap' : 'release', true);
              }
            }
            if (this.puttPower >= 100 && this.puttDir > 0) {
              // Rest at the top for a moment: letting go late is still full pace
              this.puttPower = 100;
              this.puttHold = (this.puttHold || 0) + dt;
              if (this.puttHold > 0.4) { this.puttDir = -1; this.puttHold = 0; }
            }
            if (this.puttPower <= 0) { this.puttPower = 0; this.puttDir = 1; }
            this.hud.updatePuttMeter(this.puttPower);
          }
        } else {
          this.lockGrace = Math.max(0, (this.lockGrace || 0) - dt);
          const sw = this.swing;
          let step = dt * (this.coach ? (this.coach === 'hold' ? 0.75 : this.coach) : this.assists.tempo) * (this.steady ? 0.7 : 1);
          // The opening full-power backswing has no required tap. Bring the
          // player to the coached accuracy sweep while the club winds up.
          if (this.coach === 'hold' && !this.idealPower && sw.phase === 'power' && !this.steady) step *= 2;
          const phase = sw.phase;
          const target = phase === 'power' && this.coach === 'hold' && this.idealPower
            ? this.idealPower : phase === 'accuracy' && (this.coach === 'hold' || this.steady) ? SWING.LINE : null;
          const holding = target !== null && this.coachHeld === phase && (this.coach === 'hold' || this.dwell < 0.55);
          if (holding) {
            const pause = this.coach === 'hold' ? dt : Math.min(dt, 0.55 - this.dwell);
            this.dwell += pause;
            step *= dt > 0 ? (dt - pause) / dt : 0;
          }
          const event = swingStep(sw, step * this.relicMods.swingSpeedMul);
          if (target !== null && this.coachHeld !== phase && sw.phase === phase &&
              (phase === 'power' ? sw.marker >= target : sw.marker <= target)) {
            sw.marker = target;
            this.coachHeld = phase;
            this.dwell = 0;
            this.hud.setMeterFlag(markerToPercent(target), 'tap', true);
          }
          this.hud.updateSwingMeter(this.swing);
          if (event) this.handleSwingEvent(event);
        }
        break;
      }
      case 'flight':
        this.updateFlight(dt);
        break;
      case 'fishing':
        this.fishing.update(dt);
        break;
      case 'nabe': {
        const v = this.campView;
        const portrait = this.camera.aspect < 0.85;
        const served = this.nabe.done;
        this.rig.orbit(v.x, v.y + (served ? 0.60 : 0.20), v.z,
          portrait ? 1.15 : 0.91, served ? 1.03 : 1.13, v.angle + 0.35);
        this.grill.update(dt);
        for (const flame of this.grill.flames) flame.scale.y *= this.nabe.lowFire && this.nabe.canAdjustFire ? 0.23 : 0.52;
        break;
      }
      case 'cook': {
        const v = this.cookView;
        // Wide enough for the whole skewer, the camper tending it beside the fire
        this.rig.orbit(v.x, v.y + 0.6, v.z, 3.3, 1.35, v.angle - 0.85);
        // Nothing cooks until the camera has arrived
        if (this.stateTime > 1.2) {
          if (this.grill.update(dt) && this.cookEnd === null) this.cookResult('burnt');
        } else {
          this.grill.paint();
        }
        this.cookHud.update(this.grill);
        if (this.cookEnd !== null && this.stateTime - this.cookEnd > 1.8) {
          const then = this.cookThen;
          this.cookThen = null;
          this.setState('settle'); // puts the fire away
          then?.();
        }
        break;
      }
      case 'settle':
        if (this.shot?.putt && !this.shot.closePutt) this.rig.watch(ball); else if (this.rig.mode === 'landing') this.rig.landing(ball, this.plan, this.shot.fromX, this.shot.fromZ, dt);
        if (this.stateTime > this.settleFor) this.afterSettle();
        break;
      case 'holed':
        // A gentle drift, not a full orbit: the scene stays composed
        this.celebrateAngle += dt * 0.12;
        if (!this.shot?.closePutt) this.rig.orbit(world.cup.x, world.cup.y + 1.15, world.cup.z, 5.0, 0.9, this.celebrateAngle);
        if (!this.announced && this.stateTime > 0.45) {
          this.announced = true;
          const d = this.strokes - world.spec.par;
          this.hud.callout(scoreName(this.strokes, world.spec.par), d < 0 ? 'gold' : d > 0 ? 'bad' : '');
        }
        if (this.stateTime > (this.shot?.closePutt ? 1.75 : 2.6)) this.finishHole();
        break;
      case 'result': {
        // With friends still out there, the wait is a show: the card tucks
        // itself away and the camera goes to whoever is still playing
        const watching = this.net.active && this.stateTime > 2.5 ? this.net.spectate(dt) : null;
        if (watching !== this.spectName) { this.spectName = watching; this.hud.miniResult(!!watching && !this.cardOpen, watching); }
        if (!watching) {
          this.celebrateAngle += dt * 0.08;
          this.rig.orbit(world.cup.x, world.cup.y, world.cup.z, 9, 4, this.celebrateAngle);
        }
        break;
      }
      default:
        break;
    }
  }

  aimCamera(ball = this.ball) {
    const dirX = Math.cos(this.aimAngle), dirZ = Math.sin(this.aimAngle);
    if (this.state === 'aim' && this.shotPlanOpen && this.previewPts?.length >= 6) {
      this.rig.frame(ball, dirX, dirZ, this.previewPts);
      return;
    }
    // Ready on the tee, waiting for the others: the whole tee in the picture, to watch everyone hit
    const tee = this.onTee && this.net.active && this.net.players.length > 1 && !this.putting;
    if (tee && this.state === 'aim' && this.net.status.get(this.net.myId) === 'ready') {
      const spots = this.net.teeSpots();
      if (spots.length) { this.rig.gallery(ball, dirX, dirZ, spots); return; }
    }
    // Crazy golf: from above, to line up the rebounds
    if (this.putting && this.world.lane && this.previewPts?.length >= 6) { this.rig.birdseye(ball, dirX, dirZ, this.previewPts); return; }
    if (this.putting) {
      this.rig.putt(ball, dirX, dirZ, this.targetDist, 0, this.camper.look.model === 'golfer' ? this.addressSpot() : null);
    } else {
      const reach = this.idealPower ? this.targetDist : distanceAt(this.club, 100, this.lie.speedFactor);
      this.rig.aim(ball, dirX, dirZ, reach, { swingZoom: this._swingZoom, dogFocus: this.dogCameraFocus(),
        landing: this.landing, arcCrown: this.onTee ? this.teeArcCrown : null });
      if (this.camper.presentationScale) this.rig.frameHuman(ball, dirX, dirZ, this.addressSpot(ball));
    }
  }

  dogCameraFocus() {
    return { pos: this.dog.pos, camperPos: this.camper.group.position, weight: this._dogFocusWeight };
  }

  updateCreatorVisibility() {
    // Trying on outfits, nothing of the course may stand in front of the camper
    // (an upright phone pulls the camera back past the pin: the flagpole filled the view)
    const creator = this.state === 'creator';
    this.scenery.flag.visible = !creator;
    this.scenery.groundCover.visible = !creator;
    if (creator && this.nightGlow) this.nightGlow.visible = false;
  }

  updateVisuals(dt) {
    const { ball, world, camera } = this;
    if (this._dogFocusWeight > 0.01 && !this.photo &&
        (['summary', 'title', 'settle'].includes(this.state) || (this.putting && this.state === 'aim'))) {
      const camper = this.camper.group;
      this._dogBasePos ??= new THREE.Vector3();
      this._dogBaseLook ??= new THREE.Vector3();
      this._dogBasePos.copy(this.rig.wantPos);
      this._dogBaseLook.copy(this.rig.wantLook);
      if (this.state === 'summary' && this.campView) {
        const dog = this.dog.pos;
        this.rig.orbit((camper.position.x + dog.x) / 2, dog.y + .82,
          (camper.position.z + dog.z) / 2, this.rig.portrait ? 3.7 : 3.2, .65, this.campView.angle);
      } else {
        this.rig.aim(camper.position, Math.sin(camper.rotation.y), Math.cos(camper.rotation.y), 0,
          { swingZoom: 0, dogFocus: { ...this.dogCameraFocus(), weight: 1 } });
      }
      this.rig.wantPos.lerp(this._dogBasePos, 1 - this._dogFocusWeight);
      this.rig.wantLook.lerp(this._dogBaseLook, 1 - this._dogFocusWeight);
    }
    // Watching a friend's ball overrides whatever camera the state wanted
    this.net.watchCamera();
    this.rig.update(dt);

    // Ball: drawn a little larger with distance so it never becomes a pixel
    const camDist = Math.hypot(camera.position.x - ball.x, camera.position.y - ball.y, camera.position.z - ball.z);
    // (only enough to stay visible: beyond that it must grow and shrink with
    // distance like a real thing, or a ball flying at the camera looks wrong)
    // (no extra growth in the air: with the camera holding still while the
    // ball flies away, that made it balloon next to the scenery; a faint halo
    // does the job of keeping it readable instead)
    const air = this.state === 'flight' && ball.mode === 'air';
    // (and never past 4×: from a camera parked behind the golfer, a ball 150
    // yards out drawn 12× was a beach ball on the green. The halo carries it.)
    let want = this.camper.look.model === 'golfer'
      ? Math.max(.85, Math.min(2.0, camDist / (this.rig.portrait ? 12 : 15)))
      : Math.max(1.4, Math.min(4, camDist / (this.rig.portrait ? 8.5 : 11)));
    if (this.rig.mode === 'birdseye' || (this.rig.mode === 'putt' && this.toPin <= 5)) {
      const unitsPerPixel = 2 * camDist / (this.camera.projectionMatrix.elements[5] * window.innerHeight);
      want = Math.max(want, 4.5 * unitsPerPixel / BALL_R);
    }
    // Shrink at once (camera cuts), grow smoothly (ball flying away)
    this.ballScale = want < this.ballScale ? want : this.ballScale + (want - this.ballScale) * Math.min(1, dt * 8);
    const s = this.ballScale;
    const ground = world.heightAt(ball.x, ball.z);
    const lift = Math.max(0, ball.y - BALL_R - ground);
    // Centred on the real ball in the air; resting on the turf when it is down
    let y = Math.max(ball.y, ground + BALL_R * s);
    if (this.sink > 0) {
      this.sink = Math.min(1, this.sink + dt * 3.2);
      y -= this.sink * 0.42;
      this.ballMesh.position.x += (world.cup.x - this.ballMesh.position.x) * 0.3;
      this.ballMesh.position.z += (world.cup.z - this.ballMesh.position.z) * 0.3;
      this.ballMesh.position.y = y;
    } else {
      this.ballMesh.position.set(ball.x, y, ball.z);
    }
    this.ballMesh.scale.setScalar(s);
    this.ballGlowK = (this.ballGlowK || 0) + ((air ? 1 : 0) - (this.ballGlowK || 0)) * Math.min(1, dt * 6);
    this.ballGlow.visible = this.ballGlowK > 0.02 && this.ballMesh.visible;
    this.ballGlow.position.copy(this.ballMesh.position);
    this.ballGlow.scale.setScalar(Math.max(BALL_R * s * 5, camDist * 0.012));
    this.ballGlow.material.opacity = this.ballGlowK * Math.min(0.7, 0.45 + camDist * 0.002);
    if (ball.mode === 'roll' || ball.mode === 'air') {
      const speed = Math.hypot(ball.vx, ball.vz);
      if (speed > 0.05) {
        this._axis = this._axis || new THREE.Vector3();
        this._axis.set(ball.vz, 0, -ball.vx).normalize();
        this.ballMesh.rotateOnWorldAxis(this._axis, (speed * dt * this.timeScale) / (BALL_R * s));
      }
    }
    // Trail: laid from where the ball is drawn, so it can never come adrift
    const inFlight = this.state === 'flight' && this.shot && !this.shot.putt;
    const pace = Math.hypot(ball.vx, ball.vy, ball.vz);
    const airborne = ball.mode === 'air';
    this.effects.comet.update(
      this.ballMesh.position, this.time, camera, BALL_R * s,
      airborne ? 0.6 : 0.28,
      inFlight ? (airborne ? 1 : Math.min(1, Math.max(0, (pace - 2) / 8))) : 0);
    this.blob.position.set(this.ballMesh.position.x, ground + 0.03, this.ballMesh.position.z);
    this.blob.scale.setScalar(BALL_R * s * (1.25 + lift * 0.04));
    this.blob.material.opacity = this.sink > 0 ? 0 : Math.max(0.1, 0.34 - lift * 0.006);

    // Sun follows the action so one shadow map covers it
    const fx = Math.round(this.rig.look.x / 8) * 8, fz = Math.round(this.rig.look.z / 8) * 8;
    this.sun.target.position.set(fx, 0, fz);
    const ws = this.weather.update(dt, camera, world.spec.wind);
    this.sky.applyWeather(ws);
    this.sky.update(dt, this.time);
    // Keep the course palette, with a quieter background behind the outfit swatches.
    if (this.state === 'creator') {
      this.scene.fog.near = 8;
      this.scene.fog.far = Math.min(this.scene.fog.far, 88);
    }
    this.scenery.setWeather(ws);
    this.terrain.userData.wetnessUniform.value = ws.wetness;
    this.applyWeatherPhysics(ws);
    if (ws.kind !== this._lastWeatherKind) {
      this._lastWeatherKind = ws.kind;
      this.hud.setWeather(ws);
    }
    if (this.time >= this.weatherNotifyAt) {
      this.weatherNotifyAt = this.time + 0.5;
      const key = ws.kind + Math.round(ws.intensity * 10);
      if (key !== this.weatherKey) {
        this.weatherKey = key;
        this.hud.setWeather(ws);
        this.audio.setWeatherAmbience(ws.kind, ws.intensity, world.biome.id);
        this.music.setContext({ biome: world.biome.id, weather: ws.kind });
      }
      this.syncDogHud();
    }
    const light = this.sky.lightDir;
    this.sun.position.set(fx + light.x * 260, light.y * 260, fz + light.z * 260);

    this.updateClub(dt);
    if (this.dressing) {
      this.dressing.visible = this.state !== 'title' && this.state !== 'creator'; // no beacon behind the logo, or in front of the camper
      // The bucket's beam finds the cup from the tee; up close it would fill the screen
      const beacon = this.dressing.userData.beacon;
      if (beacon) {
        const d = Math.hypot(camera.position.x - beacon.position.x, camera.position.z - beacon.position.z);
        beacon.material.opacity = 0.42 * Math.min(1, Math.max(0, (d - 10) / 30));
        beacon.visible = beacon.material.opacity > 0.01;
      }
    }
    this.updateCamper(dt);
    const caster = this.camper.group, shadow = this.camperShadow;
    shadow.visible = caster.visible && this.camper.look.model === 'golfer';
    if (shadow.visible) {
      const {x,z} = caster.position;
      shadow.position.set(x,this.world.heightAt(x,z)+.025,z);
      shadow.rotation.z = Math.atan2(this.world.heightAt(x+.15,z)-this.world.heightAt(x-.15,z),.3);
      shadow.rotation.x = -Math.atan2(this.world.heightAt(x,z+.15)-this.world.heightAt(x,z-.15),.3);
    }
    updateCreatorContactShadow(shadow, caster, this.world, this.state === 'creator');
    if (this.driverRecording && !this.paused) {
      if (this.state === 'swing' || this.follow?.driver) this.driverRecording.sample(this, dt);
      else {
        if (this.driverRecording.struck && this.driverRecording.frames.length > 1) this.lastDrive = this.driverRecording;
        this.driverRecording = null;
      }
    }
    const hadBuff = this.dog.remainingHoles > 0;
    if (this.state === 'creator') {
      const view = this.creatorView;
      const x = view.x + Math.sin(view.angle) * 0.9, z = view.z - Math.cos(view.angle) * 0.9;
      this.dog.pos.set(x, world.heightAt(x, z), z);
      this.dog.group.position.copy(this.dog.pos);
      this.dog.group.rotation.y = Math.atan2(camera.position.x - x, camera.position.z - z);
      this.dog.group.visible = !this.creatorCloseUp;
      this.dog.model.update(dt, 'sit', 0);
      this.dog.updateShadow();
      this.dog.model.setGlow(this.sky.night);
    } else {
      this.dog.update(dt);
      const visible = this.dogDockVisible();
      if (visible !== this.dogHudVisible || this.dog.canInteract() !== this.dogHudInteractive) this.syncDogHud();
    }
    if (!hadBuff && this.dog.remainingHoles && this.round?.run && this.state !== 'summary') {
      this.round.run.buffHole = this.round.index;
      this.planDirty = true;
      this.saveRoundProgress();
    }
    this.forage.update(dt, Boolean(this.dog?.getTreatBuff?.()?.forageBoost));
    this.skip.update(dt);
    this.nabe.update(dt);
    this.net.update(dt);
    // The course's own sound: quieter under menus and minigames
    const busy = this.paused || ['fishing', 'cook', 'nabe', 'creator'].includes(this.state);
    const wind = world.spec.wind, right = camera.matrixWorld.elements;
    const across = right[0] * (ws.gustX + wind.x * ws.windMul) + right[2] * (ws.gustZ + wind.z * ws.windMul);
    this.audio.ambience(dt, { night: this.sky.night, wind: wind.speed, weatherState: ws, windPan: Math.tanh(across / 9),
      level: busy ? 0.15 : this.state === 'title' ? 0.6 : 1 });
    updateScenery(this.scenery, this.time, dt, this.sky);
    updateCave(this.cave, this.time);
    if (this.myCloud) { const p = this.camper.group.position; this.myCloud.visible = this.camper.group.visible; updateRainCloud(this.myCloud, dt, p.x, p.y, p.z, this.camper.group.scale.x, this.time, this.camera); }
    // After dark: the course, the ball and the campers carry their own light
    const night = this.sky.night;
    updateNightGlow(this.nightGlow, night, this.time, camera);
    this.gimmicks.update(dt, this.time);
    this.ballMesh.material.emissiveIntensity = 0.42 + night * 0.9;
    // (gentler on the green, where the camera is close and it would bleach the turf)
    this.ballLight.intensity = this.ballMesh.visible ? ballLightIntensity(night, this.putting || ball.surface === 'green', world?.spec?.biome) : 0;
    this.ballLight.position.set(this.ballMesh.position.x, this.ballMesh.position.y + 0.7, this.ballMesh.position.z);
    this.camper.setGlow(night);
    for (const o of this.net.others.map.values()) o.camper.setGlow(night);
    const onGreen = this.round && (this.putting || ball.surface === 'green') && this.state !== 'intro' && this.state !== 'title';
    const closeFinish = this.state === 'holed' && this.shot?.closePutt;
    updateFlag(this.scenery.flag, this.time, closeFinish || (onGreen && this.state !== 'holed' && this.state !== 'result'), camera);
    this.updateCreatorVisibility();
    this.aimOverlay.visible = this._dogFocusWeight <= 0.08;
    this.effects.setBallContrast?.(ball, world?.spec?.biome === 'snow' && (this.state === 'aim' || this.state === 'charge'));
    this.effects.update(dt, this.time);

    if (!this.round) return;

    // HUD that tracks the 3D scene
    const showTag = this.aimOverlay.visible && this.state === 'aim' && !this.putting;
    let visiblePinDistance = null;
    if (showTag) {
      this._v = this._v || new THREE.Vector3();
      this._v.set(world.cup.x, world.cup.y + 4.1, world.cup.z).project(camera);
      const visible = this._v.z < 1 && Math.abs(this._v.x) < 1 && Math.abs(this._v.y) < 1;
      const d = Math.hypot(world.cup.x - ball.x, world.cup.z - ball.z);
      if (visible) visiblePinDistance = d;
      this.hud.setPinTag(`⚑ Pin ${Math.round(d)}y`, (this._v.x * 0.5 + 0.5) * window.innerWidth, (-this._v.y * 0.5 + 0.5) * window.innerHeight, visible);
    } else {
      this.hud.setPinTag('', 0, 0, false);
    }
    if (showTag && this.landing) {
      // Where the shot finishes (ball at rest), with how far that is
      // (locked on a mushroom: the tag is on its cap, and says so)
      const lp = this.locked?.pad;
      const at = lp || this.rest || this.landing;
      this._v2 = this._v2 || new THREE.Vector3();
      this._v2.set(at.x, lp ? lp.top + 0.3 : world.heightAt(at.x, at.z) + 0.2, at.z).project(camera);
      const visible = this._v2.z < 1 && Math.abs(this._v2.x) < 1.05 && Math.abs(this._v2.y) < 1.05;
      const d = Math.hypot(at.x - ball.x, at.z - ball.z);
      const merged = visiblePinDistance !== null && (Math.abs(d - visiblePinDistance) <= 2 || Math.hypot(at.x - world.cup.x, at.z - world.cup.z) <= 3);
      const surface = this.rest?.surface;
      const label = lp ? 'Bounce pad' : surface ? surface[0].toUpperCase() + surface.slice(1) : 'Finish';
      this.hud.setLandTag(`◎ ${label} ~${Math.round(d)}y`, (this._v2.x * 0.5 + 0.5) * window.innerWidth, (-this._v2.y * 0.5 + 0.5) * window.innerHeight, visible && !merged);
    } else {
      this.hud.setLandTag('', 0, 0, false);
    }

    if (this.state === 'aim' || this.state === 'swing' || this.state === 'flight') {
      // Wind arrow in screen space: up = away from the camera
      const dirX = Math.cos(this.aimAngle), dirZ = Math.sin(this.aimAngle);
      const w = this.env;
      const forward = w.windX * dirX + w.windZ * dirZ;
      const right = w.windX * -dirZ + w.windZ * dirX;
      this.hud.setWind(Math.round(Math.hypot(w.windX, w.windZ)), Math.atan2(right, forward));
      this.mapTimer = (this.mapTimer || 0) - dt;
      if (this.mapTimer <= 0) {
        this.mapTimer = 0.08;
        const aiming = this.state !== 'flight';
        this.hud.drawMinimap(world, ball, aiming ? this.landing : null, aiming && world.lane ? this.previewPts : null);
      }
    }
  }

  /** Test/capture hook: with `manual` set, advance exactly one frame. */
  debugFrame(dt, render = true) {
    if (!this.paused) this.update(dt);
    this.updateVisuals(dt);
    if (render) this.renderer.render(this.scene, this.camera);
  }

  /** Test hook: jump to hole `index` (0-based) of the round. */
  debugGoto(index) {
    this.round.index = index;
    this.hud.clearLayer();
    this.startHole();
  }

  /** Test hook: rebuild the current hole in another world (a biome id). */
  debugBiome(biome) {
    const spec = designHole(this.world.spec.seed, this.world.spec.number, { biome });
    this.loadWorld(spec);
    placeBall(this.ball, this.world, this.world.tee.x, this.world.tee.z);
    this.aimAngle = Math.atan2(this.world.cup.z - this.ball.z, this.world.cup.x - this.ball.x);
    if (this.state === 'aim') this.beginAim();
  }

  /** Test hook: drop the ball `dist` yards from the pin and take aim. */
  debugPlace(dist, angle = 0.6) {
    const { world, ball } = this;
    this.hud.clearLayer();
    this.hud.setPlayVisible(true);
    this.strokes = Math.max(1, this.strokes);
    placeBall(ball, world, world.cup.x + Math.cos(angle) * dist, world.cup.z + Math.sin(angle) * dist);
    this.ballMesh.visible = this.blob.visible = true;
    this.beginAim();
  }

  /** Drop resolution if the device cannot hold frame rate. */
  adaptQuality(dt) {
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    if (avg <= 1 / 42) return;
    if (this.pixelRatio > 1) {
      this.qualityPixelCap = Math.max(1, this.pixelRatio - 0.25);
      this.resize();
    } else if (this.sun.castShadow) {
      // Last resort: real shadows go, the ball's blob shadow stays
      this.sun.castShadow = false;
    }
  }
}
