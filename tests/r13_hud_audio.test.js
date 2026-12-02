import test from 'node:test';
import assert from 'node:assert/strict';
import { Hud } from '../src/ui/hud.js';
import { EVENTS } from '../src/core/events.js';
import { Music } from '../src/music.js';
import { Audio } from '../src/audio.js';

function overlayFixture(t) {
  const controls = new Map();
  const overlay = { querySelector(selector) {
    if (['[data-a="room"]', '[data-a="nabe"]'].includes(selector)) return null;
    if (!controls.has(selector)) controls.set(selector, new EventTarget());
    return controls.get(selector);
  } };
  const previous = globalThis.document;
  globalThis.document = { createElement: () => overlay };
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  return { overlay, hud: { clearLayer() {}, layer: { appendChild() {} } } };
}

test('bonus disclosure opens and closes the itemized rows', t => {
  const { hud, overlay } = overlayFixture(t);
  const toggle = overlay.querySelector('[data-a="bonuses"]');
  toggle.firstElementChild = {};
  toggle.setAttribute = (key, value) => { toggle[key] = value; };
  const list = overlay.querySelector('#hole-bonus-details');
  const bonuses = Array.from({ length: 8 }, (_, i) => ({ label: 'Bonus ' + i, points: i }));
  Hud.prototype.showResult.call(hud, { card: { holes: [] }, holePoints: 28, bonuses, onNext() {} });
  assert.match(overlay.innerHTML, /<button class="bonus bonus-toggle"[^>]*aria-expanded="false"><span>▸ 3 more bonuses<\/span><small[^>]*>Bonus 2 · Bonus 1/);
  const items = overlay.innerHTML.split('id="hole-bonus-details" inert>')[1].split('class="total-line"')[0];
  assert.deepEqual([...items.matchAll(/<span>Bonus (\d+)<\/span>/g)].map(m => m[1]), ['2', '1', '0']);
  list.inert = true;
  list.childElementCount = 3;
  for (const [expanded, label] of [[true, '▾ Hide 3 bonuses'], [false, '▸ 3 more bonuses']]) {
    toggle.dispatchEvent(new Event('click'));
    assert.equal(list.inert, !expanded);
    assert.equal(toggle['aria-expanded'], String(expanded));
    assert.equal(toggle.firstElementChild.textContent, label);
  }
});

test('round summary gives idle relics cues and active relics their impact', t => {
  const { hud, overlay } = overlayFixture(t);
  const run = { relics: ['campfireCocoa', 'spinDoctor', 'steadyGlove', 'birdieFever'] };
  Hud.prototype.showSummary.call(hud, { run, relicSummary: {
    triggersByRelic: { steadyGlove: 17 }, byRelic: { birdieFever: 300 },
  }, stats: [], card: { holes: [] }, points: 300, onAgain() {}, onCamp() {} });
  for (const phrase of ['pet/treat Kuri', 'shape/wedge spin', '17 steady swings', '+300 ★']) {
    assert.ok(overlay.innerHTML.includes(phrase), phrase);
  }
  assert.doesNotMatch(overlay.innerHTML, /<b>ready<\/b>/);
});

test('every twist pill names its rule', () => {
  const twist = { classList: { toggle() {} } };
  const hints = { moon: 'High float', bucket: '1.7× cup', gale: 'Strong wind' };
  for (const [id, event] of Object.entries(EVENTS)) {
    Hud.prototype.setTwist.call({ twist }, { ...event, id });
    assert.ok(twist.innerHTML.includes(event.label + '<small> · ' + hints[id] + '</small>'));
  }
  Hud.prototype.setTwist.call({ twist }, null);
  assert.equal(twist.innerHTML, '');
});

test('off-screen landing stays inside portrait viewport and clears center aim', t => {
  globalThis.window = { innerWidth: 390, innerHeight: 844 };
  t.after(() => { delete globalThis.window; });
  const hud = Object.create(Hud.prototype);
  hud.landTag = { offsetWidth: 86, style: {}, classList: { toggle() {} } };
  for (const [x, expectedX] of [[195, 233], [-100, 8], [800, 296]]) {
    hud.setLandTag('◎ Land 232y', x, -400, false);
    assert.equal(hud.landPosition.visible, true);
    assert.equal(hud.landTag.style.transform, `translate(${expectedX}px, 84px)`);
    assert.equal(hud.landTag.textContent, '↑ ◎ Land 232y');
  }
  hud.setLandTag('◎ Land 232y', 195, 300, false);
  assert.equal(hud.landPosition.visible, false);
  hud.setLandTag('◎ Land 232y', 195, 300, true);
  assert.equal(hud.landTag.textContent, '◎ Land 232y');
});

test('hidden weather releases the rain loop, suppresses thunder, and restores only when audible', t => {
  const audio = new Audio();
  audio.ctx = { state: 'running', currentTime: 0 };
  audio.master = {};
  const stop = t.mock.fn(), disconnect = t.mock.fn();
  const timer = setTimeout(() => {}, 10000);
  t.after(() => clearTimeout(timer));
  const clear = t.mock.method(globalThis, 'clearTimeout');
  audio.weatherBed = { timer, sources: [{ stop }], output: { disconnect() {} } };
  audio.ambientBus = { disconnect };
  audio.setAmbienceVisible(false);
  audio.setWeatherAmbience('storm', 1);
  audio.ambience(0.1);
  audio.playThunder();
  assert.equal(stop.mock.callCount(), 1);
  assert.equal(disconnect.mock.callCount(), 1);
  assert.equal(clear.mock.calls[0].arguments[0], timer);
  assert.equal(audio.weatherBed, null);
  assert.equal(audio.ambientBus, null);
  assert.equal(audio.weather.storm, true);
  audio.muted = true;
  audio.setAmbienceVisible(true);
  assert.equal(audio.weatherBed, null);
  audio.setAmbienceVisible(false);
  audio.muted = false;
  const restore = t.mock.method(audio, 'updateWeather', () => {});
  audio.setAmbienceVisible(true);
  audio.setAmbienceVisible(true);
  assert.equal(restore.mock.callCount(), 1);
});

test('recorded music feeds the shared limiter through an independent volume control', t => {
  const gainNode = () => ({ gain: {}, connect(target) { this.target = target; return target; } });
  const source = gainNode();
  const audio = Object.assign(Object.create(Audio.prototype), {
    ctx: { createGain: gainNode, createBiquadFilter: () => ({ ...gainNode(), Q: {} }), createMediaElementSource: () => source },
    master: gainNode(), limiter: gainNode(),
  });
  const previous = globalThis.window;
  globalThis.window = { Audio: class { addEventListener() {} } };
  t.after(() => { globalThis.window = previous; });
  const music = Object.assign(Object.create(Music.prototype), { audio, volume: 0.4 });
  music.connect();
  assert.ok(music.player.loop);
  assert.equal(source.target, music.filter);
  assert.equal(music.mix.target, music.volumeGain);
  assert.equal(music.volumeGain.gain.value, 0.4);
  assert.equal(music.volumeGain.target, audio.limiter);
  assert.equal(music.getTelemetry().sharedLimiter, true);
});

test('club contact briefly ducks music and restores the selected volume', () => {
  const events = [];
  const music = Object.assign(Object.create(Music.prototype), {
    enabled: true, volume: .5, audio: { ctx: { currentTime: 2 }, sfxVolume: 1 },
    volumeGain: { gain: {
      cancelScheduledValues: () => {},
      setTargetAtTime: (level, at) => events.push([level, at]),
    } },
  });
  music.makeRoomForContact();
  assert.deepEqual(events, [[.34, 2], [.5, 2.07]]);
  music.audio.sfxVolume = 0;
  music.makeRoomForContact();
  assert.equal(events.length, 2);
});

test('hiding the tab cancels a pending scene change and respects the music switch on return', t => {
  const previous = globalThis.document;
  globalThis.document = { hidden: false };
  t.after(() => { globalThis.document = previous; });
  const player = { paused: false, currentTime: 12, pause() { this.paused = true; },
    play() { this.paused = false; return Promise.resolve(); } };
  const gain = { setTargetAtTime() {}, setValueAtTime() {} };
  const music = Object.assign(Object.create(Music.prototype), {
    player, enabled: true, track: '/music/bossa-antigua.mp3', scene: 'campfire',
    audio: { ctx: { currentTime: 20 } }, mix: { gain }, filter: { frequency: gain }, positions: new Map(),
  });
  music.sync();
  assert.ok(music.transition);
  document.hidden = true;
  music.sync();
  assert.ok(player.paused);
  assert.equal(music.transition, null);
  document.hidden = false;
  music.enabled = false;
  music.sync();
  assert.ok(player.paused);
  music.enabled = true;
  music.sync();
  assert.equal(player.src, '/music/porch-swing-days.mp3');
  assert.equal(music.positions.get('/music/bossa-antigua.mp3'), 12);
  assert.equal(player.paused, false);
});
