import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Hud } from '../src/ui/hud.js';
import { CamperUi } from '../src/ui/camperUi.js';
import { newCamp, HAIR_COLORS, STARTER_JERSEY_COUNT } from '../src/core/camp.js';

test('summary MVP ranks direct stars, then decisive effects, then trigger counts', t => {
  const overlay = { querySelector: () => ({ addEventListener() {} }) };
  const previous = globalThis.document;
  globalThis.document = { createElement: () => overlay };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const hud = { clearLayer() {}, layer: { appendChild() {} } };
  function mvp(byRelic, triggersByRelic) {
    const relics = Object.keys({ ...byRelic, ...triggersByRelic });
    Hud.prototype.showSummary.call(hud, {
      run: { relics }, relicSummary: { byRelic, triggersByRelic },
      total: 0, par: 4, strokes: 4, points: 0, stats: [], card: { holes: [] },
    });
    return overlay.innerHTML.match(/class="relic-mvp">★ MVP · (.*?) ·/u)?.[1];
  }
  const counts = { goldenPutter: 20, magneticLip: 12, bouncyCork: 1, windWhisperer: 2 };
  assert.equal(mvp({ luckyCollar: 60, fairwayStreak: 150 }, counts), 'Fairway Streak');
  assert.equal(mvp({}, counts), 'Wind Whisperer');
  assert.equal(mvp({}, { magneticLip: 12, goldenPutter: 20, bouncyCork: 0 }), 'Golden Putter');
});

test('creator renders named swatches and refreshes selected color captions', () => {
  const stub = { classList: { toggle() {}, remove() {} } };
  const labels = ['hairColor', 'jersey'].map(colorName => ({ dataset: { colorName } }));
  const node = { ...stub, querySelector: () => ({ ...stub }),
    querySelectorAll: selector => selector === '[data-color-name]' ? labels : [],
  };
  CamperUi.prototype.open.call({ node }, newCamp(), () => {}, () => {});
  for (const [key, count] of [['hairColor', HAIR_COLORS.length], ['jersey', STARTER_JERSEY_COUNT]]) {
    const tags = node.innerHTML.match(/<button class="sw"[^>]*>/g).filter(tag => tag.includes('data-k="' + key + '"'));
    const names = tags.map(tag => {
      const label = tag.match(/aria-label="([^"]+)"/)[1];
      assert.match(label, /^[A-Z][a-z]+(?: [A-Z][a-z]+)*$/);
      assert.ok(tag.includes('title="' + label + '"'));
      return label;
    });
    assert.equal(new Set(names).size, count);
    assert.ok(node.innerHTML.includes('data-color-name="' + key + '"'));
  }
  for (const [k, v] of [['hairColor', '3'], ['jersey', '2']]) {
    node.onclick({ target: { closest: () => ({ dataset: { k, v } }) } });
  }
  assert.deepEqual(labels.map(label => label.textContent), ['Honey Blonde', 'Harbor Blue']);
});

test('desktop summary gradient follows the default dim background', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const gradient = /@media\s*\(min-width:\s*960px\)\s*\{(?:[^{}]|\{[^{}]*\})*?\.overlay\.summary\.dim\s*\{\s*background:\s*linear-gradient\(90deg, rgba\(8, 20, 14, 0\.52\) 0%, rgba\(8, 20, 14, 0\.22\) 46%, rgba\(8, 20, 14, 0\) 74%\)/.exec(css);
  assert.ok(gradient);
  assert.match(css.slice(0, gradient.index), /\.overlay\.dim\.summary\s*\{\s*background:/);
  assert.doesNotMatch(css.slice(gradient.index + gradient[0].length), /\.overlay\.(?:dim\.summary|summary\.dim)\s*\{[^}]*background:/);
});
