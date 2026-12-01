import test from 'node:test';
import assert from 'node:assert/strict';
import { Color, Scene } from 'three';
import { BIOMES, biomeForHole } from '../src/course/biomes.js';
import { Effects } from '../src/render/effects.js';
import { pickWeatherForBiome } from '../src/render/weather.js';

test('mixed-biome rounds pace clear holes and deliver distinct fronts', () => {
  for (const seed of ['FERN-72', 'PINE', 'COAST', 'CINDER', 'DAWN', 'DEW', 'ALPINE', 'LAGOON', 'MESA', 'FROST']) {
    const fronts = new Set();
    let streak = 0;
    for (let i = 0; i < 9; i++) {
      const biome = biomeForHole(seed, i + 1);
      const kind = pickWeatherForBiome(biome, seed, i);
      if (biome === 'cave') assert.equal(kind, 'clear');
      streak = biome !== 'cave' && kind === 'clear' ? streak + 1 : 0;
      assert.ok(streak <= 2, seed + ' hole ' + (i + 1));
      if (kind !== 'clear') fronts.add(kind);
    }
    assert.ok(fronts.size >= 2, seed);
  }
});

test('winter putting green contrasts with snow rough in linear luminance', () => {
  function luminance(hex) {
    const { r, g, b } = new Color(hex);
    return .2126 * r + .7152 * g + .0722 * b;
  }
  const { rough, green } = BIOMES.snow;
  assert.ok((luminance(rough) + .05) / (luminance(green) + .05) >= 2.4);
});

test('aim ribbon tapers continuously from launch to descent with an opaque landing ring', () => {
  const fx = new Effects(new Scene());
  const points = [];
  for (let i = 0; i <= 100; i++) points.push(i, .012 * i * (100 - i), 0);
  fx.showAim(points, 100, 0, 0, 100);
  for (const ribbon of [fx.aimArc, fx.aimOutline]) {
    const alpha = ribbon.geometry.getAttribute('aimAlpha');
    const count = ribbon.geometry.instanceCount;
    const length = ribbon.dist[2 * count - 1];
    let previous = 1;
    for (let i = 0; i < count; i++) {
      const progress = ribbon.dist[2 * i + 1] / length;
      const end = alpha.getY(i);
      assert.equal(alpha.getX(i), previous);
      assert.ok(end <= previous && previous - end < .05);
      if (progress <= .35) assert.equal(end, 1);
      if (progress >= .65) assert.equal(end, .5);
      previous = end;
    }
  }
  assert.equal(fx.ring.material.opacity, 1);
  assert.equal(fx.ring.visible, true);
  fx.dispose();
});
