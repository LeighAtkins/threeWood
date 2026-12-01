/**
 * The camper creator and the campfire pose bar.
 *
 * The creator is a panel over the bottom of the screen; the 3D camper stands
 * above it and changes as you pick. Outfits you have not earned can be tried
 * on but not worn out of the shop: the panel says what earns them.
 */

import { AKI_PALETTES } from '../render/aki.js';
import { BONUS_KITS, STARTER_JERSEY_COUNT, STARTER_KITS, JERSEYS, SKINS, HAIR_COLORS, EYE_COLORS, HAIR_STYLES, EYE_SHAPES, EXTRAS, OUTFITS, DOG_BANDANAS, cleanLook, isUnlocked, progress } from '../core/camp.js';

// Register the milestone colors with Aki's material palette registry.
for (const kit of BONUS_KITS) AKI_PALETTES[kit.outfit] = kit.palette;
const kits = [...STARTER_KITS, ...BONUS_KITS];

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const HAIR_NAMES = {
  short: 'Short', spiky: 'Spiky', messy: 'Messy', parted: 'Side part', curly: 'Curly', buzz: 'Buzz cut',
  bob: 'Bob', bun: 'Bun', long: 'Long', twintails: 'Twin tails', ponytail: 'Ponytail',
};
const COLOR_NAMES = {
  hairColor: ['Espresso', 'Chestnut', 'Caramel', 'Honey Blonde', 'Midnight', 'Sakura Pink', 'Silver Mist', 'Seafoam', 'Coral', 'Lavender'],
  jersey: ['Sea Glass', 'Terracotta', 'Harbor Blue', 'Sunburst', 'Wild Aster', 'Fern Sage', ...BONUS_KITS.map(kit => kit.name)],
  eyes: ['Sky Blue', 'Amethyst', 'Meadow', 'Amber', 'Rose', 'Walnut', 'Sea Glass', 'Periwinkle'],
  skin: ['Peach', 'Warm Beige', 'Golden Tan', 'Warm Brown'],
};
const SHAPE_NAMES = { round: 'Bright', soft: 'Gentle', sharp: 'Cool', sleepy: 'Sleepy', smiley: 'Smiley' };
const EXTRA_NAMES = { none: 'Nothing', glasses: 'Glasses', freckles: 'Freckles', plaster: 'Plaster', sunglasses: 'Sunglasses', flower: 'Flower', visor: 'Visor' };
const PREVIEW_POSES = { idle: 'Idle', address: 'Stance', wave: 'Wave', cheer: 'Cheer', sit: 'Sit' };
const STEPS = { hair: HAIR_STYLES, eyeShape: EYE_SHAPES, extra: EXTRAS };

export class CamperUi {
  constructor(root, before) {
    this.node = document.createElement('div');
    this.node.className = 'camper-ui hidden';
    root.insertBefore(this.node, before);
    this.poses = document.createElement('div');
    this.poses.className = 'pose-bar hidden';
    root.insertBefore(this.poses, before);
  }

  /**
   * @param {object} camp     core/camp.js state (look, unlocked, stats)
   * @param {(look: object) => void} onChange  preview this look
   * @param {(look: object) => void} onDone    wear this look (always an unlocked outfit)
   */
  open(camp, onChange, onDone, onPose) {
    const look = { ...camp.look, ...cleanLook(camp.look) };
    const savedOutfit = isUnlocked(camp, look.outfit) ? look.outfit : OUTFITS[0].id;
    const canWear = (bandana) => (camp.stats?.pets || 0) >= bandana.pets;
    const lockReason = (bandana) => `Pet Kuri ${bandana.pets}× to unlock`;
    if (!canWear(DOG_BANDANAS[look.dogBandana])) look.dogBandana = 0;
    let pose = 'idle', view = 'outfit';
    const swatches = (list, key) => list.map((color, i) => {
      const label = COLOR_NAMES[key][i];
      return `<button class="sw" aria-label="${label}" title="${label}" data-k="${key}" data-v="${i}" style="background:${hex(color)}"></button>`;
    }).join('');
    const lockedKits = BONUS_KITS.filter(kit => !isUnlocked(camp, kit.outfit));
    const kitButton = (kit, attribute) => {
      const outfit = OUTFITS.find(o => o.id === kit.outfit);
      const locked = lockedKits.includes(kit);
      const title = outfit ? `${outfit.name} · ${outfit.how}` : kit.name;
      return `<button ${attribute} title="${title}" ${locked ? 'disabled hidden' : ''}>${locked ? '🔒 ' : ''}${kit.name}</button>`;
    };
    const kitChoices = (choices, attribute, label) => {
      const render = kit => kitButton(kit, attribute(kit));
      const available = choices.filter(kit => !lockedKits.includes(kit)).map(render).join('');
      if (!lockedKits.length) return available;
      const caption = `🔒 +${lockedKits.length} ${label} ▾`;
      return available + `<button type="button" class="locked-toggle" data-caption="${caption}" aria-expanded="false">${caption}</button>`
        + lockedKits.map(render).join('');
    };
    this.node.innerHTML = `
      <div class="panel"><div class="creator-fields">
        <div class="row seg character-select" aria-label="Character">
          <button data-model="golfer">GOLFER</button><button data-model="classic">CAMPER</button><button data-model="aki">AKI · FOX</button>
        </div>
        <div class="golfer-description" role="status"></div>
        <div class="golfer-options">
          <div class="creator-view" role="group" aria-label="Golfer editing view">
            <button type="button" data-view="outfit">Full outfit</button><button type="button" data-view="portrait">Face &amp; hair</button>
          </div>
          <div class="outfit-fields">
          <div class="row"><span>KIT STYLE</span><div class="kit-grid">${kitChoices(kits, kit => `data-kit="${kits.indexOf(kit)}"`, 'Pro Kits')}</div></div>
          <div class="row"><span class="color-label">KIT COLOR<small data-color-name="jersey"></small></span><div class="sws">${swatches(JERSEYS.slice(0, STARTER_JERSEY_COUNT),'jersey')}</div></div>
          <div class="row"><span>JERSEY</span><div class="seg"><button data-k="striped" data-v="0">Solid</button><button data-k="striped" data-v="1">Sailor stripe</button></div></div>
          </div>
          <div class="portrait-fields">
          <div class="row"><span>HAIR</span><div class="seg"><button data-k="cropped" data-v="0">Ponytail</button><button data-k="cropped" data-v="1">Crop</button></div></div>
          <div class="row"><span class="color-label">COLOR<small data-color-name="hairColor"></small></span><div class="sws hair-colors">${swatches(HAIR_COLORS,'hairColor')}</div></div>
          <div class="row"><span>HAIR TIE</span><div class="seg"><button data-k="ribbon" data-v="0">Gold</button><button data-k="ribbon" data-v="1">Honey</button><button data-k="ribbon" data-v="2">Coral</button></div></div>
          <div class="row"><span class="color-label">EYES<small data-color-name="eyes"></small></span><div class="sws">${swatches(EYE_COLORS, 'eyes')}</div></div>
          </div>
        </div>
        <div class="aki-description">Aki · Woodland golfer</div>
        <div class="row aki-colors"><span>STYLE</span><div class="aki-palettes" style="flex-wrap:wrap">
          ${['woodland', 'sunset', 'alpine', 'sakura', 'midnight'].map(id => `<button data-palette="${id}">${id.toUpperCase()}</button>`).join('')}
          ${kitChoices(BONUS_KITS, kit => `data-palette="${kit.outfit}"`, 'palettes')}
        </div></div>
        <div class="row seg classic-options">
          <button data-k="body" data-v="girl">GIRL</button>
          <button data-k="body" data-v="boy">BOY</button>
        </div>
        <div class="row skin-options"><span>SKIN</span><div class="sws">${swatches(SKINS, 'skin')}</div></div>
        <div class="row classic-options"><span>EYES</span><div class="sws">${swatches(EYE_COLORS, 'eyes')}</div></div>
        <div class="row classic-options"><span>FACE</span>
          <div class="step half"><button data-step="eyeShape" data-d="-1">‹</button><b class="shape-name"></b><button data-step="eyeShape" data-d="1">›</button></div>
          <div class="step half"><button data-step="extra" data-d="-1">‹</button><b class="extra-name"></b><button data-step="extra" data-d="1">›</button></div>
        </div>
        <div class="row classic-options"><span>HAIR</span>
          <div class="step"><button data-step="hair" data-d="-1">‹</button><b class="hair-name"></b><button data-step="hair" data-d="1">›</button></div>
        </div>
        <div class="row classic-options"><span class="color-label">COLOR<small data-color-name="hairColor"></small></span><div class="sws hair-colors">${swatches(HAIR_COLORS, 'hairColor')}</div></div>
        <div class="row classic-options"><span>OUTFIT</span>
          <div class="step"><button data-step="outfit" data-d="-1">‹</button><b class="fit-name"></b><button data-step="outfit" data-d="1">›</button></div>
        </div>
        <div class="lock"></div>
        <div class="row"><span>PREVIEW</span><div class="seg pose-preview" role="group" aria-label="Pose preview">
          ${Object.entries(PREVIEW_POSES).map(([id, label]) => `<button data-pose="${id}">${label}</button>`).join('')}
          <button data-turn="1">Turn</button>
        </div></div>
        <div class="row bandana-row"><span>KURI’S BANDANA</span><div class="sws">
          ${DOG_BANDANAS.map((bandana, i) => {
            const locked = !canWear(bandana);
            const label = locked ? `${bandana.name} · ${lockReason(bandana)}` : bandana.name;
            return `<button class="sw" data-k="dogBandana" data-v="${i}" aria-disabled="${locked}" aria-label="${label}" title="${label}" style="background:${hex(bandana.color)}">${locked ? '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 5V3.5a2.5 2.5 0 0 1 5 0V5" fill="none" stroke="#382806" stroke-width="1.5"/><rect x="2" y="5" width="8" height="6" rx="1" fill="#ffda79" stroke="#382806"/><path d="M6 7v2" stroke="#382806" stroke-width="1.5"/></svg>' : ''}</button>`;
          }).join('')}
        </div></div>
        <small class="bandana-status" role="status"></small>
        <div class="row"><span>NAME</span><input class="name" aria-label="Name" maxlength="10" autocomplete="off" spellcheck="false"></div>
        </div><button class="btn done">DONE</button>
      </div>`;
    const q = (s) => this.node.querySelector(s);
    const name = q('.name');
    name.value = look.name;
    let pending = false, loadError = '';
    const paint = () => {
      for (const button of this.node.querySelectorAll('[data-kit]')) {
        const kit = kits[Number(button.dataset.kit)];
        button.setAttribute('aria-pressed', ['jersey','striped','ribbon'].every(key => look[key] === kit[key]));
      }
      const aki = look.model === 'aki';
      this.node.classList.toggle('aki-selected', aki);
      this.node.classList.toggle('golfer-selected', look.model === 'golfer');
      this.node.classList.toggle('portrait-view', view === 'portrait' && look.model === 'golfer');
      for (const b of this.node.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === view);
      for (const b of this.node.querySelectorAll('[data-model]')) b.classList.toggle('on', b.dataset.model === (look.model || 'classic'));
      for (const b of this.node.querySelectorAll('[data-palette]')) b.classList.toggle('on', b.dataset.palette === (look.akiPalette || 'woodland'));
      for (const b of this.node.querySelectorAll('[data-k]')) {
        const v = b.dataset.k === 'body' ? b.dataset.v : Number(b.dataset.v);
        const selected = look[b.dataset.k] === v;
        b.classList.toggle('on', selected);
        b.setAttribute('aria-pressed', selected);
      }
      for (const b of this.node.querySelectorAll('[data-pose]')) {
        b.classList.toggle('on', b.dataset.pose === pose);
        b.setAttribute('aria-pressed', b.dataset.pose === pose);
        b.disabled = pending || !!loadError || !onPose;
      }
      q('[data-turn]').disabled = pending || !!loadError || !onPose;
      for (const label of this.node.querySelectorAll('[data-color-name]')) {
        const key = label.dataset.colorName;
        label.textContent = COLOR_NAMES[key][look[key]];
      }
      q('.hair-name').textContent = HAIR_NAMES[look.hair];
      q('.shape-name').textContent = SHAPE_NAMES[look.eyeShape || 'round'];
      q('.extra-name').textContent = EXTRA_NAMES[look.extra || 'none'];
      const fit = OUTFITS.find((o) => o.id === look.outfit);
      const open = aki || look.model === 'golfer' || isUnlocked(camp, fit.id);
      q('.fit-name').textContent = `${OUTFITS.indexOf(fit) + 1}/${OUTFITS.length} · ${fit.name}`;
      q('.lock').innerHTML = open ? '' : `<i></i>${fit.how} · ${progress(camp, fit)}`;
      q('.lock').classList.toggle('on', !open);
      q('.done').textContent = open ? 'DONE' : 'LOCKED';
      q('.done').classList.toggle('ghost', !open);
      q('.done').disabled = !open || pending || !!loadError;
      q('.golfer-description').textContent = loadError || (pending ? 'Loading your golfer…' : '');
      q('.aki-description').textContent = loadError || (pending ? 'Loading Aki…' : 'Aki · Woodland golfer');
    };
    const preview = () => {
      const version = this.previewVersion = (this.previewVersion || 0) + 1;
      pending = true;loadError = '';paint();
      Promise.resolve().then(() => onChange({ ...look })).then(() => {
        if (version !== this.previewVersion) return;pending = false;paint();
      }).catch(() => {
        if (version !== this.previewVersion) return;pending = false;loadError = 'Couldn’t load this character. Tap it to retry.';paint();
      });
    };
    this.node.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.view) {
        view = b.dataset.view;
        pose = 'idle';
        onPose?.(view);
        paint();
        return;
      }
      if (b.dataset.caption) {
        const expanded = b.getAttribute('aria-expanded') !== 'true';
        b.setAttribute('aria-expanded', String(expanded));
        b.textContent = expanded ? 'Hide locked ▴' : b.dataset.caption;
        for (const choice of b.parentElement.querySelectorAll('button:disabled')) choice.hidden = !expanded;
        return;
      }
      if (b.dataset.turn || b.dataset.pose) {
        if (b.dataset.pose) {
          pose = b.dataset.pose;
          view = 'outfit';
        }
        onPose?.(b.dataset.pose || 'turn');
        paint();
        return;
      }
      if (b.dataset.kit !== undefined) {
        const { jersey, striped, ribbon } = kits[Number(b.dataset.kit)];
        Object.assign(look, { jersey, striped, ribbon });
      } else if (b.dataset.model) {
        look.model = b.dataset.model;
        view = 'outfit';
        pose = 'idle';
        onPose?.(view);
      }
      else if (b.dataset.palette) { look.akiPalette = b.dataset.palette; }
      else if (b.dataset.k === 'body') {
        // Swapping body swaps the starting haircut too, if it is still the other one's default
        if (look.body !== b.dataset.v && look.hair === (b.dataset.v === 'boy' ? 'long' : 'messy')) look.hair = b.dataset.v === 'boy' ? 'messy' : 'long';
        look.body = b.dataset.v;
      } else if (b.dataset.k === 'dogBandana') {
        const index = Number(b.dataset.v);
        const bandana = DOG_BANDANAS[index];
        q('.bandana-status').textContent = canWear(bandana) ? bandana.name : lockReason(bandana);
        if (!canWear(bandana)) return;
        look.dogBandana = index;
      } else if (b.dataset.k) look[b.dataset.k] = Number(b.dataset.v);
      else if (STEPS[b.dataset.step]) {
        const list = STEPS[b.dataset.step], key = b.dataset.step;
        look[key] = list[(Math.max(0, list.indexOf(look[key])) + Number(b.dataset.d) + list.length) % list.length];
      } else if (b.dataset.step === 'outfit') {
        const i = OUTFITS.findIndex((o) => o.id === look.outfit);
        look.outfit = OUTFITS[(i + Number(b.dataset.d) + OUTFITS.length) % OUTFITS.length].id;
      } else if (b.classList.contains('done')) {
        if (pending || loadError) return;
        if (!['golfer', 'aki'].includes(look.model) && !isUnlocked(camp, look.outfit)) return;
        if (!isUnlocked(camp, look.outfit)) look.outfit = savedOutfit;
        if (!canWear(DOG_BANDANAS[look.dogBandana])) look.dogBandana = 0;
        look.name = name.value.trim() || 'Camper';
        this.close();
        onDone(look);
        return;
      } else return;
      preview();
    };
    paint();
    this.node.classList.remove('hidden');
    preview();
  }

  close() { this.previewVersion = (this.previewVersion || 0) + 1; this.node.classList.add('hidden'); this.node.innerHTML = ''; }

  /** Pose buttons for the campfire. onPose(name); onBack() returns to the card. */
  showPoses(onPose, onBack, onPhoto = null, selected = 'sit') {
    const names = [['sit', 'SIT'], ['warm', 'WARM UP'], ['peace', 'PEACE'], ['cheer', 'CHEER'], ['hello', 'HELLO']];
    this.poses.innerHTML = `${names.map(([id, label]) => `<button data-p="${id}" class="${id === selected ? 'on' : ''}">${label}</button>`).join('')}${onPhoto ? '<button class="photo" data-p="photo">📷 PHOTO</button>' : ''}<button class="back" data-p="">BACK</button>`;
    this.poses.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.p === 'photo') { this.hidePoses(); onPhoto(); return; }
      if (!b.dataset.p) { this.hidePoses(); onBack(); return; }
      for (const o of this.poses.children) o.classList.toggle('on', o === b);
      onPose(b.dataset.p);
    };
    this.poses.classList.remove('hidden');
  }

  hidePoses() { this.poses.classList.add('hidden'); }
}
