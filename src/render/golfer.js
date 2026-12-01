/** Native Blender animation and ThreeWood toon surfaces for the playable golfer. */
import { BONUS_KITS, EYE_COLORS, HAIR_COLORS, JERSEYS, HAIR_RIBBONS } from '../core/camp.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { makePeacePose } from './peacePose.js';
import { makePuttFist } from './puttFist.js';

export const GOLFER_SCALE = 1.78;
// Source Blender ball position, normalized once to the character's standing height.
export const GOLFER_BALL = { x: .055, z: .815 };
export const GOLFER_GRIP = { y: .55, z: .21 }; // legacy callers; native strokes use GolfGrip

export function golferNightLift(material) {
  if (material.userData.isEye) return 0;
  if (material.userData.isSkin || ['Golfer_Trim', 'Golfer_ShoeLeather', 'Golfer_ShoeSole'].includes(material.name)) return .12;
  return .36;
}

let template;
let toonRamp = null;
function getToonRamp() {
  if (!toonRamp) {
    // Keep highlights bright while separating the shadow and midtone bands.
    toonRamp = new THREE.DataTexture(new Uint8Array([132, 132, 132, 255, 202, 202, 202, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
    toonRamp.minFilter = toonRamp.magFilter = THREE.NearestFilter;
    toonRamp.needsUpdate = true;
  }
  return toonRamp;
}

function loadTemplate() {
  const url = file => `/models/golfer/${file}?v=${__GOLFER_REVISION__}`;
  if (!template) template = Promise.all([
    new GLTFLoader().loadAsync(url('golfer.glb')),
    fetch(url('golfer.json')).then((r) => { if (!r.ok) throw new Error('Golfer joint map unavailable'); return r.json(); }),
    new GLTFLoader().loadAsync(url('driver.glb')),
  ]).catch((error) => { template = null; throw error; });
  return template;
}

const clamp = THREE.MathUtils.clamp;
const _rightShoulder = new THREE.Vector3();
const SHADOW_MATERIALS = new Set(['Golfer_Skin', 'Golfer_HandSkin', 'Golfer_Hair', 'Golfer_Top', 'Golfer_Skirt', 'Golfer_ShoeLeather', 'Golfer_ShoeSole']);
const SKIN_TINTS = [0xffe6d5, 0xf2d3b5, 0xcda07c, 0x9b6d54];
// Dominant skin texel on the body atlas, reproduced on the untextured hands.
const HAND_BASE = new THREE.Color(0xffdecb);
const SKIRT_COLORS = [0x264a51, 0x493641, 0x273752, 0x594837, 0x503749, 0x354d42];

export function getAvailablePoses() {
  return ['idle', 'walk', 'address', 'sit', 'warm', 'perch', 'perchWarm', 'cheer', 'peace', 'wave', 'hello', 'oops', 'watch', 'pet', 'treat'];
}

export async function createGolfer({ look = {}, rimGlow = true } = {}) {
  const [gltf, metadata, drive] = await loadTemplate();
  const model = clone(gltf.scene), scene = new THREE.Group();
  scene.add(model);
  const rig = model.getObjectByName('GolferRig');
  if (!rig) throw new Error('Golfer skin is missing');
  const nodes = new Map(Object.entries(metadata.joints).map(([key, name]) => {
    const node = model.getObjectByName(name);
    if (!node) throw new Error(`Missing golfer joint ${name}`);
    return [key, node];
  }));
  const get = (name) => nodes.get(`BlenderChan Rig_rig|${name}`);
  const marker = (name) => nodes.get(`OBJECT|${name}`);
  for (const name of ['GolfGrip', 'GolfHead', 'GolfSide', 'GolfBall']) {
    if (!marker(name)) throw new Error(`Missing authored attachment ${name}`);
  }

  // Convert imported PBR materials onto ThreeWood's 3-band MeshToonMaterial ramp
  // so Golfer shares the same crisp stylized shading as Classic Camper, Aki, and Kuri.
  const morphs = [], materials = new Map(), ramp = getToonRamp();
  const stripe = { value: 0 };
  const ownedMaterials = [];

  model.traverse((o) => {
    if (!o.isMesh) return;
    o.userData.sharedGeometry = true;
    if (o.morphTargetInfluences) { o.morphTargetInfluences.fill(0); morphs.push(o); }
    const owned = (Array.isArray(o.material) ? o.material : [o.material]).map((source) => {
      if (!materials.has(source)) {
        const isEye = source.name === 'Golfer_Eyes' || source.name === 'Golfer_Iris';
        const isSkin = source.name === 'Golfer_Skin' || source.name === 'Golfer_HandSkin';
        const m = new THREE.MeshToonMaterial({
          name: source.name,
          color: source.color ? source.color.clone() : new THREE.Color(0xffffff),
          map: source.map || null,
          gradientMap: ramp,
          side: source.side,
        });
        // Subtle self-fill keeps anime colors luminous under dusk/shadow lighting, matching Aki.
        const isIris = source.name === 'Golfer_Iris';
        const baseGlow = isIris ? 0 : isEye ? 0.08 : isSkin ? 0.03 : 0.12;
        m.userData = { golfer: true, baseGlow, isSkin, isEye };
        if (!isIris) m.emissive.copy(m.color);
        m.emissiveIntensity = baseGlow;
        if (source.name === 'Golfer_Trim') {
          // The glove shares the collar/hem material. In bind space its x is
          // above .21 m, clear of the other trim below .15 m.
          m.onBeforeCompile = shader => {
            shader.vertexShader = 'varying vec2 trimPosition;\n' + shader.vertexShader.replace(
              '#include <begin_vertex>', '#include <begin_vertex>\ntrimPosition = position.xy;');
            shader.fragmentShader = 'varying vec2 trimPosition;\n' + shader.fragmentShader.replace(
              '#include <color_fragment>', `
                #include <color_fragment>
                if (trimPosition.x > .18) {
                  float cuff = smoothstep(.899, .903, trimPosition.y);
                  diffuseColor.rgb = mix(vec3(.80, .87, .85), vec3(.045, .095, .09), cuff);
                }`);
          };
        }
        if (source.name === 'Golfer_Top' || source.name === 'Golfer_Cloth.008') {
          m.onBeforeCompile = (shader) => {
            shader.uniforms.stripeStrength = stripe;
            shader.vertexShader = 'varying float shirtHeight;\n' + shader.vertexShader.replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\nshirtHeight = position.y;'
            );
            shader.fragmentShader = 'varying float shirtHeight; uniform float stripeStrength;\n' + shader.fragmentShader.replace(
              '#include <color_fragment>',
              '#include <color_fragment>\nfloat band = smoothstep(.38,.48,fract(shirtHeight * 18.0)) * (1.0-smoothstep(.70,.80,fract(shirtHeight * 18.0))); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.90,.87,.78), stripeStrength * band);'
            );
          };
          m.customProgramCacheKey = () => 'coastal-jersey-toon-1';
        }
        if (rimGlow && /^(Golfer_Hair(?:\.002)?$|Golfer_(Top|Cloth|Skirt))/.test(m.name)) {
          const rimStrength = m.name === 'Golfer_Skirt' ? '.02' : '.10';
          const compile = m.onBeforeCompile.bind(m);
          const key = m.customProgramCacheKey();
          m.onBeforeCompile = (shader, renderer) => {
            compile(shader, renderer);
            shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
              `outgoingLight += diffuseColor.rgb * ${rimStrength} * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);\n#include <opaque_fragment>`);
          };
          m.customProgramCacheKey = () => key + '-rim-' + rimStrength;
        }
        materials.set(source, m);
        ownedMaterials.push(m);
      }
      return materials.get(source);
    });
    o.material = owned.length === 1 ? owned[0] : owned;
    o.castShadow = owned.some(material => SHADOW_MATERIALS.has(material.name));
    o.receiveShadow = false;
    o.frustumCulled = false;
  });

  // Native AnimationMixer driving authored Blender clips (zero manual JS bone-bending).
  const mixer = new THREE.AnimationMixer(model);
  const clipByName = (name) => THREE.AnimationClip.findByName(gltf.animations, name);
  const makeAction = (name, required = true) => {
    const c = clipByName(name);
    if (!c) {
      if (required) throw new Error(`Missing native golfer animation ${name}`);
      return null;
    }
    return mixer.clipAction(c).play();
  };

  const idle = makeAction('Idle', true);
  const walk = makeAction('Walk', true);
  const swing = makeAction('GolfSwing', true);
  const putt = makeAction('GolfPutt', true);
  const watch = makeAction('Watch'), pet = makeAction('Pet'), treat = makeAction('Treat');
  const titleWave = makeAction('TitleWave', false) || idle;
  const peace = mixer.clipAction(makePeacePose(titleWave.getClip(), metadata.joints)).play();
  const cheer = makeAction('Cheer', false) || idle;
  const puttFist = mixer.clipAction(makePuttFist(idle.getClip(), cheer.getClip(), metadata.joints)).play();
  puttFist.setLoop(THREE.LoopOnce, 1);
  puttFist.clampWhenFinished = true;
  const disappointed = makeAction('Disappointed', false) || idle;
  const campSit = makeAction('CampSit', false) || idle;
  const campWarm = makeAction('CampWarm', false) || idle;

  const driver = mixer.clipAction(drive.animations[0]).play();
  driver.paused = true;
  driver.setEffectiveWeight(0);
  driver.setLoop(THREE.LoopOnce, 1);
  driver.clampWhenFinished = true;
  const driverTimes = drive.parser.json.animations[0].extras;

  const releaseClip = swing.getClip().clone();
  releaseClip.name = 'GolfReleaseTransition';
  const release = mixer.clipAction(releaseClip).play();
  release.paused = true;
  release.setEffectiveWeight(0);

  const puttReleaseClip = putt.getClip().clone();
  puttReleaseClip.name = 'PuttReleaseTransition';
  const puttRelease = mixer.clipAction(puttReleaseClip).play();
  puttRelease.paused = true;
  puttRelease.setEffectiveWeight(0);

  const uniqueSocial = [...new Set([idle, walk, titleWave, peace, cheer, puttFist, disappointed, campSit, campWarm, watch, pet, treat])];
  for (const a of uniqueSocial) a.setEffectiveWeight(a === idle ? 1 : 0);
  swing.setEffectiveWeight(0);
  putt.setEffectiveWeight(0);
  swing.paused = putt.paused = true;

  // Measure neutral standing height at Idle frame 0 before normalizing scale.
  mixer.update(0);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const height = box.max.y - box.min.y;
  if (!(height > 1.4 && height < 2)) throw new Error(`Invalid golfer standing height ${height}`);
  model.position.y = -box.min.y;
  scene.scale.setScalar(1 / height);

  // The export bakes the head, facial parts and hair as sibling joints.
  // A common parent can pitch them together without changing mixer tracks.
  const head = get('head.x');
  const addressHead = new THREE.Group();
  rig.add(addressHead);
  for (const [key, joint] of nodes) {
    if (joint === head || /^(Eyes_Rig|Mouth_GameReady_Rig|Hair Rig)\|/.test(key) ||
        ['OBJECT|Eyebrows', 'OBJECT|Eyelashes', 'OBJECT|Hair Main'].includes(key)) {
      addressHead.add(joint);
    }
  }

  // Open the forearm silhouette at the elbows. The baked wrist and finger
  // joints are separate siblings and continue to follow the authored grip.
  const elbowOffsets = ['l', 'r'].map((side) => {
    const offset = new THREE.Group();
    rig.add(offset);
    offset.add(get('forearm_stretch.' + side), get('forearm_twist.' + side));
    return offset;
  });
  let addressWeight = 0;

  // These exported joints are rig-space siblings. Taper the displacement
  // toward the planted ankles and the hands holding the authored grip.
  function weightGroup(names) {
    const group = new THREE.Group();
    rig.add(group);
    group.add(...names.map(get));
    return group;
  }
  const hips = weightGroup(['root.x', 'GolfGarment', 'spine_01.x', 'Butt_L', 'Butt_R',
    'thigh_stretch.l', 'thigh_stretch.r', 'thigh_twist.l', 'thigh_twist.r']);
  const knees = weightGroup(['leg_stretch.l', 'leg_stretch.r', 'leg_twist.l', 'leg_twist.r']);
  const chest = weightGroup(['spine_02.x', 'neck.x', 'shoulder.l', 'shoulder.r', 'Boob_L', 'Boob_R',
    'arm_stretch.l', 'arm_stretch.r', 'c_arm_twist_offset.l', 'c_arm_twist_offset.r']);
  chest.add(addressHead);
  let relaxedWeight = 0;

  const tails = [];
  model.traverse((o) => { if (o.isMesh && o.name.includes('ponytail')) tails.push(o); });

  let lastNight = 0;
  function refreshEmissive() {
    for (const m of ownedMaterials) {
      if (m.name === 'Golfer_Iris') {
        m.emissive.setHex(0);
        m.emissiveIntensity = 0;
        continue;
      }
      m.emissive.copy(m.color);
      m.emissiveIntensity = m.userData.baseGlow + lastNight * golferNightLift(m);
    }
  }

  function applyLook(style = {}) {
    const hairHex = HAIR_COLORS[style.hairColor] ?? HAIR_COLORS[5];
    const kitIdx = style.jersey || 0;
    const jerseyHex = JERSEYS[kitIdx] ?? JERSEYS[0];
    const palette = BONUS_KITS.find(kit => kit.jersey === kitIdx)?.palette;
    const skirtHex = palette?.shorts ?? SKIRT_COLORS[kitIdx] ?? SKIRT_COLORS[0];
    const ribbonHex = HAIR_RIBBONS[style.ribbon] || palette?.scarf || 0xd9b86c;
    const skinIdx = style.skin || 0;

    for (const m of ownedMaterials) {
      switch (m.name) {
        case 'Golfer_Iris':
          m.color.setHex(EYE_COLORS[style.eyes] ?? EYE_COLORS[0]).lerp(new THREE.Color(0xffffff), 0.45);
          break;
        case 'Golfer_Skin':
        case 'Golfer_HandSkin':
          m.color.setHex(SKIN_TINTS[skinIdx] ?? SKIN_TINTS[0]);
          if (m.name === 'Golfer_HandSkin') m.color.multiply(HAND_BASE);
          break;
        case 'Golfer_Hair':
        case 'Golfer_Hair.002':
          m.color.setHex(hairHex);
          break;
        case 'Golfer_Brows':
          m.color.setHex(hairHex).multiplyScalar(0.55);
          break;
        case 'Golfer_HairTie':
        case 'Golfer_Hair.001':
          m.color.setHex(ribbonHex);
          break;
        case 'Golfer_Top':
        case 'Golfer_Cloth.008':
        case 'Golfer_ShoeAccent':
        case 'Golfer_Cloth.005':
          m.color.setHex(jerseyHex);
          break;
        case 'Golfer_Trim':
          m.color.setHex(palette?.trim ?? 0xf6f6ef);
          break;
        case 'Golfer_Skirt':
        case 'Golfer_Cloth':
        case 'Golfer_ShoeCollar':
        case 'Golfer_Wristband':
          m.color.setHex(skirtHex);
          break;
      }
    }
    stripe.value = style.striped ? 1 : 0;
    for (const t of tails) t.visible = !style.cropped;
    refreshEmissive();
  }
  applyLook(look);

  const shoulder = new THREE.Vector3();
  const club = { grip: new THREE.Vector3(), head: new THREE.Vector3(), side: new THREE.Vector3(), active: false };
  const faceNames = metadata.expressions.slice(1);
  const faceWeights = new Float32Array(faceNames.length);
  const faceIndexByName = new Map(faceNames.map((n, i) => [n, i]));
  const morphBindings = morphs.map((mesh) => {
    const dict = mesh.morphTargetDictionary || {};
    const faceMap = [];
    for (let i = 0; i < faceNames.length; i++) {
      const idx = dict[faceNames[i]];
      if (idx !== undefined) faceMap.push([i, idx]);
    }
    const blinkIdx = ['Blink_L', 'Blink_R'].map((n) => dict[n]).filter((idx) => idx !== undefined);
    const hairMap = [['TW_Hair_Left', 1], ['TW_Hair_Right', -1]]
      .filter(([n]) => dict[n] !== undefined)
      .map(([n, sign]) => [dict[n], sign]);
    return { weights: mesh.morphTargetInfluences, faceMap, blinkIdx, hairMap };
  });

  const leftArm = get('arm_stretch.l'), rightArm = get('arm_stretch.r');
  const gripMarker = marker('GolfGrip'), headMarker = marker('GolfHead'), sideMarker = marker('GolfSide');
  const times = (clip) => Object.fromEntries(['top', 'impact', 'finish'].map((key) => [key, (clip[key] - 1) / 30]));
  const swingTimes = times(metadata.golf.swing), puttTimes = times(metadata.golf.putt);

  let wasPutting = false;
  let clock = 0, golfWeight = 0, puttingWeight = 0;
  let driveLockTime = 0, previousPhase = 'address', releaseAge = Infinity;
  const socialWeights = new Map(uniqueSocial.map((a) => [a, a === idle ? 1 : 0]));

  function targetSocialAction(pose) {
    if (pose === 'puttFist') return puttFist;
    if (pose === 'puttRead') return idle;
    if (pose === 'watch') return watch;
    if (pose === 'pet') return pet;
    if (pose === 'treat') return treat;
    if (pose === 'walk') return walk;
    if (pose === 'peace') return peace;
    if (pose === 'wave' || pose === 'hello') return titleWave;
    if (pose === 'cheer') return cheer;
    if (pose === 'oops') return disappointed;
    if (pose === 'sit' || pose === 'perch') return campSit;
    if (pose === 'warm' || pose === 'perchWarm') return campWarm;
    return idle;
  }

  let previousSocial = idle;
  function update(dt, pose, { arms = null, mood = null, gazeYaw = 0, gazePitch = 0, engagement = 0 } = {}) {
    clock += dt;
    const ease = 1 - Math.exp(-dt * 12);
    const golf = pose === 'address';
    const putter = arms?.kind === 'putter' ? 1 : 0;
    const lockAddress = golf && (arms?.snapPose || golfWeight === 0 || (putter && !wasPutting));
    if (golf && (lockAddress || golfWeight < .25)) puttingWeight = putter;
    else puttingWeight += (putter - puttingWeight) * ease;
    if (lockAddress) golfWeight = 1;
    else golfWeight += ((golf ? 1 : 0) - golfWeight) * (golf ? 1 - Math.exp(-dt * 24) : ease);
    wasPutting = golf && !!putter;

    const phase = arms?.strokePhase || 'address', theta = arms?.theta || 0;
    const back = clamp(-theta / (arms?.maxAngle || 2.7), 0, 1);
    const charge = clamp(-theta / .6, 0, 1);

    let swingTime = golf ? 0 : swing.time;
    let puttTime = golf ? 0 : putt.time;
    if (golf && phase === 'address') {
      const settle = .012 * (1 + Math.sin(clock * 2.4));
      swingTime = settle * swingTimes.top;
      puttTime = settle * puttTimes.top;
    }
    if (phase === 'back') swingTime = swingTimes.top * back;
    if (phase === 'down') swingTime = swingTimes.impact - back * (swingTimes.impact - swingTimes.top);
    if (phase === 'putt-back') puttTime = puttTimes.top * charge;
    let puttReleaseWeight = 0;
    if (phase === 'putt-down') {
      // A partial backswing ends before the clip's top. Blend from the pose
      // the player saw into the matching downswing, without visiting full power.
      if (previousPhase !== phase) puttRelease.time = putt.time;
      const progress = clamp(arms.strokeProgress || 0, 0, 1);
      puttTime = puttTimes.impact - (puttTimes.impact - puttTimes.top) * (arms.strokeCharge || 0) * (1 - progress);
      puttReleaseWeight = 1 - THREE.MathUtils.smoothstep(progress, 0, .4);
    }
    if (phase === 'follow') {
      swingTime = swingTimes.impact + clamp(arms.strokeProgress || 0, 0, 1) * (swingTimes.finish - swingTimes.impact);
      puttTime = puttTimes.impact + clamp((arms.strokeProgress || 0) * 2, 0, 1) * (puttTimes.finish - puttTimes.impact);
    }
    if (phase === 'down' && previousPhase !== 'down') { release.time = swing.time; releaseAge = 0; }

    const driving = golf ? arms?.driver === true : driver.getEffectiveWeight() > 0;
    if (driving && golf) {
      if (phase === 'back') driver.time = driverTimes.top * (back + back * back * (1 - back));
      else if (phase === 'down') {
        if (previousPhase !== 'down') driveLockTime = driver.time;
        const progress = clamp(arms.downProgress || 0, 0, 1);
        driver.time = THREE.MathUtils.lerp(driveLockTime, driverTimes.impact, progress * progress * (2 - progress));
      } else if (phase === 'follow') {
        driver.time = THREE.MathUtils.lerp(driverTimes.impact, driverTimes.finish, clamp(arms.strokeProgress || 0, 0, 1));
      } else {
        driver.time = .012 * (1 + Math.sin(clock * 2.4)) * driverTimes.top;
      }
      if (arms.reviewTime !== undefined) driver.time = arms.reviewTime;
    }

    driver.setEffectiveWeight(driving ? golfWeight : 0);
    releaseAge += dt;
    previousPhase = phase;
    const downBlend = phase === 'down' ? Math.max(clamp(releaseAge / .10, 0, 1), clamp(arms?.downProgress || 0, 0, 1)) : 1;
    swing.time = swingTime;
    putt.time = puttTime;
    swing.setEffectiveWeight((driving ? 0 : golfWeight) * (1 - puttingWeight) * downBlend);
    release.setEffectiveWeight((driving ? 0 : golfWeight) * (1 - puttingWeight) * (1 - downBlend));
    const puttWeight = (driving ? 0 : golfWeight) * puttingWeight;
    putt.setEffectiveWeight(puttWeight * (1 - puttReleaseWeight));
    puttRelease.setEffectiveWeight(puttWeight * puttReleaseWeight);

    // Smoothly crossfade authored social/idle/walk clips when not in golf address.
    const wantAction = targetSocialAction(pose);
    if (wantAction === puttFist && previousSocial !== puttFist) puttFist.reset().play();
    // Play the greeting from its anticipation frame when she notices the player.
    if (wantAction === titleWave && titleWave !== idle && previousSocial !== titleWave) titleWave.reset().play();
    previousSocial = wantAction;
    const nonGolf = Math.max(0, 1 - golfWeight);
    let socialTotal = 0;
    for (const act of uniqueSocial) {
      const target = act === wantAction ? 1 : 0;
      const next = socialWeights.get(act) + (target - socialWeights.get(act)) * ease;
      socialWeights.set(act, next);
      socialTotal += next;
    }
    for (const act of uniqueSocial) {
      act.setEffectiveWeight(nonGolf * socialWeights.get(act) / socialTotal);
    }

    mixer.update(dt);

    const atAddress = golf && phase === 'address' && arms?.reviewTime === undefined;
    addressWeight += ((atAddress ? 1 : 0) - addressWeight) * ease;
    const resting = pose === 'idle';
    relaxedWeight += ((resting ? 1 : 0) - relaxedWeight) * ease;
    // Drop the overlay completely by contact, even for a short swing.
    const envelope = !golf ? 1 : atAddress ? 1 : phase === 'back' ? 1 - back : 0;
    const sway = Math.sin(clock * 1.65);
    const shift = envelope * (addressWeight * .026 * sway + relaxedWeight * (.014 + .025 * sway));
    const dip = envelope * (addressWeight * (.011 + .009 * sway) +
      relaxedWeight * (.006 + .005 * sway));
    hips.position.set(shift, -dip, 0);
    knees.position.set(shift * .46, -dip * .45, dip * .66);
    chest.position.set(shift * .60, -dip * .76, 0);
    const stanceWeight = envelope * addressWeight;
    addressHead.rotation.set(.065 * stanceWeight + gazePitch, gazeYaw, -.08 * gazeYaw, 'YXZ');
    addressHead.position.copy(head.position).applyQuaternion(addressHead.quaternion)
      .multiplyScalar(-1).add(head.position);
    elbowOffsets[0].position.set(.005 * stanceWeight + shift * .28, -dip * .34, 0);
    elbowOffsets[1].position.set(-.005 * stanceWeight + shift * .28, -dip * .34, 0);

    // Expressions: wire all authored presets including Disappointed & Frustrated.
    const expression = {
      joy: 'Celebrate', cheeky: 'Pleased', focus: 'Focused', calm: 'Tired', oops: 'Disappointed',
    }[mood] || (
      pose === 'puttFist' ? 'Pleased' : pose === 'puttRead' ? 'Focused' : (pose === 'cheer') ? 'Celebrate'
        : pose === 'oops' ? 'Disappointed'
          : engagement > .45 ? 'Pleased' : golf ? 'Focused'
            : ['pet', 'hello', 'wave', 'peace', 'warm', 'perchWarm'].includes(pose) ? 'Pleased'
              : 'Neutral'
    );
    const exprIdx = faceIndexByName.get(expression) ?? -1;
    for (let i = 0; i < faceWeights.length; i++) {
      faceWeights[i] += ((i === exprIdx ? (expression === 'Focused' ? 1 - .45 * addressWeight : 1) : 0) - faceWeights[i]) * ease;
    }
    const blinkPhase = clock % 4.7;
    const blink = blinkPhase > 4.36 ? Math.pow(Math.max(0, Math.cos((blinkPhase - 4.5) * Math.PI / .28)), 4) : 0;
    const walkW = walk.getEffectiveWeight();
    const hairWave = walkW > 1e-4 ? Math.sin(clock * 30 / 32 * Math.PI * 2) * walkW * .45 : 0;
    for (let b = 0; b < morphBindings.length; b++) {
      const { weights, faceMap, blinkIdx, hairMap } = morphBindings[b];
      for (let i = 0; i < faceMap.length; i++) weights[faceMap[i][1]] = faceWeights[faceMap[i][0]];
      for (let i = 0; i < blinkIdx.length; i++) weights[blinkIdx[i]] = blink;
      for (let i = 0; i < hairMap.length; i++) weights[hairMap[i][0]] = Math.max(0, hairMap[i][1] * hairWave);
    }

    scene.updateWorldMatrix(true, true);
    leftArm.getWorldPosition(shoulder);
    rightArm.getWorldPosition(_rightShoulder);
    shoulder.add(_rightShoulder).multiplyScalar(.5);
    gripMarker.getWorldPosition(club.grip);
    headMarker.getWorldPosition(club.head);
    sideMarker.getWorldPosition(club.side);
    club.active = golf && golfWeight > .75;
  }

  return {
    type: 'golfer',
    petPalm: get('middle1.r'),
    get driverTime() { return driver.time; },
    scene, rig, head, metadata, height, getAvailablePoses, update, applyLook, shoulder, club,
    environment: null,
    setNight(night) { lastNight = night; refreshEmissive(); },
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(model); },
  };
}

export function disposeGolfer(asset) {
  asset.dispose();
  const materials = new Set(), skeletons = new Set();
  asset.scene.traverse((o) => {
    if (o.isMesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
    if (o.skeleton) skeletons.add(o.skeleton);
  });
  for (const skeleton of skeletons) skeleton.dispose();
  for (const material of materials) material.dispose();
}
