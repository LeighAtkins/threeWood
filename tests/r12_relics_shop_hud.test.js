import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, SHOP } from '../src/core/cards.js';
import { RELICS, computeRelicMods, describeRelicImpact, rollRelicDraft } from '../src/core/relics.js';
import { Hud } from '../src/ui/hud.js';

test('draft includes all 24 unique relics and Best Friends owns its bonus', () => {
  const ids = rollRelicDraft('lane-c', 0, {}, 24).map(item => item.id);
  assert.equal(new Set(ids).size, 24);
  assert.deepEqual(ids.sort(), Object.keys(RELICS).sort());
  const mods = computeRelicMods(['campfireCocoa', 'uphillGoat']);
  assert.deepEqual(mods.bonusBySynergy, { bestFriends: 100 });
  assert.deepEqual(mods.bonusByRelic, {});
  assert.equal(mods.bonusPts, 100);
  assert.equal(describeRelicImpact('magneticLip', { triggers: 5, edgeSaves: 3 }), '3 cup saves');
  assert.equal(describeRelicImpact('campfireCocoa', { triggers: 2 }), '2 cozy bonuses');
});

test('each new relic draft card has its own outline icon', t => {
  const ids = ['ricochetBark', 'bunkerRocket', 'ringMagnet', 'tailwindSail', 'campfireCocoa', 'eagleEye'];
  const overlay = { addEventListener() {}, querySelector() { return null; } };
  const previous = globalThis.document;
  globalThis.document = { createElement: () => overlay };
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  const hud = { clearLayer() {}, layer: { appendChild() {} } };
  Hud.prototype.showRelicDraft.call(hud, { choices: ids });
  const icons = [...overlay.innerHTML.matchAll(/<i>(<svg.*?<\/svg>)<\/i>/g)].map(match => match[1]);
  assert.equal(icons.length, ids.length);
  assert.equal(new Set(icons).size, ids.length);
});

test('solo draft purchases are shop-only cards at their advertised prices', () => {
  for (const [id, label, price] of [['relicReroll', 'Draft Reroll', 1800], ['mysteryRelic', 'Relic Crate', 4800]]) {
    assert.equal(CARDS[id].label, label);
    assert.equal(CARDS[id].shop, true);
    assert.equal(CARDS[id].soloOnly, true);
    assert.equal(SHOP.find(item => item.id === id).price, price);
  }
});

test('weather readout renders distinct 14px icons for every condition', () => {
  const hud = Object.create(Hud.prototype);
  hud.weather = { dataset: {}, classList: { toggle() {} } };
  hud.layer = { querySelector: () => null };
  const icons = new Set();
  for (const kind of ['clear', 'overcast', 'rain', 'storm', 'snow', 'petals', 'ash', 'mist', 'breezy', 'still']) {
    const label = kind === 'still' ? 'Still Air' : kind;
    hud.setWeather({ kind: kind === 'still' ? 'clear' : kind, label });
    assert.match(hud.weather.innerHTML, /<svg width="14" height="14"/);
    assert.ok(hud.weather.innerHTML.endsWith('</svg>' + label));
    icons.add(hud.weather.innerHTML.split('</svg>')[0]);
  }
  assert.equal(icons.size, 10);
});

test('Kuri badge opens, refreshes and dismisses its rank and buff details', t => {
  class Element extends EventTarget {
    children = new Map();
    classList = { add() {}, toggle() {} };
    style = { setProperty() {} };
    querySelector(key) {
      if (!this.children.has(key)) this.children.set(key, new Element());
      return this.children.get(key);
    }
    querySelectorAll() { return []; }
    setAttribute(key, value) { this[key] = value; }
    contains(node) { return node === this; }
    before() {}
    getContext() {}
  }
  const doc = new EventTarget();
  doc.body = { appendChild() {} };
  doc.createElement = () => new Element();
  const previous = globalThis.document;
  globalThis.document = doc;
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  const hud = new Hud({});
  const { bondButton, dogStatus } = hud;
  assert.match(hud.root.innerHTML, /<button type="button" class="bond" aria-controls="kuri-status" aria-expanded="false"/);
  hud.setDogHud({ bondLevel: 2, bondTitle: 'Good Girl', bondProgress: 0.5 });
  const tap = () => bondButton.dispatchEvent(new Event('click'));
  tap();
  assert.equal(dogStatus.hidden, false);
  assert.equal(bondButton['aria-expanded'], 'true');
  assert.equal(dogStatus.querySelector('strong').textContent, 'Lv. 2 · Good Girl');
  assert.equal(dogStatus.querySelector('small').textContent, 'Bond XP · 50%');
  assert.match(dogStatus.querySelector('span').textContent, /Give a treat/);
  hud.setDogHud({ treatBuff: true });
  assert.match(dogStatus.querySelector('span').textContent, /Happy Kuri.*1 hole left/);
  tap();
  assert.equal(dogStatus.hidden, true);
  tap();
  doc.dispatchEvent(new Event('click'));
  assert.equal(dogStatus.hidden, true);
  assert.equal(bondButton['aria-expanded'], 'false');
});
