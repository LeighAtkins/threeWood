import * as THREE from 'three';
import { SURFACE_IDS } from '../course/courseWorld.js';
import { blobRadius, greenDistance, smoothstep, lerp } from '../course/shapes.js';
import { createGameRng } from '../core/rng.js';
import { buildLaneCurb } from './laneCurb.js';
import { terrainGlow } from './nightGlow.js';

// Seamless packed pigment tile. Red carries directional strokes, green grit,
// and blue larger patches. All three filter to their average at distance.
let grainTexture;
function getGrainTexture() {
  if (grainTexture) return grainTexture;
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  const rng = createGameRng('ground-brushwork').rng;
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 120;
    pixels[i + 1] = 97 + Math.floor(rng() * 60);
    pixels[i + 2] = 128;
    pixels[i + 3] = 255;
  }
  function stamp(channel, length, width, angle, tone) {
    const x = Math.floor(rng() * size), y = Math.floor(rng() * size);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const maxX = Math.ceil(Math.abs(dx) * length + Math.abs(dy) * width);
    const maxY = Math.ceil(Math.abs(dy) * length + Math.abs(dx) * width);
    for (let py = -maxY; py <= maxY; py++) {
      for (let px = -maxX; px <= maxX; px++) {
        const u = (px * dx + py * dy) / length;
        const v = (py * dx - px * dy) / width;
        const weight = 1 - u * u - v * v;
        if (weight <= 0) continue;
        const index = (((y + py + size) % size) * size + (x + px + size) % size) * 4 + channel;
        pixels[index] += (tone - pixels[index]) * weight;
      }
    }
  }
  for (let i = 0; i < 200; i++) {
    stamp(2, 9 + rng() * 30, 4 + rng() * 14, rng() * Math.PI, 24 + rng() * 210);
  }
  for (let i = 0; i < 3200; i++) {
    stamp(0, 2 + rng() * 5, .7 + rng() * 1.4, -.8 + rng() * 1.1, rng() < .45 ? 35 : 220);
    stamp(1, 1 + rng() * 2.5, 1 + rng(), rng() * Math.PI, rng() < .55 ? 35 : 234);
  }
  grainTexture = new THREE.DataTexture(pixels, size, size);
  grainTexture.wrapS = grainTexture.wrapT = THREE.RepeatWrapping;
  grainTexture.magFilter = THREE.LinearFilter;
  grainTexture.minFilter = THREE.LinearMipmapLinearFilter;
  grainTexture.generateMipmaps = true;
  grainTexture.anisotropy = 4;
  grainTexture.needsUpdate = true;
  return grainTexture;
}

export function buildTerrainMesh(world) {
  const { xs, zs, nx, nz, heights, types, biome, spec, pathAlong, pathDist } = world;
  const count = nx * nz;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  // Mowing, drawn per pixel in the shader so the lines are crisp:
  // (stripe coordinate along the hole, fairway weight, green weight) and the
  // green's own (u, v) for its checkerboard
  const collarDistance = new Float32Array(count);
  const sandMask = new Float32Array(count);
  const mow = new Float32Array(count * 3);
  const mowGreen = new Float32Array(count * 2);

  const noise = createGameRng(`${spec.seed}:paint-${spec.number}`).noise2D;
  const palette = {};
  for (const name of SURFACE_IDS) {
    palette[name] = new THREE.Color(name === 'water' ? biome.bed : name === 'bunker' ? biome.sand : biome[name]);
  }
  const deepRough = new THREE.Color(biome.deepRough);
  const coastal = biome.id === 'tropics';
  const c = new THREE.Color();
  const g = spec.green;
  const gCos = Math.cos(-g.angle), gSin = Math.sin(-g.angle);
  const gDiv = coastal ? 5.2 : 2.6;
  const coastalPonds = coastal ? world.ponds.map((p) => ({ p, lim2: (p.r * 1.7) ** 2 })) : null;

  for (let ix = 0; ix < nx; ix++) {
    const x = xs[ix];
    const rowOff = ix * nz;
    for (let iz = 0; iz < nz; iz++) {
      const i = rowOff + iz;
      const z = zs[iz];
      const surface = SURFACE_IDS[types[i]];
      const type = world.lane && (surface === 'green' || surface === 'fringe') ? 'rough' : surface;
      // Signed distance from the same green contour used for surface physics.
      collarDistance[i] = world.lane ? pathDist[i] - world.lane.side : (greenDistance(g, x, z) - 1) * g.size;
      sandMask[i] = type === 'bunker' ? 1 : 0;
      positions[i * 3] = x;
      positions[i * 3 + 1] = heights[i];
      positions[i * 3 + 2] = z;
      uvs[i * 2] = x / 7;
      uvs[i * 2 + 1] = z / 7;

      c.copy(palette[type]);
      let shade = 1 + noise(x * 0.07 + 100, z * 0.07 - 100) * 0.06;
      if (type === 'fairway' || type === 'rough' || type === 'tee') {
        // Blend across the fairway edge so it reads as a mown line, not as
        // grid-sized stair steps (reuse pathAlong/pathDist cached by buildWorld)
        const along = pathAlong[i], dist = pathDist[i];
        const half = world.fairwayHalfAt(along);
        const edge = dist - half + .65 * noise(x * .18, z * .18);
        const w = (1 - smoothstep(-2.1, 2.1, edge)) * smoothstep(spec.fairwayStart - 2, spec.fairwayStart + 2, along);
        const far = Math.min(1, Math.max(0, (dist - 30) / 70));
        c.copy(palette.rough).lerp(deepRough, far * 0.8);
        // Mow stripes run across the line of play (drawn in the shader)
        shade *= lerp(1 + noise(x * 0.2, z * 0.2) * 0.07, 1, w);
        mow[i * 3] = along / 9;
        mow[i * 3 + 1] = w;
        c.lerp(palette.fairway, w);
        if (coastal) {
          mow[i * 3] = along / 14 + .16 * Math.sin(x * .055 + z * .035);
          if (type === 'rough') {
            for (let pi = 0; pi < coastalPonds.length; pi++) {
              const cp = coastalPonds[pi];
              const pond = cp.p;
              const dx = x - pond.x, dz = z - pond.z;
              const d2 = dx * dx + dz * dz;
              if (d2 > cp.lim2) continue;
              const distance = Math.sqrt(d2);
              const rim = blobRadius(pond, Math.atan2(dz, dx));
              const beach = (1 - smoothstep(rim * .96, rim * 1.19, distance))
                * (1 - smoothstep(.18, .85, heights[i] - pond.level));
              c.lerp(palette.bunker, beach * (1 - w));
            }
          }
        }
      }
      if (world.lane || type === 'green' || type === 'fringe') {
        const dx = x - g.x, dz = z - g.z;
        const lx = dx * gCos - dz * gSin;
        const lz = dx * gSin + dz * gCos;
        mowGreen[i * 2] = lx / gDiv;
        mowGreen[i * 2 + 1] = lz / gDiv;
        mow[i * 3 + 2] = world.lane ? 1 - smoothstep(-.1, .35, collarDistance[i]) : Number(type === 'green');
      }
      colors[i * 3] = c.r * shade;
      colors[i * 3 + 1] = c.g * shade;
      colors[i * 3 + 2] = c.b * shade;
    }
  }

  const index = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let k = 0;
  for (let ix = 0; ix < nx - 1; ix++) {
    for (let iz = 0; iz < nz - 1; iz++) {
      const a = ix * nz + iz, b = a + nz, cc = a + 1, d = b + 1;
      index[k++] = a; index[k++] = cc; index[k++] = b;
      index[k++] = b; index[k++] = cc; index[k++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aCollarDistance', new THREE.BufferAttribute(collarDistance, 1));
  geometry.setAttribute('aSand', new THREE.BufferAttribute(sandMask, 1));
  geometry.setAttribute('aMow', new THREE.BufferAttribute(mow, 3));
  geometry.setAttribute('aMowGreen', new THREE.BufferAttribute(mowGreen, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: !world.lane,
    map: getGrainTexture(),
  });
  // Night golf: after dark the turf gives back its own colour, the mown grass most
  const wetnessUniform = { value: 0 };
  material.customProgramCacheKey = () => world.lane ? 'terrain-lane-v5' : 'terrain-tee-v4';
  material.onBeforeCompile = (shader) => {
    // Align the mown rectangle with the opening shot.
    const opening = spec.path[1];
    const axis = new THREE.Vector2(opening.x - world.tee.x, opening.z - world.tee.z).normalize();
    shader.uniforms.uMineralRough = { value: ['snow', 'volcano', 'desert', 'cave'].includes(biome.id) ? 1 : 0 };
    shader.uniforms.uTeeAxis = { value: axis };
    shader.uniforms.uTeeOrigin = { value: new THREE.Vector2(world.tee.x, world.tee.z) };
    if (world.lane) shader.uniforms.uLaneFelt = { value: palette.green.clone().lerp(palette.fringe, .22) };
    shader.uniforms.uTeeColor = { value: palette.tee };
    shader.uniforms.uWetness = wetnessUniform;
    shader.uniforms.uTeeBlend = { value: world.lane ? 0 : ['cave', 'volcano', 'autumn', 'snow'].includes(biome.id) ? .28 : .50 };
    shader.uniforms.uGlow = terrainGlow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uTeeOrigin;\nvarying vec2 vTee;\nattribute float aCollarDistance;\nvarying float vCollarDistance;\nattribute float aSand;\nvarying float vSand;\nattribute vec3 aMow;\nattribute vec2 aMowGreen;\nvarying vec3 vMow;\nvarying vec2 vMowGreen;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCollarDistance = aCollarDistance; vTee = position.xz - uTeeOrigin; vSand = aSand; vMow = aMow; vMowGreen = aMowGreen;');
    if (world.lane) shader.fragmentShader = 'uniform vec3 uLaneFelt;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTee;\nvarying float vCollarDistance;\nuniform vec2 uTeeAxis;\nuniform vec3 uTeeColor;\nuniform float uTeeBlend;\nuniform float uMineralRough;\nuniform float uWetness;\nvarying float vSand;\nuniform float uGlow;\nvarying vec3 vMow;\nvarying vec2 vMowGreen;')
      .replace('#include <map_fragment>', 'vec3 marks = texture2D(map, vMapUv).rgb;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Mow lines: a square wave, softened by its own screen-space width so
        // distant stripes blend instead of shimmering
        float behind = -dot(vTee, uTeeAxis);
        float side = abs(dot(vTee, vec2(-uTeeAxis.y, uTeeAxis.x)));
        vec2 corner = vec2(side - 2.7, abs(behind - 3.2) - 5.0);
        float boundary = length(max(corner, 0.)) + min(max(corner.x, corner.y), 0.) - .6;
        float pigment = texture2D(map, vMapUv * .215 + vec2(.31, .73)).b - .5;
        float tee = 1. - smoothstep(-.42, .64, boundary + pigment * .65);
        diffuseColor.rgb = mix(diffuseColor.rgb, uTeeColor, tee * uTeeBlend);
        ${world.lane ? `float feltAA = max(.025, fwidth(vCollarDistance));
        float felt = 1. - smoothstep(.14 - feltAA, .14 + feltAA, vCollarDistance);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLaneFelt, felt);` : ''}
        float clipped = max(max(vMow.y, vMow.z), tee * step(.01, uTeeBlend));
        float mineral = max(vSand, uMineralRough * (1. - clipped));
        float brush = mix(marks.r - .47, marks.g - .49, mineral);
        diffuseColor.rgb *= .94 + brush * mix(.46, .20, clipped);
        diffuseColor.rgb *= vec3(1.) + (marks.b - .5) * vec3(.14, .085, .035)
          + pigment * vec3(.24, .13, .045) * (1. - .6 * clipped);
        float rim = 1.0 - smoothstep(.03, .27 + fwidth(vSand), abs(vSand - .55 + pigment * .16));
        diffuseColor.rgb *= 1.0 - .14 * rim;
        float aa = max(.08, .5 * fwidth(vCollarDistance));
        float collar = smoothstep(-aa, aa, vCollarDistance) - smoothstep(1.0-aa, 1.0+aa, vCollarDistance);
        diffuseColor.rgb *= 1.0 - .24 * collar;
        float sw = clamp(sin(3.14159 * vMow.x) / max(fwidth(vMow.x) * 3.2, 0.02), -1.0, 1.0);
        float gu = clamp(sin(3.14159 * vMowGreen.x) / max(fwidth(vMowGreen.x) * 3.2, 0.02), -1.0, 1.0);
        float gv = clamp(sin(3.14159 * vMowGreen.y) / max(fwidth(vMowGreen.y) * 3.2, 0.02), -1.0, 1.0);
        // Preserve broad mowing bands down the fairway; suppress subpixel patterns at the horizon.
        float fairwayDetail = 1. - smoothstep(.35, 1., fwidth(vMow.x));
        float greenDetail = 1. - smoothstep(.35, 1., max(fwidth(vMowGreen.x), fwidth(vMowGreen.y)));
        diffuseColor.rgb *= 1.0 + sw * 0.115 * fairwayDetail * vMow.y + gu * gv * greenDetail * ${world.lane ? '0.035' : '0.07'} * vMow.z;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float lawn = smoothstep(0.0, 0.22, vColor.g - max(vColor.r, vColor.b));
        float wet = uWetness * lawn;
        diffuseColor.rgb *= mix(vec3(1.), vec3(.77,.86,.81), wet);
        float grazing = 1. - abs(dot(normal, normalize(vViewPosition)));
        float grain = smoothstep(.55,.80,marks.r);
        totalEmissiveRadiance += lawn * (.008 * grain + wet * grazing * grazing * .045) * vec3(.72,.89,1.);
        totalEmissiveRadiance += vColor.rgb * vec3(0.75, 1.15, 0.95) * uGlow * (0.3 + 0.9 * lawn);`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  mesh.userData.heightAt = world.heightAt;
  mesh.userData.wetnessUniform = wetnessUniform;

  // Apron: carries the rough colour out past the tile edge into the fog
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: coastal ? 0x438fa3 : deepRough.clone().lerp(palette.rough, 0.2) }),
  );
  // Always under the lowest ground on the tile: a gorge or a deep pond bed
  // that dipped below it was drawn as a flat dark sheet
  let lowest = Infinity;
  for (let i = 0; i < heights.length; i++) if (heights[i] < lowest) lowest = heights[i];
  apron.position.y = Math.min(biome.base - biome.amp1 - 0.6, lowest - 1.5);
  mesh.add(apron);
  if (world.lane) mesh.add(buildLaneCurb(world));

  return mesh;
}
