import { EVENTS } from '../core/events.js';
import { RELICS, RARITY_COLORS, SYNERGIES, activeSynergies, describeRelicImpact } from '../core/relics.js';
import { MULTIPLAYER_ENABLED } from '../net/config.js';
import { SWING, markerToPercent, strikeInGoodWindow } from '../core/swing.js';
import { glyph, pips, tipIcon } from './glyphs.js';
import { blobRadius, greenDistance } from '../course/shapes.js';

/**
 * The HUD — DOM over the canvas, laid out for thumbs.
 *
 *   top:     menu · hole/par/yards · score
 *   sides:   wind + points (left), minimap (right)
 *   bottom:  club picker (left thumb), SWING button (right thumb), meter above
 *
 * The HUD holds no game state: the game pushes values in and gets callbacks
 * out, so it can be restyled without touching the rules.
 */

/** The bus-ride setting: meters pause where the tap belongs. */
const steadyLabel = (on) => (on ? 'STEADY MODE · ON' : 'STEADY MODE · OFF');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const el = (tag, cls, html) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (html != null) node.innerHTML = html;
  return node;
};

// Card data can come from a room server with emoji unsupported by the device.
const cardSymbols = new Map(Object.entries({
  treatbag: '♥', tailwind: '≈', bigcup: '◎', boots: '▲', steady: '+',
  rain: '☂', tiny: '◦', wobble: '≈', rocket: '↗', moon: '☽', magnet: '∩',
  mulligan: '↩', relicReroll: '↻', mysteryRelic: '◇', fog: '≡', bouncy: '●', backwards: '↔',
}));
const cardSymbol = card => cardSymbols.get(card.id) || '✦';
const TWIST_HINTS = { moon: 'High float', bucket: '1.7× cup', gale: 'Strong wind' };
const RELIC_HINTS = {
  campfireCocoa: 'pet/treat Kuri', spinDoctor: 'shape/wedge spin', ringSeeker: 'fly sky rings',
  ringMagnet: 'fly sky rings', sandMaster: 'rough/sand saves', magneticLip: 'cup-edge saves',
  bunkerRocket: 'bunker escapes', ricochetBark: 'tree bounces', tailwindSail: 'tailwind carry',
  eagleEye: 'score an eagle', featherTee: 'tee off', windWhisperer: 'play crosswinds',
  sweetSpot: 'time your strike', fairwayStreak: 'chain fairways', glassCannon: 'hit full shots',
  luckyCollar: 'earn stars', rainTamer: 'play rainy holes', mulliganPocket: 'finish three holes',
  goldenPutter: 'putt on green', uphillGoat: 'hit uphill', birdieFever: 'score a birdie',
  bouncyCork: 'skim water', albatrossFeather: 'hit long shots', moonStone: 'launch high',
  steadyGlove: 'time your swing',
};
const twistSymbol = event => Object.hasOwn(EVENTS, event.id) ? EVENTS[event.id].e : '✦';
function outlineIcon(path, size = 24) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
}

const weatherPaths = {
  clear: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
  breezy: 'M2 9h12a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M4 19h5',
  overcast: 'M6 18a5 5 0 0 1-1-10 7 7 0 0 1 13-1 5.5 5.5 0 0 1 0 11Z',
  rain: 'M3 13a9 9 0 0 1 18 0Q17 10 15 13q-3-3-6 0-3-3-6 0Zm9 0v5a2 2 0 0 0 4 0',
  storm: 'M4 14a4 4 0 0 1 0-8 6 6 0 0 1 11-1 5 5 0 0 1 4 9M13 10l-5 7h4l-1 5 7-9h-5z',
  snow: 'M12 2v20M3.4 7l17.2 10M3.4 17 20.6 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l3-1V6m10 12v-3l3-1',
  mist: 'M6 11a6 6 0 0 1 12 0M12 2v1M4 5l2 2m12 0 2-2M3 13h18M6 17h13M3 21h12',
  petals: 'M4 18C3 10 9 3 20 3c0 10-6 17-14 16m-3 3L15 9',
  ash: 'M12 2c2 7-3 8 1 11 2-1 3-4 3-6 7 7 4 15-4 15C4 22 2 15 6 9c0 3 1 4 2 5 0-5 4-7 4-12Z',
  still: 'M4 9h10m3 0h3M7 14h13M4 19h9',
};
function weatherHtml({ kind, label = kind }) {
  if (!label) return '';
  const path = weatherPaths[label === 'Still Air' ? 'still' : kind];
  return `${typeof path === 'string' ? outlineIcon(path, 14) : ''}${esc(label)}`;
}

const vsPar = (n) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);
const skyLabel = (mode) => `SKY · ${mode.toUpperCase()}`;
const musicLabel = (on) => (on ? '♪ MUSIC ON' : '♪ MUSIC OFF');
/** The first switch-on downloads the band, so the label waits for the outcome. */
const toggleMusic = (button, onMusic) => {
  button.textContent = '♪ MUSIC …';
  onMusic().then((on) => { button.textContent = musicLabel(on); });
};

const TAG_SVGS = {
  wind: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h11a3 3 0 1 0-3-3"/><path d="M3 14h15a2.5 2.5 0 1 1-2.5 2.5"/><path d="M3 19h8a2 2 0 1 1-2 2"/></svg>',
  power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 10-12h-7l0-8z" fill="currentColor" fill-opacity=".22"/></svg>',
  camp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="8.5" r="2" fill="currentColor"/><circle cx="12" cy="6.5" r="2" fill="currentColor"/><circle cx="16.5" cy="8.5" r="2" fill="currentColor"/><path d="M7.5 16c0-2.5 2-4.5 4.5-4.5s4.5 2 4.5 4.5c0 1.8-1.3 3-3 3h-3c-1.7 0-3-1.2-3-3z" fill="currentColor" fill-opacity=".25"/></svg>',
  precision: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  shortgame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21V4l9 3.5-9 3.5" fill="currentColor" fill-opacity=".22"/><path d="M8 21V4"/><ellipse cx="11" cy="20.5" rx="6" ry="1.8"/></svg>',
  chaos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" fill="currentColor" fill-opacity=".22"/><path d="M16 4l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" fill="currentColor"/></svg>',
  synergy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l2.6 6.8L21.5 12l-6.9 3.2L12 22l-2.6-6.8L2.5 12l6.9-3.2z" fill="currentColor" fill-opacity=".28"/></svg>',
  default: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 20 12 12 21 4 12z" fill="currentColor" fill-opacity=".22"/></svg>',
};
const relicId = item => typeof item === 'string' ? item : item.id;
const relicInfo = item => typeof item === 'string' ? { id: item, ...RELICS[item] } : item;
const relicIcons = {
  ricochetBark: outlineIcon('M7 2l5 8H9l4 6H2l4-6H3zM7 16v5m5-2 4-6 5 3m0-5v5h-5'),
  bunkerRocket: outlineIcon('M2 18q4 6 10 1m-6-4 3-4 4 4-4 3m1-8q3-6 11-7-1 8-7 11z'),
  ringMagnet: outlineIcon('M20 9a8 6-30 1 1-16 6 8 6-30 1 1 16-6ZM12 3v3m0 12v3M2 12h4m12 0h4'),
  tailwindSail: outlineIcon('M12 3v14H4zm3 3 5 10h-5zM2 19h20l-4 3H6z'),
  campfireCocoa: outlineIcon('M4 10h12v6a6 6 0 0 1-12 0zm12 1h2a3 3 0 1 1-2 5M7 7c-3-3 2-3 0-6m5 6c-3-3 2-3 0-5'),
  eagleEye: outlineIcon('M2 8l19-4-3 6 4 2-6 3c-2 5-6 6-11 6l3-5-5-2 5-3zM15 9h1'),
};
const relicIconSvg = item => relicIcons[item?.id] || TAG_SVGS[item?.tags?.[0]] || TAG_SVGS.default;

export function scoreName(strokes, par) {
  if (strokes === 1) return 'HOLE IN ONE!';
  const d = strokes - par;
  if (d <= -3) return 'ALBATROSS!';
  if (d === -2) return 'EAGLE!';
  if (d === -1) return 'BIRDIE!';
  if (d === 0) return 'PAR';
  if (d === 1) return 'BOGEY';
  if (d === 2) return 'DOUBLE BOGEY';
  return `+${d}`;
}

export class Hud {
  constructor(handlers) {
    this.h = handlers;
    this.root = el('div');
    this.root.id = 'hud';
    document.body.appendChild(this.root);

    this.root.innerHTML = `
      <div class="top play">
        <button class="menu-btn" aria-label="Menu">☰</button>
        <div class="pill hole-pill"><div class="big"></div><div class="small"></div></div>
        <div class="spacer"></div>
        <div class="pill score-pill"><div class="big">E</div><div class="small">SHOT 1</div></div>
      </div>
      <div class="side-left play">
        <div class="pill wind"><svg class="wind-arrow" viewBox="0 0 24 24"><path d="M12 2 L19 14 L13.5 12.5 L13.5 22 L10.5 22 L10.5 12.5 L5 14 Z" fill="#fff8ec"/></svg><span></span></div>
        <div class="pill twist-pill hidden"></div>
        <details class="round-details"><summary>Round info</summary>
          <div class="pill weather-pill hidden"></div>
          <div class="shot-rewards"><div class="pill points">★ 0</div><div class="pill goal hidden"></div></div>
        <div class="relic-strip play"><div class="relic-items"></div><output></output></div>
        </details>
        <div class="hole-tools"></div>
      </div>
      <div class="side-right play"><button class="map-toggle" aria-label="Expand hole map" aria-expanded="false">
        <canvas id="minimap" width="208" height="208" aria-hidden="true"></canvas>
        <span class="map-caption">Hole map <b aria-hidden="true">⤢</b></span>
        <span class="map-key">● Ball · ◎ Aim · ⚑ Cup</span>
      </button><div class="shot-plan" hidden>
        <button type="button" class="plan-toggle" aria-expanded="false" aria-controls="plan-steps">Plan shot</button>
        <div id="plan-steps" hidden><output class="plan-value"></output><div class="plan-buttons">
          <button type="button" data-step="-1">−1 yd</button><button type="button" data-step="1">+1 yd</button>
        </div><button class="plan-steady" type="button" aria-pressed="false">Slower meter</button></div></div></div>
      <div class="pin-tag play hidden"></div>
      <div class="pin-tag land play hidden"></div>
      <div class="carry hidden"></div>
      <button class="putt-continue" type="button" hidden></button>
      <div class="callouts"></div>
      <div class="tutorial"><div class="pill hint hidden"></div></div>
      <div class="meter hidden">
        <div class="swing-instruction"><div class="swing-cue" role="status"></div><span class="swing-reading" aria-hidden="true"></span></div>
        <div class="caption"></div>
        <div class="pace-info"><span class="putt-read"></span><span class="putt-charge"></span></div>
        <div class="flag-rail"><div class="flag hidden"></div><div class="max-tag">MAX</div></div>
        <div class="track">
          <div class="fill"></div>
          <div class="zone good"></div><div class="zone pure"></div>
          <div class="ideal"></div>
          <div class="line"></div>
          <div class="lock hidden"></div>
          <div class="marker"></div>
        </div>
        <button class="meter-input" type="button" hidden></button>
      </div>
      <div class="kuri-dock play" hidden><div class="bond-wrap"><button type="button" class="bond" aria-controls="kuri-status" aria-expanded="false"></button><div id="kuri-status" hidden><strong></strong><small></small><span></span></div></div><button class="pet">♥ Pet</button><button class="treat">♦ Treat <b></b></button></div>
      <div class="bottom play">
        <div class="club-wrap">
          <div class="pill lie hidden"></div>
          <div class="club">
            <button class="prev" aria-label="Longer club">‹</button>
            <div class="info"><div class="name"></div><div class="yards"></div></div>
            <button class="next" aria-label="Shorter club">›</button>
          </div>
        </div>
        <button class="swing-btn">SWING</button>
      </div>
      <div class="layer"></div>
    `;

    const q = (s) => this.root.querySelector(s);
    this.playEls = [...this.root.querySelectorAll('.play')];
    this.holeBig = q('.hole-pill .big');
    this.holeSmall = q('.hole-pill .small');
    this.scoreBig = q('.score-pill .big');
    this.scoreSmall = q('.score-pill .small');
    this.wind = q('.wind');
    this.windArrow = q('.wind-arrow');
    this.windText = q('.wind span');
    this.weather = q('.weather-pill');
    this.twist = q('.twist-pill');
    this.relicStrip = q('.relic-strip');
    this.holeTools = q('.hole-tools');
    this.dogDock = q('.kuri-dock');
    this.bondButton = q('.bond');
    this.dogStatus = q('#kuri-status');
    this.bondButton.addEventListener('click', () => this.setDogStatusOpen(this.dogStatus.hidden));
    this.dismissDogStatus = e => {
      if (!this.dogDock.contains(e.target)) this.setDogStatusOpen(false);
    };
    q('.pet').addEventListener('click', () => this.h.onPetDog?.());
    q('.treat').addEventListener('click', () => this.h.onGiveTreat?.());
    this.root.addEventListener('click', e => {
      if (e.target.closest('button:enabled')) this.h.onUiClick?.();
    }, true);
    this.root.addEventListener('pointerover', e => {
      const button = e.target.closest('button:enabled');
      if (e.pointerType === 'mouse' && button && !button.contains(e.relatedTarget)) this.h.onUiHover?.();
    });
    this.points = q('.points');
    this.goal = q('.goal');
    this.minimap = q('#minimap');
    this.pinTag = q('.pin-tag:not(.land)');
    this.landTag = q('.pin-tag.land');
    this.callouts = q('.callouts');
    this.carry = q('.carry');
    this.puttContinue = q('.putt-continue');
    this.puttContinue.addEventListener('click', () => this.h.onPuttContinue());
    this.hintEl = q('.hint');
    this.meter = q('.meter');
    this.meterCaption = q('.meter .caption');
    this.puttRead = q('.meter .putt-read');
    this.puttCharge = q('.meter .putt-charge');
    this.meterFlag = q('.meter .flag');
    this.swingCue = q('.swing-cue');
    this.swingReading = q('.swing-reading');
    this.meterInput = q('.meter-input');
    this.meterInput.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      this.h.onSwingDown();
    });
    // Space on a native button normally activates on release. Score the press.
    this.meterInput.addEventListener('keydown', e => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault();
      if (!e.repeat) this.h.onSwingDown();
    });
    // Assistive technologies can activate a button without a pointer or key event.
    this.meterInput.addEventListener('click', e => {
      if (e.detail === 0) this.h.onSwingDown();
    });
    this.roundDetails = q('.round-details');
    for (const type of ['keydown', 'keyup']) this.roundDetails.addEventListener(type, event => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
    this.fill = q('.meter .fill');
    this.zoneGood = q('.meter .zone.good');
    this.zonePure = q('.meter .zone.pure');
    this.ideal = q('.meter .ideal');
    this.line = q('.meter .line');
    this.lock = q('.meter .lock');
    this.marker = q('.meter .marker');
    this.clubName = q('.club .name');
    this.clubYards = q('.club .yards');
    this.lie = q('.lie');
    this.swingBtn = q('.swing-btn');
    this.layer = q('.layer');
    this.bottom = q('.bottom');

    q('.menu-btn').addEventListener('click', () => this.h.onMenu());
    q('.club .prev').addEventListener('click', () => this.h.onClub(-1));
    q('.club .next').addEventListener('click', () => this.h.onClub(1));
    q('.club .info').addEventListener('click', () => this.h.onClub(1));

    // The swing button works on press AND release (putts are hold-to-charge)
    const down = (e) => {
      e.preventDefault();
      try { this.swingBtn.setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
      this.swingBtn.classList.add('down');
      this.h.onSwingDown();
    };
    const up = (e) => {
      e.preventDefault();
      if (!this.swingBtn.classList.contains('down')) return;
      this.swingBtn.classList.remove('down');
      this.h.onSwingUp();
    };
    this.swingBtn.addEventListener('pointerdown', down);
    this.swingBtn.addEventListener('pointerup', up);
    this.swingBtn.addEventListener('pointercancel', up);
    this.swingBtn.addEventListener('contextmenu', (e) => e.preventDefault());

    this.mapCtx = this.minimap.getContext('2d');
    this.mapToggle = q('.map-toggle');
    this.shotPlan = q('.shot-plan');
    this.planToggle = q('.plan-toggle');
    this.planSteps = q('#plan-steps');
    this.planValue = q('.plan-value');
    this.planSteady = q('.plan-steady');
    this.planSteady.addEventListener('click', () => this.h.onSteady());
    this.planToggle.addEventListener('click', () => this.h.onShotPlan());
    for (const b of this.planSteps.querySelectorAll('[data-step]')) {
      b.addEventListener('click', () => this.h.onPlanStep(Number(b.dataset.step)));
    }
    for (const type of ['keydown', 'keyup']) this.shotPlan.addEventListener(type, event => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
    this.mapToggle.addEventListener('click', () => {
      this.setMapExpanded(this.mapToggle.getAttribute('aria-expanded') !== 'true');
    });
    for (const type of ['keydown', 'keyup']) this.mapToggle.addEventListener(type, event => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
    this.setPlayVisible(false);
  }

  // --- Visibility -------------------------------------------------------------

  setPlayVisible(v) {
    for (const node of this.playEls) node.classList.toggle('hidden', !v);
    if (!v) { this.setDogStatusOpen(false); this.meter.classList.add('hidden'); this.hintEl.classList.add('hidden'); this.demo(null); }
  }

  setControlsVisible(v) { this.bottom.classList.toggle('hidden', !v); }

  setSteadyMeter(on) { this.planSteady.setAttribute('aria-pressed', String(on)); }

  setPuttContinue(label) {
    this.puttContinue.hidden = !label;
    this.puttContinue.textContent = label;
    this.root.classList.toggle('putt-outcome', !!label);
  }

  setShotPlan(visible, open, putting) {
    this.root.classList.toggle('planning-shot', visible && open);
    this.shotPlan.hidden = !visible;
    this.planSteps.hidden = !open;
    this.planToggle.setAttribute('aria-expanded', String(open));
    this.planToggle.textContent = open ? 'Back to ball' : putting ? 'Plan putt' : 'Plan shot';
    if (open) this.setMapExpanded(false);
    for (const b of this.planSteps.querySelectorAll('[data-step]')) {
      b.textContent = (b.dataset.step === '1' ? '+1' : '−1') + (putting ? '%' : ' yd');
    }
  }

  setMapExpanded(expanded) {
    this.mapToggle.setAttribute('aria-expanded', String(expanded));
    this.mapToggle.setAttribute('aria-label', expanded ? 'Collapse hole map' : 'Expand hole map');
  }

  setSwinging(v) {
    this.root.classList.toggle('swinging', v);
    if (v) {
      this.setMapExpanded(false);
      this.roundDetails.open = false;
    }
  }

  // --- Top / side readouts ------------------------------------------------------

  setHole({ index, total, par, yards, lane = false }) {
    this.roundDetails.open = false;
    this.root.classList.toggle('putt-course', lane);
    for (const button of this.root.querySelectorAll('.course-action')) this.placeCourseAction(button);
    this.setMapExpanded(false);
    this.holeBig.textContent = `Hole ${index} of ${total}`;
    this.holeSmall.textContent = `Par ${par} · ${yards} yd`;
  }

  setScore({ strokes, total, shotLabel }) {
    this.scoreBig.textContent = vsPar(total);
    this.scoreSmall.textContent = shotLabel || `SHOT ${strokes + 1}`;
  }

  setPoints(points, bump) {
    this.points.textContent = `★ ${points.toLocaleString()}`;
    if (bump) {
      this.points.classList.remove('bump');
      void this.points.offsetWidth;
      this.points.classList.add('bump');
    }
  }

  /** The hole's challenge, under the points. done: null = in play, true/false = result. */
  setChallenge(text, done) {
    this.goal.classList.toggle('hidden', !text);
    this.goal.classList.toggle('won', done === true);
    this.goal.textContent = text ? `${done === true ? '★' : '☆'} Bonus · ${text}` : '';
  }

  /** angle: radians, 0 = blowing straight up the screen (away from camera). */
  setWind(speed, angle) {
    this.wind.classList.toggle('calm', speed < 1);
    this.windText.textContent = speed < 1 ? 'CALM' : `${speed} mph`;
    this.windArrow.style.transform = `rotate(${angle}rad)`;
  }

  setTwist(event) {
    const hint = event && Object.hasOwn(TWIST_HINTS, event.id) ? TWIST_HINTS[event.id] : '';
    this.twist.innerHTML = event ? `${twistSymbol(event)} ${esc(event.label)}${hint ? `<small> · ${hint}</small>` : ''}` : '';
    this.twist.classList.toggle('hidden', !event);
  }

  setWeather({ kind = '', label = kind } = {}) {
    if (this.weather.dataset.kind === kind && this.weather.textContent === label) return;
    this.weather.innerHTML = weatherHtml({ kind, label });
    this.weather.dataset.kind = kind;
    this.weather.classList.toggle('hidden', !label);
    const badge = this.layer.querySelector('.title-weather');
    if (badge) badge.innerHTML = this.weather.innerHTML;
  }

  setDogStatusOpen(open) {
    this.dogStatus.hidden = !open;
    this.bondButton.setAttribute('aria-expanded', String(open));
    if (open) document.addEventListener('click', this.dismissDogStatus, true);
    else document.removeEventListener('click', this.dismissDogStatus, true);
  }

  setDogHud({ visible = true, treats = 0, bondLevel = 0, bondTitle = '', bondProgress = 0, treatBuff = false, busy = false } = {}) {
    const key = JSON.stringify([visible, treats, bondLevel, bondTitle, bondProgress, treatBuff, busy]);
    if (key === this.dogHudKey) return;
    this.dogHudKey = key;
    this.dogDock.hidden = !visible;
    const bond = this.dogDock.querySelector('.bond');
    bond.textContent = `♥ Kuri · ${bondLevel}${treatBuff ? ' ✦' : ''}`;
    if (!visible) this.setDogStatusOpen(false);
    this.dogStatus.querySelector('strong').textContent = `Lv. ${bondLevel} · ${bondTitle}`;
    this.dogStatus.querySelector('small').textContent = `Bond XP · ${Math.round(bondProgress * 100)}%`;
    this.dogStatus.querySelector('span').textContent = treatBuff
      ? 'Happy Kuri · +25% ★ · +8% cup · Forage+ · 1 hole left'
      : 'Give a treat for +25% ★ & cup luck';
    bond.style.setProperty('--progress', `${Math.max(0, Math.min(1, bondProgress)) * 100}%`);
    this.dogDock.querySelector('.treat b').textContent = treats;
    this.dogDock.querySelector('.pet').disabled = busy;
    this.dogDock.querySelector('.treat').disabled = busy || treats < 1;
  }

  setRelics(relics = [], synergies = []) {
    const key = JSON.stringify([relics, synergies]);
    if (key === this.relicHudKey) return;
    this.relicHudKey = key;
    const items = this.relicStrip.querySelector('.relic-items');
    const detail = this.relicStrip.querySelector('output');
    items.replaceChildren();
    detail.textContent = '';
    const addBadge = (item, svg) => {
      const button = el('button');
      button.innerHTML = svg;
      button.style.color = RARITY_COLORS[item.rarity] || '#e8aaff';
      button.title = [item.label || item.name || item.id, item.blurb].filter(Boolean).join(' · ');
      button.setAttribute('aria-label', button.title);
      button.onclick = () => { detail.textContent = detail.textContent === button.title ? '' : button.title; };
      button.onblur = () => { detail.textContent = ''; };
      items.appendChild(button);
    };
    relics.map(relicInfo).forEach(item => addBadge(item, relicIconSvg(item)));
    synergies.forEach(value => {
      const item = typeof value === 'string' ? SYNERGIES.find(s => s.id === value) || { label: value } : value;
      addBadge(item, TAG_SVGS.synergy);
    });
  }

  showRelicDraft({ holeIndex = 0, nextHole, choices = [], activeRelics = [], activeSynergies: active = [], rerollsLeft = 0, onReroll, onPick, onSkip }) {
    this.clearLayer();
    const owned = activeRelics.map(relicId);
    const unlocked = new Set([...active.map(relicId), ...activeSynergies(owned).map(relicId)]);
    const cards = choices.map(relicInfo).map((item, index) => {
      const unlocks = activeSynergies([...owned, item.id]).filter(s => !unlocked.has(s.id));
      const paths = SYNERGIES.filter(s => item.tags?.includes(s.tag) && !unlocked.has(s.id));
      const preview = unlocks.length
        ? unlocks.map(s => `<em class="unlocks"><b>✦ Unlock ${esc(s.label)}</b>${esc(s.blurb)}</em>`).join('')
        : `<em>${esc(paths.length ? paths.map(s => `${s.label} 1/2`).join(' · ') : (item.tags || []).join(' · '))}</em>`;
      return `<button class="draft-choice" data-index="${index}" data-rarity="${esc(item.rarity || 'common')}">
        <small>${esc(item.rarity || 'common')}</small><i>${relicIconSvg(item)}</i>
        <strong>${esc(item.label || item.name || item.id)}</strong><span>${esc(item.blurb || '')}</span>
        ${item.opportunity ? `<span>${esc(item.opportunity)}</span>` : ''}${preview}</button>`;
    }).join('');
    const node = el('div', 'overlay dim', `<section class="card draft" role="dialog" aria-modal="true" aria-label="Choose a relic">
      <h2>HOLE ${esc(holeIndex + 1)} COMPLETE</h2><h1>Choose a relic</h1>
      ${nextHole ? `<p>${esc(nextHole)}</p>` : ''}<div class="draft-grid">${cards}</div><div class="draft-actions">
        ${rerollsLeft > 0 && onReroll ? `<button class="btn ghost" data-reroll>Reroll (${rerollsLeft})</button>` : ''}
        <button class="btn ghost" data-skip>Skip draft</button></div></section>`);
    node.addEventListener('click', e => {
      const button = e.target.closest('button');
      if (!button || !node.isConnected) return;
      if (button.hasAttribute('data-reroll')) {
        const fresh = onReroll();
        if (Array.isArray(fresh) && node.isConnected) {
          this.showRelicDraft({ holeIndex, nextHole, choices: fresh, activeRelics, activeSynergies: active,
            rerollsLeft: rerollsLeft - 1, onReroll, onPick, onSkip });
        }
        return;
      }
      node.remove();
      if (button.hasAttribute('data-skip')) onSkip?.();
      else onPick?.(relicId(choices[Number(button.dataset.index)]));
    });
    this.layer.appendChild(node);
    node.querySelector('button')?.focus({ preventScroll: true });
  }

  setClub({ name, yards, lie, lieBad, canChange }) {
    this.clubName.textContent = name;
    this.clubYards.textContent = yards;
    this.lie.textContent = lie || '';
    this.lie.classList.toggle('hidden', !lie);
    this.lie.classList.toggle('bad', !!lieBad);
    for (const button of this.bottom.querySelectorAll('.club button')) {
      button.hidden = button.disabled = !canChange;
    }
  }

  setPinTag(text, x, y, visible) {
    text = text.replace(/^⚑\s*(?=\d)/, '⚑ Pin ');
    this.pinPosition = { x, y, visible };
    this.pinTag.classList.toggle('hidden', !visible);
    if (visible && this.pinTag.textContent !== text) this.pinTag.textContent = text;
    this.positionTags();
  }

  setLandTag(text, x, y, visible) {
    text = text.replace(/^◎ BOING · /, '◎ Boing ').replace(/^◎\s*(?=\d)/, '◎ Land ');
    // The caller also uses false for a merged, on-screen pin. Only recover
    // a clipped projection when it still carries a landing estimate.
    const offscreen = x < 0 || x > window.innerWidth || y < 0 || y > window.innerHeight;
    visible = Boolean(text && Number.isFinite(x) && Number.isFinite(y) && (visible || offscreen));
    if (visible && y < 84) text = '↑ ' + text;
    this.landPosition = { x, y, visible };
    this.landTag.classList.toggle('hidden', !visible);
    if (visible && this.landTag.textContent !== text) this.landTag.textContent = text;
    this.positionTags();
  }

  positionTags() {
    const pin = this.pinPosition, land = this.landPosition;
    const width = window.innerWidth;
    const bottom = window.innerHeight - 24;
    const clampY = y => Math.max(54, Math.min(y, bottom));
    let pinY = pin?.visible ? clampY(pin.y) : 0;
    const pinWidth = pin?.visible ? this.pinTag.offsetWidth : 0;
    let pinX = pin?.visible ? Math.max(8, Math.min(pin.x + 12, width - pinWidth - 8)) : 0;
    let landX, landY;
    if (land?.visible) {
      let x = land.x + 12;
      if (width <= 480 && Math.abs(land.x - width / 2) < 48) x = width / 2 + 38;
      landX = Math.max(8, Math.min(x, width - this.landTag.offsetWidth - 8));
      landY = Math.max(84, Math.min(land.y, bottom));
    }
    if (pin?.visible && land?.visible && Math.abs(pin.x - land.x) < 80 && Math.abs(pinY - landY) < 60) {
      // Give the pin and the landing point opposite shoulders of the trajectory.
      const left = Math.min(pin.x - 22 - pinWidth, landX - 12 - pinWidth);
      if (left >= 8) pinX = left;
      else {
        pinY = Math.min(pinY, bottom - 30);
        landY = Math.max(landY, pinY + 30);
      }
    }
    if (pin?.visible) this.pinTag.style.transform = `translate(${pinX}px, ${pinY}px) translateY(-80%)`;
    if (land?.visible) this.landTag.style.transform = `translate(${landX}px, ${landY}px)`;
  }

  /** Name the next input. At address, say how power will be set. */
  setAction(kind, full = false) {
    const faces = {
      swing:   ['tap', 'SWING', 'ready', full ? 'Tap to swing at full power' : 'Tap to swing and set power'],
      power:   ['tap', 'POWER', 'go', 'Tap to set power'],
      wait:    ['wait', 'WAIT', 'disabled', 'Power builds automatically'],
      strike:  ['tap', 'STRIKE', 'go', 'Tap when the marker reaches gold'],
      hold:    ['hold', 'Hold to putt', 'ready', 'Hold to putt'],
      release: ['release', 'RELEASE', 'go', 'Let go'],
      tap:     ['tap', 'PUTT', 'go', 'Tap to putt'],
    };
    const [gesture, action, mode, label] = faces[kind];
    const key = `${kind}${full ? '+' : ''}`;
    if (this.actionKind !== key) {
      this.actionKind = key;
      const detail = kind === 'swing' ? `<small>${full ? 'Auto power' : 'Set power'}</small>` : '';
      this.swingBtn.innerHTML = glyph(gesture) + `<span class="swing-action">${action}</span>` + detail;
      this.swingBtn.setAttribute('aria-label', label);
    }
    this.swingBtn.classList.toggle('pulse', mode === 'ready');
    this.swingBtn.classList.toggle('go', mode === 'go');
    this.swingBtn.classList.toggle('disabled', mode === 'disabled');
  }

  // --- Meter --------------------------------------------------------------------

  /** Full-swing meter: late zone | strike line | power -> */
  showSwingMeter(idealPower, zone = 1) {
    this.meter.classList.remove('hidden');
    this.meter.dataset.mode = 'swing';
    this.targetPower = idealPower;
    this.swingTightness = 1 / zone;
    this.meter.classList.remove('on-target');
    const pct = markerToPercent;
    // zone < 1: the sweet spot has shrunk (later in the round)
    const drawBand = (element, threshold) => {
      const limit = threshold * zone;
      const span = limit * SWING.WINDOW;
      const from = limit >= SWING.LATE_CAP ? SWING.FLOOR : Math.max(SWING.FLOOR, SWING.LINE - span);
      const to = limit >= 1 ? 100 : Math.min(100, SWING.LINE + span);
      element.style.left = `${pct(from)}%`;
      element.style.width = `${pct(to) - pct(from)}%`;
    };
    this.line.style.left = `${pct(SWING.LINE)}%`;
    drawBand(this.zonePure, SWING.PURE_MAX);
    drawBand(this.zoneGood, SWING.GOOD_MAX);
    this.zonePure.classList.remove('hidden');
    this.zoneGood.classList.remove('hidden');
    this.line.classList.remove('hidden');
    this.ideal.classList.toggle('hidden', idealPower == null || idealPower >= 99.5);
    if (idealPower != null) this.ideal.style.left = `${pct(idealPower)}%`;
    this.lock.classList.add('hidden');
    this.fill.style.left = `${pct(0)}%`;
    this.fill.style.width = '0%';
    this.setMeterAuto(false);
  }

  /** Full-power shot: the bar is filling itself to the MAX tag at its end. */
  setMeterAuto(on) { this.meter.classList.toggle('auto', on); }

  updateSwingMeter(swing) {
    const pct = markerToPercent;
    this.marker.style.left = `${pct(swing.marker)}%`;
    this.meter.classList.toggle('on-target', swing.phase === 'accuracy' && strikeInGoodWindow(swing.marker, this.swingTightness));
    if (swing.phase === 'power') {
      this.fill.style.width = `${pct(swing.marker) - pct(0)}%`;
      const reading = `${Math.round(swing.marker)}%`;
      if (this.swingReading.textContent !== reading) this.swingReading.textContent = reading;
    } else if (swing.phase === 'accuracy') {
      const reading = `${Math.round(swing.power)}% power`;
      if (this.swingReading.textContent !== reading) this.swingReading.textContent = reading;
      this.fill.style.width = `${pct(swing.power) - pct(0)}%`;
      this.lock.classList.remove('hidden');
      this.lock.style.left = `${pct(swing.power)}%`;
    }
  }

  /** Putt meter: plain 0..100 fill with the dead-weight pace marked. */
  showPuttMeter(idealPct, crossfall = null) {
    const grade = Math.round(Math.abs(crossfall) * 100);
    const read = crossfall == null ? '' : grade ? ' | ' + grade + '% ' + (crossfall > 0 ? 'right' : 'left') : ' | Level across';
    this.puttTargetText = Math.round(idealPct) + '%' + read;
    this.puttRead.textContent = 'Release at ' + this.puttTargetText;
    this.puttCharge.textContent = 'Pace 0%';
    this.meter.classList.remove('hidden');
    this.meter.dataset.mode = 'putt';
    this.meterInput.hidden = true;
    this.setMeterAuto(false);
    this.zonePure.classList.add('hidden');
    this.zoneGood.classList.add('hidden');
    this.line.classList.add('hidden');
    this.lock.classList.add('hidden');
    this.ideal.classList.remove('hidden');
    this.ideal.style.left = `${idealPct}%`;
    this.fill.style.left = '0%';
    this.fill.style.width = '0%';
    this.marker.style.left = '0%';
  }

  updatePuttMeter(power) {
    const label = `Pace ${Math.round(power)}%`;
    if (this.puttCharge.textContent !== label) this.puttCharge.textContent = label;
    this.fill.style.width = `${power}%`;
    this.marker.style.left = `${power}%`;
  }

  /** Only ever a symbol now: 'ok' shows a tick (the putt line is good). */
  setMeterCaption(mark) { this.meterCaption.innerHTML = mark === 'ok' ? '<span class="ok">✓</span>' : ''; }

  /**
   * A gesture glyph standing on the bar exactly where the tap (or the
   * release) belongs. kind: 'tap' | 'release'; now = do it this instant,
   * later = not yet (dimmed: it marks the tap that is still to come).
   */
  setMeterFlag(pct, kind = 'tap', now = false, later = false) {
    if (pct != null && this.meter.dataset.mode === 'putt' && this.puttTargetText) {
      this.puttRead.textContent = (kind === 'tap' ? 'Tap at ' : 'Release at ') + this.puttTargetText;
    }
    this.meterFlag.classList.toggle('hidden', pct == null);
    if (pct == null) return;
    if (this.flagKind !== kind) { this.flagKind = kind; this.meterFlag.innerHTML = glyph(kind); }
    this.meterFlag.classList.toggle('now', now);
    this.meterFlag.classList.toggle('later', later);
    this.meterFlag.style.left = `${pct}%`;
  }

  /** Coach the next input where the player is watching the marker. */
  setMeterSteps(current) {
    if (current === 2) {
      this.swingCue.textContent = this.targetPower == null
        ? 'Wait for full power →'
        : `Tap at ${Math.round(this.targetPower)}% power →`;
    } else {
      this.swingCue.textContent = current === 3 ? 'Tap when white reaches gold' : '';
    }
    this.swingReading.textContent = current === 2 ? '0%' : '';
    this.meterInput.hidden = current !== 3 && !(current === 2 && this.targetPower != null);
    this.meterInput.setAttribute('aria-label', this.swingCue.textContent);
    this.meter.classList.toggle('strike-phase', current === 3);
  }

  hideMeter() { this.meter.classList.add('hidden'); }

  // --- Callouts / hints ---------------------------------------------------------

  clearCallouts() { this.callouts.replaceChildren(); }

  callout(text, kind = '') {
    const secondary = /small|pts/.test(kind);
    for (const old of [...this.callouts.children]) {
      const oldSecondary = old.matches('.small, .pts');
      if (!old.classList.contains('keep') && (secondary ? oldSecondary && old.textContent === text : !oldSecondary)) old.remove();
    }
    const node = el('div', `callout ${kind}`);
    node.textContent = text;
    this.callouts.appendChild(node);
    while (this.callouts.children.length > 4) {
      const oldest = this.callouts.querySelector(':is(.small, .pts):not(.keep)') || this.callouts.firstElementChild;
      oldest.remove();
    }
    node.addEventListener('animationend', () => node.remove());
  }

  /** Big live distance readout while a shot is in the air. */
  setCarry(text, sub = '') {
    this.carry.classList.toggle('hidden', !text);
    if (!text) return;
    const html = sub ? `${text}<small>${sub}</small>` : text;
    if (this.carryHtml !== html) { this.carryHtml = html; this.carry.innerHTML = html; }
  }

  /**
   * A ghost hand over the course showing a drag. kind: 'drag' | 'shape' |
   * null; warn adds a symbol above it (a tree in the way).
   */
  demo(kind, { high = false, low = false, warn = '' } = {}) {
    if (!this.demoEl) {
      this.demoEl = el('div', 'demo hidden');
      this.hintEl.before(this.demoEl);
    }
    const key = kind ? `${kind}|${warn}` : '';
    this.demoEl.classList.toggle('hidden', !kind);
    this.demoEl.classList.toggle('high', high);
    this.demoEl.classList.toggle('low', low);
    if (kind && this.demoKey !== key) this.demoEl.innerHTML = `${warn ? `<span class="warn">!</span>` : ''}${glyph(kind)}`;
    this.demoKey = key;
  }

  hint(text, high = false) {
    this.hintEl.classList.toggle('hidden', !text);
    this.hintEl.classList.toggle('high', high);
    if (this.hintText === text) return;
    this.hintText = text;
    this.hintEl.replaceChildren();
    for (const line of text.split('\n').filter(Boolean)) {
      const span = document.createElement('span');
      span.textContent = line;
      this.hintEl.appendChild(span);
    }
  }

  // --- Overlays -------------------------------------------------------------------

  clearLayer() { this.clearCallouts(); this.layer.innerHTML = ''; }

  showTitle({ islandDate, islandBest, sharedCourse, saved, best, daily, seed, music, sky, weather }) {
    this.clearLayer();
    const featured = sharedCourse ? '3' : 'island';
    const node = el('div', 'title round-title', `
      <div class="logo">
        <h1>THREE<span>WOOD</span></h1>
        <p>GOLF &amp; CAMPING</p>
      </div>
      <div class="title-actions">
        <button class="btn primary-play" data-a="${saved ? 'continue' : featured}">
          <small>${saved ? 'ROUND IN PROGRESS' : sharedCourse ? 'SHARED COURSE' : 'ISLAND THREE · ' + esc(islandDate.slice(5).replace('-', '/'))}</small>
          <strong>${saved ? 'Continue round' : 'Play 3 holes'} <span aria-hidden="true">↗</span></strong>
          <small>${saved ? 'Hole ' + saved.hole + ' · ' + vsPar(saved.total) : sharedCourse ? esc(seed) : islandBest == null ? 'Sky rings · Bank shot · Island green' : 'Your best on this course · ' + vsPar(islandBest)}</small>
        </button>
        <div class="title-options">
        <details name="title-section"><summary>Other rounds</summary><div class="mode-grid">
          ${saved || sharedCourse ? '<button class="btn ghost" data-a="island">Island Three</button>' : ''}
          ${saved && sharedCourse ? '<button class="btn ghost" data-a="3">Shared 3 holes</button>' : ''}
          <button class="btn ghost" data-a="9">Quick 9</button><button class="btn ghost" data-a="18">Play 18 holes</button>
          <button class="btn ghost" data-a="daily">Daily 18${daily ? ` · ${vsPar(daily.score)}` : ''}</button>
          ${MULTIPLAYER_ENABLED ? '<button class="btn friends" data-a="friends">Play with friends</button>' : ''}
        </div></details>
        <details name="title-section"><summary>Clubhouse</summary><div class="clubhouse-tools"><div class="title-more">
          <button data-a="camper">MY CAMPER</button>
          <button data-a="fishing">FISHING</button>
          <button data-a="grill">GRILL</button>
          <button data-a="hotpot">HOT POT</button>
          <button class="music-toggle" data-a="music">${musicLabel(music)}</button>
        </div><div class="title-foot">${best ? `Best 18 · ${vsPar(best.score)}<br>` : ''}<span class="title-weather">${weather ? weatherHtml(weather) : this.weather.innerHTML}</span>Course ${esc(seed)}${sky ? ` · ${sky}` : ''}<br><a href="/music/credits.txt" target="_blank" rel="noopener">Music credits</a></div></div></details></div>
      </div>`);
    node.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'music') toggleMusic(e.target, this.h.onMusic);
      else if (a) this.h.onStart(a);
    });
    this.layer.appendChild(node);
  }

  showIntro({ index, total, name, par, yards, blurb, biome, pips = 1, wind = 0, tip, challenge, target, toy = null, pond = null, crown = null, event = null, bought = [] }) {
    const cards = [...(crown?.cards || []), ...bought];
    this.clearLayer();
    const dots = '●'.repeat(pips) + '○'.repeat(5 - pips);
    const node = el('div', 'overlay pass', `
      <div class="intro hole-flyover">
        <div class="num">HOLE ${index} OF ${total} · PAR ${par} · ${yards} YD</div>
        <div class="name">${esc(name)}</div>
        <p class="hole-objective">${esc(toy?.blurb || blurb)}</p>
        <div class="tee-actions"><button class="btn" data-a="tee">Tee off</button><details class="hole-guide"><summary>Hole guide</summary>
        <div class="guide-body"><b>${esc(biome)} · ${wind >= 1 ? `Wind ${wind} mph` : 'Calm'}</b>
        <div class="cond" aria-label="Difficulty ${pips} out of 5"><span class="pips">${dots}</span></div>
        ${target ? `<p>Your best round took ${target} ${target === 1 ? 'stroke' : 'strokes'} here.</p>` : ''}
        ${crown?.final ? `<div class="final-word">${esc(crown.final)}</div>` : ''}
        ${event ? `<div class="room-event">${twistSymbol(event)} ${esc(event.label.toUpperCase())}<small>${esc(event.blurb)}</small></div>` : ''}
        ${pond ? `<div class="toy pond"><b>FISHING POND</b> Off the fairway on the ${pond}.</div>` : ''}
        ${challenge ? `<div class="quest">☆ ${challenge.text} <b>+${challenge.points.toLocaleString()}</b></div>` : ''}
        ${crown?.contest ? `<div class="quest contest">♛ CONTEST · <b>${crown.contest.label}</b></div>` : ''}
        ${cards.length ? `<div class="in-play">${cards.map((c) => `<span class="${c.kind}">${cardSymbol(c)} ${esc(c.label)}${c.from ? ` <small>from ${esc(c.from)}</small>` : ''}</span>`).join('')}</div>` : ''}
        ${crown?.crown ? `<div class="toy crown"><b>${crown.crown.mine ? 'YOU WEAR THE CROWN' : `${esc(crown.crown.who)} WEARS THE CROWN`}</b> ${crown.crown.perk.label}: ${crown.crown.perk.blurb}</div>` : ''}
        ${tip ? `<div class="tip">${tipIcon(tip.icon)}<span>${tip.text}</span></div>` : ''}
        </div></details></div>
      </div>`);
    node.querySelector('[data-a="tee"]').addEventListener('click', () => this.h.onTeeOff());
    this.layer.appendChild(node);
  }

  showResult({ title, kind, strokes, par, bonuses, holePoints, challenge, target, card, last, board = null, cards = null, acorns = 0, onCard = null, onReroll = null, onNext, onToggle = null, onShop = null, points = 0 }) {
    this.clearLayer();
    const node = el('div', 'overlay', `
      <div class="card result${board ? ' room' : ''}">
        <h2>HOLE ${card.currentLabel}</h2>
        <h1 class="${kind}">${title}</h1>
        <div class="result-score">${strokes} ${strokes === 1 ? 'stroke' : 'strokes'} · par ${par}${board ? ` · <b class="gold">★ +${holePoints.toLocaleString()}</b>` : ''}</div>
        ${target ? `<p class="record-split">${strokes === target ? 'Matched your best round on this hole' : `${Math.abs(strokes-target)} ${Math.abs(strokes-target) === 1 ? 'stroke' : 'strokes'} ${strokes < target ? 'under' : 'over'} your best round on this hole`}</p>` : ''}
        ${board ? '' : `<details class="score-breakdown"><summary>Scorecard &amp; rewards <b>★ ${holePoints.toLocaleString()}</b></summary>
          ${challenge && !challenge.won ? `<div class="missed">Bonus goal · ${challenge.text}</div>` : ''}<div class="bonus-list">
          ${bonusListHtml(bonuses)}
          <div class="total-line"><span>HOLE POINTS</span><span class="gold">★ ${holePoints.toLocaleString()}</span></div>
        </div>${scorecardHtml(card, true)}</details>`}
        ${board ? '<div class="spect hidden"></div><div class="wait-note hidden"></div>' : ''}
        ${cards ? `<div class="hand"><div class="hand-head"><span class="hand-title">KEEP A CARD FOR THE NEXT HOLE</span><button class="reroll" data-a="reroll" ${acorns < 1 ? 'disabled' : ''}>Reroll · Acorns <b>${acorns}</b></button></div><div class="hand-row">${cardsHtml(cards)}</div></div>` : ''}
        ${board ? `<div class="board live">${boardHtml(board)}</div>` : ''}
        <div class="res-actions">
          ${onShop ? `<button class="shop-btn" data-a="shop">SHOP<b>★ ${points.toLocaleString()}</b></button>` : ''}
          <button class="btn" data-a="next">${last ? 'FINISH ROUND' : 'NEXT HOLE'}</button>
        </div>
      </div>`);
    node.querySelector('[data-a="next"]').addEventListener('click', onNext);
    node.querySelector('[data-a="shop"]')?.addEventListener('click', (e) => { e.stopPropagation(); onShop(); });
    const toggle = node.querySelector('[data-a="bonuses"]');
    toggle?.addEventListener('click', () => {
      const list = node.querySelector('#hole-bonus-details');
      list.inert = !list.inert;
      toggle.setAttribute('aria-expanded', String(!list.inert));
      const count = list.childElementCount;
      toggle.firstElementChild.textContent = list.inert ? `▸ ${count} more bonuses` : `▾ Hide ${count} bonuses`;
    });
    const hand = node.querySelector('.hand');
    hand?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-card]');
      if (b) {
        e.stopPropagation();
        if (!onCard?.(b.dataset.card)) return;
        hand.classList.add('picked');
        b.classList.add('kept');
        hand.querySelector('.hand-title').textContent = b.classList.contains('mischief') ? 'SENT!' : 'KEPT FOR THE NEXT HOLE';
        return;
      }
      const r = e.target.closest('[data-a="reroll"]');
      if (r) {
        e.stopPropagation();
        const fresh = onReroll?.();
        if (!fresh) return;
        hand.querySelector('.hand-row').innerHTML = cardsHtml(fresh);
        const left = +r.querySelector('b').textContent - 1;
        r.querySelector('b').textContent = left;
        r.disabled = left < 1;
      }
    });
    // (tucked away while watching friends: a tap on it opens it again)
    node.querySelector('.card').addEventListener('click', (e) => { if (board && !e.target.closest('[data-a]') && onToggle) onToggle(); });
    this.layer.appendChild(node);
  }

  /** A line on the result card: who is still playing, or when the next hole starts. */
  setResultNote(text) {
    const el = this.layer.querySelector('.card.result .wait-note');
    if (el && el.textContent !== text) { el.textContent = text; el.classList.toggle('hidden', !text); }
  }

  /** The result card tucked down to a strip (true) while watching `name` play on. */
  miniResult(mini, name = null) {
    const card = this.layer.querySelector('.card.result');
    if (!card) return;
    requestAnimationFrame(() => this.boardToMe(card.querySelector('.board.live')));
    card.parentElement.classList.toggle('watch', mini);
    card.classList.toggle('mini', mini);
    const sp = card.querySelector('.spect');
    if (sp) { sp.classList.toggle('hidden', !name); sp.textContent = name ? `WATCHING ${name.toUpperCase()}` : ''; }
  }

  /** The Mulligan button (shown while one is in hand and there is a shot to take back). */
  placeCourseAction(button) {
    button.classList.add('course-action');
    if (this.root.classList.contains('putt-course')) this.holeTools.appendChild(button);
    else this.root.insertBefore(button, this.layer);
  }

  setMulligan(show, onTap = null) {
    if (!this.mulliganBtn) {
      this.mulliganBtn = el('button', 'mulligan-btn hidden', '↩ MULLIGAN');
      this.placeCourseAction(this.mulliganBtn);
      this.mulliganBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.onMulligan?.(); });
    }
    if (onTap) this.onMulligan = onTap;
    this.mulliganBtn.classList.toggle('hidden', !show);
  }

  /**
   * Tabi the tanuki's shop: things to buy with ★ points, for the next hole.
   * items: [{ id, e, label, blurb, kind, price }]; targets: [{ id, name, rank }]
   * (who mischief can go to). onBuy(id, to) returns true if it was bought.
   */
  showShop({ points, items, targets, onBuy, onClose }) {
    this.clearCallouts();
    const SAYS = ['Psst. Fresh mischief, cheap!', 'No refunds. Tanuki honour.', 'Something for you… or for THEM?', 'Ooh, a big spender!', 'Everything must go!'];
    let money = points, tab = 'self', sel = null;
    const tabs = [['self', 'FOR YOU'], ['mischief', 'MISCHIEF']].filter(([k]) => items.some((it) => it.kind === k));
    const node = el('div', 'overlay shop-wrap', '');
    const paint = (say) => {
      const list = items.filter((it) => it.kind === tab);
      const it = items.find((x) => x.id === sel);
      node.innerHTML = `
        <div class="card shop">
          <div class="shop-head"><i>♢</i><div><b>TABI'S SHOP</b><span>${esc(say)}</span></div><em>★ ${money.toLocaleString()}</em></div>
          ${tabs.length > 1 ? `<div class="shop-tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
          <div class="shop-grid">${list.map((x) => `
            <button class="shop-tile ${x.kind}${x.price > money ? ' poor' : ''}${x.id === sel ? ' sel' : ''}" data-pick="${x.id}"><i>${cardSymbol(x)}</i><b>${esc(x.label)}</b><span>★ ${x.price.toLocaleString()}</span></button>`).join('')}
          </div>
          <div class="shop-detail">${it ? `
            <div class="what"><i>${cardSymbol(it)}</i><span>${esc(it.blurb)}${it.soloOnly ? '' : '. <em>Next hole.</em>'}</span></div>
            ${it.kind === 'mischief'
              ? `<div class="shop-to">${targets.map((t) => `<button data-to="${esc(t.id)}" ${it.price > money ? 'disabled' : ''}>${t.rank}. ${esc(t.name)}</button>`).join('')}</div>`
              : `<button class="buy" data-buy="${it.id}" ${it.price > money ? 'disabled' : ''}>BUY · ★ ${it.price.toLocaleString()}</button>`}` : '<div class="hint-line">Tap something to see what it does</div>'}
          </div>
          <button class="btn ghost" data-a="close">BACK</button>
        </div>`;
    };
    paint(SAYS[Math.floor(Math.random() * SAYS.length)]);
    node.addEventListener('click', (e) => {
      e.stopPropagation();
      const q = (a) => e.target.closest(`[${a}]`)?.getAttribute(a);
      if (e.target.closest('[data-a="close"]')) { node.remove(); onClose?.(); return; }
      const t = q('data-tab'); if (t) { tab = t; sel = null; paint(t === 'mischief' ? 'Who shall we pick on? Hehe.' : 'Treat yourself!'); return; }
      const pk = q('data-pick'); if (pk) { sel = pk; paint(items.find((x) => x.id === pk).kind === 'mischief' ? 'Who gets it? Hehe.' : 'Good choice.'); return; }
      const it = items.find((x) => x.id === sel);
      if (!it) return;
      if (q('data-buy') && onBuy(it.id, null)) { money -= it.price; paint(`${cardSymbol(it)} ${it.label}! Pleasure doing business.`); return; }
      const to = q('data-to');
      if (to && onBuy(it.id, to)) { money -= it.price; const who = targets.find((x) => x.id === to)?.name || 'them'; paint(`${cardSymbol(it)} On its way to ${who}. Hehehe.`); }
    });
    this.layer.appendChild(node);
  }

  /** My acorns changed: a little pop by the points. */
  acorns(n, text) { this.callout(text, 'small'); }

  /** A friend finished the hole after the card came up: the board on it catches up. */
  updateBoard(rows) {
    const node = this.layer.querySelector('.board.live');
    if (node && rows) { node.innerHTML = boardHtml(rows); this.boardToMe(node); }
  }

  /** Keep my own row in view on a board that scrolls. */
  boardToMe(node) {
    const me = node?.querySelector('.me');
    if (!me || node.scrollHeight <= node.clientHeight) return;
    node.scrollTop = Math.max(0, me.offsetTop - node.offsetTop - node.clientHeight / 2 + me.offsetHeight / 2);
  }

  showSummary({ run, relicSummary, ingredients = 0, island, islandBest, total, par, strokes, points, stats, card, best, seed, outfits = [], board = null, awards = null, onAgain, onShare, onCamp, onReplayIsland, onNabe = null, onRoom = null }) {
    this.clearLayer();
    const node = el('div', 'overlay dim summary', `
      <div class="card summary-card">
        <h2>${island ? 'ISLAND THREE &middot; ' + esc(island) : 'ROUND COMPLETE'}</h2>
        <h1 class="gold">${vsPar(total)}</h1>
        <div class="result-score">${strokes} strokes · par ${par} · ★ ${points.toLocaleString()}${best ? ' · <b class="gold">NEW BEST!</b>' : ''}</div>
        ${onReplayIsland ? `<button class="btn replay-island" data-a="replay-island">Replay Island Three <small>Your score to beat · ${vsPar(islandBest)}</small></button>` : ''}
        ${board ? `<div class="board final">${boardHtml(board, true)}</div>` : ''}
        ${awards?.length ? `<div class="awards">${awards.map((a, i) => `<div class="aw${a.me ? ' me' : ''}" style="animation-delay:${0.3 + i * 0.12}s"><i>★</i><div><b>${esc(a.label.toUpperCase())}</b><span>${esc(a.name)} <small>×${a.n}</small></span></div></div>`).join('')}</div>` : ''}
        ${scorecardHtml(card)}
        ${runBuildHtml(run, relicSummary)}
        <div class="stats">${stats.map((s) => `<div class="stat"><b>${s.value}</b><span>${s.label}</span></div>`).join('')}</div>
        ${outfits.length ? `<div class="fit-row">${outfits.map(name => `<span class="new-fit">NEW OUTFIT · ${esc(name.toUpperCase())}</span>`).join('')}</div>` : ''}
        <div class="btn-row"><button class="btn" data-a="camp">SIT BY THE FIRE</button>${onNabe ? `<button class="btn hotpot" data-a="nabe">${ingredients ? 'COOK YOUR HAUL · '+ingredients : 'HOT POT'}</button>` : ''}</div>
        ${onRoom ? '<button class="btn" data-a="room">ANOTHER ROUND, SAME ROOM</button>' : ''}
        <button class="btn ghost" data-a="again">${onRoom ? 'LEAVE THE ROOM' : 'NEW COURSE'}</button>
        <button class="btn ghost" data-a="share">CHALLENGE A FRIEND</button>
      </div>`);
    if (onReplayIsland) node.querySelector('[data-a="replay-island"]').addEventListener('click', onReplayIsland);
    node.querySelector('[data-a="camp"]').addEventListener('click', onCamp);
    node.querySelector('[data-a="nabe"]')?.addEventListener('click', onNabe);
    node.querySelector('[data-a="again"]').addEventListener('click', onAgain);
    node.querySelector('[data-a="room"]')?.addEventListener('click', onRoom);
    node.querySelector('[data-a="share"]').addEventListener('click', (e) => onShare(e.currentTarget));
    this.layer.appendChild(node);
  }

  showMenu({ muted, music, sfxVolume = 100, musicVolume = 100, sky, card, onResume, onReplay, onMute, onMusic, onSky, onQuit, onHelp, onFishing, steady, onSteady }) {
    this.clearLayer();
    const node = el('div', 'overlay dim', `
      <div class="card menu">
        <h2>PAUSED</h2>
        ${scorecardHtml(card)}
        <button class="btn" data-a="resume">RESUME</button>
        ${onReplay ? '<button class="btn ghost" data-a="replay">REPLAY LAST DRIVE</button>' : ''}
        <div class="btn-row">
          <button class="btn ghost" data-a="mute">${muted ? 'SFX OFF' : 'SFX ON'}</button>
          <button class="btn ghost" data-a="music">${musicLabel(music)}</button>
        </div>
        <div class="volume-controls">
          ${['SFX', 'Music'].map(label => `<label>${label}
            <input type="range" min="0" max="100" value="100" aria-label="${label} volume">
            <output>100%</output>
          </label>`).join('')}
        </div>
        <div class="btn-row">
          <button class="btn ghost" data-a="sky">${skyLabel(sky)}</button>
          <button class="btn ghost" data-a="help">HELP</button>
        </div>
        <button class="btn ghost" data-a="steady">${steadyLabel(steady)}</button>
        <button class="btn ghost" data-a="fishing">PRACTICE FISHING</button>
        <button class="btn ghost" data-a="quit">QUIT TO TITLE</button>
      </div>`);
    const volumeControl = (label, value) => {
      const input = node.querySelector(`[aria-label="${label} volume"]`);
      const output = input.nextElementSibling;
      const update = () => { output.value = `${input.value}%`; };
      input.value = value;
      input.addEventListener('input', update);
      update();
      return input;
    };
    this.sfxVol = volumeControl('SFX', sfxVolume);
    this.musicVol = volumeControl('Music', musicVolume);
    node.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'replay') onReplay();
      if (a === 'resume') onResume();
      if (a === 'mute') e.target.textContent = onMute() ? 'SFX OFF' : 'SFX ON';
      if (a === 'music') toggleMusic(e.target, onMusic);
      if (a === 'sky') e.target.textContent = skyLabel(onSky());
      if (a === 'help') onHelp();
      if (a === 'fishing') onFishing();
      if (a === 'steady') e.target.textContent = steadyLabel(onSteady());
      if (a === 'quit') onQuit();
    });
    this.layer.appendChild(node);
  }

  showHelp(onClose) {
    this.clearLayer();
    const row = (pic, title, text) => `<div class="help-row"><div class="pic">${pic}</div><div><b>${title}</b><span>${text}</span></div></div>`;
    const node = el('div', 'overlay dim', `
      <div class="card">
        <h2>HOW TO PLAY</h2>
        ${row(glyph('drag'), 'Aim', 'Drag left or right (or A D on a keyboard)')}
        ${row(glyph('drag'), 'Distance', 'Drag up or down (or scroll, or W S): the line shows where it stops')}
        ${row(glyph('tap') + pips(0), 'Swing', 'Tap 3 times: start, power, hit')}
        ${row(glyph('tap') + pips(0, 3, true), 'Long shot', 'MAX power fills itself: tap 2 times')}
        ${row(glyph('shape'), 'Curve', 'Good hit? Swipe while it flies')}
        ${row(glyph('hold'), 'Putt', 'Hold, then let go on the mark')}
        <button class="btn" data-a="close">OK</button>
      </div>`);
    node.querySelector('[data-a="close"]').addEventListener('click', onClose);
    this.layer.appendChild(node);
  }

  // --- Minimap ----------------------------------------------------------------------

  /**
   * Overhead map, rotated so the hole plays up the screen.
   * @param {object} world
   */
  buildCourseMap(world) {
    const S = this.minimap.width;
    const chart = document.createElement('canvas');
    chart.width = chart.height = S;
    const ctx = chart.getContext('2d');
    const spec = world.spec;
    ctx.fillStyle = '#344f42';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(241,235,196,.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < S; i += 26) {
      ctx.moveTo(i, 0); ctx.lineTo(i, S);
      ctx.moveTo(0, i); ctx.lineTo(S, i);
    }
    ctx.stroke();

    // Frame: tee at the bottom, green at the top
    const tee = world.tee, cup = world.cup;
    const ang = Math.atan2(cup.z - tee.z, cup.x - tee.x);
    const cos = Math.cos(-ang - Math.PI / 2), sin = Math.sin(-ang - Math.PI / 2);
    const pts = spec.path.map((p) => ({ x: p.x * cos - p.z * sin, y: p.x * sin + p.z * cos }));
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    const pad = world.lane ? world.lane.side + 3 : 34;
    const scale = (S - 28) / Math.max(maxX - minX + pad * 2, maxY - minY + pad * 2);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const P = (x, z) => [S / 2 + (x * cos - z * sin - cx) * scale, S / 2 + (x * sin + z * cos - cy) * scale];
    const biome = world.biome;
    const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

    const blob = (shape, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i <= 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        const r = blobRadius(shape, a);
        const [x, y] = P(shape.x + Math.cos(a) * r, shape.z + Math.sin(a) * r);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.fill();
    };

    if (world.lane) {
      for (const pond of spec.water) blob(pond, '#67bfc8');
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [i, p] of world.lane.pts.entries()) {
        const [x, y] = P(p.x, p.z);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      const width = 2 * world.lane.side * scale;
      ctx.lineWidth = width + 3;
      ctx.strokeStyle = '#eddfbe';
      ctx.stroke();
      ctx.lineWidth = width;
      ctx.strokeStyle = hex(biome.green);
      ctx.stroke();
      return { world, chart, project: P };
    }

    // Fairway ribbon
    ctx.strokeStyle = hex(biome.fairway);
    ctx.lineWidth = spec.fairwayHalf * 2 * scale;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    let started = false, walked = 0;
    for (let i = 0; i < spec.path.length; i++) {
      if (i > 0) walked += Math.hypot(spec.path[i].x - spec.path[i - 1].x, spec.path[i].z - spec.path[i - 1].z);
      if (walked < spec.fairwayStart && i < spec.path.length - 1) continue;
      const [x, y] = P(spec.path[i].x, spec.path[i].z);
      if (!started) {
        // Begin where the short grass begins
        const prev = spec.path[Math.max(0, i - 1)];
        const seg = Math.hypot(spec.path[i].x - prev.x, spec.path[i].z - prev.z) || 1;
        const back = Math.min(seg, Math.max(0, walked - spec.fairwayStart));
        const [sx, sy] = P(spec.path[i].x - (spec.path[i].x - prev.x) / seg * back, spec.path[i].z - (spec.path[i].z - prev.z) / seg * back);
        ctx.moveTo(sx, sy);
        started = true;
      }
      ctx.lineTo(x, y);
    }
    if (started) {
      const fairwayWidth = ctx.lineWidth;
      ctx.lineWidth += 4;
      ctx.strokeStyle = '#76957a';
      ctx.stroke();
      ctx.lineWidth = fairwayWidth;
      ctx.strokeStyle = hex(biome.fairway);
      ctx.stroke();
    }
    for (const w of spec.water) blob(w, '#67bfc8');

    // Green
    ctx.fillStyle = hex(biome.green);
    ctx.beginPath();
    const g = spec.green;
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      let r = g.size * 1.5;
      for (let k = 0; k < 9; k++) {
        if (greenDistance(g, g.x + Math.cos(a) * r, g.z + Math.sin(a) * r) < 1) break;
        r *= 0.88;
      }
      const [x, y] = P(g.x + Math.cos(a) * r, g.z + Math.sin(a) * r);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.fill();

    for (const b of spec.bunkers) blob(b, '#dfc68e');

    ctx.fillStyle = 'rgba(20,50,30,0.75)';
    for (const t of spec.trees) {
      const [x, y] = P(t.x, t.z);
      ctx.beginPath(); ctx.arc(x, y, Math.max(1.6, 2.6 * t.s * scale), 0, 6.3); ctx.fill();
    }

    return { world, chart, project: P };
  }

  drawMinimap(world, ball, landing, puttPoints = null) {
    if (this.courseMap?.world !== world) this.courseMap = this.buildCourseMap(world);
    const { chart, project: P } = this.courseMap;
    const ctx = this.mapCtx;
    const cup = world.cup;
    ctx.drawImage(chart, 0, 0);

    // Aim line
    const [bx, by] = P(ball.x, ball.z);
    if (puttPoints?.length >= 6) {
      ctx.beginPath();
      ctx.moveTo(bx, by);
      for (let i = 3; i < puttPoints.length; i += 3) ctx.lineTo(...P(puttPoints[i], puttPoints[i + 2]));
      ctx.strokeStyle = '#205449';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (landing) {
      const [lx, ly] = P(landing.x, landing.z);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.setLineDash([7, 6]);
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(lx, ly); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#18382f'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(lx, ly, 6, 0, 6.3); ctx.stroke();
      ctx.strokeStyle = '#ffe38c'; ctx.lineWidth = 3; ctx.stroke();
    }

    // Pin + ball
    const [px, py] = P(cup.x, cup.z);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - 15); ctx.stroke();
    ctx.fillStyle = '#ff4d4d';
    ctx.beginPath(); ctx.moveTo(px, py - 15); ctx.lineTo(px + 10, py - 11); ctx.lineTo(px, py - 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#12261a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(bx, by, 6, 0, 6.3); ctx.fill(); ctx.stroke();
  }
}

const decisiveRelics = new Set([
  'bouncyCork', 'mulliganPocket', 'glassCannon', 'featherTee', 'albatrossFeather',
  'windWhisperer', 'rainTamer', 'uphillGoat', 'moonStone', 'spinDoctor', 'sandMaster',
  'steadyGlove', 'sweetSpot',
]);

function idleRelicHint(item) {
  if (item.hint && item.hint.trim().split(/\s+/).length <= 3) return item.hint;
  return RELIC_HINTS[item.id] || item.hint || 'active passive';
}

function runBuildHtml(run, relicSummary) {
  if (!run) return '';
  const owned = run.relics.map(relicInfo);
  const synergies = activeSynergies(run.relics);
  const stats = { ...run.relicStats, ...relicSummary };
  const totalTriggers = Object.values(stats.triggersByRelic || {}).reduce((sum, count) => sum + count, 0);
  const triggerText = `${totalTriggers.toLocaleString()} trigger${totalTriggers === 1 ? '' : 's'}`;
  const highlight = stats.bonusPoints > 0
    ? `★ +${Math.round(stats.bonusPoints).toLocaleString()} from relics${totalTriggers ? ` · ${triggerText}` : ''}`
    : totalTriggers ? `✦ ${totalTriggers.toLocaleString()} relic trigger${totalTriggers === 1 ? '' : 's'} active this round` : '';
  const contributions = owned.map(item => ({
    item, decisive: decisiveRelics.has(item.id),
    bonusPoints: stats.byRelic?.[item.id] || 0, triggers: stats.triggersByRelic?.[item.id] || 0,
  }));
  const [mvp] = contributions.filter(entry => entry.bonusPoints > 0 || entry.triggers > 0)
    .sort((a, b) => b.bonusPoints - a.bonusPoints
      || (a.bonusPoints === 0 ? Number(b.decisive) - Number(a.decisive) : 0)
      || b.triggers - a.triggers);
  const details = contributions.filter(entry => entry !== mvp).map(entry =>
    `<span>${relicIconSvg(entry.item)} ${esc(entry.item.label)} <b>${esc(entry.bonusPoints > 0 || entry.triggers > 0
      ? describeRelicImpact(entry.item, entry)
      : idleRelicHint(entry.item))}</b></span>`
  ).join('');
  return `<section class="run-build"><h2>RUN BUILD</h2>
    ${mvp ? `<div class="relic-mvp">★ MVP · ${esc(mvp.item.label)} · ${esc(describeRelicImpact(mvp.item, mvp))}</div>` : ''}
    ${details || !owned.length ? `<div>${details || 'No relics collected'}</div>` : ''}
    ${synergies.length ? `<div class="synergy-badges">${synergies.map(s => {
      const stars = stats.bySynergy?.[s.id];
      return `<span>✦ ${esc(s.label)}${stars > 0 ? ` <b>+${Number(stars).toLocaleString()} ★</b>` : ''}</span>`;
    }).join('')}</div>` : ''}
    ${highlight ? `<p>${highlight}</p>` : ''}</section>`;
}

function bonusListHtml(bonuses) {
  const row = (b, i) => `<div class="bonus" style="animation-delay:${Math.min(i, 2) * 20}ms"><span>${esc(b.label)}</span><b>+${b.points.toLocaleString()}</b></div>`;
  const rings = bonuses.filter(b => /^Sky ring\b/.test(b.label) || b.label === 'All three rings');
  let entries = bonuses;
  let summary = null;
  if (rings.length >= 2) {
    const count = rings.filter(b => b.label !== 'All three rings').length;
    const sweep = count < rings.length;
    summary = { label: `Sky rings ×${count}${sweep ? ' · sweep' : ''}`, points: rings.reduce((sum, b) => sum + b.points, 0) };
    entries = bonuses.flatMap(b => b === rings[0] ? [summary] : rings.includes(b) ? [] : [b]);
  }
  const render = (b, i) => b === summary
    ? `<details class="ring-breakdown"><summary class="bonus"><span>${b.label}</span><b>+${b.points.toLocaleString()}</b></summary><div class="bonus-details">${rings.map(row).join('')}</div></details>`
    : row(b, i);
  if (entries.length <= 6) return entries.map(render).join('');
  const sorted = [...entries].sort((a, b) => b.points - a.points);
  if (summary && sorted.indexOf(summary) >= 5) {
    sorted.splice(sorted.indexOf(summary), 1);
    sorted.splice(4, 0, summary);
  }
  const rest = sorted.slice(5);
  const points = rest.reduce((sum, bonus) => sum + bonus.points, 0);
  return `${sorted.slice(0, 5).map(render).join('')}
    <button class="bonus bonus-toggle" type="button" data-a="bonuses" aria-controls="hole-bonus-details" aria-expanded="false"><span>▸ ${rest.length} more bonuses</span><small class="bonus-preview">${rest.slice(0, 2).map(b => esc(b.label)).join(' · ')}</small><b>+${points.toLocaleString()}</b></button>
    <div class="bonus-details" id="hole-bonus-details" inert>${rest.map(row).join('')}</div>`;
}

/**
 * The room's leaderboard. rows: [{ name, me, total, strokes|null, done, crowns,
 * crown, rank, move }] best first. final: the round is over (medals, no movement).
 */
function cardsHtml(cards) {
  return cards.map((c) => `<button class="camp-card ${c.kind}${c.dead ? ' dead' : ''}" data-card="${c.id}" ${c.dead ? 'disabled' : ''}><i>${cardSymbol(c)}</i><b>${esc(c.label)}</b><span>${c.kind === 'mischief' ? (c.to ? `→ ${esc(c.to)}` : 'nobody above you') : esc(c.blurb)}</span></button>`).join('');
}

function boardHtml(rows, final = false) {
  const medal = ['①', '②', '③'];
  return rows.map((r) => `
    <div class="${r.me ? 'me' : ''}${r.done || final ? '' : ' playing'}">
      <span class="rank">${final && medal[r.rank - 1] ? medal[r.rank - 1] : r.rank}</span>
      <span class="name">${esc(r.name)}${r.crown && !final ? ' ♛' : ''}${r.crowns ? ` <small>♛×${r.crowns}</small>` : ''}</span>
      ${final ? '' : `<span class="move ${r.move > 0 ? 'up' : r.move < 0 ? 'down' : ''}">${r.move > 0 ? `▲${r.move}` : r.move < 0 ? `▼${-r.move}` : ''}</span>`}
      ${final ? '' : `<span class="hole">${r.strokes ?? '…'}</span>`}
      <span class="tot">${vsPar(r.total)}</span>
    </div>`).join('');
}

function scorecardHtml(card, compact = false) {
  // card: { holes: [{ label, par, strokes|null, current }] }
  let halves = [];
  for (let i = 0; i < card.holes.length; i += 9) halves.push(card.holes.slice(i, i + 9));
  // Compact: just the nine being played (keeps the result card on one screen)
  const all = halves.length;
  if (compact && all > 1) halves = halves.filter((half) => half.some((h) => h.current)).slice(0, 1);
  const mark = (h) => {
    if (h.strokes == null) return `<span class="s ${h.current ? 'now' : ''}">${h.current ? '·' : ''}</span>`;
    const d = h.strokes - h.par;
    const cls = d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 1 ? 'bogey' : d >= 2 ? 'worse' : '';
    return `<span class="s ${cls}">${h.strokes}</span>`;
  };
  return halves.map((half, hi) => {
    const played = half.filter((h) => h.strokes != null);
    const sum = played.reduce((s, h) => s + h.strokes, 0);
    const label = all > 1 ? (half[0] === card.holes[0] ? 'OUT' : 'IN') : 'TOT';
    return `<table class="sc">
      <tr><th class="lbl">HOLE</th>${half.map((h) => `<th>${h.label}</th>`).join('')}<th>${label}</th></tr>
      <tr class="par"><td class="lbl">PAR</td>${half.map((h) => `<td>${h.par}</td>`).join('')}<td>${half.reduce((s, h) => s + h.par, 0)}</td></tr>
      <tr><td class="lbl">YOU</td>${half.map((h) => `<td>${mark(h)}</td>`).join('')}<td class="sum">${played.length ? sum : ''}</td></tr>
    </table>`;
  }).join('');
}
