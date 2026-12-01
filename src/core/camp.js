/**
 * The camp — who you are out here, and what you have earned.
 *
 * ThreeWood's golfers are solo campers who happen to carry a bag of clubs:
 * a cute, round camper you build yourself (boy or girl, hair, skin), dressed
 * in outfits that are the game's unlocks. Each outfit is earned by doing one
 * camp-or-golf thing, counted across every round you play.
 *
 * Pure module: no THREE, no DOM. render/camper.js draws a look.
 */

export const SKINS = [0xffe2c8, 0xf6cfa6, 0xd9a273, 0x9a6642];
export const HAIR_COLORS = [0x3a2a22, 0x6b4a32, 0xc98d4b, 0xf2d58a, 0x2f3a5c, 0xe58fa6, 0x8e9aa6, 0x89c5a8, 0xf48979, 0xb09ae0];
export const JERSEYS = [0x327e77, 0xc95943, 0x5474a5, 0xe3bb64, 0xaa638c, 0x729b83];
export const HAIR_RIBBONS = [0, 0xffda85, 0xdb6d66];
export const STARTER_KITS = [
  { name: 'Sea Glass', jersey: 0, striped: 0, hat: 0, ribbon: 0 },
  { name: 'Regatta', jersey: 2, striped: 1, hat: 0, ribbon: 0 },
  { name: 'Lifeguard', jersey: 1, striped: 0, hat: 0, ribbon: 1 },
  { name: 'Breakwater', jersey: 0, striped: 1, hat: 0, ribbon: 2 },
  { name: 'Sunrise', jersey: 3, striped: 0, hat: 0, ribbon: 2 },
  { name: 'Headlands', jersey: 2, striped: 0, hat: 0, ribbon: 1 },
  { name: 'Wild Aster', jersey: 4, striped: 0, hat: 0, ribbon: 1 },
  { name: 'Fern Trail', jersey: 5, striped: 1, hat: 0, ribbon: 2 },
];
export const HAIR_STYLES = ['short', 'spiky', 'messy', 'parted', 'curly', 'buzz', 'bob', 'bun', 'long', 'twintails', 'ponytail'];
export const EYE_SHAPES = ['round', 'soft', 'sharp', 'sleepy', 'smiley'];
export const EXTRAS = ['none', 'glasses', 'freckles', 'plaster', 'sunglasses', 'flower', 'visor'];
export const EYE_COLORS = [0x4aa3d9, 0x8a5fd0, 0x4fae6a, 0xc98a3a, 0xd9587a, 0x5a4a42, 0x52c5b8, 0x838dbd];

export const DOG_BANDANAS = [
  { name: 'Coral Camp', color: 0xe36d62, pets: 0 },
  { name: 'Teal Sea', color: 0x408d91, pets: 0 },
  { name: 'Sun Gold', color: 0xe6ac42, pets: 3 },
  { name: 'Berry Plaid', color: 0xaa4969, pets: 6 },
  { name: 'Mint Leaf', color: 0x88bf98, pets: 10 },
  { name: 'Royal Navy', color: 0x394b83, pets: 15 },
];

const bandanaIndex = (i) => Number.isInteger(i) && DOG_BANDANAS[i] ? i : 0;

/**
 * Outfits, layered the way a camper dresses: a top over a shirt, bottoms over
 * tights, shoes, something on the head.
 *   top:     coat (open puffer, shirt showing) | long (the same to the thigh) |
 *            hoodie (closed) | vest (sleeveless, shirt sleeves showing)
 *   bottoms: shorts | skirt | pants        legs: tights colour (null = bare)
 *   hat:     none | beanie | pom | cap | bucket | earflap | bandana | flat
 *   goal:    [stat, count] — unlocked when stats[stat] >= count (none = from the start)
 */
export const OUTFITS = [
  { id: 'trail', name: 'Trail Hoodie', top: 'hoodie', jacket: 0xf6edd6, trim: 0x6fae5c, shirt: 0x6fae5c,
    bottoms: 'shorts', bottomColor: 0x4f8a5c, legs: 0x3b3b46, shoes: 0xf08a3c, hat: 'none' },
  { id: 'beanie', name: 'Blue Beanie', top: 'coat', jacket: 0x33363f, trim: 0xf6f1e6, shirt: 0xe3a42c, collar: true,
    bottoms: 'pants', bottomColor: 0x23252c, legs: null, shoes: 0x8a2f3a, hat: 'pom', hatColor: 0x3d68b0, scarf: 0xf2e6c8,
    goal: ['rounds', 1], how: 'Finish a round' },
  { id: 'ranger', name: 'Ranger', top: 'vest', jacket: 0xb9a26a, trim: 0x6b5a34, shirt: 0x5f8f5a,
    bottoms: 'shorts', bottomColor: 0x8a7a4a, legs: null, shoes: 0x6b4a2e, hat: 'bucket', hatColor: 0x8a9a55, pack: 0xc65a3a,
    goal: ['fairways', 10], how: 'Hit 10 fairways' },
  { id: 'puffer', name: 'Snow Puffer', top: 'long', jacket: 0xf7f2f4, trim: 0xf7f2f4, shirt: 0xc8363c, collar: true,
    bottoms: 'shorts', bottomColor: 0x6f9fd0, legs: 0x26262c, shoes: 0xc8363c, hat: 'beanie', hatColor: 0xf7f2f4, pack: 0xcdb98a,
    goal: ['fish', 3], how: 'Catch 3 fish' },
  { id: 'flannel', name: 'Camp Flannel', top: 'coat', jacket: 0xc6402f, trim: 0x2b2b2b, shirt: 0xf6f1e6, check: true,
    bottoms: 'pants', bottomColor: 0x3f5f8f, legs: null, shoes: 0x7a5632, hat: 'cap', hatColor: 0x2b2b2b,
    goal: ['friends', 1], how: 'Play a hole with a friend' },
  { id: 'owl', name: 'Night Owl', top: 'long', jacket: 0x5a4a9a, trim: 0xffd23f, shirt: 0x2a2740, collar: true,
    bottoms: 'skirt', bottomColor: 0x2a2740, legs: 0x2a2740, shoes: 0xffd23f, hat: 'pom', hatColor: 0xffd23f, scarf: 0xffd23f,
    goal: ['birdies', 5], how: 'Make 5 birdies' },
  { id: 'chef', name: 'Camp Chef', top: 'hoodie', jacket: 0xffffff, trim: 0xd9483b, shirt: 0xffffff, apron: 0xd9483b,
    bottoms: 'pants', bottomColor: 0x40444f, legs: null, shoes: 0x33363f, hat: 'bandana', hatColor: 0xd9483b,
    goal: ['perfectGrill', 1], how: 'Grill a perfect yakizakana' },
  { id: 'classic', name: 'Clubhouse', top: 'vest', jacket: 0x2e6b4f, trim: 0xf3ead2, shirt: 0xffffff, check: true,
    bottoms: 'pants', bottomColor: 0xe8dcc0, legs: null, shoes: 0xffffff, hat: 'flat', hatColor: 0x8a6a4a,
    goal: ['holes', 18], how: 'Play 18 holes' },
  { id: 'gold', name: 'Golden Hour', top: 'long', jacket: 0xf0b63a, trim: 0xfff4c8, shirt: 0xff7a3c, collar: true,
    bottoms: 'shorts', bottomColor: 0x7a5a1e, legs: 0x4a3524, shoes: 0xfff4c8, hat: 'earflap', hatColor: 0xfff4c8,
    goal: ['gold', 1], how: 'Catch the golden ball' },
  { id: 'hanten', name: 'Cozy Hanten', top: 'long', jacket: 0x34508a, trim: 0xe6d6b0, shirt: 0xf6f1e6, check: true, collar: true,
    bottoms: 'pants', bottomColor: 0x5a4636, legs: null, shoes: 0x3a2a22, hat: 'none', scarf: 0xc6402f,
    goal: ['nabe', 1], how: 'Share a hot pot by the fire' },
  { id: 'skipper', name: 'Lake Windbreaker', top: 'hoodie', jacket: 0x2fa6a0, trim: 0xf6f1e6, shirt: 0xf2c94c,
    bottoms: 'shorts', bottomColor: 0x2b4a6a, legs: 0x2b2b33, shoes: 0xf2c94c, hat: 'bucket', hatColor: 0xf6f1e6,
    goal: ['skip6', 1], how: 'Skip a stone 6 times' },
  { id: 'walker', name: 'Dog Walker', top: 'vest', jacket: 0xd8873a, trim: 0x6b4a2e, shirt: 0xf6f1e6,
    bottoms: 'pants', bottomColor: 0x4a5a3a, legs: null, shoes: 0x7a5632, hat: 'cap', hatColor: 0xd2463c, pack: 0x8a9a55,
    goal: ['pets', 15], how: 'Give Kuri 15 pats' },
];

// Preserve starter jersey indices in saved looks. Bonus jerseys are selected
// through their milestone kit in the creator.
export const STARTER_JERSEY_COUNT = JERSEYS.length;
const proStyles = {
  beanie: ['Alpine Frost', 0x729dbf, 1, 1],
  ranger: ['Pine Ridge', 0x586b40, 0, 1],
  puffer: ['Snow Patrol', 0xe4e9ee, 1, 2],
  flannel: ['Red Plaid', 0xa34234, 1, 0],
  owl: ['Midnight Gold', 0x30314d, 0, 1],
  chef: ['Chef Whites', 0xf3eddd, 0, 2],
  classic: ['Club Green', 0x29543e, 1, 1],
  gold: ['Solar Gold', 0xebaa35, 0, 0],
  hanten: ['Indigo Weave', 0x394e78, 1, 2],
  skipper: ['Lake Breeze', 0x309daa, 0, 1],
  walker: ['Copper Trail', 0xba7544, 1, 0],
};

export const BONUS_KITS = OUTFITS.filter(outfit => outfit.goal).map(outfit => {
  const [name, jacket, striped, ribbon] = proStyles[outfit.id];
  const jersey = JERSEYS.push(jacket) - 1;
  const palette = { label: name, jacket, trim: outfit.trim, seam: outfit.bottomColor,
    scarf: outfit.scarf ?? outfit.shirt, shorts: outfit.bottomColor };
  return { name, outfit: outfit.id, jersey, striped, ribbon, palette };
});

export const outfitById = (id) => OUTFITS.find((o) => o.id === id) || OUTFITS[0];

export function defaultLook() {
  return { dogBandana: 0, model: 'golfer', akiPalette: 'woodland', body: 'girl', skin: 0, hair: 'long', hairColor: 5, eyes: 0, eyeShape: 'round', extra: 'none', outfit: 'trail', name: 'Camper' };
}

export function newCamp() {
  return {
    look: defaultLook(),
    made: false, // has the player been through the creator yet
    stats: { rounds: 0, holes: 0, fairways: 0, birdies: 0, fish: 0, perfectGrill: 0, gold: 0, friends: 0, pets: 0, forage: 0, nabe: 0, skip6: 0, bestSkip: 0, skipThrows: 0 },
    dog: false, // Kuri has come along
    unlocked: ['trail'],
  };
}

/** Bring a stored camp up to date with the current outfit list. */
export function loadCamp(saved) {
  const fresh = newCamp();
  if (!saved) return fresh;
  return {
    look: { ...fresh.look, ...saved.look, dogBandana: bandanaIndex(saved.look?.dogBandana), model: saved.look?.model || 'classic' },
    made: !!saved.made,
    dog: !!saved.dog,
    stats: { ...fresh.stats, ...saved.stats },
    unlocked: [...new Set(['trail', ...(saved.unlocked || [])])],
  };
}

export const isUnlocked = (camp, id) => camp.unlocked.includes(id);

/** Add to a stat; returns the outfits that this has just earned. */
export function bump(camp, stat, by = 1) {
  camp.stats[stat] = (camp.stats[stat] || 0) + by;
  const earned = OUTFITS.filter((o) => o.goal && !camp.unlocked.includes(o.id) && camp.stats[o.goal[0]] >= o.goal[1]);
  for (const o of earned) camp.unlocked.push(o.id);
  return earned;
}

/** "2/3" style progress toward an outfit's goal. */
export function progress(camp, outfit) {
  if (!outfit.goal) return '';
  return `${Math.min(outfit.goal[1], camp.stats[outfit.goal[0]] || 0)}/${outfit.goal[1]}`;
}

/** A look is safe to wear (and to accept from another player over the wire). */
export function cleanLook(look = {}) {
  const base = defaultLook();
  return {
    model: ['golfer', 'aki', 'classic'].includes(look.model) ? look.model : 'classic',
    dogBandana: bandanaIndex(look.dogBandana),
    akiPalette: ['woodland', 'sunset', 'alpine', 'sakura', 'midnight'].includes(look.akiPalette) || BONUS_KITS.some(kit => kit.outfit === look.akiPalette) ? look.akiPalette : 'woodland',
    jersey: Number.isInteger(look.jersey) && JERSEYS[look.jersey] ? look.jersey : 0,
    ribbon: Number.isInteger(look.ribbon) && HAIR_RIBBONS[look.ribbon] ? look.ribbon : 0,
    striped: look.striped === 1 ? 1 : 0,
    hat: [1,2].includes(look.hat) ? look.hat : 0,
    cropped: look.cropped === 1 ? 1 : 0,
    body: look.body === 'boy' ? 'boy' : 'girl',
    skin: Number.isInteger(look.skin) && look.skin >= 0 && look.skin < SKINS.length ? look.skin : base.skin,
    hair: HAIR_STYLES.includes(look.hair) ? look.hair : base.hair,
    hairColor: Number.isInteger(look.hairColor) && look.hairColor >= 0 && look.hairColor < HAIR_COLORS.length ? look.hairColor : base.hairColor,
    eyes: Number.isInteger(look.eyes) && look.eyes >= 0 && look.eyes < EYE_COLORS.length ? look.eyes : base.eyes,
    eyeShape: EYE_SHAPES.includes(look.eyeShape) ? look.eyeShape : base.eyeShape,
    extra: EXTRAS.includes(look.extra) ? look.extra : base.extra,
    outfit: OUTFITS.some((o) => o.id === look.outfit) ? look.outfit : base.outfit,
    name: String(look.name || base.name).replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 10) || base.name,
  };
}
