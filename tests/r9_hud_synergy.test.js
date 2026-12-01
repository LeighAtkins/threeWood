import test from 'node:test';
import assert from 'node:assert/strict';
import { Hud } from '../src/ui/hud.js';

test('Feather Tee previews each new synergy and its effect on its own card', t => {
  const overlay = { addEventListener() {}, querySelector() { return null; } };
  const previous = globalThis.document;
  globalThis.document = { createElement: () => overlay };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const hud = { clearLayer() {}, layer: { appendChild() {} } };
  Hud.prototype.showRelicDraft.call(hud, {
    activeRelics: ['glassCannon', 'windWhisperer'],
    choices: ['featherTee', 'sandMaster'],
  });
  const [feather, sand] = overlay.innerHTML.split('</button>');
  assert.match(feather, /✦ Unlock Storm Surfer<\/b>Turn headwinds into tailwinds\./);
  assert.match(feather, /✦ Unlock Long Drive<\/b>Gain 10% carry and a drive shockwave\./);
  assert.doesNotMatch(sand, /✦ Unlock/);

  Hud.prototype.showRelicDraft.call(hud, {
    activeRelics: ['glassCannon', 'windWhisperer', 'rainTamer'],
    choices: ['featherTee'],
  });
  assert.match(overlay.innerHTML, /✦ Unlock Long Drive/);
  assert.doesNotMatch(overlay.innerHTML, /✦ Unlock Storm Surfer/);
});
