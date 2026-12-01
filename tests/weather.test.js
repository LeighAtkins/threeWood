import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WeatherSystem, WEATHER_TYPES, pickWeatherForBiome } from '../src/render/weather.js';
import { Sky } from '../src/render/sky.js';

test('weather selection is repeatable and uses the local climate', () => {
  for (const [biome, allowed] of Object.entries({
    snow: ['snow','clear','breezy'], blossom: ['petals','clear','breezy'],
    volcano: ['ash','overcast','storm'], cave: ['clear'],
  })) {
    const seen = new Set();
    for (let hole = 0; hole < 120; hole++) {
      const kind = pickWeatherForBiome(biome, 'DAILY', hole);
      assert.equal(kind, pickWeatherForBiome(biome, 'DAILY', hole));
      seen.add(kind);
    }
    assert.deepEqual(seen, new Set(allowed));
  }
});

test('caves override forced, manual, and evolving outdoor weather', () => {
  const scene = new THREE.Scene(), w = new WeatherSystem(scene);
  w.setWeather('storm', { immediate: true });
  w.forHole('cave', 'A', 2, { forcedRain: true, forcedFog: true });
  w.setWeather('ash');
  for (let i = 0; i < 100; i++) {
    const s = w.update(1);
    assert.equal(s.kind, 'clear');
    assert.equal(s.label, 'Still Air');
    assert.equal(s.icon, '✦');
    assert.equal(s.wetness + s.gustX + s.gustZ + s.lightningFlash, 0);
    assert.ok(scene.children.every(m => !m.visible));
  }
  w.dispose();
  assert.equal(scene.children.length, 0);
});

test('weather interpolates continuously, including across interrupted transitions', () => {
  const w = new WeatherSystem(null);
  w.setWeather('storm', { lock: true });
  assert.equal(w.getState().wetness, 0);
  const s = w.update(4);
  const t = s.transitionProgress;
  assert.ok(t >= 4/14 && t <= .5);
  assert.equal(s.wetness, t*t*(3-2*t));
  const midway = s.wetness;
  w.setWeather('rain', { lock: true });
  assert.equal(s.wetness, midway);
  w.update(14);
  assert.equal(s.wetness, WEATHER_TYPES.rain.wetness);
  const gust = s.gustX;
  w.update(1);
  assert.notEqual(s.gustX, gust);
  assert.ok(s.windMul > 1 && s.windMul <= 2);
});

test('natural fronts change within 55 seconds and locked storms deliver thunder', () => {
  const w = new WeatherSystem(null);
  const start = w.forHole('snow', 'WINTER', 1).kind;
  for (let i = 0; i < 34; i++) assert.equal(w.update(1).kind, start);
  for (let i = 0; i < 22; i++) w.update(1);
  assert.notEqual(w.getState().kind, start);
  let thunder = 0;
  w.onThunder = delay => { assert.ok(delay >= 1 && delay <= 5); thunder++; };
  w.setWeather('storm', { immediate: true, lock: true });
  for (let i = 0; i < 60; i++) assert.equal(w.update(1).kind, 'storm');
  assert.ok(thunder >= 2);
});

test('sky weather restores the original fog, light and cloud cover on clearing', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xffffff, 1, 500);
  const sky = new Sky({ scene, renderer: {}, sun: new THREE.DirectionalLight(), hemi: new THREE.HemisphereLight() });
  sky.fixedHour = 12;
  sky.now = () => new Date('2026-06-01T12:00:00Z');
  sky.update(0, 0);
  const snapshot = () => [scene.fog.far, sky.sun.intensity, sky.uniforms.uCover.value];
  const initial = snapshot(), w = new WeatherSystem(null);
  sky.applyWeather(w.setWeather('storm', { immediate: true }));
  sky.update(0, 0);
  assert.ok(scene.fog.far < initial[0]);
  assert.ok(sky.sun.intensity < initial[1]);
  assert.ok(sky.uniforms.uCover.value > initial[2]);
  w.setWeather('clear', { immediate: true });
  sky.update(0, 0);
  assert.deepEqual(snapshot(), initial);
});

