/**
 * The band: every voice of the soundtrack, played with Tone.js.
 *
 * Loaded on demand by music.js, so Tone and the break are only downloaded by
 * players with music enabled. One sixteenth-note callback reads the patterns
 * in core/dnbPattern.js and plays whatever falls on that step.
 *
 * The drums are one recorded breakbeat, sped up and sliced into eighth notes;
 * everything else is synthesised: a sub, an electric piano, strings, three
 * lead instruments that take turns with the tune, and a hummed voice (a saw
 * through vowel formants, mostly reverb).
 *
 * Break: "Amen Break G (165 BPM)" by Kevcio, CC0 — https://freesound.org/s/321221/
 */
import * as Tone from 'tone';
import {
  BPM, STEPS, BREAK_BPM, arpStep, percStep, breakStep, bassStep, padStep, compStep, leadStep, humStep, isBreakdown, isReentry,
} from './core/dnbPattern.js';

const BREAK_URL = '/music/break-165.mp3';
// Transport tempo and concert-pitch offset in semitones.
const BIOME_SCORES = new Map([
  ['parkland', [170, 0]], ['links', [171, -1]], ['pines', [168, -2]],
  ['snow', [164, 2]], ['cave', [162, -3]], ['autumn', [166, -1]],
  ['toadstool', [166, 1]], ['blossom', [170, 2]], ['meadow', [170, -1]],
  ['tropics', [172, 1]], ['island', [172, 3]], ['volcano', [174, -2]],
  ['desert', [174, 1]],
]);
const BREAK_EIGHTH = 60 / BREAK_BPM / 2;
const KEYS_BASE_DB = -17;
const PAD_BASE_DB = -25;
const BREAK_GAIN = [0.20, 0.52, 0.72]; // by level
const DRUM_CUTOFF = [1100, 6200, 14500];
const REESE_CUTOFF = [120, 180, 800];
const STINGERS = new Map([
  ['birdie', [0, 2, 3]], ['eagle', [0, 1, 2, 3, 4]],
  ['relic', [3, 1, 2, 4]], ['treat', [2, 0]],
]);
const MASTER_GAIN = 0.5;

const up = (note, semis) => Tone.Frequency(note).transpose(semis).toFrequency();

export class MusicRig {
  /** @param {AudioContext} ctx the game's own (already unlocked) context */
  static async create(ctx) {
    Tone.setContext(ctx);
    Tone.getContext().lookAhead = 0.2; // ride out a dropped frame or two
    return new MusicRig(await Tone.ToneAudioBuffer.fromUrl(BREAK_URL));
  }

  constructor(breakBuffer) {
    this.break = breakBuffer.get();
    this.transport = Tone.getTransport();
    this.transport.bpm.value = BPM;
    this.pos = 0;
    this.level = 0;
    this.biome = 'title';
    this.transpose = 0;
    this.weather = 'clear';
    this.muffled = false;
    this.stinger = null;
    this.crashDue = false;

    // Master: muffle filter (pause menu) -> limiter -> fader
    this.out = new Tone.Gain(0).toDestination();
    const limiter = new Tone.Limiter(-2).connect(this.out);
    const glue = new Tone.Compressor({ threshold: -16, ratio: 2, attack: 0.025, release: 0.18 }).connect(limiter);
    this.muffle = new Tone.Filter(20000, 'lowpass').connect(glue);

    // Shared space
    const reverb = new Tone.Reverb({ decay: 3.2, wet: 1 }).connect(this.muffle);
    const hall = new Tone.Reverb({ decay: 7, preDelay: 0.03, wet: 1 }).connect(this.muffle);
    const echo = new Tone.PingPongDelay({ delayTime: '8n.', feedback: 0.28, wet: 1 }).connect(this.muffle);
    echo.connect(reverb);

    // Drums: the break, driven a little, and a cymbal for the big moments
    const drive = new Tone.Distortion({ distortion: 0.06, wet: 0.2 }).connect(this.muffle);
    this.drums = new Tone.Filter({ frequency: DRUM_CUTOFF[0], type: 'lowpass', Q: 1 }).connect(drive);
    // Alternate envelopes so the previous slice can finish its 4 ms release.
    this.sliceGains = [0, 1].map(() => new Tone.Gain(0).connect(this.drums));
    this.nextSliceGain = 0;
    this.drums.connect(new Tone.Gain(0.07).connect(reverb));
    const crashTone = new Tone.Filter(5000, 'highpass').connect(this.muffle);
    crashTone.connect(new Tone.Gain(0.4).connect(reverb));
    this.crash = new Tone.NoiseSynth({
      noise: { type: 'white' }, volume: -17,
      envelope: { attack: 0.002, decay: 1.4, sustain: 0, release: 0.2 },
    }).connect(crashTone);

    this.shaker = new Tone.NoiseSynth({
      noise: { type: 'pink' }, volume: -24,
      envelope: { attack: 0.007, decay: 0.06, sustain: 0, release: 0.03 },
    }).connect(new Tone.Filter(5200, 'highpass').connect(this.muffle));
    this.rim = new Tone.Synth({
      oscillator: { type: 'triangle' }, volume: -24,
      envelope: { attack: 0.001, decay: 0.034, sustain: 0, release: 0.012 },
    }).connect(this.muffle);

    // Bass: an 808-style sub that slides between notes, warmed up enough to
    // survive small speakers, and a detuned-saw layer an octave up that opens a little for the drop
    const warmth = new Tone.Distortion({ distortion: 0.18, wet: 0.5 }).connect(this.muffle);
    const subTone = new Tone.Filter(520, 'lowpass').connect(warmth);
    this.sub = new Tone.Synth({
      oscillator: { type: 'triangle' }, portamento: 0.07, volume: -9,
      envelope: { attack: 0.006, decay: 0.3, sustain: 0.85, release: 0.12 },
    }).connect(subTone);
    const reeseLevel = new Tone.Gain(0.3).connect(this.muffle);
    this.reeseCutoff = new Tone.Filter({ frequency: REESE_CUTOFF[0], type: 'lowpass', rolloff: -24 }).connect(reeseLevel);
    this.reese = new Tone.Synth({
      oscillator: { type: 'fatsawtooth', count: 3, spread: 24 }, portamento: 0.07, volume: -16,
      envelope: { attack: 0.015, decay: 0.2, sustain: 0.8, release: 0.1 },
    }).connect(this.reeseCutoff);

    // Strings: a soft bed under everything, mostly reverb
    const padTone = new Tone.Filter(1700, 'lowpass').connect(new Tone.Gain(0.35).connect(this.muffle));
    padTone.connect(new Tone.Gain(0.8).connect(reverb));
    this.pad = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'fatsawtooth', count: 2, spread: 18 },
      envelope: { attack: 0.7, decay: 0.5, sustain: 0.8, release: 1.4 },
    }).connect(padTone);
    this.pad.volume.value = PAD_BASE_DB;
    this.pad.maxPolyphony = 16;

    // Electric piano: FM with a bark that fades, through a chorus
    const chorus = new Tone.Chorus({ frequency: 0.8, delayTime: 4, depth: 0.5, wet: 0.5 }).connect(this.muffle).start();
    chorus.connect(new Tone.Gain(0.25).connect(reverb));
    this.keys = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 1, modulationIndex: 4.5,
      oscillator: { type: 'sine' }, modulation: { type: 'sine' },
      envelope: { attack: 0.004, decay: 1.2, sustain: 0.25, release: 0.3 },
      modulationEnvelope: { attack: 0.002, decay: 0.3, sustain: 0.1, release: 0.3 },
    }).connect(chorus);
    this.keys.volume.value = KEYS_BASE_DB;
    this.keys.maxPolyphony = 24;

    // The tune, on whichever instrument has it this time round
    const leadBus = new Tone.Gain(1).connect(this.muffle);
    leadBus.connect(new Tone.Gain(0.28).connect(echo));
    leadBus.connect(new Tone.Gain(0.3).connect(reverb));
    this.kalimba = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3, modulationIndex: 2.2, volume: -20,
      envelope: { attack: 0.003, decay: 0.28, sustain: 0.04, release: 0.22 },
      modulationEnvelope: { attack: 0.001, decay: 0.055, sustain: 0, release: 0.05 },
    }).connect(leadBus);
    const synthTone = new Tone.Filter({ frequency: 2600, type: 'lowpass', Q: 1 }).connect(leadBus);
    this.leads = {
      // Glassy FM bell
      bell: new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 3.01, modulationIndex: 9, volume: -17,
        envelope: { attack: 0.002, decay: 1.1, sustain: 0, release: 0.9 },
        modulationEnvelope: { attack: 0.002, decay: 0.5, sustain: 0, release: 0.4 },
      }).connect(leadBus),
      // Warm gliding synth lead with a little vibrato
      synth: new Tone.Synth({
        oscillator: { type: 'fatsawtooth', count: 2, spread: 14 }, portamento: 0.04, volume: -19,
        envelope: { attack: 0.02, decay: 0.25, sustain: 0.7, release: 0.25 },
      }).chain(new Tone.Vibrato(5.5, 0.08), synthTone),
      // Plucked string, koto-bright
      koto: new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 2, modulationIndex: 14, volume: -15,
        envelope: { attack: 0.001, decay: 0.45, sustain: 0, release: 0.3 },
        modulationEnvelope: { attack: 0.001, decay: 0.07, sustain: 0, release: 0.1 },
      }).connect(leadBus),
    };

    // The voice: two saws through three vowel formants ("ooh"), gliding
    // between notes with a slow vibrato, and sent almost entirely to the hall
    const humOut = new Tone.Gain(0.3).connect(this.muffle);
    const humBus = new Tone.Filter(3000, 'lowpass').connect(humOut);
    humBus.connect(new Tone.Gain(1.5).connect(hall));
    const vibrato = new Tone.Vibrato(5.1, 0.1);
    for (const [frequency, Q, gain] of [[380, 4, 3.2], [860, 6, 1.6], [2500, 8, 0.5]]) {
      vibrato.connect(new Tone.Filter({ frequency, type: 'bandpass', Q }).connect(new Tone.Gain(gain).connect(humBus)));
    }
    this.hum = new Tone.Synth({
      oscillator: { type: 'fatsawtooth', count: 2, spread: 10 }, portamento: 0.11, volume: -12,
      envelope: { attack: 0.22, decay: 0.4, sustain: 0.85, release: 0.9 },
    }).connect(vibrato);

    // Tone creates synth voices lazily. Let that setup run after the transport
    // callback while retaining its sample-accurate timestamp for every note.
    this.transport.scheduleRepeat((time) => queueMicrotask(() => this.step(time)), '16n');
  }

  play() {
    this.out.gain.rampTo(MASTER_GAIN, 0.4);
    if (this.transport.state !== 'started') this.transport.start();
  }

  pause() {
    this.stinger = null;
    this.out.gain.rampTo(0, 0.08);
    this.transport.pause();
  }

  setLevel(level) {
    if (level === this.level) return;
    this.crashDue = level === 2; // announce the drop
    this.level = level;
    this.drums.frequency.rampTo(DRUM_CUTOFF[level], 0.25);
    this.reeseCutoff.frequency.rampTo(REESE_CUTOFF[level], level === 2 ? 0.08 : 0.5);
  }

  /** Pause-menu "next room" filter. */
  setMuffled(on) {
    this.muffled = on;
    const cutoff = { rain: 6500, storm: 4100, mist: 8000 }[this.weather] ?? 20000;
    this.muffle.frequency.rampTo(on ? 420 : cutoff, 0.35);
  }

  setContext({ biome, weather }) {
    this.nextBiome = biome;
    if (this.transport.state !== 'started') this.enterBiome();
    if (weather === this.weather) return;
    this.weather = weather;
    this.setMuffled(this.muffled);
    const wet = ['rain', 'storm', 'mist'].includes(weather);
    this.keys.volume.rampTo(KEYS_BASE_DB + (wet ? 2.5 : 0), 0.7);
    this.pad.volume.rampTo(PAD_BASE_DB + (wet ? 3 : 0), 0.7);
  }

  enterBiome() {
    if (!this.nextBiome || this.nextBiome === this.biome) return;
    this.biome = this.nextBiome;
    const [bpm, semitones] = BIOME_SCORES.get(this.biome) ?? [BPM, 0];
    this.transpose = semitones;
    this.transport.bpm.rampTo(bpm, 2.5);
  }

  playStinger(kind) {
    const phrase = STINGERS.get(kind);
    if (phrase) this.stinger = { phrase, index: 0 };
  }

  /** A cymbal for the big moments (the ball dropping). */
  accent() { this.crashDue = true; }

  step(time) {
    const bar = Math.floor(this.pos / STEPS), step = this.pos % STEPS;
    if (step === 0) this.enterBiome();
    this.pos++;
    // A stalled main thread can deliver several expired ticks together. Tone
    // clamps past attacks to the same audio frame, which a mono voice cannot
    // retrigger. Keep the score cursor in time and play the next future tick.
    const context = this.transport.context;
    if (time <= context.currentTime + 128 / context.sampleRate) return;
    const level = this.level;
    const bpm = this.transport.bpm.getValueAtTime(time);
    const sixteenth = 60 / bpm / 4;
    const pitch = (note, octaveOffset = 0) => up(note, this.transpose + octaveOffset);

    // In half-time, leave space after the kick and move the recorded snare to beat three.
    const sliceStep = level === 0 && step === 8 ? 4 : step;
    const hit = level === 0 && ![0, 8, 14].includes(step) ? null : breakStep(bar, sliceStep, level);
    if (hit) {
      const bus = this.sliceGains[this.nextSliceGain];
      this.nextSliceGain = 1 - this.nextSliceGain;
      const end = time + hit.steps * sixteenth;
      bus.gain.cancelScheduledValues(time);
      bus.gain.setValueAtTime(BREAK_GAIN[level], time);
      bus.gain.setValueAtTime(BREAK_GAIN[level], end);
      bus.gain.linearRampToValueAtTime(0, end + 0.004);
      // Web Audio buffer sources are single-use. Reuse the buffer and gain
      // stages, and disconnect the one-shot even if it reaches the buffer end.
      const src = Tone.getContext().createBufferSource();
      src.buffer = this.break;
      src.playbackRate.setValueAtTime((bpm / BREAK_BPM) * 2 ** (hit.semis / 12), time);
      src.connect(bus.input);
      src.onended = () => src.disconnect();
      src.start(time, hit.slice * BREAK_EIGHTH);
      src.stop(end + 0.004);
    }
    if (this.crashDue || (level > 0 && isReentry(bar, step))) {
      this.crashDue = false;
      this.crash.triggerAttackRelease(0.8, time, level === 2 ? 0.65 : 0.35);
    }

    const perc = percStep(step, bar);
    if (level && perc?.voice === 'shaker') this.shaker.triggerAttackRelease(0.05, time + 0.008, perc.velocity);
    if (level && perc?.voice === 'rim') this.rim.triggerAttackRelease('D5', 0.035, time, perc.velocity);
    const arp = arpStep(step, bar, this.biome);
    if (this.stinger && step % 2 === 0) {
      const { phrase, index } = this.stinger;
      const degree = phrase[index];
      const chord = compStep(bar, 0, this.biome).notes;
      this.kalimba.triggerAttackRelease(pitch(chord[degree % 4], degree >= 4 ? 24 : 12), 0.18, time, 0.95);
      if (++this.stinger.index === phrase.length) this.stinger = null;
    } else if (arp && !this.stinger && (!level || !leadStep(bar, step))) {
      this.kalimba.triggerAttackRelease(pitch(arp.note, 12), arp.steps * sixteenth, time, level ? 0.4 : 0.75);
    }

    const bass = bassStep(bar, step, this.biome);
    if (bass && (level || step === 0)) {
      const dur = bass.steps * sixteenth * 0.95;
      this.sub.triggerAttackRelease(pitch(bass.note), dur, time, level ? 0.85 : 0.42);
      if (level) this.reese.triggerAttackRelease(pitch(bass.note, 12), dur, time);
    }
    const pad = padStep(bar, step, this.biome);
    if (pad) this.pad.triggerAttackRelease(pad.notes.map(note => pitch(note)), pad.steps * sixteenth * 0.9, time, 0.8);
    const comp = compStep(bar, step, this.biome);
    if (comp) this.keys.triggerAttackRelease(comp.notes.map(note => pitch(note)), comp.steps * sixteenth * 0.9, time, step === 0 ? 0.9 : 0.65);
    const lead = leadStep(bar, step);
    if (level && lead) this.leads[lead.voice].triggerAttackRelease(pitch(lead.note), lead.steps * sixteenth * 0.92, time);
    const hum = humStep(bar, step);
    if (hum) this.hum.triggerAttackRelease(pitch(hum.note), hum.steps * sixteenth * 0.95, time, level === 0 ? 0.32 : isBreakdown(bar) ? 0.85 : 0.68);
  }
}
