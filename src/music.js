import { savedVolume } from './audio.js';

const CAMP = '/music/porch-swing-days.mp3';
const COURSE = '/music/bossa-antigua.mp3';
const campScenes = new Set(['title', 'creator', 'campfire', 'camp', 'summary', 'fishing', 'skip', 'cook', 'nabe']);

export function trackForScene(scene) {
  return campScenes.has(scene) ? CAMP : COURSE;
}

export class Music {
  constructor(audio) {
    this.audio = audio;
    this.enabled = true;
    this.scene = 'title';
    this.volume = savedVolume('threewood.musicVol');
    this.positions = new Map();
    this.muffled = false;
    this.away = false;
    try { this.enabled = localStorage.getItem('threewood.music') !== '0'; } catch { /* private browsing */ }
    audio.onUnlocked = () => this.wake();
    audio.onClubContact = () => this.makeRoomForContact();
    document.addEventListener('visibilitychange', () => this.sync());
    window.addEventListener('pagehide', () => { this.away = true; this.sync(); });
    window.addEventListener('pageshow', () => { this.away = false; this.sync(); });
  }

  connect() {
    const ctx = this.audio.ctx;
    this.player = new window.Audio();
    this.player.preload = 'none';
    this.player.loop = true;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 0.5;
    this.mix = ctx.createGain();
    this.volumeGain = ctx.createGain();
    this.volumeGain.gain.value = this.volume;
    this.outputNode = this.audio.getOutputNode();
    ctx.createMediaElementSource(this.player).connect(this.filter).connect(this.mix).connect(this.volumeGain).connect(this.outputNode);
    this.player.addEventListener('loadedmetadata', () => {
      const offset = this.positions.get(this.track);
      if (offset > 0 && offset < this.player.duration) this.player.currentTime = offset;
    });
  }

  getVolume() { return this.volume; }

  setVolume(value) {
    if (!Number.isFinite(value)) return;
    this.volume = Math.max(0, Math.min(1, value));
    try { localStorage.setItem('threewood.musicVol', String(this.volume)); } catch { /* private browsing */ }
    if (this.volumeGain) {
      const now = this.audio.ctx.currentTime;
      this.volumeGain.gain.cancelScheduledValues(now);
      this.volumeGain.gain.setTargetAtTime(this.volume, now, 0.025);
    }
  }

  makeRoomForContact() {
    if (!this.volumeGain || !this.enabled || this.audio.sfxVolume === 0) return;
    const gain = this.volumeGain.gain, now = this.audio.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(this.volume * .68, now, .006);
    gain.setTargetAtTime(this.volume, now + .07, .065);
  }

  getTelemetry() {
    return { active: !!this.player && !this.player.paused && this.audio.ctx.state === 'running',
      sharedLimiter: !!this.outputNode && this.outputNode === this.audio.limiter,
      volume: this.volume, track: this.track, muted: !this.enabled || this.volume === 0 };
  }

  async setEnabled(on) {
    this.enabled = on;
    try { localStorage.setItem('threewood.music', on ? '1' : '0'); } catch { /* private browsing */ }
    this.sync();
    return this.enabled;
  }

  wake() {
    if (this.player?.error && this.enabled && !this.away && !document.hidden) this.player.load();
    if (!this.player || this.player.paused) this.sync();
  }

  setScene(scene) {
    if (this.scene === scene) return;
    this.scene = scene;
    this.sync();
  }

  setMuffled(on) {
    if (on === this.muffled) return;
    this.muffled = on;
    if (this.player && !this.transition) this.updateMix();
  }

  updateMix() {
    const now = this.audio.ctx.currentTime;
    this.filter.frequency.setTargetAtTime(this.muffled ? 1600 : 18000, now, .08);
    const gain = this.muffled ? .30 : this.scene === 'putting' ? .43 : .60;
    this.mix.gain.setTargetAtTime(gain, now, .12);
  }

  sync() {
    if (!this.enabled || this.away || document.hidden || !this.audio.ctx) {
      clearTimeout(this.transition);
      this.transition = null;
      this.player?.pause();
      return;
    }
    if (!this.player) this.connect();
    const next = trackForScene(this.scene);
    if (this.track !== next && !this.player.paused) {
      if (!this.transition) {
        this.mix.gain.setTargetAtTime(0, this.audio.ctx.currentTime, .045);
        this.transition = setTimeout(() => {
          this.transition = null;
          this.player.pause();
          this.sync();
        }, 200);
      }
      return;
    }
    clearTimeout(this.transition);
    this.transition = null;
    if (this.track !== next) {
      if (this.track) this.positions.set(this.track, this.player.currentTime);
      this.track = next;
      this.player.src = next;
      this.mix.gain.setValueAtTime(0, this.audio.ctx.currentTime);
    }
    this.updateMix();
    // A device may require another gesture after an interruption. wake() retries.
    if (this.player.paused) this.player.play().catch(() => {});
  }
}
