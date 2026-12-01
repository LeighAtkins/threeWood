import * as THREE from 'three';
import { hashSeed, mulberry32 } from '../core/rng.js';

function profile(label, icon, intensity, wetness, wind, fogFactor, skyDarken, warmth = 0) {
  return { label, icon, intensity, wetness, wind, fogFactor, skyDarken, warmth };
}

export const WEATHER_TYPES = {
  clear: profile('Clear Skies', '☀', 0, 0, 0, 0, 0),
  breezy: profile('Crisp Breeze', '≋', .75, 0, .72, .05, .04),
  overcast: profile('Cloudy', '☁', .85, .08, .28, .38, .63),
  rain: profile('Rain Shower', '☂', .72, .8, .5, .52, .53),
  storm: profile('Thunderstorm', 'ϟ', 1, 1, 1, .78, .91),
  snow: profile('Snowfall', '❄', .86, .22, .22, .64, .25),
  petals: profile('Petal Gust', '✿', .8, 0, .48, .16, .04, .38),
  mist: profile('Golden Mist', '☼', .9, .3, .06, .82, .1, .85),
  ash: profile('Volcanic Embers', '✦', .82, 0, .35, .54, .41, .77),
};

const breezeLabels = new Map([
  ['snow', 'Alpine Breeze'], ['volcano', 'Thermal Breeze'],
  ['tropics', 'Coastal Breeze'], ['links', 'Coastal Breeze'], ['island', 'Coastal Breeze'],
  ['desert', 'Desert Breeze'], ['canyon', 'Desert Breeze'],
]);

const temperate = ['clear', 'breezy', 'rain', 'storm', 'mist', 'overcast'];
const climates = {
  snow: ['snow', 'clear', 'breezy'], blossom: ['petals', 'clear', 'breezy'],
  volcano: ['ash', 'overcast', 'storm'], cave: ['clear'],
  desert: ['clear', 'breezy', 'mist'],
};
function climate(id) { return Object.hasOwn(climates, id) ? climates[id] : temperate; }

export function pickWeatherForBiome(biomeId, seed, holeIndex) {
  const choices = climate(biomeId);
  const roll = hashSeed(`weather:${biomeId}:${seed}:${holeIndex}`);
  if (biomeId === 'cave') return 'clear';
  // Shared clear candidates let any mixed-biome itinerary be queried out of order.
  // A third successive candidate always draws from the local fronts instead.
  const clearCandidate = i => i >= 0 && hashSeed(`clear:${seed}:${i}`) % 4 === 0;
  if (choices.includes('clear') && clearCandidate(holeIndex)
      && !(clearCandidate(holeIndex - 1) && clearCandidate(holeIndex - 2))) return 'clear';
  const allowMist = holeIndex % 3 === hashSeed(`mist:${seed}`) % 3;
  const fronts = choices.filter(kind => kind !== 'clear' && (kind !== 'mist' || allowMist));
  return fronts[roll % fronts.length];
}

// Each layer shares one subdivided quad across all its instances. Motion wraps
// in world space so camera pans don't drag nearby drops along with the player.
const styles = [
  ['rain', 1152, 0xbedbff], ['snow', 480, 0xffffff], ['petals', 280, 0xff95bb],
  ['ash', 300, 0xff9344], ['ribbon', 48, 0xd9f3ff],
];
function layer(index, coarse, random) {
  const [name, count, color] = styles[index];
  const quad = new THREE.PlaneGeometry(1, 1, name === 'ribbon' ? 6 : 1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.attributes = quad.attributes;
  const offsets = new Float32Array(Math.floor(count * (coarse ? .36 : 1)) * 4);
  for (let i = 0; i < offsets.length; i++) offsets[i] = random();
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(offsets, 4));
  geometry.instanceCount = offsets.length / 4;
  const uniforms = {
    uTime: { value: 0 }, uDrift: { value: new THREE.Vector2() },
    uWind: { value: new THREE.Vector2() }, uAmount: { value: 0 },
    uColor: { value: new THREE.Color(color) },
  };
  const material = new THREE.ShaderMaterial({
    defines: { STYLE: index }, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    forceSinglePass: true, blending: name === 'ash' ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `
      attribute vec4 aSeed;
      uniform float uTime, uAmount;
      uniform vec2 uWind, uDrift;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        #if STYLE <= 2
          vec3 box = vec3(20., 14., 20.);
        #else
          vec3 box = vec3(46., 24., 46.);
        #endif
        float t = uTime, phase = aSeed.w * 6.283;
        vec3 p = aSeed.xyz * box;
        p.xz += uDrift * (.65 + aSeed.w * .5);
        #if STYLE == 0
          p.y -= t * (15. + aSeed.w * 5.);
        #elif STYLE == 3
          p.y += t * (.6 + aSeed.w);
        #else
          p.y -= t * (.3 + aSeed.w);
        #endif
        #if STYLE != 0
          p.xz += vec2(sin(t*.8 + phase), cos(t*.65 + phase)) * 1.2;
        #endif
        vec3 local = mod(p - cameraPosition + box*.5, box) - box*.5;
        vec4 eye = viewMatrix * vec4(cameraPosition + local, 1.);
        #if STYLE == 0
          eye.xyz += mat3(viewMatrix) * vec3(uWind.x, -18., uWind.y) * position.y * .045;
          eye.x += position.x * 0.014;
        #elif STYLE == 4
          vec2 axis = (viewMatrix * vec4(uWind.x, 0., uWind.y, 0.)).xy;
          axis = normalize(axis + vec2(.001, 0.));
          eye.xy += axis * position.x * 3. + vec2(-axis.y, axis.x) *
                    (position.y * .045 + sin(uv.x * 4. + phase + t) * .16);
        #else
          float a = phase + t * (.5 + aSeed.w);
          vec2 leaf = position.xy * vec2(.15, .11 * (.25 + abs(cos(a))));
          #if STYLE == 1
            leaf = position.xy * vec2(.148, .133);
          #endif
          eye.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * leaf;
        #endif
        gl_Position = projectionMatrix * eye;
        #if STYLE == 0
          float nearFade = smoothstep(1.6, 3.6, -eye.z);
        #else
          float nearFade = smoothstep(2.4, 5.2, -eye.z);
        #endif
        vAlpha = uAmount * (1. - smoothstep(.38, .5, max(max(abs(local.x)/box.x,
          abs(local.y)/box.y), abs(local.z)/box.z))) * nearFade;
        vUv = uv;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        vec2 uv = vUv * 2. - 1.;
        float edge = 1. - smoothstep(.55, 1., dot(uv,uv));
        vec3 tint = uColor;
        #if STYLE == 1
          float spokes = abs(cos(3. * atan(uv.y, uv.x + .0001)));
          edge = .9 * (1. - smoothstep(.48, 1., length(uv) / (.35 + .65 * spokes)));
        #elif STYLE == 2
          vec2 petal = vec2(uv.x * (1. + .36 * uv.y), uv.y);
          edge = 1. - smoothstep(.76, 1., dot(petal, petal));
          tint *= .78 + .22 * vUv.x;
        #elif STYLE == 3
          tint = mix(tint, vec3(1., .87, .52), exp(-7. * dot(uv, uv)));
        #elif STYLE == 4
          edge *= .32;
        #elif STYLE == 0
          edge *= .4623 * smoothstep(0., .22, vUv.y) * smoothstep(0., .22, 1. - vUv.y);
        #endif
        gl_FragColor = vec4(tint, edge * vAlpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'weather-' + name;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}

const channels = ['intensity', 'wetness', 'wind', 'fogFactor', 'skyDarken', 'warmth',
  'rain', 'snow', 'petals', 'ash', 'ribbon', 'mist', 'overcast'];

export class WeatherSystem {
  constructor(scene, { coarse = false } = {}) {
    this.scene = scene;
    const random = mulberry32(4852);
    this.layers = scene ? styles.map((_, i) => layer(i, coarse, random)) : [];
    for (const mesh of this.layers) scene.add(mesh);
    if (scene) {
      const count = coarse ? 8 : 24;
      const geometry = new THREE.RingGeometry(.78, 1, 12).rotateX(-Math.PI / 2);
      const material = new THREE.MeshBasicMaterial({ color: 0xc8e5ef, transparent: true, depthWrite: false });
      this.splashes = new THREE.InstancedMesh(geometry, material, count);
      this.splashes.frustumCulled = false;
      this.splashes.visible = false;
      this.splashes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.rings = Array.from({length: count}, () => ({x: 0, y: 0, z: 0, age: 1}));
      this.pose = new THREE.Object3D();
      this.splashRandom = random;
      scene.add(this.splashes);
    }
    this.state = { lightningFlash: 0 };
    this.from = {};
    this.target = {};
    this.forHole('parkland', 0, 0);
    this.setWeather('clear', { immediate: true });
  }

  forHole(biomeId, seed, holeIndex, { forcedRain = false, forcedFog = false } = {}) {
    this.ground = null;
    if (this.rings) for (const ring of this.rings) ring.age = 1;
    this.biome = biomeId;
    this.random = mulberry32(hashSeed(`front:${biomeId}:${seed}:${holeIndex}`));
    this.time = this.random() * 100;
    this.thunderIn = 6 + this.random() * 10;
    this.state.lightningFlash = 0;
    const kind = forcedRain ? 'rain' : forcedFog ? 'mist' : pickWeatherForBiome(biomeId, seed, holeIndex);
    return this.setWeather(kind, { immediate: true, lock: forcedRain || forcedFog });
  }

  calmForCamp() {
    this.state.lightningFlash = 0;
    for (const ring of this.rings ?? []) ring.age = 1;
    this.setWeather('clear', { immediate: true, lock: true });
  }

  setWeather(kind, { immediate = false, lock = false } = {}) {
    if (this.biome === 'cave') kind = 'clear';
    if (!Object.hasOwn(WEATHER_TYPES, kind)) throw new RangeError('Unknown weather: ' + kind);
    const p = WEATHER_TYPES[kind];
    const s = this.state;
    s.kind = kind;
    s.label = kind === 'breezy' ? (breezeLabels.get(this.biome) ?? p.label) : p.label;
    s.icon = p.icon;
    if (this.biome === 'cave') {
      s.label = 'Still Air';
      s.icon = '✦';
    }
    for (const key of channels) {
      this.from[key] = s[key] ?? 0;
      this.target[key] = p[key] ?? (key === kind ? p.intensity : 0);
    }
    this.target.rain = kind === 'storm' ? 1 : this.target.rain;
    this.target.ribbon = Math.max(0, p.wind - .35);
    this.duration = 8 + this.random() * 6;
    this.elapsed = immediate ? this.duration : 0;
    this.changeIn = 35 + this.random() * 20;
    this.locked = lock;
    this.sample();
    this.renderLayers(0);
    return s;
  }

  sample() {
    const s = this.state;
    const t = s.transitionProgress = Math.min(1, this.elapsed / this.duration);
    const blend = t*t*(3-2*t);
    for (const key of channels) s[key] = t === 1 ? this.target[key] :
      this.from[key] + (this.target[key] - this.from[key]) * blend;
    const pulse = .62 + .38 * Math.sin(this.time * .67);
    s.gustX = s.wind * pulse * (3 + Math.sin(this.time * .31));
    s.gustZ = s.wind * pulse * (2 * Math.cos(this.time * .24));
    s.windMul = 1 + s.wind * pulse;
  }

  // The shader reads Three's active camera. Pass the hole wind (x,z) for
  // advection in the same direction as the ball and sky.
  update(dt, camera, wind) {
    dt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    this.time += dt;
    this.elapsed += dt;
    if (!this.locked && this.biome !== 'cave' && (this.changeIn -= dt) <= 0) {
      const choices = climate(this.biome);
      const current = choices.indexOf(this.state.kind);
      const count = choices.length - (current >= 0 ? 1 : 0);
      let next = Math.floor(this.random() * count);
      if (current >= 0 && next >= current) next++;
      this.setWeather(choices[next]);
    }
    this.sample();
    const s = this.state;
    s.lightningFlash *= Math.exp(-dt * 9);
    if (s.kind === 'storm' && s.skyDarken > .72 && (this.thunderIn -= dt) <= 0) {
      this.thunderIn = 8 + this.random() * 14;
      const distanceSec = 1 + this.random() * 4;
      s.lightningFlash = 1 - .14 * (distanceSec - 1);
      this.onThunder?.(distanceSec);
    }
    this.renderLayers(dt, wind);
    this.updateSplashes(dt, camera);
    return s;
  }

  updateSplashes(dt, camera) {
    const mesh = this.splashes;
    if (!mesh || !camera || this.state.rain < .01) return;
    this.ground ??= this.scene.getObjectByName('terrain')?.userData.heightAt;
    if (!this.ground) return;
    mesh.material.opacity = .32 * this.state.rain;
    mesh.visible = true;
    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i];
      ring.age += dt * 2;
      if (ring.age >= 1) {
        ring.age = -this.splashRandom() * .85;
        ring.x = camera.position.x + (this.splashRandom() - .5) * 26;
        ring.z = camera.position.z + (this.splashRandom() - .5) * 26;
        ring.y = this.ground(ring.x, ring.z) + .035;
      }
      this.pose.position.set(ring.x, ring.y, ring.z);
      this.pose.scale.setScalar(ring.age > 0 ? .04 + ring.age * .16 : 0);
      this.pose.updateMatrix();
      mesh.setMatrixAt(i, this.pose.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  renderLayers(dt, wind) {
    if (this.splashes && this.state.rain < .01) this.splashes.visible = false;
    const s = this.state;
    for (let i = 0; i < this.layers.length; i++) {
      const mesh = this.layers[i], name = styles[i][0];
      const u = mesh.material.uniforms;
      u.uWind.value.set((wind?.x ?? 0) * s.windMul + s.gustX, (wind?.z ?? 0) * s.windMul + s.gustZ);
      u.uDrift.value.addScaledVector(u.uWind.value, dt);
      u.uTime.value = this.time;
      let amount = s[name];
      if (name === 'ribbon' && this.biome !== 'cave') {
        amount = Math.max(amount, Math.min(.7, Math.max(0, (u.uWind.value.length() - 4) * .09)));
      }
      u.uAmount.value = amount;
      mesh.visible = amount > .001;
    }
  }

  getState() { return this.state; }

  dispose() {
    for (const mesh of this.layers) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    if (this.splashes) {
      this.splashes.removeFromParent();
      this.splashes.geometry.dispose();
      this.splashes.material.dispose();
      this.splashes.dispose();
    }
    this.layers.length = 0;
  }
}

