/**
 * Music — the drum & bass soundtrack's on/off switch.
 *
 * Enabled by default after the first gesture unlocks audio. The band itself (musicRig.js, and Tone.js
 * with it) is only downloaded once audio is running and music is enabled, and plays
 * through the Audio module's context so it needs no unlock of its own.
 */
import { SCENE_LEVEL } from './core/dnbPattern.js';

import { savedVolume } from './audio.js';

const KEY = 'threewood.music';

export class Music {
  /** @param {import('./audio.js').Audio} audio */
  constructor(audio) {
    this.audio = audio;
    this.enabled = true;
    this.level = 0;
    this.volume = savedVolume('threewood.musicVol');
    this.scene = 'title';
    this.context = { biome: 'parkland', weather: 'clear', intensity: null };
    this.muffled = false;
    this.rig = null;
    this.loading = null;
    try { this.enabled = localStorage.getItem(KEY) !== '0'; } catch { /* private mode */ }
    this.audio.onUnlocked = () => this.wake();
    this.audio.onClubContact = () => this.makeRoomForContact();
    document.addEventListener('visibilitychange', () => this.sync());
  }

  getVolume() { return this.volume; }

  setVolume(value) {
    if (!Number.isFinite(value)) return;
    this.volume = Math.max(0, Math.min(1, value));
    try { localStorage.setItem('threewood.musicVol', String(this.volume)); } catch { /* ignore */ }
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
    return { active: this.rig?.transport.state === 'started' && this.audio.ctx?.state === 'running',
      sharedLimiter: Boolean(this.audio.limiter && this.outputNode === this.audio.limiter),
      volume: this.volume, biome: this.rigContext().biome, muted: !this.enabled || this.volume === 0 };
  }

  /** Resolves to the state actually reached (stays off if the band can't be fetched). */
  async setEnabled(on) {
    this.enabled = on;
    await this.sync();
    try { localStorage.setItem(KEY, this.enabled ? '1' : '0'); } catch { /* ignore */ }
    return this.enabled;
  }

  /** Call from any user gesture: a saved "on" starts once the context is unlocked. */
  wake() {
    if (this.enabled && !this.rig) this.sync();
  }

  /** Follow the game: each state plays at its own intensity. */
  setScene(state) {
    this.scene = state;
    this.applyContext();
  }

  /** Partial updates. Intensity 0..2 overrides gameplay dynamics; null follows the scene. */
  setContext({ biome, weather, intensity } = {}) {
    const next = this.context;
    if (typeof biome === 'string') next.biome = biome.toLowerCase();
    if (typeof weather === 'string') next.weather = weather.toLowerCase();
    if (intensity === null || [0, 1, 2].includes(intensity)) next.intensity = intensity;
    this.applyContext();
  }

  applyContext() {
    const sceneLevel = SCENE_LEVEL[this.scene] ?? 1;
    this.level = sceneLevel === 0 ? 0 : this.context.intensity ?? sceneLevel;
    this.rig?.setContext(this.rigContext());

    this.rig?.setLevel(this.level);
  }

  rigContext() {
    return { ...this.context, biome: this.scene === 'title' ? 'title' : this.context.biome };
  }

  /** Play a chord-relative celebration on the next eighth note. */
  playStinger(kind) {
    if (this.enabled && document.visibilityState === 'visible') this.rig?.playStinger(kind);
  }

  /** Muffle the track behind the pause menu. */
  setMuffled(on) {
    if (on === this.muffled) return;
    this.muffled = on;
    this.rig?.setMuffled(on);
  }

  /** A cymbal for the big moments. */
  accent() { this.rig?.accent(); }

  async sync() {
    const wanted = () => this.enabled && document.visibilityState === 'visible';
    if (wanted() && !this.rig) {
      if (this.audio.ctx?.state !== 'running') return; // not unlocked yet; wake() comes back
      this.loading ??= this.load();
      await this.loading;
      this.loading = null;
    }
    if (!this.rig) return;
    if (wanted()) this.rig.play(); else this.rig.pause();
  }

  async load() {
    try {
      const { MusicRig } = await import('./musicRig.js');
      const rig = await MusicRig.create(this.audio.ctx);
      this.volumeGain = this.audio.ctx.createGain();
      this.volumeGain.gain.value = this.volume;
      rig.out.disconnect();
      rig.out.connect(this.volumeGain);
      this.outputNode = this.audio.getOutputNode?.() || this.audio.limiter || this.audio.ctx.destination;
      this.volumeGain.connect(this.outputNode);
      rig.setContext(this.rigContext());
      rig.setLevel(this.level);
      rig.setMuffled(this.muffled);
      this.rig = rig;
    } catch (err) {
      // Offline before the band was ever cached, most likely
      console.warn('Music unavailable', err);
      this.enabled = false;
    }
  }
}
