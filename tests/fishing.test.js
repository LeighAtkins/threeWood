import assert from 'node:assert/strict';
import test from 'node:test';
import { Fishing } from '../src/ui/fishing.js';

function fixture(t) {
  const element = () => ({
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {}, querySelector: () => element(),
  });
  globalThis.window = new EventTarget();
  globalThis.document = { createElement: element };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const game = new Fishing({insertBefore() {}}, null);
  game.lake = {draw() {}};
  return game;
}

function advance(game, seconds) {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) game.update(1 / 60);
}

function landWithTaps(game, accurate = true) {
  game.aim = accurate ? game.target : 1;
  game.tap();
  for (let i = 0; i < 240 && game.phase !== 'bite'; i++) game.update(1 / 60);
  assert.equal(game.phase, 'bite');
  game.tap();
  for (let i = 0; i < 60 && game.phase === 'reel'; i++) {
    if (game.tension < .58) game.action.onclick({ detail: 0 });
    advance(game, .23);
  }
  assert.equal(game.phase, 'land');
}

test('practice accepts single-activation reeling, retries and exits without delivering another result', t => {
  const game = fixture(t);
  let closed = 0;
  const results = [];
  function next() {
    game.start({rng: () => .5, onClose: () => closed++, onDone: result => {results.push(result); next();}});
  }
  next();
  landWithTaps(game);
  advance(game, 2.6);
  assert.deepEqual(results, ['fish']);
  assert.equal(game.phase, 'aim');
  assert.equal(game.caught, 0);
  assert.equal(game.pulse, 0);
  game.exit.onclick();
  advance(game, 20);
  assert.equal(closed, 1);
  assert.equal(game.active, false);
  assert.deepEqual(results, ['fish']);
});

test('rescue grants the correct ball or trout and clears the catch on a miss', t => {
  const game = fixture(t);
  const results = [];
  const start = mode => game.start({ mode, rng: () => .5, onDone: r => results.push([r, game.caught]) });
  for (const [mode, accurate] of [['drop', true], ['gold', true], ['steer', false]]) {
    start(mode);
    landWithTaps(game, accurate);
    advance(game, 2.6);
  }
  start('gold');
  game.tap();
  advance(game, 1);
  game.tap();
  advance(game, 2.6);
  assert.deepEqual(results, [['ball', 1], ['gold', 1], ['fish', 1], ['miss', 0]]);
});

test('losing focus during a reel releases the line and clears pending tap input', t => {
  const game = fixture(t);
  game.start({rng: () => .5});
  game.tap();
  advance(game, 2.25);
  game.tap();
  game.press();
  game.pointer = 4;
  window.dispatchEvent(new Event('blur'));
  assert.deepEqual([game.held, game.pulse, game.pointer], [false, 0, null]);
  advance(game, .5);
  assert.equal(game.progress, 0);
  game.stop();
});
