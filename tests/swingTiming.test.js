import assert from 'node:assert/strict';
import test from 'node:test';
import { SWING, createSwing, startSwing, swingClick, swingStep, strikeInGoodWindow, strikeTimingFromMarker } from '../src/core/swing.js';

function advance(duration, fps) {
  const swing = createSwing();
  startSwing(swing);
  const frames = Math.floor(duration * fps);
  for (let i = 0; i < frames; i++) swingStep(swing, 1 / fps);
  if (duration > frames / fps) swingStep(swing, duration - frames / fps);
  return swing;
}

test('auto lock and return keep the same position across frame rates', () => {
  for (const duration of [1.5, 1.89, 2.5, 3.2, 3.4, 4]) {
    const reference = advance(duration, 120);
    for (const fps of [10, 15, 30, 60]) {
      const actual = advance(duration, fps);
      assert.equal(actual.phase, reference.phase);
      assert.ok(Math.abs(actual.marker - reference.marker) < 1e-8);
    }
  }
});

test('visible strike windows and tap grading agree at 60 FPS', () => {
  const swing = createSwing();
  swing.phase = 'accuracy';
  swing.marker = 100;
  let pureFrames = 0;
  let goodOrBetterFrames = 0;
  while (swing.marker > SWING.FLOOR) {
    swingStep(swing, 1 / 60);
    const timing = swingClick({ ...swing }).timing;
    assert.equal(timing, strikeTimingFromMarker(swing.marker));
    if (Math.abs(timing) <= SWING.PURE_MAX) pureFrames++;
    if (strikeInGoodWindow(swing.marker, 1)) goodOrBetterFrames++;
  }
  assert.equal(pureFrames, 23);
  assert.equal(goodOrBetterFrames, 51);
});

test('short power locks enter a playable strike window during double-tap grace', () => {
  const swing = createSwing();
  startSwing(swing);
  swingStep(swing, 20 / SWING.POWER_SPEED);
  swingClick(swing);
  assert.ok(strikeInGoodWindow(swing.marker, 1));
  assert.ok(!strikeInGoodWindow(swing.marker, 2));
  swingStep(swing, 0.12);
  assert.ok(strikeInGoodWindow(swing.marker, 2));
  assert.ok(Math.abs(swingClick(swing).timing * 2) <= SWING.GOOD_MAX);
});
