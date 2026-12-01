/** Blender-authored Aki: shared download, per-camper owned geometry/materials. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SKINS } from '../core/camp.js';

export const AKI_PALETTES = {
  woodland: { label: 'Woodland', jacket: 0x508a79, trim: 0xb9d3b8, seam: 0x31564d, scarf: 0xe5a24e, shorts: 0x725447 },
  sunset: { label: 'Sunset', jacket: 0xb45e54, trim: 0xf2c8ad, seam: 0x713f40, scarf: 0x8bb3a9, shorts: 0x54434d },
  alpine: { label: 'Alpine', jacket: 0x597d9f, trim: 0xd0e2e6, seam: 0x354c68, scarf: 0xe3b560, shorts: 0x424955 },
  sakura: { label: 'Sakura', jacket: 0xcd879c, trim: 0xffdfdc, seam: 0x844f69, scarf: 0x89ae99, shorts: 0x634652 },
  midnight: { label: 'Midnight', jacket: 0x444e85, trim: 0xaeb9e2, seam: 0x303652, scarf: 0xf3b859, shorts: 0x393844 },
};
const ramp = new THREE.DataTexture(new Uint8Array([150,150,150,255,215,215,215,255,255,255,255,255]), 3, 1);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
ramp.needsUpdate = true;
let template;
function loadTemplate() {
  if (!template) template = new GLTFLoader().loadAsync('/models/aki/aki-v1.glb').then((gltf) => gltf.scene).catch((error) => {
    template = null; // a later selection can retry an interrupted/offline download
    throw error;
  });
  return template;
}

export async function createAki(look) {
  const scene = (await loadTemplate()).clone(true);
  const materials = new Map();
  const earTwitch = { value: new THREE.Vector2() };
  const palette = AKI_PALETTES[look.akiPalette] || AKI_PALETTES.woodland;
  const colors = { Aki_Jacket: palette.jacket, Aki_Trim: palette.trim, Aki_Seam: palette.seam, Aki_Scarf: palette.scarf, Aki_Shorts: palette.shorts, Aki_Skin: SKINS[look.skin] };
  scene.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry = o.geometry.clone();
    const source = o.material;
    if (!materials.has(source)) {
      const m = new THREE.MeshToonMaterial({
        name: source.name, map: source.map, color: source.color, side: source.side,
        gradientMap: ramp, transparent: source.transparent, opacity: source.opacity, alphaTest: source.alphaTest,
      });
      // The GLB batches both fox ears into the head. Bend their tips above the hairline.
      if (['Aki_Hair_Shadow', 'Aki_Cream', 'Aki_Blush'].includes(m.name)) {
        m.onBeforeCompile = (shader) => {
          shader.uniforms.earTwitch = earTwitch;
          shader.vertexShader = 'uniform vec2 earTwitch;\n' + shader.vertexShader.replace('#include <begin_vertex>',
            '#include <begin_vertex>\ntransformed.x += max(position.y - .967, 0.0) * (position.x < 0.0 ? earTwitch.x : earTwitch.y);');
        };
      }
      if (colors[m.name] !== undefined) m.color.setHex(colors[m.name]);
      m.userData = { ...m.userData, aki: true };
      // A restrained fill keeps anime colors readable under the course's dusk lighting.
      m.userData.baseGlow = m.name === 'Aki_Iris' ? 0.22 : 0.12;
      m.emissive.copy(m.color);
      m.emissiveIntensity = m.userData.baseGlow;
      materials.set(source, m);
    }
    o.material = materials.get(source);
    o.castShadow = !o.material.name.match(/Iris|Ink|Blush|Lip/);
    o.receiveShadow = !o.material.name.match(/Hair|Iris|Ink|Blush|Lip|Skin/);
    o.frustumCulled = true;
  });
  const get = (name) => {
    const node = scene.getObjectByName(name);
    if (!node) throw new Error(`Aki asset is missing joint ${name}`);
    node.rotation.order = 'XYZ';
    return node;
  };
  const tail = get('tail');
  return {
    animateEarsAndTail(t, pose, dt) {
      const excited = pose === 'cheer' || pose === 'pet' || pose === 'treat';
      const beat = t * (excited ? 10 : 5);
      const pulse = Math.max(0, Math.cos(t * (excited ? 3.6 : 1.1))) ** 6;
      earTwitch.value.set(Math.sin(beat) * pulse * 0.19, Math.sin(beat + 1.2) * pulse * 0.22);
      const seated = ['sit', 'warm', 'perch', 'perchWarm'].includes(pose);
      tail.rotation.x = THREE.MathUtils.damp(tail.rotation.x, seated ? 1.35 : 0, 18, dt);
      tail.rotation.y = Math.sin(t * (excited ? 10 : pose === 'walk' ? 7 : 2)) * (excited ? 0.37 : 0.1);
    },
    scene, rig: get('rig'), upper: get('upper'), head: get('head'), armRig: get('armRig'), tail,
    arms: ['L', 'R'].map((s) => ({ shoulder: get(`shoulder_${s}`), elbow: get(`elbow_${s}`) })),
    legs: ['L', 'R'].map((s) => ({ hip: get(`hip_${s}`), knee: get(`knee_${s}`) })),
    eyes: ['L', 'R'].map((s) => get(`eye_${s}`)),
  };
}

export function disposeAki(asset) {
  const materials = new Set();
  asset.scene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); materials.add(o.material); } });
  for (const material of materials) material.dispose();
}
