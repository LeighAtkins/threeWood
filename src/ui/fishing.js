import { FishingLake } from './fishing-lake.js';

const clamp = (n) => Math.max(0, Math.min(1, n));

export class Fishing {
  constructor(root, before) {
    const node = (this.node = document.createElement('section'));
    node.className = 'fishing lake-game hidden';
    node.innerHTML = `<canvas aria-hidden="true"></canvas><header><div><h2></h2></div><button type="button" class="lake-exit">Done</button></header>
    <section class="lake-hud"><h3 aria-live="polite"></h3><p></p>
    <span class="lake-meter-label">Line tension</span><div class="lake-track"><i></i><b></b></div>
    <span class="lake-meter-label">Catch progress</span><div class="lake-distance"><i></i></div>
    <button class="lake-action" type="button"></button></section>`;
    root.insertBefore(node, before);
    const find = (s) => node.querySelector(s);
    this.canvas = find('canvas');
    this.title = find('h2');
    this.heading = find('h3');
    this.help = find('p');
    this.track = find('.lake-track');
    this.zone = find('.lake-track i');
    this.marker = find('.lake-track b');
    this.distance = find('.lake-distance');
    this.fill = find('.lake-distance i');
    this.action = find('.lake-action');
    this.exit = find('.lake-exit');
    this.exit.onclick = () => {
      const cb = this.onClose;
      this.stop();
      cb?.();
    };
    node.addEventListener('pointerdown', (e) => {
      if (this.exit.contains(e.target) || this.pointer != null) return;
      e.preventDefault();
      this.pointer = e.pointerId;
      try {
        node.setPointerCapture(e.pointerId);
      } catch {
        // The pointer may already have ended before capture was acquired.
      }
      this.press();
      if (this.phase === 'reel') this.pulse = 0.28;
    });
    const up = (e) => {
      if (e.pointerId === this.pointer) {
        this.held = false;
        this.pointer = null;
      }
    };
    node.addEventListener('pointerup', up);
    const cancel = (event) => {
      if (event.pointerId === this.pointer) this.cancelInput();
    };
    node.addEventListener('pointercancel', cancel);
    node.addEventListener('lostpointercapture', cancel);
    this.cancelInput = () => {
      this.held = false;
      this.pointer = null;
      this.pulse = 0;
    };
    this.action.onclick = (e) => {
      if (e.detail === 0) this.tap();
    };
    this.onKey = (e) => {
      if (!this.active) return;
      if (e.code === 'Escape' && this.onClose) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.type === 'keydown' && !e.repeat) this.exit.click();
        return;
      }
      if (!['Space', 'Enter'].includes(e.code) || document.activeElement === this.exit)
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === 'keyup') this.held = false;
      else if (!e.repeat) {
        this.press();
        if (this.phase === 'reel') this.pulse = 0.28;
      }
    };
  }
  start({ mode = 'drop', level = 0, rng = Math.random, onDone, onClose = null, sounds = {} }) {
    Object.assign(this, {
      mode,
      level,
      rng,
      onDone,
      onClose,
      sounds,
      active: true,
      t: 0,
      aim: 0,
      castAim: 0,
      target: rng() * 0.94 - 0.47,
      caught: 0,
      progress: 0,
      tension: 0.34,
      held: false,
      pulse: 0,
      pointer: null,
      result: null,
      accurate: false,
    });
    this.node.classList.remove('hidden');
    this.exit.hidden = !onClose;
    this.title.textContent = onClose
      ? 'Fishing pond'
      : mode === 'gold'
        ? 'Golden ball rescue'
        : 'Ball rescue';
    this.lake ??= new FishingLake(this.canvas);
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('keyup', this.onKey, true);
    window.addEventListener('blur', this.cancelInput);
    this.enter('aim');
    this.draw();
  }
  stop() {
    this.active = false;
    if (this.pointer !== null && this.node.hasPointerCapture?.(this.pointer))
      this.node.releasePointerCapture(this.pointer);
    this.cancelInput();
    this.node.classList.add('hidden');
    window.removeEventListener('blur', this.cancelInput);
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('keyup', this.onKey, true);
  }
  enter(phase) {
    this.phase = phase;
    this.age = 0;
    const instructions = {
      aim: ['Cast toward the ripple', this.onClose ? 'Cast when white reaches gold.' : 'Cast in the gold band to reach your ball.', 'Cast line'],
      cast: ['Line out', '', 'Casting'],
      wait: ['Watch the float', 'Wait for the float to dip.', 'Wait for a bite'],
      bite: ['Bite!', 'Set the hook before it slips away.', 'Set hook'],
      reel: [
        'Bring it in',
        'Hold to reel or tap repeatedly. Pause when tension reaches red.',
        'Hold to reel',
      ],
    };
    const titles = {
      miss: 'It got away',
      gold: 'Golden ball saved!',
      ball: 'Ball recovered!',
      fish: 'Rainbow trout!',
    };
    const descriptions = {
      miss: this.reason,
      gold: 'A trout brought your ball up with it.',
      ball: 'A trout brought your ball up with it.',
      fish: this.onClose ? 'Another cast in a moment.' : 'Added to your camp pantry.',
    };
    const copy =
      phase === 'land' ? [titles[this.result], descriptions[this.result], ''] : instructions[phase];
    [this.heading.textContent, this.help.textContent, this.action.textContent] = copy;
    this.node.dataset.phase = phase;
    this.action.hidden = phase === 'land';
    this.track.hidden = !['aim', 'reel'].includes(phase);
    this.distance.hidden = phase !== 'reel';
    this.zone.style.left = phase === 'aim' ? (this.target + 1) * 50 - this.windowWidth * 50 + '%' : '24%';
    this.zone.style.width = phase === 'aim' ? this.windowWidth * 100 + '%' : '52%';
  }
  get windowWidth() {
    return 0.26 - 0.055 * this.level;
  }
  press() {
    if (!this.active) return;
    if (this.phase === 'aim') {
      this.castAim = this.aim;
      this.accurate = Math.abs(this.aim - this.target) <= this.windowWidth;
      this.sounds.drop?.();
      this.enter('cast');
    } else if (this.phase === 'bite') {
      this.sounds.hooked?.();
      this.held = true;
      this.enter('reel');
    } else if (this.phase === 'reel') this.held = true;
    else if (this.phase === 'wait') this.finish('miss', 'The hook came up too soon.');
  }
  tap() {
    this.press();
    if (this.phase === 'reel') {
      this.held = false;
      this.pulse = 0.34;
    }
  }
  finish(result, reason = '') {
    this.result = result;
    this.reason = reason;
    if (result === 'fish' || (result !== 'miss' && this.accurate)) this.caught = 1;
    (result === 'miss' ? this.sounds.miss : result === 'fish' ? this.sounds.fish : this.sounds.catch)?.();
    this.enter('land');
  }
  update(dt) {
    if (!this.active) return;
    this.t += dt;
    this.age += dt;
    switch (this.phase) {
      case 'aim':
        this.aim = Math.sin(this.t * (1.48 + this.level * 0.52));
        break;
      case 'cast':
        if (this.age > 0.72) {
          this.waitFor = (this.accurate ? 0.8 : 1.7) + this.rng() * 0.85;
          this.enter('wait');
        }
        break;
      case 'wait':
        if (this.age > this.waitFor) this.enter('bite');
        break;
      case 'bite':
        if (this.age > 1.55 - this.level * 0.28) this.finish('miss', 'The fish shook the hook.');
        break;
      case 'reel': {
        const reeling = this.held || this.pulse > 0;
        this.pulse = Math.max(0, this.pulse - dt);
        const surge = Math.sin(this.age * 3.1) > 0.45;
        this.tension = clamp(this.tension + dt * (reeling ? (surge ? 0.64 : 0.27) : -0.6));
        this.progress = clamp(this.progress + dt * (reeling ? 0.37 : -0.025));
        if (this.tension >= 1) this.finish('miss', 'The line snapped under tension.');
        else if (this.progress >= 1)
          this.finish(this.accurate && !this.onClose ? (this.mode === 'gold' ? 'gold' : 'ball') : 'fish');
        else if (this.age > 18) this.finish('miss', 'The fish slipped free.');
        break;
      }
      case 'land':
        if (this.age > 2.5) {
          const { onDone, result } = this;
          this.stop();
          onDone?.(result);
          return;
        }
        break;
    }
    this.draw();
  }
  draw() {
    const reel = this.phase === 'reel';
    this.marker.style.left = (reel ? this.tension : (this.aim + 1) * 0.5) * 100 + '%';
    this.fill.style.width = this.progress * 100 + '%';
    if (reel) {
      const danger = this.tension > 0.76;
      this.node.classList.toggle('lake-strain', danger);
      this.action.textContent = danger ? 'Release tension' : this.held ? 'Reeling…' : 'Hold to reel';
    } else this.node.classList.remove('lake-strain');
    this.lake.draw(this);
  }
}
