/**
 * Audio — one Web Audio context for everything.
 *
 * Club strikes use the recorded samples in /public/sfx (decoded lazily, a few
 * small files); every other sound is synthesised, so the game is audible the
 * instant the first tap unlocks the context, with nothing to download.
 * Also owns haptics (navigator.vibrate) so "feedback" lives in one place.
 */

const STRIKE_SAMPLES = [
  '75204__zolopher__golf-10.wav',
  '75205__zolopher__golf-11.wav',
  '75209__zolopher__golf-15.wav',
  '75210__zolopher__golf-16.wav',
  '75207__zolopher__golf-13.wav',
];

export function savedVolume(key) {
  try {
    const raw = localStorage.getItem(key);
    const value = Number(raw);
    if (raw?.trim() && Number.isFinite(value)) return Math.min(1, Math.max(0, value));
  } catch { /* storage unavailable */ }
  return 1;
}

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.buffers = [];
    this.sfxVolume = savedVolume('threewood.sfxVol');
    this.muted = false;
    this.weather = null;
    this.ambientStopped = false;
    this.ambienceVisible = globalThis.document?.hidden !== true;
    this.ambientLevel = 1;
    this.rollNode = null;
    try { this.muted = localStorage.getItem('threewood.muted') === '1'; } catch { /* private mode */ }
  }

  /** Must be called from a user gesture (first tap). */
  unlock() {
    try {
      if (!this.ctx) {
        const Ctor = globalThis.window?.AudioContext || globalThis.window?.webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.8 * this.sfxVolume;
        this.limiter = this.ctx.createDynamicsCompressor();
        this.limiter.threshold.value = -8;
        this.limiter.knee.value = 12;
        this.limiter.ratio.value = 6;
        this.limiter.attack.value = 0.003;
        this.limiter.release.value = 0.14;
        this.master.connect(this.limiter);
        this.limiter.connect(this.ctx.destination);
        this.ctx.addEventListener('statechange', () => {
          if (this.ctx.state === 'running') {
            this.onUnlocked?.();
            this.updateWeather();
          }
        });
        this.noise = this.makeNoise();
        this.loadSamples();
      }
      if (this.ctx.state !== 'running') {
        this.ctx.resume().then(() => this.updateWeather()).catch(() => {});
      } else {
        this.onUnlocked?.();
        this.updateWeather();
      }
    } catch { /* unsupported device or unavailable output */ }
  }

  get audible() {
    return !this.muted && this.ctx?.state === 'running' && !!this.master;
  }

  setMuted(muted) {
    this.muted = muted;
    try { localStorage.setItem('threewood.muted', muted ? '1' : '0'); } catch { /* ignore */ }
    this.updateMasterGain();
    if (muted) this.releaseAmbience();
    else this.updateWeather();
  }

  getSfxVolume() { return this.sfxVolume; }

  setSfxVolume(value) {
    if (!Number.isFinite(value)) return;
    this.sfxVolume = Math.max(0, Math.min(1, value));
    try { localStorage.setItem('threewood.sfxVol', String(this.sfxVolume)); } catch { /* ignore */ }
    this.updateMasterGain();
  }

  updateMasterGain() {
    this.master?.gain.setTargetAtTime(this.muted ? 0 : 0.8 * this.sfxVolume, this.ctx.currentTime, 0.025);
  }

  getOutputNode() { return this.limiter || this.ctx?.destination; }

  getTelemetry() {
    return { hasLimiter: Boolean(this.limiter), state: this.ctx?.state, samplesLoaded: this.buffers.length, sfxVolume: this.sfxVolume, muted: this.muted };
  }

  async loadSamples() {
    const samples = await Promise.all(STRIKE_SAMPLES.map(async name => {
      try {
        const res = await fetch(`/sfx/${name}`);
        const data = await res.arrayBuffer();
        return await this.ctx.decodeAudioData(data);
      } catch { return null; } // A missing sample falls back to synth.
    }));
    this.buffers.push(...samples.filter(Boolean));
  }

  makeNoise() {
    const len = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  // --- Building blocks -----------------------------------------------------

  tone(freq, dur, { type = 'sine', gain = 0.2, to = null, delay = 0, attack = 0.005, output = this.master } = {}) {
    if (!this.audible) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(output);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  burst(dur, { gain = 0.2, freq = 1200, q = 0.8, type = 'bandpass', to = null, delay = 0, output = this.master } = {}) {
    if (!this.audible) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (to) filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(output);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  vibrate(pattern) {
    if (this.muted) return;
    try { navigator.vibrate?.(pattern); } catch { /* unsupported */ }
  }

  // --- Game sounds -----------------------------------------------------------

  tap() { this.tone(480, 0.09, { type: 'triangle', to: 360, attack: 0.009, gain: 0.08 }); }

  /** Rising blip as power locks; pitch tracks the meter. */
  powerLock(power) {
    this.tone(300 + power * 5, 0.09, { type: 'square', gain: 0.07 });
    this.vibrate(8);
  }

  strike(power, grade, club = 'iron', lie = 'fairway', contact = 'clean') {
    const pure = grade === 'pure';
    this.vibrate(pure ? [18, 30, 28] : grade === 'good' ? 22 : contact === 'fat' ? 42 : [10, 40, 10]);
    if (!this.audible) return;
    this.onClubContact?.();
    const velocity = Math.max(0, Math.min(1, power / 100));
    const contactPitch = contact === 'thin' ? 1.17 : contact === 'fat' ? 0.78 : 1;
    const pitch = (0.96 + Math.random() * 0.08) * contactPitch;
    const wood = /driver|wood/.test(club?.id ?? club);
    if (this.buffers.length) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers[Math.floor(Math.random() * this.buffers.length)];
      src.playbackRate.value = (0.85 + velocity * 0.3 + (pure ? 0.08 : 0)) * pitch;
      const g = this.ctx.createGain();
      g.gain.value = 0.45 + velocity * 0.55;
      src.connect(g).connect(this.master);
      src.start();
    } else {
      this.burst(0.09, { gain: 0.5, freq: 2600, q: 0.6 });
    }
    this.tone((wood ? 135 : 195) * pitch, wood ? 0.16 : 0.09, {
      type: 'triangle', gain: 0.08 + velocity * 0.22, to: wood ? 54 : 85,
    });
    const sand = /sand|bunker/.test(lie?.id ?? lie);
    this.burst(sand ? 0.32 : wood ? 0.18 : 0.09, {
      gain: (sand ? 0.24 : 0.14) * (0.4 + velocity * 0.6),
      freq: (wood ? 550 : sand ? 3200 : 4100) * pitch, to: wood ? 1600 : 800, q: 0.6,
    });
    if (pure) this.pureStrike();
  }

  putt(speed) {
    if (this.audible) this.onClubContact?.();
    const strength = Math.min(1, Math.max(0, speed / 9));
    this.tone(390 + 190 * strength, 0.05, { type: 'triangle', gain: .11 + .15 * strength, to: 245 });
    this.burst(0.035, { gain: .045 + .10 * strength, freq: 2400 + 1300 * strength, q: 1 });
    this.vibrate(Math.min(25, 8 + speed * 2));
  }

  bounce(speed, surface) {
    const g = Math.min(0.4, 0.06 + speed * 0.022);
    if (surface === 'water') {
      this.splash();
      return;
    } else if (surface === 'rail' || surface === 'wall') {
      this.tone(1040, 0.075, { type: 'triangle', gain: g, to: 650 });
      this.tone(2120, 0.041, { gain: g * 0.4 });
    } else if (surface === 'bunker' || surface === 'sand') {
      for (let i = 0; i < 3; i++) this.burst(0.036, { gain: g * 0.48, freq: 3400 - i * 440, delay: i * 0.023 });
      this.burst(0.2, { gain: g * 1.2, freq: 900, q: 0.4, type: 'lowpass' });
    } else if (surface === 'rough') {
      this.burst(0.12, { gain: g, freq: 1500, q: 0.5 });
      this.tone(90, 0.1, { gain: g * 0.6, to: 55 });
    } else {
      this.tone(150, 0.12, { type: 'sine', gain: g, to: 60 });
      this.burst(0.05, { gain: g * 0.5, freq: 2200, q: 0.7 });
    }
    if (speed > 6) this.vibrate(10);
  }

  tree() {
    this.burst(0.3, { gain: 0.22, freq: 3800, to: 1500, q: 0.4 });
    this.tone(240, 0.07, { type: 'square', gain: 0.1, to: 120 });
    this.vibrate(15);
  }

  splash() {
    this.burst(0.6, { gain: 0.35, freq: 1400, to: 350, q: 0.3, type: 'lowpass' });
    this.tone(180, 0.25, { gain: 0.18, to: 60 });
    for (let i = 0; i < 3; i++) {
      this.tone(410 + 90 * i, 0.065, { gain: 0.1 / (1 + i), to: 830 + i * 180, delay: 0.06 + i * 0.1 });
    }
    this.vibrate([30, 40, 60]);
  }

  lipOut() {
    this.tone(880, 0.09, { type: 'triangle', gain: 0.16, to: 500 });
    this.tone(420, 0.3, { type: 'sawtooth', gain: 0.05, to: 200, delay: 0.12 });
    this.vibrate([10, 30, 10]);
  }

  /** The cup: hollow rattle, then the reward. */
  cup() {
    this.tone(360, 0.13, { gain: 0.18, to: 175 });
    this.tone(2310, 0.105, { gain: 0.055, delay: 0.018 });
    for (let i = 0; i < 4; i++) {
      this.tone(880 - i * 90, 0.06, { type: 'triangle', gain: 0.24 - i * 0.04, delay: i * 0.055 });
      this.burst(0.03, { gain: 0.1, freq: 1800, q: 3, delay: i * 0.055 });
    }
    this.vibrate([20, 40, 20, 40, 60]);
  }

  /** Short fanfare scaled by how good the result is (0 = bogey .. 3 = eagle+). */
  fanfare(level = 1, delay = 0) {
    const scales = [
      [392, 330],
      [523, 659, 784],
      [523, 659, 784, 1047],
      [523, 659, 784, 1047, 1319, 1568],
      [523, 659, 784, 988, 1047, 1319, 1568, 2093],
    ];
    const notes = scales[Math.max(0, Math.min(4, Math.floor(level)))];
    notes.forEach((f, i) => {
      this.tone(f, 0.28, { type: 'triangle', gain: 0.16, delay: delay + i * 0.11 });
      this.tone(f * 4, 0.085, { gain: 0.05, delay: delay + i * 0.11 });
    });
    if (level >= 1) this.applause(0.6 + level * 0.5);
  }

  applause(dur = 1.2) {
    for (let at = 0; at < dur; at += 0.055 + Math.random() * 0.09) {
      this.burst(0.065 + Math.random() * 0.04, {
        type: 'bandpass', freq: 950 + Math.random() * 850, to: 700, q: 0.9,
        gain: 0.19 * (1 - 0.75 * at / dur), delay: 0.15 + at,
      });
    }
    this.tone(784, 0.24, { gain: 0.035, delay: 0.18 });
    this.tone(1047, 0.34, { gain: 0.024, delay: 0.28 });
  }

  /** Reward chime; pitch climbs with the streak. */
  reward(step = 0) {
    const f = 880 * Math.pow(1.122, Math.min(8, step));
    this.tone(f, 0.16, { type: 'triangle', gain: 0.13 });
    this.tone(f * 1.5, 0.22, { gain: 0.08, delay: 0.06 });
  }

  penalty() {
    this.tone(300, 0.2, { type: 'sawtooth', gain: 0.08, to: 150 });
    this.tone(200, 0.3, { type: 'sawtooth', gain: 0.08, to: 100, delay: 0.16 });
  }

  /** A room's laugh, for a funny happening: a few quick "he"s, falling. */
  giggle(voices = 2) {
    // (a room of eight is a lot of funny: one laugh at a time, never a pile)
    const now = performance.now();
    if (now - (this.giggledAt || 0) < 2500) return;
    this.giggledAt = now;
    for (let v = 0; v < voices; v++) {
      const base = 520 + v * 170 + Math.random() * 60, at = v * 0.07;
      for (let i = 0; i < 4; i++) this.tone(base * (1 - i * 0.06), 0.07, { type: 'triangle', gain: 0.05, delay: at + i * 0.11, to: base * (0.9 - i * 0.06) });
    }
  }

  /** A ball off someone's head. */
  bonk() {
    this.tone(880, 0.12, { type: 'square', gain: 0.07, to: 300 });
    this.tone(1320, 0.08, { type: 'triangle', gain: 0.05, delay: 0.03 });
  }

  whoosh() { this.burst(0.5, { gain: 0.1, freq: 400, to: 1800, q: 0.6 }); }

  // --- Ambience: the course is never silent -------------------------------------

  /**
   * Called every frame. A breeze that swells with the wind, birdsong by day,
   * crickets after dark, each very quiet and all synthesised. level: 0..1,
   * how much of it there should be (the menus and minigames turn it down).
   */
  ambience(dt, { night = 0, wind = 0, level = 1, weatherState, windPan = 0 } = {}) {
    const changed = this.ambientLevel !== level;
    this.ambientLevel = level;
    if (!this.canPlayAmbience) return;
    const output = this.ambienceOutput();
    if (changed) output.gain.setTargetAtTime(level, this.ctx.currentTime, 0.25);
    // Slow-moving controls share a 10 Hz update. The audio engine interpolates
    // between readings while the camera turns or a front crosses the course.
    this.ambientControlIn = (this.ambientControlIn ?? 0) - dt;
    const controlDue = this.ambientControlIn <= 0;
    if (controlDue) {
      this.ambientControlIn = .1;
      const bed = this.weatherBed, now = this.ctx.currentTime;
      bed?.pan?.pan.setTargetAtTime(windPan * .65, now, .24);
      if (bed && weatherState && !this.weather?.cave) {
        bed.rain.gain.gain.setTargetAtTime(weatherState.rain * .8, now, .22);
        bed.wind.filter.frequency.setTargetAtTime(350 + 330 * weatherState.windMul + 45 * Math.abs(weatherState.gustX), now, .32);
      }
    }
    if (this.weather?.cave) {
      if (controlDue) this.breeze?.gain.gain.setTargetAtTime(0, this.ctx.currentTime, .08);
      return;
    }
    if (!this.breeze) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise; src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 500; filter.Q.value = 0.4;
      const gain = this.ctx.createGain(); gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(output);
      src.start();
      this.breeze = { src, filter, gain, t: 0 };
      this.nextBird = 2; this.nextCricket = 0;
    }
    const b = this.breeze;
    b.t += dt;
    // Gusts: two slow waves, a little stronger in a strong wind
    const gust = 0.55 + 0.3 * Math.sin(b.t * 0.37) + 0.15 * Math.sin(b.t * 1.13 + 1);
    const weatherWindLevel = this.weatherBed?.wind.gain.gain.value ?? 0;
    const want = (0.012 + Math.min(15, wind) * 0.0016) * gust * Math.max(0, 1 - weatherWindLevel * 1.4);
    if (controlDue) {
      b.gain.gain.setTargetAtTime(want, this.ctx.currentTime, 0.4);
      b.filter.frequency.setTargetAtTime(380 + 420 * gust, this.ctx.currentTime, 0.6);
    }

    // A bird now and then while the sun is up
    this.nextBird -= dt;
    if (this.nextBird <= 0) {
      this.nextBird = 3 + Math.random() * 7;
      if (night < 0.5 && (this.weather?.birds ?? true)) this.chirp(1 - night);
    }
    // Crickets after dark: short trills in a steady rhythm
    this.nextCricket -= dt;
    if (this.nextCricket <= 0) {
      this.nextCricket = 0.9 + Math.random() * 0.5;
      const rainDuck = this.weather?.rain ? 1 - 0.7 * this.weather.strength : 1;
      if (night > 0.35) for (let i = 0; i < 3; i++) this.tone(4300 + Math.random() * 120, 0.035, { output, gain: 0.014 * rainDuck * night, delay: i * 0.06 });
    }
  }

  /** Set once per change. A selection made before the first gesture is remembered. */
  setWeatherAmbience(weatherKind = 'clear', intensity = 0.5, biomeId = '') {
    const strength = Number.isFinite(intensity) ? Math.max(0, Math.min(1, intensity)) : 0.5;
    const rain = /rain|storm|shower/.test(weatherKind);
    const windy = /wind|gale|storm|gust|breez/i.test(weatherKind) || /coast|links|beach/.test(biomeId);
    const storm = /storm/.test(weatherKind);
    this.ambientStopped = false;
    const birds = !rain && !/snow|volcan|cave|ash|storm/i.test(`${biomeId} ${weatherKind}`);
    this.weather = { cave: biomeId === 'cave', rain, windy, storm, strength, birds };
    this.updateWeather(true);
  }

  stopAmbience() {
    this.ambientStopped = true;
    this.weather = null;
    this.releaseAmbience();
  }

  get canPlayAmbience() {
    return this.ambienceVisible && !this.ambientStopped && this.audible;
  }

  setAmbienceVisible(visible) {
    if (this.ambienceVisible === visible) return;
    this.ambienceVisible = visible;
    // Disconnect queued thunder as well as stopping the rain loop and its timer.
    if (visible) this.updateWeather();
    else this.releaseAmbience();
  }

  ambienceOutput() {
    if (!this.ambientBus) {
      this.ambientBus = this.ctx.createGain();
      this.ambientBus.gain.value = this.ambientLevel;
      this.ambientBus.connect(this.master);
    }
    return this.ambientBus;
  }

  releaseAmbience() {
    this.ambientBus?.disconnect();
    this.ambientBus = null;
    if (this.breeze) {
      this.breeze.src.stop();
      this.breeze.gain.disconnect();
      this.breeze = null;
    }
    if (!this.weatherBed) return;
    const bed = this.weatherBed;
    clearTimeout(bed.timer);
    for (const source of bed.sources) source.stop();
    bed.output.disconnect();
    this.weatherBed = null;
  }

  // Two independent pink-noise channels, shared by all weather presets.
  makeWindNoise() {
    const rate = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(2, rate * 2, rate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      const bands = new Float32Array(12);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const bit = 31 - Math.clz32((i + 1) & -(i + 1));
        const index = bit % bands.length;
        sum -= bands[index];
        bands[index] = Math.random() * 2 - 1;
        sum += bands[index];
        data[i] = (sum + Math.random() * 2 - 1) / 6;
      }
    }
    return buffer;
  }

  updateWeather(changed = false) {
    if (!this.canPlayAmbience || !this.weather) return;
    if (this.weatherBed && !changed) return;
    const ctx = this.ctx;
    if (!this.weatherBed) {
      const output = ctx.createGain();
      output.gain.value = 0;
      output.connect(this.ambienceOutput());
      const layer = (buffer, type, hz) => {
        const src = ctx.createBufferSource();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        src.buffer = buffer;
        src.loop = true;
        filter.type = type;
        filter.frequency.value = hz;
        gain.gain.value = 0;
        src.connect(filter).connect(gain).connect(output);
        src.start();
        return { src, filter, gain };
      };
      this.windNoise ??= this.makeWindNoise();
      const wind = layer(this.windNoise, 'bandpass', 490);
      const pan = ctx.createStereoPanner?.();
      if (pan) {
        wind.gain.disconnect();
        wind.gain.connect(pan).connect(output);
      }
      const rain = layer(this.noise, 'highpass', 2500);
      const cavern = layer(this.windNoise, 'bandpass', 155);
      cavern.filter.Q.value = 2.5;
      const drops = ctx.createBiquadFilter();
      drops.type = 'lowpass';
      drops.frequency.value = 1400;
      drops.connect(output);
      const sway = ctx.createOscillator();
      const depth = ctx.createGain();
      sway.frequency.value = 0.13;
      depth.gain.value = 165;
      sway.connect(depth).connect(wind.filter.frequency);
      sway.start();
      const bed = { sources: [wind.src, rain.src, cavern.src, sway], pan, output, wind, rain, cavern };
      this.weatherBed = bed;
      const detail = () => {
        if (this.weatherBed !== bed) return;
        const w = this.weather;
        if (this.audible && w.cave) {
          this.tone(620 + Math.random() * 130, 0.22, { output: drops, to: 490, gain: 0.12, attack: 0.008 });
        } else if (this.audible && w.rain && w.strength > 0) {
          this.burst(0.032, { output: this.ambientBus, freq: 2300 + Math.random() * 3100, q: 3, gain: 0.022 * w.strength });
        }
        bed.timer = setTimeout(detail, !w.cave && w.rain ? 160 + Math.random() * 480 : 4200 + Math.random() * 6000);
      };
      bed.timer = setTimeout(detail, 800);
    }
    const { output, wind, rain, cavern } = this.weatherBed;
    const w = this.weather, t = ctx.currentTime;
    output.gain.setTargetAtTime(w.cave ? 0.08 : 0.02 + 0.16 * w.strength, t, 0.24);
    cavern.gain.gain.setTargetAtTime(w.cave ? 0.38 : 0, t, 0.25);
    wind.gain.gain.setTargetAtTime(w.cave ? 0 : w.windy ? 1 : 0.45, t, 0.4);
    wind.filter.frequency.setTargetAtTime(w.windy ? 720 : 430, t, 0.6);
    rain.gain.gain.setTargetAtTime(!w.cave && w.rain ? (w.storm ? 0.8 : 0.48) : 0, t, 0.3);
  }

  playThunder(distanceSec = 0.5) {
    if (!this.canPlayAmbience) return;
    const output = this.ambienceOutput();
    const delay = Math.max(0, Math.min(12, distanceSec)), near = 1 / (1 + delay);
    this.burst(0.21, { output, gain: 0.38 * near, freq: 600 + 2900 * near, to: 280, delay });
    for (let i = 0; i < 3; i++) {
      this.burst(1.3 + i * 0.32, { output, type: 'lowpass', freq: 240 - i * 38, to: 62,
        gain: (0.36 - i * 0.07) * Math.sqrt(near), delay: delay + i * 0.29 });
    }
    this.tone(83, 1.7, { output, gain: 0.23 * Math.sqrt(near), to: 39, attack: 0.09, delay });
  }

  pureStrike() {
    this.tone(1320, 0.32, { gain: 0.08, delay: 0.025 });
    this.tone(1980, 0.42, { gain: 0.05, delay: 0.055 });
  }

  holed(level = 1) { this.cup(); this.fanfare(level, 0.21); }
  birdie() { this.holed(2); }
  eagle() { this.holed(3); }
  holeInOne() { this.holed(4); }

  roll(speed = 1, surface = 'fairway') {
    if (!this.audible || speed <= 0 || this.ctx.currentTime < (this.nextRoll ?? 0)) return;
    this.nextRoll = this.ctx.currentTime + 0.09;
    this.burst(0.11, { type: 'lowpass', freq: surface === 'rough' ? 680 : 1120,
      gain: Math.min(0.09, speed * 0.012) });
  }

  playDogPet() {
    this.yip();
    this.burst(0.26, { type: 'lowpass', freq: 1100, to: 520, gain: 0.08, delay: 0.15 });
    for (let i = 0; i < 3; i++) this.tone(130, 0.07, { to: 68, gain: 0.09, delay: 0.13 + i * 0.11 });
  }

  playDogTreatToss() {
    this.pop();
    this.tone(720, 0.23, { gain: 0.085, to: 1650, attack: 0.03 });
  }

  playDogCrunch() {
    for (let i = 0; i < 3; i++) {
      const delay = i * 0.115;
      this.burst(0.064, { freq: 4300 - i * 460, to: 830, gain: 0.22, delay });
      this.tone(270, 0.04, { type: 'triangle', gain: 0.09, to: 125, delay });
    }
    this.yip(0.36);
    this.yip(0.56);
  }

  playDogBondUp() { this.sparkle([523, 659, 784, 1047]); }

  sparkle(notes) {
    notes.forEach((freq, i) => {
      this.tone(freq, 0.31, { type: 'triangle', gain: 0.085, attack: 0.014, delay: i * 0.065 });
      this.tone(freq * 2, 0.22, { gain: 0.018, attack: 0.012, delay: i * 0.065 + 0.012 });
    });
  }

  playUiHover() { this.tone(540, 0.065, { gain: 0.032, to: 605, attack: 0.012 }); }
  playUiClick() { this.tap(); this.burst(0.026, { gain: 0.045, freq: 1450 }); }
  playCardFlip() {
    this.burst(0.12, { freq: 950, to: 3900, gain: 0.15 });
    this.burst(0.044, { freq: 2200, gain: 0.09, delay: 0.11 });
  }

  playRelicPick(rarity = 'common') {
    const notes = rarity === 'legendary' ? [659, 831, 988, 1319, 1661] :
      rarity === 'rare' ? [587, 740, 880] : [523, 784];
    this.sparkle(notes);
  }

  playMenuOpen() { this.sparkle([392, 523]); }
  playMenuClose() { this.sparkle([440, 330]); }

  /** One small bird: a few quick falling (or rising) notes. */
  chirp(level = 1) {
    const base = 2600 + Math.random() * 1600, n = 2 + Math.floor(Math.random() * 3), up = Math.random() < 0.4;
    for (let i = 0; i < n; i++) {
      const f = base * (1 + (Math.random() - 0.5) * 0.08);
      this.tone(f, 0.07, { output: this.ambientBus, gain: 0.016 * level, to: up ? f * 1.25 : f * 0.72, delay: i * (0.09 + Math.random() * 0.04) });
    }
  }

  /** Kuri: a small happy yip. */
  yip(delay = 0) {
    const f = 630 + Math.random() * 110;
    this.tone(f, 0.07, { type: 'triangle', gain: 0.09, attack: 0.012, to: f * 1.35, delay });
    this.tone(f * 1.2, 0.09, { type: 'triangle', gain: 0.075, attack: 0.012, to: f * 0.9, delay: delay + 0.08 });
  }

  /** Something picked: a soft pop. */
  pop() {
    this.tone(520, 0.08, { gain: 0.16, to: 980 });
    this.burst(0.04, { gain: 0.06, freq: 2500, q: 2 });
  }

  /** Into the pot (or the pond). */
  plop() {
    this.tone(340, 0.14, { gain: 0.18, to: 120 });
    this.burst(0.18, { gain: 0.08, freq: 900, to: 300, q: 0.6, type: 'lowpass' });
  }

  /** The pot boiling over. */
  sizzle() { this.burst(0.7, { gain: 0.1, freq: 5200, to: 3000, q: 0.5 }); }

  /** A stone skipping: each touch a step higher. */
  skip(n) {
    const f = 600 * Math.pow(1.09, Math.min(14, n));
    this.tone(f, 0.05, { type: 'triangle', gain: 0.12, to: f * 0.7 });
    this.burst(0.05, { gain: 0.05, freq: 1800, q: 1.5 });
  }
}
