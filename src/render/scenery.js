import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createGameRng } from '../core/rng.js';
import { CUP_R } from '../core/ballSim.js';
import { pathInfo, pointAlongPath, blobRadius } from '../course/shapes.js';
import { WATER_DRAWN } from '../course/courseWorld.js';
import { buildProps } from './props.js';

/**
 * Everything on a hole that is not the ground: water (or lava), the flag and
 * cup, tee markers, tufts and flowers, the clouds, and whatever is drifting
 * through the air. The solid dressing — trees, props, set pieces and the
 * horizon — is grown per biome in props.js.
 */

// --- Water -------------------------------------------------------------------

// Shared by every pond, and fed from the sky each frame
const makeWaterUniforms = () => ({
  uTime: { value: 0 },
  uWetness: { value: 0 },
  uSky: { value: new THREE.Color(0xcfeaff) },
  uTint: { value: new THREE.Color(0xffffff) },
  uLightDir: { value: new THREE.Vector3(0.5, 0.8, 0.3) },
  uLightColor: { value: new THREE.Color(0xffffff) },
});

const makeWindUniforms = () => ({
  uTime: { value: 0 }, uWindStrength: { value: 0 }, uWindDir: { value: new THREE.Vector2(1, 0) },
});

function windMaterial(material, windUniforms) {
  material.customProgramCacheKey = () => 'foliage-sway-v1';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, windUniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      uniform float uTime, uWindStrength;
      uniform vec2 uWindDir;
      #ifndef USE_INSTANCING
        attribute float aFlex;
      #endif`).replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec2 site = instanceMatrix[3].xz;
        float flex = max(position.y, 0.);
        vec2 bend = vec2(dot(instanceMatrix[0].xz,uWindDir),dot(instanceMatrix[2].xz,uWindDir))
          / max(vec2(.01),vec2(dot(instanceMatrix[0].xz,instanceMatrix[0].xz),dot(instanceMatrix[2].xz,instanceMatrix[2].xz)));
      #else
        vec2 site = position.xz;
        float flex = aFlex;
        vec2 bend = uWindDir;
      #endif
      float gust = .45 + .45*sin(uTime*1.8 + dot(site,vec2(.11,.074)))
                        + .16*sin(uTime*3.1 + site.y*.35);
      transformed.xz += bend * flex * gust * (.015 + .19*uWindStrength);`);
  };
  return material;
}

const rainRipple = `
  uniform float uWetness;
  float rainRing(vec2 site, float t) {
    vec2 cell = floor(site);
    float seed = fract(sin(dot(cell,vec2(12.9,78.2))) * 4375.5);
    float phase = fract(t*.8 + seed);
    float radius = length(fract(site) - .5 - .14*vec2(sin(seed*28.),cos(seed*46.)));
    return uWetness * (1.-phase) * (1.-smoothstep(.012,.035 + fwidth(radius),abs(radius-phase*.33)))
      * (1.-smoothstep(.08,.3,fwidth(radius)));
  }`;

// The shore can cut across the pond outline on a downhill lie. Sample the
// actual bed so the pale shallows and foam curl around the visible bank.
function pondGeometry(world, pond) {
  const positions = [], depths = [], indices = [];
  const sectors = 64, rings = 20;
  for (let ring = 0; ring <= rings; ring++) {
    for (let i = 0; i < sectors; i++) {
      const angle = i * Math.PI * 2 / sectors;
      const radius = blobRadius(pond, angle) * WATER_DRAWN * ring / rings;
      const x = radius * Math.cos(angle), z = radius * Math.sin(angle);
      positions.push(x, 0, z);
      depths.push(pond.level - world.heightAt(pond.x + x, pond.z + z));
      if (ring > 0) {
        const a = (ring - 1) * sectors + i, b = (ring - 1) * sectors + (i + 1) % sectors;
        if (ring > 1) indices.push(a, b, a + sectors);
        indices.push(b, b + sectors, a + sectors);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('depthToBed', new THREE.Float32BufferAttribute(depths, 1));
  geometry.setIndex(indices);
  return geometry;
}

function coveWater(world, pond, waterUniforms) {
  const geometry = pondGeometry(world, pond);
  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...waterUniforms },
    vertexShader: `
      attribute float depthToBed;
      varying float depth;
      varying vec2 shore;
      #include <fog_pars_vertex>
      void main() {
        depth = depthToBed;
        shore = (modelMatrix * vec4(position, 1.)).xz;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uTime;
      ${rainRipple}
      uniform vec3 uTint;
      varying float depth;
      varying vec2 shore;
      #include <fog_pars_fragment>
      void main() {
        float swell = sin(dot(shore, vec2(.21,.13)) - uTime * .8);
        float shallow = 1. - smoothstep(.24, .64, depth + swell * .025);
        vec3 ink = mix(vec3(.013,.27,.41), vec3(.06,.65,.61), shallow);
        float edge = abs(depth - .105 - .045*swell);
        float foam = (1. - smoothstep(.025,.052 + fwidth(depth), edge))
          * smoothstep(-.65,.15,sin(dot(shore,vec2(.39,-.27)) + uTime*.45));
        vec2 rippleUV = shore*vec2(.30,.52);
        float phase = dot(shore,vec2(.44,1.5)) + 1.3*sin(rippleUV.x + .35*uTime)
          + .8*cos(rippleUV.y - rippleUV.x*.6) - uTime*1.15;
        float crest = cos(phase);
        float gaps = sin(rippleUV.x + .58*rippleUV.y) * cos(.73*rippleUV.x - rippleUV.y + .23*uTime);
        float streak = smoothstep(.90,.98,crest) * smoothstep(.12,.5,gaps);
        ink += vec3(.09,.13,.14) * rainRing(shore*.82,uTime);
        ink = mix(ink, vec3(.47,.90,.83), .42 * streak);
        gl_FragColor = vec4(mix(ink,vec3(.85,.96,.86),foam) * uTint,1.);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(pond.x, pond.level, pond.z);
  return mesh;
}

function buildWater(world, waterUniforms) {
  const group = new THREE.Group();
  for (const p of world.ponds) {
    if (world.biome.id === 'tropics') {
      group.add(coveWater(world, p, waterUniforms));
      continue;
    }
    const material = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uColor: { value: new THREE.Color(world.biome.water) }, uLava: { value: world.biome.liquid === 'lava' ? 1 : 0 } },
      ]),
      vertexShader: /* glsl */`
        attribute float depthToBed;
        varying float depth;
        varying vec3 vWorld;
        #include <fog_pars_vertex>
        void main() {
          depth = depthToBed;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vec4 mvPosition = viewMatrix * world;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColor;
        uniform vec3 uSky;
        uniform vec3 uTint;
        uniform vec3 uLightDir;
        uniform vec3 uLightColor;
        uniform float uTime;
        uniform float uLava;
        ${rainRipple}
        varying float depth;
        varying vec3 vWorld;
        #include <fog_pars_fragment>
        void main() {
          vec2 p = vWorld.xz;
          float w = sin(p.x * 0.9 + uTime * 1.3) * sin(p.y * 0.8 - uTime * 1.1)
                  + sin((p.x + p.y) * 0.45 + uTime * 0.7);
          float glint = smoothstep(1.25, 1.6, w + sin(p.x * 2.3 - uTime * 2.0) * 0.4);
          vec3 view = normalize(cameraPosition - vWorld);
          float fresnel = pow(1.0 - clamp(view.y, 0.0, 1.0), 3.0);
          vec3 col = mix(uColor * uTint, uSky, fresnel * 0.65) + (w * 0.025 + glint * 0.35) * uTint;
          // The sun (or moon) lays a broken path of light across the water
          vec3 ripple = normalize(vec3(sin(p.x * 1.7 + uTime * 1.6) * 0.07, 1.0, sin(p.y * 1.9 - uTime * 1.3) * 0.07));
          float path = pow(max(dot(reflect(-view, ripple), uLightDir), 0.0), 140.0);
          col += uLightColor * path * (0.5 + glint);
          float bank = abs(depth - .10 - .036 * sin(dot(p,vec2(.34,.21)) - uTime*.65));
          float foam = 1. - smoothstep(.018,.058 + fwidth(depth),bank);
          col = mix(col,uTint * vec3(.78,.91,.82),foam*(.36+.14*w));
          col += uTint * .14 * rainRing(p*.82,uTime);
          if (uLava > 0.5) {
            // Lava makes its own light: slow bright veins between cooling crust
            float veins = sin(p.x * 0.55 + sin(p.y * 0.4 + uTime * 0.25) * 2.0) * sin(p.y * 0.5 - uTime * 0.2 + sin(p.x * 0.3) * 2.0);
            float crust = smoothstep(0.15, 0.75, abs(veins));
            col = mix(vec3(1.0, 0.72, 0.2), uColor * 0.9, smoothstep(0.0, 0.18, abs(veins)));
            col = mix(col, vec3(0.16, 0.05, 0.03), crust * 0.85) + vec3(0.5, 0.12, 0.0) * glint;
          }
          gl_FragColor = vec4(col, mix(0.86, 1.0, uLava));
          #include <fog_fragment>
        }`,
    });
    Object.assign(material.uniforms, waterUniforms);
    // The pond's own outline, a little past its shore (the banks rise over
    // the edge): a plain circle big enough for the wobble spilled into any
    // low ground beyond the bank as a detached crescent of water
    const shape = pondGeometry(world, p);
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(p.x, p.level, p.z);
    group.add(mesh);
  }
  return group;
}

// --- Flag + cup ----------------------------------------------------------------

function buildFlag(world) {
  const group = new THREE.Group();
  const { cup } = world;
  group.position.set(cup.x, cup.y, cup.z);

  // The cup is a decal, not a real hole in the mesh, so it must lie exactly
  // on the green: tipped to the slope under it, and biased toward the camera
  // so no part of it sinks into the turf. Three layers fake the depth: the
  // soil wall, a dark floor that slides toward the viewer (leaving a crescent
  // of far wall showing), and the white lip on top.
  const grad = [0, 0];
  world.gradAt(cup.x, cup.z, grad);
  const lie = new THREE.Group();
  lie.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-grad[0], 1, -grad[1]).normalize());
  const decal = (geometry, color, order) => {
    const mesh = new THREE.Mesh(geometry.rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    }));
    mesh.position.y = 0.02;
    mesh.renderOrder = order;
    return mesh;
  };
  const r = cup.r || CUP_R; // the bucket hole's cup is a paddling pool
  const wall = decal(new THREE.CircleGeometry(r, 40), 0x7a6548, 1);
  const floor = decal(new THREE.CircleGeometry(r * 0.86, 40), 0x0c0f0b, 1.1);
  const rim = decal(new THREE.RingGeometry(r * 0.97, r * (r > CUP_R ? 1.08 : 1.15), 48), 0xffffff, 1.2);
  lie.add(wall, floor, rim);
  group.add(lie);

  const stick = new THREE.Group();
  const poleMat = new THREE.MeshLambertMaterial({ color: 0xfff6d8, emissive: 0xfff6d8, emissiveIntensity: 0, transparent: true });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 3.4, 8).translate(0, 1.7, 0), poleMat);
  pole.castShadow = true;
  // Dark bands keep the pin legible against both pale sand and bright sky.
  const bandGeo = mergeGeometries([0.78, 1.52, 2.26].map(y =>
    new THREE.CylinderGeometry(0.047, 0.047, 0.32, 8, 1, true).translate(0, y, 0)));
  const bandMat = new THREE.MeshBasicMaterial({ color: 0x293337, transparent: true });
  pole.add(new THREE.Mesh(bandGeo, bandMat));
  // A little ball on top of the pin
  pole.add(new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6).translate(0, 3.42, 0), poleMat));
  // A pennant with a swallowtail notch cut in the fly end
  const clothGeo = new THREE.PlaneGeometry(1.25, 0.8, 8, 4).translate(0.625, 0, 0);
  const cp = clothGeo.attributes.position;
  const clothColors = [];
  const red = new THREE.Color(0xff3935), ivory = new THREE.Color(0xfff9de);
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i), y = cp.getY(i);
    const color = x <= 0.17 ? ivory : red;
    clothColors.push(color.r, color.g, color.b);
    cp.setX(i, x - (x / 1.25) ** 3 * (0.4 - Math.abs(y)) * 0.75);
  }
  clothGeo.setAttribute('color', new THREE.Float32BufferAttribute(clothColors, 3));
  const clothMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xff3b3b, emissiveIntensity: 0, side: THREE.DoubleSide, transparent: true });
  const cloth = new THREE.Mesh(clothGeo, clothMat);
  cloth.position.y = 2.95;
  cloth.castShadow = true;
  stick.add(pole, cloth);
  group.add(stick);

  // Flag flies downwind
  const w = world.spec.wind;
  stick.rotation.y = w.speed > 0 ? -Math.atan2(w.z, w.x) : 0;

  const rest = clothGeo.attributes.position.array.slice();
  group.userData = { stick, cloth, rest, poleMat, clothMat, bandMat, windSpeed: w.speed, fade: 1, floor, lie };
  return group;
}

const _toCam = new THREE.Vector3();

export function updateFlag(flag, time, hidden, camera) {
  const u = flag.userData;
  if (camera) {
    // Slide the cup floor toward the viewer: the lower the camera, the more
    // of the far wall shows — which is what makes it read as a hole
    _toCam.copy(camera.position).sub(flag.position);
    const flat = Math.hypot(_toCam.x, _toCam.z) || 1;
    const distance = Math.hypot(flat, _toCam.y);
    // Broaden the distant pennant while keeping its hoist at the pole top.
    const scale = 1 + 1.65 * THREE.MathUtils.smoothstep(distance, 32, 200);
    u.cloth.scale.setScalar(scale);
    u.cloth.position.y = 3.35 - 0.4 * scale;
    const low = flat / distance;
    u.lie.worldToLocal(_toCam.add(flag.position));
    const len = Math.hypot(_toCam.x, _toCam.z) || 1;
    const slide = CUP_R * 0.12 * (0.25 + 0.75 * low);
    u.floor.position.x = (_toCam.x / len) * slide;
    u.floor.position.z = (_toCam.z / len) * slide;
  }
  const pos = u.cloth.geometry.attributes.position;
  const amp = 0.05 + Math.min(0.2, u.windSpeed * 0.014);
  const rate = 3 + u.windSpeed * 0.5;
  // A broad S-fold gives the distant pin a silhouette even when viewed straight downwind.
  const fold = 0.08 + 0.27 * (u.cloth.scale.x - 1);
  for (let i = 0; i < pos.count; i++) {
    const x = u.rest[i * 3];
    pos.setZ(i, fold * Math.sin(x * Math.PI * 2 / 1.25)
      + Math.sin(x * 4.5 - time * rate) * amp * (x / 1.25));
    pos.setY(i, u.rest[i * 3 + 1] - (0.25 - Math.min(0.22, u.windSpeed * 0.02)) * x * x * 0.5);
  }
  pos.needsUpdate = true;
  // The pin fades out of the way while putting
  u.fade += ((hidden ? 0.12 : 1) - u.fade) * 0.12;
  u.bandMat.opacity = u.poleMat.opacity = u.clothMat.opacity = u.fade;
}

// --- Small dressing ---------------------------------------------------------------

function buildTeeMarkers(world) {
  const group = new THREE.Group();
  const p = pointAlongPath(world.spec.path, 0);
  // Each marker is a little cut stump with a big red ball sat on it
  const stumpGeo = new THREE.CylinderGeometry(0.15, 0.18, 0.18, 8).translate(0, 0.09, 0);
  const ballGeo = new THREE.IcosahedronGeometry(0.15, 1).translate(0, 0.32, 0);
  const bandGeo = new THREE.TorusGeometry(0.15, 0.022, 4, 12).rotateX(Math.PI / 2).translate(0, 0.32, 0);
  const bark = new THREE.MeshLambertMaterial({ color: 0x8a6040, flatShading: true });
  const cut = new THREE.MeshLambertMaterial({ color: 0xe2c08a, flatShading: true });
  const red = new THREE.MeshLambertMaterial({ color: 0xff5a3c, flatShading: true });
  const white = new THREE.MeshLambertMaterial({ color: 0xfff6e4, flatShading: true });
  // (crazy golf starts on the lane itself: no tee box, no markers)
  for (const side of world.spec.green.channel ? [] : [1, -1]) {
    const m = new THREE.Group();
    m.add(new THREE.Mesh(stumpGeo, [bark, cut, cut]), new THREE.Mesh(ballGeo, red), new THREE.Mesh(bandGeo, white));
    const x = world.tee.x - p.dirZ * side * 1.6 + p.dirX * 0.3;
    const z = world.tee.z + p.dirX * side * 1.6 + p.dirZ * 0.3;
    m.position.set(x, world.heightAt(x, z) - 0.03, z);
    m.children.forEach((c) => { c.castShadow = true; });
    group.add(m);
  }
  return group;
}

/** A tuft: five blades fanning out from one root, the middle one tallest. */
function tuftGeometry() {
  const blades = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3, tall = i === 0 ? 0.95 : 0.6 + (i % 2) * 0.18;
    const lean = i === 0 ? 0.08 : 0.42;
    const blade = new THREE.ConeGeometry(0.11, tall, 3, 1, true).translate(0, tall / 2, 0);
    blade.rotateZ(lean);
    blade.rotateY(a);
    blades.push(blade);
  }
  return mergeGeometries(blades);
}

// Paint the pieces of a cluster once, then instance the entire cluster.
function clusterGeometry(parts) {
  for (const [geometry, hex] of parts) {
    const tint = new THREE.Color(hex);
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  const pieces = parts.map(([g]) => g.index ? g.toNonIndexed() : g);
  const merged = mergeGeometries(pieces);
  for (const g of new Set([...pieces, ...parts.map(([g]) => g)])) g.dispose();
  return merged;
}

function buildBankAndTreeDetails(world, rng, lowDetail, windUniforms) {
  const group = new THREE.Group(), { biome } = world;
  const coastal = biome.id === 'links' || biome.id === 'tropics';
  const glen = biome.cave || biome.id === 'toadstool';
  const blob = (x,y,z,w,h,d) => new THREE.IcosahedronGeometry(1).scale(w,h,d).translate(x,y,z);
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const x = Math.cos(i*2)*.65, z = Math.sin(i*2)*.54;
    if (coastal) {
      parts.push([blob(x,.09,z,.23,.13,.29),i%2 ? 0xffdeb9 : 0xf5b7aa]);
    } else if (glen) {
      parts.push([new THREE.ConeGeometry(.18,.48+i*.09,5).rotateZ(x*.4).translate(x,.21,z),biome.flowers[i%3]]);
    } else if (biome.id === 'autumn') {
      parts.push([blob(x,.035,z,.28,.04,.13).rotateY(i),biome.canopy[i]]);
    } else {
      parts.push([blob(x,.08,z,.31,.19,.24),biome.id === 'snow' ? 0xe2eff6 : biome.deepRough],
        [blob(x,.18,z,.22,.09,.18),biome.tuft]);
    }
  }
  if (coastal) parts.push([blob(0,.13,0,.85,.12,.15),0xb49a76]);
  const instantiate = (geometry, material, sites) => {
    const mesh = new THREE.InstancedMesh(geometry, material, sites.length);
    const pose = new THREE.Object3D();
    sites.forEach(([x,z],i) => {
      pose.position.set(x,world.heightAt(x,z),z);
      pose.rotation.y = rng()*Math.PI*2;
      pose.scale.setScalar(.7+rng()*.65);
      pose.updateMatrix();
      mesh.setMatrixAt(i,pose.matrix);
    });
    group.add(mesh);
  };
  const sites = [], banks = [];
  for (const tree of world.trees) {
    if (rng() > (lowDetail ? .42 : .84)) continue;
    const angle = rng()*Math.PI*2, r = 1.6+rng()*2;
    const x = tree.x + Math.cos(angle)*r, z = tree.z + Math.sin(angle)*r;
    if (world.surfaceAt(x,z) === 'rough') sites.push([x,z]);
  }
  for (const pond of world.ponds) {
    const patches = lowDetail ? 10 : 20;
    for (let i = 0; i < patches; i++) {
      const a = (i+rng())*Math.PI*2/patches;
      const r = blobRadius(pond,a)*(1.03+rng()*.12);
      const x = pond.x+r*Math.cos(a), z = pond.z+r*Math.sin(a);
      if (world.surfaceAt(x,z) !== 'rough' || world.heightAt(x,z) < pond.level) continue;
      sites.push([x,z]);
      if (biome.liquid === 'water' && !biome.cave && biome.id !== 'snow') banks.push([x,z]);
    }
  }
  instantiate(clusterGeometry(parts), glen ? new THREE.MeshBasicMaterial({vertexColors:true})
    : new THREE.MeshLambertMaterial({vertexColors:true}),sites);
  if (banks.length) {
    const reeds = [];
    for (let i = 0; i < 5; i++) {
      const x = .24*Math.cos(i*2), z = .27*Math.sin(i*2), h = .72+i*.13;
      reeds.push([new THREE.CylinderGeometry(.025,.045,h,4).translate(x,h/2,z),0x829752],
        [blob(x,h,z,.067,.17,.067),0x815735]);
    }
    instantiate(clusterGeometry(reeds),windMaterial(new THREE.MeshLambertMaterial({vertexColors:true}), windUniforms),banks);
  }
  return group;
}

function buildGroundCover(world, rng, lowDetail, windUniforms) {
  const group = new THREE.Group();
  const { spec, biome } = world;
  const tuftCount = Math.round((lowDetail ? 420 : 900) * (biome.tufts ?? 1));
  const flowerCount = lowDetail ? 90 : 220;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const scatter = (count, geometry, material, paint, sizeRange) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    let n = 0;
    for (let tries = 0; tries < count * 6 && n < count; tries++) {
      const along = rng() * world.length;
      const p = pointAlongPath(spec.path, along);
      const across = (rng() < 0.5 ? -1 : 1) * (spec.fairwayHalf + 4 + rng() * rng() * 60);
      const x = p.x - p.dirZ * across, z = p.z + p.dirX * across;
      if (Math.abs(x) > world.half || Math.abs(z) > world.half) continue;
      if (world.surfaceAt(x, z) !== 'rough') continue;
      if (pathInfo(spec.path, x, z).dist < spec.fairwayHalf + 2) continue;
      const s = sizeRange[0] + rng() * (sizeRange[1] - sizeRange[0]);
      dummy.position.set(x, world.heightAt(x, z), z);
      dummy.rotation.y = rng() * 6.28;
      dummy.scale.set(s, s * (0.8 + rng() * 0.6), s);
      dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix);
      paint(color);
      mesh.setColorAt(n, color);
      n++;
    }
    mesh.count = n;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  };

  const rough = new THREE.Color(biome.tuft);
  scatter(
    tuftCount,
    tuftGeometry(),
    windMaterial(new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), windUniforms),
    (c) => c.copy(rough).multiplyScalar(0.8 + rng() * 0.45),
    [0.6, 1.5],
  );
  scatter(
    flowerCount,
    clusterGeometry([[-.24,.32,.08],[.07,.47,-.12],[.29,.28,.11]].flatMap(([x,h,z]) => [
      [new THREE.CylinderGeometry(.019,.025,h,3).translate(x,h/2,z),0x508a43],
      [new THREE.IcosahedronGeometry(.13).scale(1,.55,1).translate(x,h,z),0xffffff],
      [new THREE.IcosahedronGeometry(.055).translate(x,h+.052,z),0xffdf65],
    ])),
    windMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), windUniforms),
    (c) => c.setHex(biome.flowers[Math.floor(rng() * biome.flowers.length)]),
    [0.7, 1.4],
  );
  return group;
}

// --- Fireflies ----------------------------------------------------------------

const fireflyUniforms = { uTime: { value: 0 }, uNight: { value: 0 }, uScale: { value: 300 } };

/** Sparks that come out among the trees and the long grass after dark. */
function buildFireflies(world, rng, lowDetail) {
  const count = lowDetail ? 70 : 140;
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const { spec } = world;
  let n = 0;
  for (let tries = 0; tries < count * 8 && n < count; tries++) {
    let x, z;
    if (world.trees.length && rng() < 0.6) {
      const t = world.trees[Math.floor(rng() * world.trees.length)];
      x = t.x + (rng() - 0.5) * 14; z = t.z + (rng() - 0.5) * 14;
    } else {
      const p = pointAlongPath(spec.path, rng() * world.length);
      const across = (rng() < 0.5 ? -1 : 1) * (spec.fairwayHalf + 2 + rng() * 22);
      x = p.x - p.dirZ * across; z = p.z + p.dirX * across;
    }
    if (Math.abs(x) > world.half || Math.abs(z) > world.half || world.surfaceAt(x, z) !== 'rough') continue;
    pos[n * 3] = x; pos[n * 3 + 1] = world.heightAt(x, z) + 0.5 + rng() * 2.6; pos[n * 3 + 2] = z;
    seed[n++] = rng();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 3), 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed.subarray(0, n), 1));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: fireflyUniforms,
    premultipliedAlpha: true,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float aSeed;
      uniform float uTime, uNight, uScale;
      varying float vGlow;
      void main() {
        float t = uTime * (0.25 + aSeed * 0.3) + aSeed * 60.0;
        vec3 p = position + vec3(sin(t * 1.3) * 1.6, sin(t * 2.1 + aSeed * 9.0) * 0.5, cos(t * 1.1) * 1.6);
        // Each one blinks to its own slow rhythm
        vGlow = uNight * smoothstep(0.15, 0.9, sin(uTime * (0.9 + aSeed * 1.4) + aSeed * 40.0) * 0.5 + 0.5);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uScale * (0.5 + aSeed * 0.5) / -mv.z, 1.5, 22.0);
      }`,
    fragmentShader: /* glsl */`
      varying float vGlow;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = (smoothstep(1.0, 0.0, d) * 0.55 + smoothstep(0.35, 0.0, d)) * vGlow;
        gl_FragColor = vec4(vec3(0.85, 1.0, 0.35) * a, a);
      }`,
  }));
  points.frustumCulled = false;
  points.visible = false;
  return points;
}

// --- Weather in the air ---------------------------------------------------------

// fall: yards/s downwards (negative rises)   sway: sideways wander   wind: how far the wind carries it
const AMBIENT = {
  snow:   { count: 420, size: 0.16, fall: 2.4, sway: 0.7, wind: 0.5, glow: false },
  leaves: { count: 150, size: 0.3, fall: 1.5, sway: 1.8, wind: 0.6, glow: false },
  petals: { count: 240, size: 0.17, fall: 0.9, sway: 1.5, wind: 0.6, glow: false },
  embers: { count: 200, size: 0.14, fall: -1.7, sway: 1.0, wind: 0.3, glow: true },
  spores: { count: 170, size: 0.15, fall: -0.25, sway: 0.9, wind: 0.2, glow: true },
  pollen: { count: 90, size: 0.09, fall: 0.15, sway: 0.8, wind: 0.3, glow: false },
  dust:   { count: 170, size: 0.1, fall: 0.1, sway: 0.6, wind: 1.4, glow: false },
  rain:   { count: 1500, size: 0.2, fall: 16, sway: 0.05, wind: 0.4, glow: false },
};
const AMBIENT_BOX = 64;
const ambientShared = { uTime: { value: 0 }, uScale: { value: 300 }, uTint: { value: new THREE.Color(0xffffff) } };

/** Snow, petals, leaves, embers: a box of drifting specks that travels with the camera. */
/** Rain (the Rain Cloud card) on top of whatever the biome has drifting about. */
export function buildRain(world, lowDetail) { return buildAmbient(world, lowDetail, ['rain', [0xe8f4ff, 0xc8e2ff]]); }

function buildAmbient(world, lowDetail, kindColours = world.biome.ambient) {
  if (!kindColours) return null;
  const [kind, colours] = kindColours;
  const cfg = AMBIENT[kind];
  const count = Math.round(cfg.count * (lowDetail ? 0.6 : 1));
  const rng = createGameRng(`ambient-${kind}`).rng;
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), seed = new Float32Array(count);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rng() * AMBIENT_BOX; pos[i * 3 + 1] = rng() * AMBIENT_BOX; pos[i * 3 + 2] = rng() * AMBIENT_BOX;
    c.setHex(colours[Math.floor(rng() * colours.length)]);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    seed[i] = rng();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const w = world.spec.wind;
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: {
      ...ambientShared,
      uDrift: { value: new THREE.Vector3(w.x * 0.45 * cfg.wind, -cfg.fall, w.z * 0.45 * cfg.wind) },
      uSway: { value: cfg.sway }, uSize: { value: cfg.size }, uGlow: { value: cfg.glow ? 1 : 0 },
    },
    transparent: true, depthWrite: false, vertexColors: true,
    blending: cfg.glow ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: /* glsl */`
      attribute float aSeed;
      varying float vTurn;
      uniform float uTime, uScale, uSway, uSize, uGlow;
      uniform vec3 uDrift, uTint;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vTurn = uTime * (1.1 + aSeed) + aSeed * 30.;
        float box = ${AMBIENT_BOX}.0;
        vec3 p = position + uDrift * uTime * (0.7 + aSeed * 0.6);
        p.x += sin(uTime * (0.5 + aSeed) + aSeed * 40.0) * uSway;
        p.z += cos(uTime * (0.4 + aSeed * 0.8) + aSeed * 70.0) * uSway;
        // Wrap the box around wherever the camera is
        p = mod(p - cameraPosition, box) - box * 0.5;
        float edge = 1.0 - smoothstep(box * 0.36, box * 0.5, length(p));
        vec4 mv = viewMatrix * vec4(p + cameraPosition, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uScale * uSize * (0.6 + aSeed * 0.8) / max(0.5, -mv.z), 1.0, 26.0);
        float flicker = mix(1.0, 0.55 + 0.45 * sin(uTime * (3.0 + aSeed * 5.0) + aSeed * 30.0), uGlow);
        vColor = color * mix(uTint, vec3(1.0), uGlow);
        vAlpha = edge * flicker * smoothstep(0.6, 3.0, -mv.z);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vColor;
      varying float vAlpha;
      varying float vTurn;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        ${kind === 'leaves' ? `
          vec2 p = gl_PointCoord * 2. - 1.;
          p = mat2(cos(vTurn), sin(vTurn), -sin(vTurn), cos(vTurn)) * p;
          p.y -= .14 * (1. - p.x*p.x);
          float width = (.22 + .32 * abs(cos(vTurn*.8))) * max(0., 1. - abs(p.x));
          float edge = abs(p.y) - width;
          float a = (1. - smoothstep(-.04,.04,edge)) * vAlpha;
          if (a < 0.02) discard;
          vec3 rgb = vColor * (.78 + .35 * smoothstep(-.05,.05,p.y));
          gl_FragColor = vec4(rgb, a);
        ` : `
        float a = (1. - smoothstep(.55, 1., d)) * vAlpha;
        gl_FragColor = vec4(vColor, a);
        `}
        #include <colorspace_fragment>
        #include <premultiplied_alpha_fragment>
      }`,
  }));
  points.material.premultipliedAlpha = true;
  points.frustumCulled = false;
  points.renderOrder = 4;
  return points;
}

// Dressing is baked in world space. Collapse only triangles and instances
// intersecting the clearing, including the footprint of each overlapping prop.
function campClearance(props, coverGroups) {
  let restore = [];
  return (cx, cz, radius = 5.5) => {
    for (const undo of restore) undo();
    restore = [];
    const zones = [{ x: cx, z: cz, r: radius }];
    for (const p of props.placed) {
      const r = (p.r || 1.2) * (p.scale || 1.8);
      if (p.type === 'prop' && Math.hypot(p.x - cx, p.z - cz) <= radius + r)
        zones.push({ x: p.x, z: p.z, r });
    }
    for (const mesh of [props.props, props.glow]) {
      const pos = mesh.geometry.attributes.position;
      const xyz = pos.array;
      for (let i = 0; i < xyz.length; i += 9) {
        const minX = Math.min(xyz[i], xyz[i+3], xyz[i+6]);
        const maxX = Math.max(xyz[i], xyz[i+3], xyz[i+6]);
        const minZ = Math.min(xyz[i+2], xyz[i+5], xyz[i+8]);
        const maxZ = Math.max(xyz[i+2], xyz[i+5], xyz[i+8]);
        if (!zones.some(p => Math.max(minX-p.x, p.x-maxX, 0)**2 +
            Math.max(minZ-p.z, p.z-maxZ, 0)**2 <= p.r*p.r)) continue;
        const saved = xyz.slice(i, i+9);
        restore.push(() => { xyz.set(saved, i); pos.needsUpdate = true; });
        // Degenerate triangles are invisible in both colour and shadow passes.
        xyz.fill(0, i, i+9);
        pos.needsUpdate = true;
      }
    }
    const matrix = new THREE.Matrix4(), hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const group of coverGroups) for (const mesh of group.children) {
      mesh.geometry.computeBoundingSphere();
      const sphere = new THREE.Sphere();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        sphere.copy(mesh.geometry.boundingSphere).applyMatrix4(matrix);
        if (Math.hypot(sphere.center.x-cx, sphere.center.z-cz) > radius+sphere.radius) continue;
        const saved = matrix.clone();
        restore.push(() => { mesh.setMatrixAt(i, saved); mesh.instanceMatrix.needsUpdate = true; });
        mesh.setMatrixAt(i, hidden);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  };
}

/** Build all dressing for a hole. Returns { group, flag, clouds }. */
export function buildScenery(world, { lowDetail = false } = {}) {
  const rng = createGameRng(`${world.spec.seed}:scenery-${world.spec.number}`).rng;
  const group = new THREE.Group();
  group.name = 'scenery';
  const flag = buildFlag(world);
  // Keep the public scene node; the sky dome draws all cloud cover.
  const clouds = new THREE.Group();
  clouds.name = 'clouds';
  clouds.visible = false;
  // Own streams: growing the props must not reshuffle anything else
  const props = buildProps(world, createGameRng(`${world.spec.seed}:props-${world.spec.number}`).rng, { lowDetail });
  const windUniforms = makeWindUniforms(), waterUniforms = makeWaterUniforms();
  windMaterial(props.trees.material, windUniforms);
  windMaterial(props.props.material, windUniforms);
  const ambient = buildAmbient(world, lowDetail);
  // Own stream: adding fireflies must not reshuffle the rest of the dressing
  const fireflies = buildFireflies(world, createGameRng(`${world.spec.seed}:fireflies-${world.spec.number}`).rng, lowDetail);
  const groundCover = buildGroundCover(world, rng, lowDetail, windUniforms);
  const bankDetails = buildBankAndTreeDetails(world, rng, lowDetail, windUniforms);
  group.add(
    props.trees, props.props, props.backdrop, props.glow,
    buildWater(world, waterUniforms),
    flag,
    buildTeeMarkers(world),
    groundCover,
    bankDetails, clouds,
    fireflies,
  );
  if (ambient) group.add(ambient);

  const setWeather = ({ windMul = 1, gustX = 0, gustZ = 0, wetness = 0 } = {}) => {
    const base = world.spec.wind;
    const x = base.x * windMul + gustX, z = base.z * windMul + gustZ;
    const speed = Math.hypot(x, z);
    windUniforms.uWindStrength.value = THREE.MathUtils.clamp(speed / 16, 0, 1.8);
    windUniforms.uWindDir.value.set(x, z).normalize();
    flag.userData.windSpeed = speed;
    flag.userData.stick.rotation.y = -Math.atan2(z, x);
    waterUniforms.uWetness.value = THREE.MathUtils.clamp(wetness, 0, 1);
  };
  const setCupScale = (factor = 1) => {
    const s = THREE.MathUtils.clamp(factor, 0.5, 3);
    flag.userData.lie.scale.set(s, 1, s);
  };
  waterUniforms.uTime.value = 0;
  setWeather();
  const clearCampArea = campClearance(props, [groundCover, bankDetails]);
  world.clearCampArea = clearCampArea;
  return { clearCampArea, windUniforms, waterUniforms, setWeather, setCupScale, group, flag, groundCover, clouds, fireflies, ambient, glow: props.glow, placed: props.placed };
}

/** Point sprites are sized in device pixels: tell them how tall the canvas is. */
export function setSceneryViewport(heightPx) {
  fireflyUniforms.uScale.value = heightPx * 0.3;
  ambientShared.uScale.value = heightPx * 0.9;
}

export function updateScenery(scenery, time, dt, sky) {
  const { waterUniforms, windUniforms } = scenery;
  windUniforms.uTime.value = time;
  waterUniforms.uTime.value += dt * (1 + .55 * windUniforms.uWindStrength.value);
  if (!sky) return;
  // Everything that is not lit by the scene lights takes its cue from the sky
  waterUniforms.uSky.value.copy(sky.look.horizon);
  waterUniforms.uTint.value.copy(sky.tint);
  waterUniforms.uLightDir.value.copy(sky.lightDir);
  waterUniforms.uLightColor.value.copy(sky.lightColor).multiplyScalar(0.25 + 0.75 * sky.dim);
  ambientShared.uTime.value = time;
  ambientShared.uTint.value.copy(sky.tint);
  // Lit windows and lanterns sit back a little by day and come up at dusk
  scenery.glow.material.color.setScalar(0.72 + 0.4 * sky.night);
  fireflyUniforms.uTime.value = time;
  fireflyUniforms.uNight.value = sky.night;
  scenery.fireflies.visible = sky.night > 0.02;
  // After dark the pin carries a little light of its own, so it can be found
  const { poleMat, clothMat } = scenery.flag.userData;
  poleMat.emissiveIntensity = clothMat.emissiveIntensity = sky.night * 0.45;
}

export function disposeGroup(group) {
  group.traverse((o) => {
    if (o.isInstancedMesh) o.dispose();
    o.geometry?.dispose?.();
    if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
    else o.material?.dispose?.();
  });
}
