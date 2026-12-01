import test from 'node:test';
import assert from 'node:assert/strict';
import { Hud } from '../src/ui/hud.js';
import { SWING, markerToPercent, strikeInGoodWindow, strikeTimingFromMarker } from '../src/core/swing.js';

test('swing button names the next action and previews how power is set at address', () => {
  const swingBtn = { setAttribute(name, value) { this[name] = value; }, classList: { toggle() {} } };
  const hud = Object.assign(Object.create(Hud.prototype), { swingBtn });
  for (const [kind, label, full = false] of [
    ['swing', 'SWING'], ['power', 'POWER'], ['strike', 'STRIKE'],
    ['hold', 'Hold to putt'], ['release', 'RELEASE'], ['tap', 'PUTT'],
    ['swing', 'SWING', true], ['wait', 'WAIT', true], ['strike', 'STRIKE', true],
  ]) {
    hud.setAction(kind, full);
    assert.equal(swingBtn.innerHTML.match(/<span class="swing-action">([^<]+)<\/span>/)?.[1], label);
    assert.ok(swingBtn['aria-label']);
    const detail = swingBtn.innerHTML.match(/<small>([^<]+)<\/small>/)?.[1];
    assert.equal(detail, kind === 'swing' ? (full ? 'Auto power' : 'Set power') : undefined);
  }
});

test('swing meter names the active target for manual and automatic power', () => {
  const classes = new Set();
  const hud = Object.assign(Object.create(Hud.prototype), {
    swingCue: {}, swingReading: {}, meterInput: { setAttribute() {} },
    meter: { classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); } } },
    targetPower: 72.8,
  });
  hud.setMeterSteps(2);
  assert.equal(hud.swingCue.textContent, 'Tap at 73% power →');
  assert.equal(hud.meterInput.hidden, false);
  hud.targetPower = null;
  hud.setMeterSteps(2);
  assert.equal(hud.swingCue.textContent, 'Wait for full power →');
  assert.equal(hud.meterInput.hidden, true);
  hud.setMeterSteps(3);
  assert.equal(hud.swingCue.textContent, 'Tap when white reaches gold');
  assert.equal(hud.meterInput.hidden, false);
  assert.ok(classes.has('strike-phase'));
  hud.setMeterSteps(null);
  assert.equal(hud.swingCue.textContent, '');
  assert.equal(classes.size, 0);
});

test('both gold bands match contact grading with steady and tight swing settings', () => {
  const node = () => ({ dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} } });
  const hud = Object.create(Hud.prototype);
  for (const name of ['meter', 'line', 'zoneGood', 'zonePure', 'ideal', 'lock', 'fill']) hud[name] = node();
  const inside = (position, band) => {
    const left = parseFloat(band.style.left);
    return position + 1e-8 >= left && position <= left + parseFloat(band.style.width) + 1e-8;
  };
  for (const tightness of [0.55, 1, 1.8]) {
    hud.showSwingMeter(70, 1 / tightness);
    for (let marker = SWING.FLOOR; marker <= 100; marker += 0.25) {
      const position = markerToPercent(marker);
      assert.equal(inside(position, hud.zoneGood), strikeInGoodWindow(marker, tightness));
      assert.equal(inside(position, hud.zonePure), Math.abs(strikeTimingFromMarker(marker) * tightness) <= SWING.PURE_MAX);
    }
  }
});
