import * as THREE from 'three';
import { pathInfo, pointAlongPath } from '../course/shapes.js';
import { BALL_R } from '../core/ballSim.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';

/**
 * Shot feedback: the aim arc and landing ring, the putt line and slope beads,
 * the ball trail, and one pooled particle system for every puff, splash and
 * confetti burst in the game.
 */

// --- Fat polylines (aim arc, putt line, trail) --------------------------------

class Ribbon {
  constructor(scene, { color, width, dashed = false, opacity = 1, depthTest = true, vertexColors = false }) {
    this.material = new LineMaterial({
      color, linewidth: width, transparent: true, opacity, dashed, vertexColors,
      dashSize: 2.2, gapSize: 1.6, depthTest, depthWrite: false,
    });
    if (dashed) {
      this.material.onBeforeCompile = shader => {
        shader.vertexShader = 'attribute vec2 aimAlpha; varying float vAimAlpha;\n' + shader.vertexShader
          .replace('void main() {', 'void main() { vAimAlpha = position.y < .5 ? aimAlpha.x : aimAlpha.y;');
        shader.fragmentShader = 'varying float vAimAlpha;\n' + shader.fragmentShader
          .replace('vec4( diffuseColor.rgb, alpha )', 'vec4( diffuseColor.rgb, alpha * vAimAlpha )');
      };
    }
    this.dashed = dashed;
    this.vertexColors = vertexColors;
    this.capacity = 0;
    this.geometry = null;
    this.line = new Line2(new LineGeometry(), this.material);
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.line.renderOrder = 5;
    this._alloc(192);
    scene.add(this.line);
  }

  _alloc(cap) {
    if (this.geometry) this.geometry.dispose();
    const g = new LineGeometry();
    const pos = new Float32Array(cap * 6);
    const posBuf = new THREE.InstancedInterleavedBuffer(pos, 6, 1);
    g.setAttribute('instanceStart', new THREE.InterleavedBufferAttribute(posBuf, 3, 0));
    g.setAttribute('instanceEnd', new THREE.InterleavedBufferAttribute(posBuf, 3, 3));
    this.pos = pos;
    this.posBuf = posBuf;
    if (this.vertexColors) {
      const col = new Float32Array(cap * 6);
      const colBuf = new THREE.InstancedInterleavedBuffer(col, 6, 1);
      g.setAttribute('instanceColorStart', new THREE.InterleavedBufferAttribute(colBuf, 3, 0));
      g.setAttribute('instanceColorEnd', new THREE.InterleavedBufferAttribute(colBuf, 3, 3));
      this.col = col;
      this.colBuf = colBuf;
    }
    if (this.dashed) {
      this.aimAlpha = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
      g.setAttribute('aimAlpha', this.aimAlpha);
      const dist = new Float32Array(cap * 2);
      const distBuf = new THREE.InstancedInterleavedBuffer(dist, 2, 1);
      g.setAttribute('instanceDistanceStart', new THREE.InterleavedBufferAttribute(distBuf, 1, 0));
      g.setAttribute('instanceDistanceEnd', new THREE.InterleavedBufferAttribute(distBuf, 1, 1));
      this.dist = dist;
      this.distBuf = distBuf;
    }
    g.instanceCount = 0;
    this.capacity = cap;
    this.geometry = g;
    this.line.geometry = g;
  }

  /** points: flat [x, y, z, ...]; colors optional flat [r, g, b, ...]. */
  set(points, colors, lift = 0) {
    const segs = (points.length / 3) - 1;
    if (segs < 1) { this.line.visible = false; return; }
    if (segs > this.capacity) this._alloc(Math.max(segs, this.capacity * 2));
    const pos = this.pos;
    for (let i = 0; i < segs; i++) {
      const p = i * 3, o = i * 6;
      pos[o] = points[p]; pos[o + 1] = points[p + 1] + lift; pos[o + 2] = points[p + 2];
      pos[o + 3] = points[p + 3]; pos[o + 4] = points[p + 4] + lift; pos[o + 5] = points[p + 5];
    }
    this.posBuf.needsUpdate = true;
    if (colors && this.col) {
      const col = this.col;
      for (let i = 0; i < segs; i++) {
        const p = i * 3, o = i * 6;
        col[o] = colors[p]; col[o + 1] = colors[p + 1]; col[o + 2] = colors[p + 2];
        col[o + 3] = colors[p + 3]; col[o + 4] = colors[p + 4]; col[o + 5] = colors[p + 5];
      }
      this.colBuf.needsUpdate = true;
    }
    if (this.dashed && this.dist) {
      const dist = this.dist;
      let acc = 0;
      for (let i = 0; i < segs; i++) {
        const o = i * 6;
        dist[i * 2] = acc;
        acc += Math.hypot(pos[o + 3] - pos[o], pos[o + 4] - pos[o + 1], pos[o + 5] - pos[o + 2]);
        dist[i * 2 + 1] = acc;
      }
      let startAlpha = 1;
      for (let i = 0; i < segs; i++) {
        const progress = dist[i * 2 + 1] / Math.max(acc, .001);
        const endAlpha = 1 - .5 * THREE.MathUtils.smoothstep(progress, .35, .65);
        this.aimAlpha.setXY(i, startAlpha, endAlpha);
        startAlpha = endAlpha;
      }
      this.aimAlpha.needsUpdate = true;
      this.distBuf.needsUpdate = true;
    }
    this.geometry.instanceCount = segs;
    this.line.visible = true;
  }

  hide() { this.line.visible = false; }

  resize(w, h) { this.material.resolution.set(w, h); }
}

// --- Comet trail -----------------------------------------------------------------

const COMET_MAX = 72;

/**
 * The ball's trail: a camera-facing ribbon that is widest and brightest at
 * the ball and tapers to nothing behind it. Points age out by time, so the
 * tail shortens by itself when the ball slows and is gone when it stops.
 * It is fed the position the ball is DRAWN at, every frame, so the head of
 * the trail is always exactly on the ball from any camera.
 */
class Comet {
  constructor(scene) {
    this.samples = Array.from({ length: COMET_MAX }, () => ({ x: 0, y: 0, z: 0, t: 0 }));
    this.sampleCursor = 0;
    this.pts = [];           // { x, y, z, t }
    this.color = new THREE.Color(0xffffff);
    this.live = false;
    this.pos = new Float32Array(COMET_MAX * 2 * 3);
    this.col = new Float32Array(COMET_MAX * 2 * 4);
    this.edge = new Float32Array(COMET_MAX * 2);
    const index = [];
    for (let i = 0; i < COMET_MAX - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      this.edge[a] = -1; this.edge[a + 1] = 1;
    }
    this.edge[(COMET_MAX - 1) * 2] = -1; this.edge[(COMET_MAX - 1) * 2 + 1] = 1;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4));
    geometry.setAttribute('aEdge', new THREE.BufferAttribute(this.edge, 1));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec4 aColor;
        attribute float aEdge;
        varying vec4 vColor;
        varying float vEdge;
        void main() {
          vColor = aColor; vEdge = aEdge;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec4 vColor;
        varying float vEdge;
        void main() {
          // Soft across its width: a hot core with feathered edges
          float soft = 1.0 - smoothstep(0.35, 1.0, abs(vEdge));
          gl_FragColor = vec4(vColor.rgb, vColor.a * soft);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this._t = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  begin(color, boosted = false) {
    this.pts.length = 0;
    this.color.set(color);
    this.boosted = boosted || color === 0xffd84a;
    if (this.boosted) this.color.setHex(0xffce59);
    this.live = true;
  }



  /**
   * @param {THREE.Vector3} head  where the ball is drawn this frame
   * @param {number} time  game clock
   * @param {THREE.Camera} camera
   * @param {number} radius  drawn radius of the ball
   * @param {number} life  seconds a point lasts
   * @param {number} strength  0..1 overall brightness (fades with speed)
   */
  update(head, time, camera, radius, life, strength) {
    const pts = this.pts;
    if (this.live && strength > 0.02) {
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(head.x - last.x, head.y - last.y, head.z - last.z) > radius * 0.3) {
        if (pts.length === COMET_MAX) pts.shift();
        const sample = this.samples[this.sampleCursor];
        this.sampleCursor = (this.sampleCursor + 1) % COMET_MAX;
        sample.x = head.x; sample.y = head.y; sample.z = head.z; sample.t = time;
        pts.push(sample);
      } else {
        last.t = time;
      }
    }
    while (pts.length && time - pts[0].t > life) pts.shift();
    const n = pts.length;
    if (n < 2) { this.mesh.visible = false; return; }

    const cam = camera.position;
    const headDist = Math.hypot(cam.x - head.x, cam.y - head.y, cam.z - head.z) || 1;
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      // Stand the ribbon up to face the camera
      this._t.set(b.x - a.x, b.y - a.y, b.z - a.z);
      this._v.set(cam.x - p.x, cam.y - p.y, cam.z - p.z);
      const dist = this._v.length() || 1;
      this._s.crossVectors(this._t, this._v);
      if (this._s.lengthSq() < 1e-10) this._s.set(1, 0, 0); else this._s.normalize();
      const age = Math.min(1, (time - p.t) / life);       // 0 at the ball, 1 at the tail
      // Width matches the ball on screen at the head, then tapers
      const half = radius * (this.boosted ? 1.12 : 0.85) * (dist / headDist) * Math.pow(1 - age, 0.75);
      const o = i * 6;
      this.pos[o] = p.x - this._s.x * half; this.pos[o + 1] = p.y - this._s.y * half; this.pos[o + 2] = p.z - this._s.z * half;
      this.pos[o + 3] = p.x + this._s.x * half; this.pos[o + 4] = p.y + this._s.y * half; this.pos[o + 5] = p.z + this._s.z * half;
      const alpha = Math.pow(1 - age, 1.6) * (this.boosted ? 1 : 0.8) * strength;
      for (let k = 0; k < 2; k++) {
        const c = (i * 2 + k) * 4;
        this.col[c] = this.color.r; this.col[c + 1] = this.color.g; this.col[c + 2] = this.color.b; this.col[c + 3] = alpha;
      }
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.setDrawRange(0, (n - 1) * 6);
    this.mesh.visible = true;
  }

  hide() { this.pts.length = 0; this.live = false; this.mesh.visible = false; }
}

// --- Particles -------------------------------------------------------------------

const MAX_PARTICLES = 420;

class Particles {
  constructor(scene) {
    this.pos = new Float32Array(MAX_PARTICLES * 3);
    this.col = new Float32Array(MAX_PARTICLES * 3);
    this.size = new Float32Array(MAX_PARTICLES);
    this.vel = new Float32Array(MAX_PARTICLES * 3);
    this.life = new Float32Array(MAX_PARTICLES);
    this.maxLife = new Float32Array(MAX_PARTICLES);
    this.baseSize = new Float32Array(MAX_PARTICLES);
    this.gravity = new Float32Array(MAX_PARTICLES);
    this.cursor = 0;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */`
        attribute float size;
        attribute vec3 color;
        varying vec3 vColor;
        uniform float uScale;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / max(0.5, -mv.z);
          gl_Position = size > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vColor;
        void main() {
          // Soft round specks with a brighter heart, rather than hard discs
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          gl_FragColor = vec4(min(vColor * (1.0 + 0.3 * smoothstep(0.3, 0.0, d)), 1.0), smoothstep(0.5, 0.34, d));
        }`,
    });
    this.material = material;
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, color, size, life, gravity = 9) {
    this.points.visible = true;
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.baseSize[i] = size;
    this.life[i] = this.maxLife[i] = life;
    this.gravity[i] = gravity;
  }

  update(dt) {
    if (!this.points.visible) return;
    let live = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i] <= 0) { this.size[i] = 0; continue; }
      this.life[i] -= dt;
      if (this.life[i] > 0) live++;
      this.vel[i * 3 + 1] -= this.gravity[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      this.size[i] = this.baseSize[i] * Math.min(1, t * 2.5);
    }
    this.points.visible = live > 0;
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.size.needsUpdate = true;
  }
}

// --- Slope beads (green reading aid) -----------------------------------------------

const MAX_BEADS = 260;

// Confetti: little paper rectangles that tumble and flutter down, rather
// than round blobs. One instanced mesh, double-sided, shaded by its tilt.
const PAPER_MAX = 160;
class Paper {
  constructor(scene) {
    const geo = new THREE.PlaneGeometry(0.07, 0.04);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), PAPER_MAX);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.bits = Array.from({ length: PAPER_MAX }, () => ({}));
    this.used = 0;
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.mesh.setColorAt(0, this.color);
  }

  burst(x, y, z, n) {
    this.used = Math.min(PAPER_MAX, n);
    for (let i = 0; i < this.used; i++) {
      const b = this.bits[i];
      const a = Math.random() * Math.PI * 2, s = 0.5 + Math.random() * 2.2;
      b.x = x; b.y = y + 0.15; b.z = z;
      b.vx = Math.cos(a) * s; b.vy = 3.5 + Math.random() * 4; b.vz = Math.sin(a) * s;
      b.rx = Math.random() * 6; b.ry = Math.random() * 6;
      b.wx = (Math.random() - 0.5) * 16; b.wy = (Math.random() - 0.5) * 10;
      b.sway = Math.random() * 6; b.life = 2.6 + Math.random() * 1.4;
      b.hex = CONFETTI[i % CONFETTI.length];
    }
  }

  update(dt) {
    const { bits, mesh, dummy: d } = this;
    let n = 0;
    for (let i = 0; i < this.used; i++) {
      const b = bits[i];
      b.life -= dt;
      if (b.life <= 0) continue;
      b.vy -= 6 * dt;
      // Paper falls slowly: strong drag, and a sideways flutter on the way down
      const drag = Math.exp(-dt * (b.vy < 0 ? 3.2 : 1.2));
      b.vx *= drag; b.vz *= drag; b.vy = Math.max(b.vy * (b.vy < 0 ? drag : 1), -1.6);
      b.sway += dt * 5;
      b.x += (b.vx + Math.sin(b.sway) * 0.5) * dt; b.y += b.vy * dt; b.z += (b.vz + Math.cos(b.sway * 0.8) * 0.5) * dt;
      b.rx += b.wx * dt; b.ry += b.wy * dt;
      d.position.set(b.x, b.y, b.z);
      d.rotation.set(b.rx, b.ry, 0);
      d.scale.setScalar(Math.min(1, b.life * 2));
      d.updateMatrix();
      mesh.setMatrixAt(n, d.matrix);
      // Catches the light as it turns
      this.color.setHex(b.hex).multiplyScalar(0.7 + 0.3 * Math.abs(Math.cos(b.rx)));
      mesh.setColorAt(n, this.color);
      n++;
    }
    mesh.count = n;
    if (!n) this.used = 0;
    if (n) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

class SlopeBeads {
  constructor(scene) {
    // Layer two tapered V strokes in one instanced draw, both pointing along +Z.
    const positions = [], colors = [], wingCoords = [];
    const stroke = (width, tip, wingTip, depth, height, hex) => {
      const color = new THREE.Color(hex);
      for (const side of [-1, 1]) {
        for (const [u, v] of [[0, 1], [1, 1], [1, 0], [0, 1], [1, 0], [0, 0]]) {
          positions.push(side * width * u, height, (u ? wingTip : tip) - (1 - v) * depth);
          wingCoords.push(u, v);
          colors.push(color.r, color.g, color.b);
        }
      }
    };
    stroke(.17, .0525, -.0085, .044, 0, 0x0a2e1f);
    stroke(.153, .045, -.010, .027, .003, 0xfffbe8);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('wingCoord', new THREE.Float32BufferAttribute(wingCoords, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide, depthWrite: false,
      transparent: true, opacity: .94, toneMapped: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), MAX_BEADS);
    this.ballCup = new THREE.Vector4();
    this.laneRead = { value: false };
    const viewport = new THREE.Vector2();
    this.mesh.onBeforeRender = renderer => { renderer.getSize(viewport); };
    // Contract each chevron about its center as the putting camera approaches.
    this.mesh.material.onBeforeCompile = shader => {
      shader.uniforms.ballCup = { value: this.ballCup };
      shader.uniforms.laneRead = this.laneRead;
      shader.uniforms.greenViewport = { value: viewport };
      shader.vertexShader = shader.vertexShader.replace('#include <common>',
        '#include <common>\nattribute vec2 wingCoord; uniform vec4 ballCup; uniform vec2 greenViewport; uniform bool laneRead; varying float vClearanceAlpha;\nvarying vec2 vWing;'
      ).replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vWing = wingCoord;
        vec3 eyeCenter = (modelViewMatrix * instanceMatrix[3]).xyz;
        float eyeDistance = length(eyeCenter);
        vec3 eyeNormal = normalize(mat3(modelViewMatrix) * instanceMatrix[1].xyz);
        float incidence = abs(dot(eyeNormal, eyeCenter)) / max(eyeDistance, .0001);
        vec2 center = instanceMatrix[3].xz;
        vClearanceAlpha = smoothstep(.22, .55, distance(center, ballCup.xy))
                        * smoothstep(.23, .40, distance(center, ballCup.zw));
        float grazing = 1.0 - smoothstep(.05, .5, incidence);
        transformed.x *= 1.0 + .17 * grazing;
        transformed.z *= 1.0 + .20 * grazing;
        transformed *= clamp(-eyeCenter.z / 4.5, .94, 1.0);
      `);
      // Give the near and distant strokes a readable screen-space weight at grazing angles.
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        vec4 alongZ = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(0., 0., 1., 0.);
        vec4 origin = projectionMatrix * vec4(eyeCenter, 1.0);
        vec2 screenZ = (alongZ.xy - origin.xy * alongZ.w / origin.w) * greenViewport / origin.w;
        float highlight = step(.001, position.y);
        vec2 heading = screenZ / max(length(screenZ), .0001);
        vec2 across = vec2(-heading.y, heading.x);
        float radius = clamp(90.0 / max(eyeDistance, 1.0), 6.0, 10.0);
        float width = radius * mix(1.0, .82, highlight);
        float tip = radius * mix(.84, .59, highlight);
        float tail = radius * mix(-.10, -.12, highlight);
        float thickness = mix(5.6, 2.55, highlight);
        vec2 glyph = across * sign(position.x) * wingCoord.x * width
                   + heading * (mix(tip, tail, wingCoord.x) - (1.0 - wingCoord.y) * thickness);
        if (laneRead) {
          // Both wings form a single screen-facing rectangle for the filled arrow.
          float size = clamp(greenViewport.y / 600., .74, 1.);
          glyph = (across * sign(position.x) * wingCoord.x * 7.5
                + heading * (wingCoord.y - .5) * 18.) * size * (1. - highlight);
        }
        // Use the anchored center depth across the glyph. A projected wing's
        // old perspective depth can otherwise clip its highlight into the turf.
        gl_Position = origin;
        if (laneRead) gl_Position.z -= .00004 * origin.w;
        gl_Position.xy += glyph * 2.0 / max(greenViewport, vec2(1.0)) * origin.w;
      `);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
        '#include <common>\nuniform bool laneRead; varying float vClearanceAlpha; varying vec2 vWing;'
      ).replace('#include <color_fragment>', `
        #include <color_fragment>
        if (laneRead) {
          vec2 p = vec2(vWing.x * 7.5, (vWing.y - .5) * 18.);
          float head = max(-.5 - p.y, (p.x + .74 * (p.y - 7.)) * .8);
          float stem = max(p.x - 1.65, max(-6.4 - p.y, p.y - 1.));
          float edge = min(head, stem);
          diffuseColor.rgb = mix(vec3(.014, .085, .065), vec3(.9, .98, .83), smoothstep(-.5, .35, edge));
          diffuseColor.a *= vClearanceAlpha * (1. - smoothstep(.55, 1.45, edge));
        } else {
          // Feather the three exposed wing edges, leaving the center join solid.
          vec2 pixel = max(fwidth(vWing), vec2(.0001));
          float edge = min((1.0 - vWing.x) / pixel.x, min(vWing.y, 1.0 - vWing.y) / pixel.y);
          diffuseColor.a *= vClearanceAlpha * smoothstep(-.3, .65, edge);
        }
      `);
    };
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
    this.beads = [];
    this.normal = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.basis = new THREE.Matrix4();
    this.dummy = new THREE.Object3D();
  }

  /** Lay beads over the green between the ball and the cup. */
  layout(world, ball) {
    this.beads.length = 0;
    const cup = world.cup;
    this.ballCup.set(ball.x, ball.z, cup.x, cup.z);
    this.laneRead.value = !!world.lane;
    if (world.lane) this.layoutLane(world, ball);
    else this.layoutGreen(world, ball);
    this.mesh.count = this.beads.length;
    this.world = world;
    this.mesh.visible = this.beads.length > 0;
  }

  layoutLane(world, ball) {
    // Read the felt along the route the ball can take around the bends.
    // Keep the whole drift inside the rails. The ordinary table tilt is 0.4%.
    const { pts, side } = world.lane;
    const start = pathInfo(pts, ball.x, ball.z).along;
    const end = pathInfo(pts, world.cup.x, world.cup.z).along;
    const g = [0, 0], offset = side * .26;
    let best = null, first = 0, prevAlong = 0, prevAcross = 0;
    for (let row = Math.ceil(Math.min(start, end)); row <= Math.max(start, end); row++) {
      const p = pointAlongPath(pts, row);
      const x = p.x - p.dirZ * offset, z = p.z + p.dirX * offset;
      world.gradAt(x, z, g);
      const slope = Math.hypot(g[0], g[1]);
      if (slope < .018) { best = null; continue; }
      const along = g[0] * p.dirX + g[1] * p.dirZ, across = -g[0] * p.dirZ + g[1] * p.dirX;
      // One arrow on each face of the hump also reads at phone landscape scale.
      // Compare in the local lane frame so a bend does not split a continuous grade.
      if (!best || along * prevAlong + across * prevAcross <= 0 || row - first >= 10) {
        best = { slope: 0, span: .85, phase: (row * .37) % 1 };
        this.beads.push(best);
        first = row;
      }
      if (slope > best.slope) Object.assign(best, { x, z, slope, dx: -g[0] / slope, dz: -g[1] / slope });
      prevAlong = along;
      prevAcross = across;
    }
  }

  layoutGreen(world, ball) {
    const cup = world.cup;
    const dx = cup.x - ball.x, dz = cup.z - ball.z;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len;
    const step = len > 16 ? 1.85 : 1.45;
    const halfWide = Math.min(7, 3.5 + len * 0.18);
    const g = [0, 0];
    for (let a = -0.35; a <= len + 4 && this.beads.length < MAX_BEADS; a += step) {
      for (let s = -halfWide; s <= halfWide && this.beads.length < MAX_BEADS; s += step) {
        const x = ball.x + ux * a - uz * s, z = ball.z + uz * a + ux * s;
        const surface = world.surfaceAt(x, z);
        if (surface !== 'green' && surface !== 'fringe') continue;
        world.gradAt(x, z, g);
        const slope = Math.hypot(g[0], g[1]);
        const phase = THREE.MathUtils.euclideanModulo(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453, 1);
        const strength = THREE.MathUtils.smoothstep(slope, 0, 0.06);
        // Keep a continuous row along the putt even on a gently breaking green.
        const corridor = Math.abs(s) <= step / 2 && a >= 0 && a <= len;
        if (slope < .006 || (!corridor && phase > .28 + .72 * strength)) continue;
        this.beads.push({
          x, z, slope,
          // Downhill direction
          dx: -g[0] / slope,
          dz: -g[1] / slope,
          phase: (phase * 17) % 1,
          span: step,
        });
      }
    }
  }

  update(time) {
    if (!this.mesh.visible) return;
    const d = this.dummy;
    for (let i = 0; i < this.beads.length; i++) {
      const b = this.beads[i];
      // Higher grades move the chevrons downhill faster.
      const speed = this.world.lane ? Math.min(.6, .22 + b.slope * 2.5) : .25 + b.slope * 26;
      const t = ((time * speed + Math.abs(b.phase) * b.span) % b.span) - b.span / 2;
      const x = b.x + b.dx * t, z = b.z + b.dz * t;
      const { heightAt } = this.world;
      const h = .1;
      const gx = (heightAt(x + h, z) - heightAt(x - h, z)) / (2 * h);
      const gz = (heightAt(x, z + h) - heightAt(x, z - h)) / (2 * h);
      const up = this.normal.set(-gx, 1, -gz).normalize();
      const forward = this.forward.set(-gx, 0, -gz);
      if (forward.lengthSq() < 1e-10) forward.set(b.dx, 0, b.dz);
      forward.projectOnPlane(up).normalize();
      // Local +Z points to the tip of the V.
      this.right.crossVectors(up, forward);
      d.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.right, up, forward));
      d.position.set(x, heightAt(x, z) + (this.world.lane ? .10 : .05), z);
      const fade = 1 - Math.abs(t) / (b.span / 2);
      d.scale.setScalar(.95 + .05 * fade);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  hide() { this.mesh.visible = false; }
}

// Each shape has a bounded pool. Simulation slots survive bursts and live
// transforms are packed at the front of the instance buffer for drawing.
class ShapePool {
  constructor(scene, geometry, capacity, opacity = 1) {
    const material = new THREE.MeshBasicMaterial({ transparent: opacity < 1, opacity, depthWrite: opacity === 1 });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.Color();
    this.mesh.setColorAt(0, this.color);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.slots = Array.from({ length: capacity }, () => ({ life: 0, color: new THREE.Color() }));
    this.cursor = 0;
    this.active = false;
    this.pose = new THREE.Object3D();
  }

  emit(x, y, z, vx, vy, vz, size, color, life, gravity, bounce = false) {
    const p = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;
    this.active = true;
    p.x = x; p.y = y; p.z = z; p.floor = y;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = life; p.size = size; p.gravity = gravity; p.bounce = bounce;
    p.color.set(color);
    p.angle = Math.random() * 6.28;
    p.spin = (Math.random() - 0.5) * 10;
  }

  update(dt) {
    if (!this.active) return;
    let count = 0;
    const d = this.pose;
    for (let i = 0; i < this.slots.length; i++) {
      const p = this.slots[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= dt * p.gravity;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.bounce && p.y < p.floor) {
        p.y = p.floor; p.vy *= -0.32; p.vx *= 0.68; p.vz *= 0.68;
      }
      p.angle += p.spin * dt;
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(Math.sin(p.angle) * 0.45, p.angle, Math.cos(p.angle) * 0.35);
      if (this.alignVelocity) d.quaternion.setFromUnitVectors(this.up, this.direction.set(p.vx, p.vy, p.vz).normalize());
      d.scale.setScalar(p.size * Math.min(1, p.life * 4));
      d.updateMatrix();
      this.mesh.setMatrixAt(count, d.matrix);
      this.mesh.setColorAt(count++, p.color);
    }
    this.active = count > 0;
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

function heartGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.65);
  shape.bezierCurveTo(-1.3, 0.1, -0.65, 1, 0, 0.42);
  shape.bezierCurveTo(0.65, 1, 1.3, 0.1, 0, -0.65);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false, curveSegments: 6 }).center();
}

function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, r = i % 2 ? 0.22 : 1;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }).center();
}

// --- Facade -----------------------------------------------------------------------

const SURFACE_PUFF = {
  fairway: 0x86c860, tee: 0x86c860, fringe: 0x9bd86a, green: 0xa9e66f,
  rough: 0x5a8f45, bunker: 0xf3e2b0, water: 0xcfefff,
};
const CONFETTI = [0xff4d6d, 0xffd23f, 0x3bceac, 0x4d9de0, 0xffffff, 0xff8c42];

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.puttColors = new Float32Array(193 * 3);
    this.aimOutline = new Ribbon(scene, { color: 0x13221c, width: 6, dashed: true, opacity: .90, depthTest: true });
    this.aimOutline.line.renderOrder = 4;
    this.aimArc = new Ribbon(scene, { color: 0xffdf91, width: 4.25, dashed: true, opacity: 0.92, depthTest: true });
    this.puttOutline = new Ribbon(scene, { color: 0x173b32, width: 6.5, opacity: .92 });
    this.puttOutline.line.renderOrder = 4;
    this.puttLine = new Ribbon(scene, { color: 0xffffff, width: 3.0, opacity: .98, vertexColors: true });
    this.puttLine.material.toneMapped = this.puttOutline.material.toneMapped = false;
    // After the landing: the bounce and roll to where the ball stops
    this.rollLine = new Ribbon(scene, { color: 0xffffff, width: 4, opacity: 0.7, depthTest: false });
    // Where the putt comes to rest: a ghost of the ball
    this.ghost = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false }));
    this.ghost.renderOrder = 5;
    this.ghost.visible = false;
    scene.add(this.ghost);
    this.comet = new Comet(scene);
    this.particles = new Particles(scene);
    this.paper = new Paper(scene);
    // Rings that spread on the water where something goes in
    this.chunks = new ShapePool(scene, new THREE.DodecahedronGeometry(1).scale(1, 0.5, 0.74), 96);
    this.blades = new ShapePool(scene, new THREE.ConeGeometry(0.24, 1.8, 3), 64);
    this.drops = new ShapePool(scene, new THREE.OctahedronGeometry(1).scale(0.65, 1.5, 0.65), 100, 0.72);
    this.stars = new ShapePool(scene, starGeometry(), 96);
    this.love = new ShapePool(scene, heartGeometry(), 32);
    this.strikes = new ShapePool(scene, new THREE.ConeGeometry(.17, 4.6, 5), 48, .82);
    this.strikes.mesh.material.toneMapped = false;
    this.strikes.alignVelocity = true;
    this.strikes.up = new THREE.Vector3(0, 1, 0);
    this.strikes.direction = new THREE.Vector3();
    this.pools = [this.strikes, this.chunks, this.blades, this.drops, this.stars, this.love];
    this.rippleCursor = 0;
    this.elapsed = 0;
    this.ripples = [];
    const rippleGeo = new THREE.RingGeometry(0.86, 1, 64, 4).rotateX(-Math.PI / 2);
    const ringColors = [];
    for (let row = 0; row <= 4; row++) {
      const alpha = [0, 0.4, 1, 0.4, 0][row];
      for (let column = 0; column <= 64; column++) ringColors.push(1, 1, 1, alpha);
    }
    rippleGeo.setAttribute('color', new THREE.Float32BufferAttribute(ringColors, 4));
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(rippleGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false;
      m.renderOrder = 3;
      m.userData = { t: 1, size: 1 };
      scene.add(m);
      this.ripples.push(m);
    }
    // The club peels a small asymmetric strip of turf along its swing path.
    // Vertex alpha softens the outer edge while the exposed soil holds its shape.
    const scarGeometry = new THREE.BufferGeometry();
    const scarPoints = [], scarColors = [];
    const perimeter = [[-.62,-.55],[-.38,-.9],[.48,-.63],[.93,-.15],[.72,.21],[.95,.37],[.2,.81],[-.48,.72],[-.9,.08]];
    for (let i = 0; i < perimeter.length; i++) {
      const a = perimeter[i], b = perimeter[(i + 1) % perimeter.length];
      scarPoints.push(0,0,0, a[0],0,a[1], b[0],0,b[1]);
      scarColors.push(.095,.048,.017,.96, .14,.10,.043,.05, .14,.10,.043,.05);
    }
    scarGeometry.setAttribute('position', new THREE.Float32BufferAttribute(scarPoints, 3));
    scarGeometry.setAttribute('color', new THREE.Float32BufferAttribute(scarColors, 4));
    this.scar = new THREE.Mesh(scarGeometry, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.scar.visible = false;
    scene.add(this.scar);
    this.beads = new SlopeBeads(scene);
    this.tmpColor = new THREE.Color();

    // Landing ring + beacon
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd176, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2), ringMat);
    this.ringDot = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16).rotateX(-Math.PI / 2), ringMat);
    this.halo = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 48).rotateX(-Math.PI / 2), ringMat.clone());
    this.halo.material.depthWrite = false;
    const rim = new THREE.Mesh(new THREE.RingGeometry(.74, 1.09, 40).rotateX(-Math.PI / 2), ringMat.clone());
    rim.material.color.setHex(0x13221c);
    rim.renderOrder = 3;
    this.ring.add(rim, this.ringDot, this.halo);
    // Beacon: a soft pillar of light so the landing spot reads from 200 yards
    const beamGeo = new THREE.CylinderGeometry(.045, .19, 9, 8, 1, true).translate(0, 4.5, 0);
    const beamColors = [];
    for (const height of beamGeo.attributes.uv.array.filter((_, i) => i % 2 === 1)) {
      beamColors.push(1, 1, 1, 1 - height);
    }
    beamGeo.setAttribute('color', new THREE.Float32BufferAttribute(beamColors, 4));
    this.beam = new THREE.Mesh(beamGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.36, vertexColors: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.ring.add(this.beam);
    this.ring.renderOrder = 4;
    this.ring.visible = false;
    scene.add(this.ring);
    this.aimMaterials = new Set([this.aimOutline.material, this.aimArc.material,
      this.rollLine.material, this.puttOutline.material, this.puttLine.material, this.ghost.material, this.beads.mesh.material]);
    this.ring.traverse(part => this.aimMaterials.add(part.material));
    this.aimOutline.line.position.y = this.aimArc.line.position.y = .08;

    this.ballContrast = new THREE.Mesh(new THREE.CircleGeometry(.16, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x16242b, transparent: true, opacity: .58, depthWrite: false }));
    this.ballContrast.visible = false;
    scene.add(this.ballContrast);

  }

  resize(w, h, pixelRatio) {
    this.aimOutline.resize(w, h);
    this.aimArc.resize(w, h);
    this.puttOutline.resize(w, h);
    this.puttLine.resize(w, h);
    this.rollLine.resize(w, h);
    this.particles.material.uniforms.uScale.value = h * pixelRatio * 0.9;
  }

  // Aim preview -------------------------------------------------------------
  setAimVisible(visible) {
    for (const material of this.aimMaterials) material.visible = visible;
  }

  /** pos is the simulation ball center at address. */
  setBallContrast(pos, enabled) {
    this.ballContrast.visible = enabled;
    if (enabled) this.ballContrast.position.set(pos.x, pos.y - BALL_R + .012, pos.z);
  }

  showAim(points, landX, landY, landZ, cameraDist, roll = null, rest = null) {
    let start = 3;
    const distance = i => Math.hypot(points[i] - points[0], points[i + 2] - points[2]);
    while (start < points.length && distance(start) < 1.4) start += 3;
    const arc = points.slice(start - 3);
    if (arc.length >= 6) {
      const previous = distance(start - 3);
      const t = (1.4 - previous) / (distance(start) - previous);
      for (let axis = 0; axis < 3; axis++) arc[axis] += (arc[axis + 3] - arc[axis]) * t;
    }
    this.aimOutline.set(arc);
    this.aimArc.set(arc);
    this.ring.position.set(landX, landY + 0.12, landZ);
    const scale = Math.max(1.2, cameraDist * .03);
    this.ring.scale.setScalar(scale);
    const width = 1 / Math.sqrt(scale);
    this.beam.scale.set(width, 1 / scale, width);
    this.ring.visible = true;
    // The roll-out, floated clear of the turf, and a ghost ball where it stops
    const far = rest && Math.hypot(rest.x - landX, rest.z - landZ) > 1.5;
    if (roll && roll.length >= 6 && far) {
      this.rollLine.set(roll, null, 0.1);
      this.ghost.visible = true;
      this.ghost.scale.setScalar(1);
      this.ghost.position.set(rest.x, roll[roll.length - 2] + 0.1, rest.z);
      this.ghost.material.color.setHex(rest.water ? 0x9ad8ff : 0xffffff);
    } else {
      this.rollLine.hide();
      this.ghost.visible = false;
    }
  }

  showPutt(points, holed, end, lane = false) {
    const n = points.length / 3;
    if (points.length > this.puttColors.length) this.puttColors = new Float32Array(points.length);
    const colors = this.puttColors;
    for (let i = 0; i < n; i++) {
      const t = i / Math.max(1, n - 1);
      // White at the ball, fading to gold (or green when the read drops)
      colors[i * 3] = holed ? 1 - t * 0.6 : 1;
      colors[i * 3 + 1] = holed ? 1 : (lane ? .76 - .17 * t : 1 - t * .18);
      colors[i * 3 + 2] = holed ? 1 - t * .5 : (lane ? .14 - .09 * t : 1 - t * .75);
    }
    // Floated clear of the turf so it never sinks into a bump between samples
    this.puttOutline.set(points, null, .025);
    this.puttLine.set(points, colors, .025);
    this.rollLine.hide();
    this.ghost.visible = !!end && !holed && n > 1;
    if (end) this.ghost.position.set(end.endX, points[points.length - 2] + 0.07, end.endZ);
    this.ghost.scale.setScalar(lane ? 2.4 : 1);
    this.ghost.material.color.setHex(lane ? 0xffc34d : 0xffffff);
  }

  hideAim() {
    this.aimOutline.hide();
    this.aimArc.hide();
    this.puttOutline.hide();
    this.puttLine.hide();
    this.rollLine.hide();
    this.ring.visible = false;
    this.ghost.visible = false;
  }

  // Trail --------------------------------------------------------------------
  startTrail(color, boosted = false) { this.comet.begin(color, boosted); }

  /** Retire the flight ribbon as soon as setup resumes. */
  endTrail() { this.clearTrail(); }

  /** Remove the trail at once (hole change, penalty drop). */
  clearTrail() { this.comet.hide(); }

  // Bursts -------------------------------------------------------------------
  puff(x, y, z, surface, strength = 1, firstContact = false) {
    if (firstContact) {
      const tint = surface === 'sand' ? 0xffdf91 : 0xf5ffc8;
      this._ringWave(x, y, z, .75 + strength * .8, tint, 0, 1.9);
    }
    const c = this.tmpColor.setHex(SURFACE_PUFF[surface] ?? 0xffffff);
    const n = Math.round(8 + strength * 10);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (0.6 + Math.random() * 1.8) * strength;
      this.particles.emit(x, y + 0.05, z, Math.cos(a) * s, 1.2 + Math.random() * 2.6 * strength, Math.sin(a) * s,
        c, 0.1 + Math.random() * 0.12, 0.45 + Math.random() * 0.4);
    }
  }

  _ringWave(x, y, z, size, color, delay = 0, rate = 0.7, luminous = false) {
    const r = this.ripples[this.rippleCursor];
    this.rippleCursor = (this.rippleCursor + 1) % this.ripples.length;
    r.position.set(x, y + 0.03, z);
    r.material.color.setHex(color);
    r.material.blending = luminous ? THREE.AdditiveBlending : THREE.NormalBlending;
    r.userData.opacity = luminous ? .46 : .75;
    r.userData.t = -delay; r.userData.size = size; r.userData.rate = rate;
    r.visible = false;
  }

  divot(x, y, z, dirX, dirZ, surfaceColor = 0x739e49, grade = 'good', power = 1, heightAt = null) {
    const len = Math.hypot(dirX, dirZ) || 1;
    const dx = dirX / len, dz = dirZ / len;
    // A clean face shears fine blades in a narrow fan. Heavy contact lifts
    // darker clods through a wider, slower spray.
    const clean = grade === 'pure' || grade === 'good';
    const force = .48 + .65 * THREE.MathUtils.clamp(power, 0, 1);
    const count = Math.round((clean ? 23 : 17) * force);
    y -= BALL_R;
    if (heightAt) {
      const scar = this.scar;
      const cx = x + dx * .18, cz = z + dz * .18;
      const h = .12;
      const gx = (heightAt(cx + h, cz) - heightAt(cx - h, cz)) / (2 * h);
      const gz = (heightAt(cx, cz + h) - heightAt(cx, cz - h)) / (2 * h);
      const normal = new THREE.Vector3(-gx, 1, -gz).normalize();
      const forward = new THREE.Vector3(dx, 0, dz).projectOnPlane(normal).normalize();
      const right = new THREE.Vector3().crossVectors(normal, forward);
      scar.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, normal, forward));
      scar.position.set(cx, heightAt(cx, cz) + .008, cz);
      scar.scale.set((clean ? .105 : .16) * force, 1, .32 * force);
      scar.material.opacity = 1;
      scar.visible = true;
    }
    for (let i = 0; i < count; i++) {
      const chunk = i < (clean ? 4 : 8);
      const forward = (.7 + Math.random() * (clean ? 3.3 : 2)) * force;
      const side = (Math.random() - .5) * (clean ? 1.45 : 3.1) * force;
      (chunk ? this.chunks : this.blades).emit(x + dx * .12, y + .012, z + dz * .12,
        dx * forward - dz * side, (.6 + Math.random() * 2.5) * force, dz * forward + dx * side,
        (chunk ? 0.033 : 0.063) * (0.6 + Math.random()), chunk ? 0x946d46 : (i % 2 ? surfaceColor : 0xacd960),
        0.85 + Math.random() * 0.5, 12, true);
    }
  }

  sandSpray(x, y, z, dirX, dirZ, power = 1) {
    const len = Math.hypot(dirX, dirZ) || 1;
    const k = 0.45 + Math.min(1, Math.max(0, power));
    for (let i = 0; i < 48; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 1.7;
      const vx = (dirX / len + Math.cos(a) * r) * k;
      const vz = (dirZ / len + Math.sin(a) * r) * k;
      const vy = (1 + Math.random() * 3.2) * k;
      if (i < 30) this.chunks.emit(x, y + 0.03, z, vx, vy, vz, 0.025 + Math.random() * 0.04,
        i % 2 ? 0xe1b868 : 0xffe4a9, 0.9, 10, true);
      else this.particles.emit(x, y + 0.04, z, vx, vy * 0.6, vz, this.tmpColor.setHex(0xefcf96),
        0.2 + Math.random() * 0.25, 0.45 + Math.random() * 0.35, 2);
    }
  }

  waterSplash(x, y, z, speed = 12) {
    const k = 0.55 + Math.min(1.25, Math.max(0, speed) / 24);
    for (let i = 0; i < 3; i++) this._ringWave(x, y, z, (2.2 + i * 0.9) * k, 0xf4fdff, i * 0.14);
    for (let i = 0; i < 42; i++) {
      const a = Math.random() * Math.PI * 2, r = (0.5 + Math.random() * 2.3) * k;
      this.drops.emit(x, y, z, Math.cos(a) * r, (2 + Math.random() * 4) * k, Math.sin(a) * r,
        0.05 + Math.random() * 0.08, i % 3 ? 0xc1edff : 0xffffff, 0.65 + Math.random() * 0.4, 11);
    }
  }

  splash(x, y, z) { this.waterSplash(x, y, z); }

  pureStrike(x, y, z, dirX, dirZ) {
    this._ringWave(x, y, z, 2.1, 0xffd982, 0, 2.8, true);
    this._ringWave(x, y, z, 1.85, 0xc8f2ca, 0.035, 2.6, true);
    const len = Math.hypot(dirX, dirZ) || 1;
    for (let i = 0; i < 14; i++) {
      const angle = (i / 13 - 0.5) * 1.85;
      const speed = 3.2 + Math.random() * 3.8;
      const forward = Math.cos(angle) * speed, side = Math.sin(angle) * speed;
      const offset = Math.sin(angle) * 0.14;
      this.strikes.emit(x - dirZ / len * offset, y, z + dirX / len * offset, (dirX * forward - dirZ * side) / len, 0.6 + Math.random() * 2,
        (dirZ * forward + dirX * side) / len, 0.06 + Math.random() * 0.11,
        i % 3 ? 0xffe07d : 0xfff7d6, 0.35 + Math.random() * 0.4, 3);
    }
  }

  wetSpray(x, y, z, vx, vz) {
    const k = Math.min(1, Math.hypot(vx, vz) / 18);
    for (let i = 0; i < 4 + k * 6; i++) {
      this.drops.emit(x, y + 0.04, z, vx * 0.08 + (Math.random() - 0.5) * 2,
        0.6 + Math.random() * (1 + k), vz * 0.08 + (Math.random() - 0.5) * 2,
        0.025 + Math.random() * 0.035, 0xd9f4ff, 0.3 + Math.random() * 0.22, 9);
    }
  }

  celebrate(x, y, z, style = 'birdie') {
    this._ringWave(x, y, z, style === 'par' ? 0.85 : 2.4, 0xffdc75, 0, 1.3);
    if (style === 'par') return;
    const count = style === 'birdie' ? 60 : style === 'eagle' ? 105 : PAPER_MAX;
    this.confetti(x, y, z, count);
    for (let i = 0; i < count / 3; i++) {
      this.stars.emit(x, y, z, (Math.random() - 0.5) * 2, 2 + Math.random() * 5,
        (Math.random() - 0.5) * 2, 0.06 + Math.random() * 0.08, 0xffdf71, 0.8 + Math.random(), 6);
    }
  }

  hearts(x, y, z, count = 6) {
    for (let i = 0; i < Math.min(count, this.love.slots.length); i++) {
      this.love.emit(x + (Math.random() - 0.5) * 0.25, y, z, (Math.random() - 0.5) * 0.65,
        0.55 + Math.random() * 0.6, (Math.random() - 0.5) * 0.65, 0.12 + Math.random() * 0.07,
        i % 2 ? 0xff749a : 0xff8776, 1.3 + Math.random() * 0.6, 0.15);
    }
  }

  treatCrumbs(x, y, z, count = 10) {
    for (let i = 0; i < Math.min(count, this.chunks.slots.length); i++) {
      this.chunks.emit(x, y, z, (Math.random() - 0.5) * 2, 0.6 + Math.random() * 1.5,
        (Math.random() - 0.5) * 2, 0.025 + Math.random() * 0.04, i % 2 ? 0xd89543 : 0xf6cd81, 0.55, 9);
    }
  }

  strikeFlash(x, y, z, gold) {
    const c = this.tmpColor.setHex(0xffffff);
    for (let i = 0; i < (gold ? 8 : 12); i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 2 + Math.random() * 4;
      if (gold) {
        this.strikes.emit(x, y, z, Math.cos(a) * s, Math.random() * 2, Math.sin(a) * s,
          .05, 0xffe7ab, .28, 2);
        continue;
      }
      this.particles.emit(x, y, z, Math.cos(a) * s, Math.random() * 3, Math.sin(a) * s,
        c, 0.08 + Math.random() * 0.1, 0.25 + Math.random() * 0.25, 2);
    }
  }

  confetti(x, y, z, amount = 90) { this.paper.burst(x, y, z, Math.min(amount, PAPER_MAX)); }

  dispose() {
    const objects = [this.scar, this.ballContrast, this.aimOutline.line, this.aimArc.line, this.puttOutline.line, this.puttLine.line, this.rollLine.line, this.ghost, this.comet.mesh,
      this.particles.points, this.paper.mesh, this.beads.mesh, this.ring, ...this.ripples,
      ...this.pools.map(pool => pool.mesh)];
    const geometries = new Set(), materials = new Set();
    for (const object of objects) {
      object.removeFromParent();
      object.traverse(child => {
        geometries.add(child.geometry);
        materials.add(child.material);
        if (child.isInstancedMesh) child.dispose();
      });
    }
    for (const geometry of geometries) geometry?.dispose();
    for (const material of materials) material?.dispose();
  }

  update(dt, time = this.elapsed + dt) {
    this.elapsed = time;
    if (this.scar.visible) {
      this.scar.material.opacity = Math.max(0, this.scar.material.opacity - dt * .55);
      this.scar.visible = this.scar.material.opacity > 0;
    }
    for (let i = 0; i < this.pools.length; i++) this.pools[i].update(dt);
    this.particles.update(dt);
    this.paper.update(dt);
    for (let i = 0; i < this.ripples.length; i++) {
      const r = this.ripples[i];
      const u = r.userData;
      if (u.t >= 1) { r.visible = false; continue; }
      u.t = Math.min(1, u.t + dt * u.rate);
      r.visible = u.t > 0;
      const k = Math.max(0, u.t);
      r.scale.setScalar((r.material.blending === THREE.AdditiveBlending ? .65 : .3) + k * u.size);
      r.material.opacity = r.userData.opacity * (1 - k) * (1 - k);
    }
    this.beads.update(time);
    if (this.ring.visible) {
      const pulse = 1 + Math.sin(time * 5) * 0.06;
      this.ringDot.scale.setScalar(pulse);
      const phase = (time * 0.85) % 1;
      this.halo.scale.setScalar(1.04 + phase * 0.36);
      this.halo.material.opacity = 0.36 * (1 - phase);
    }
  }
}
