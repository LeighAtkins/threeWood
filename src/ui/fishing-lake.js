import * as T from 'three';

const mat = (color) => new T.MeshStandardMaterial({ color, flatShading: true, roughness: 0.72 });
function mesh(parent, geometry, color, x, y, z) {
  const m = new T.Mesh(geometry, mat(color));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function oval(parent, color, x, y, z, sx, sy, sz) {
  const m = mesh(parent, new T.SphereGeometry(1, 16, 10), color, x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}
function pole(parent, a, b, radius, color, tip = radius) {
  const start = new T.Vector3(...a),
    end = new T.Vector3(...b);
  const delta = end.clone().sub(start);
  const m = mesh(parent, new T.CylinderGeometry(tip, radius, delta.length(), 8), color, 0, 0, 0);
  m.position.copy(start).lerp(end, 0.5);
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize());
  return m;
}
function fin(parent, points, color) {
  const shape = new T.Shape();
  points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  const m = mesh(
    parent,
    new T.ExtrudeGeometry(shape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelSize: 0.035,
      bevelThickness: 0.035,
      bevelSegments: 1,
    }),
    color,
    0,
    0,
    -0.05,
  );
  return m;
}
function trout(scene) {
  const g = new T.Group();
  scene.add(g);
  // Cross-sections run from the narrow tail stock to the snout.
  const profile = [
    [-1.02, 0.075, 0.055, 0.02],
    [-0.9, 0.1, 0.08, 0.015],
    [-0.64, 0.22, 0.15, 0],
    [-0.3, 0.34, 0.22, 0.015],
    [0.08, 0.38, 0.25, 0.025],
    [0.43, 0.345, 0.22, 0.035],
    [0.67, 0.27, 0.18, 0.045],
    [0.87, 0.17, 0.13, 0.05],
    [1.04, 0.075, 0.07, 0.045],
    [1.08, 0.018, 0.022, 0.035],
  ];
  const positions = [],
    uvs = [],
    indices = [];
  const sides = 32;
  for (let i = 0; i < profile.length; i++) {
    const [x, h, w, offset] = profile[i];
    for (let j = 0; j <= sides; j++) {
      const angle = (j / sides) * Math.PI * 2;
      positions.push(x, offset + h * Math.cos(angle), w * Math.sin(angle));
      uvs.push((x + 1.02) / 2.1, 1 - j / sides);
      if (i < profile.length - 1 && j < sides) {
        const n = i * (sides + 1) + j;
        indices.push(n, n + 1, n + sides + 1, n + 1, n + sides + 2, n + sides + 1);
      }
    }
  }
  const skin = document.createElement('canvas');
  skin.width = 512;
  skin.height = 256;
  const ctx = skin.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  for (const [height, color] of [
    [0, '#405f51'],
    [0.115, '#66816a'],
    [0.195, '#a8b799'],
    [0.235, '#c18a85'],
    [0.265, '#d7a399'],
    [0.32, '#cdd5bf'],
    [0.5, '#eee9ce'],
    [0.68, '#cdd5bf'],
    [0.735, '#d7a399'],
    [0.765, '#c18a85'],
    [0.805, '#a8b799'],
    [0.885, '#66816a'],
    [1, '#405f51'],
  ])
    gradient.addColorStop(height, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 256);
  let seed = 817;
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 620; i++) {
    const x = random() * 485,
      side = random() < 0.5,
      y = random() * (x > 392 ? 39 : 65);
    ctx.beginPath();
    ctx.ellipse(x, side ? y : 256 - y, 1 + random() * 1.95, 0.7 + random() * 1.2, random(), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40,58,48,.72)';
    ctx.fill();
  }
  // Gill plate and jaw on both flanks.
  for (const mirror of [false, true]) {
    ctx.save();
    if (mirror) {
      ctx.translate(0, 256);
      ctx.scale(1, -1);
    }
    ctx.strokeStyle = 'rgba(72,81,65,.62)';
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(400, 42);
    ctx.bezierCurveTo(374, 59, 371, 79, 395, 94);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(511, 68);
    ctx.quadraticCurveTo(477, 78, 453, 76);
    ctx.stroke();
    ctx.restore();
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const texture = new T.CanvasTexture(skin);
  texture.colorSpace = T.SRGBColorSpace;
  g.add(new T.Mesh(geometry, new T.MeshStandardMaterial({ map: texture, roughness: 0.48 })));
  const tail = fin(
    g,
    [
      [0.03, 0.055],
      [-0.17, 0.14],
      [-0.48, 0.33],
      [-0.46, 0.18],
      [-0.32, 0.015],
      [-0.49, -0.24],
      [-0.46, -0.29],
      [-0.14, -0.11],
      [0.03, -0.045],
    ],
    0x847858,
  );
  tail.position.set(-0.98, 0.016, -0.024);
  tail.scale.z = 0.48;
  const dorsal = fin(
    g,
    [
      [-0.51, 0.24],
      [-0.23, 0.51],
      [-0.12, 0.53],
      [0.06, 0.38],
      [0.16, 0.35],
    ],
    0x637766,
  );
  dorsal.scale.z = 0.5;
  fin(
    g,
    [
      [-0.81, 0.13],
      [-0.71, 0.2],
      [-0.62, 0.19],
      [-0.61, 0.15],
    ],
    0x758371,
  );
  fin(
    g,
    [
      [-0.65, -0.16],
      [-0.69, -0.31],
      [-0.43, -0.25],
      [-0.36, -0.23],
    ],
    0x928e74,
  );
  for (const side of [-1, 1]) {
    const pec = fin(
      g,
      [
        [0.47, -0.045],
        [0.33, -0.12],
        [0.09, -0.3],
        [0.26, -0.27],
        [0.49, -0.115],
      ],
      0xa49974,
    );
    pec.position.z = side * 0.195;
    pec.scale.z = 0.3;
    oval(g, 0xc0ad66, 0.785, 0.095, side * 0.145, 0.052, 0.053, 0.016);
    oval(g, 0x152520, 0.791, 0.098, side * 0.158, 0.036, 0.037, 0.012);
    oval(g, 0xf5edcf, 0.803, 0.11, side * 0.169, 0.009, 0.009, 0.005);
  }
  return { g, tail };
}

export class FishingLake {
  constructor(canvas) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
    const s = (this.scene = new T.Scene());
    s.background = new T.Color(0xffdeb3);
    s.fog = new T.FogExp2(0xffdfb6, 0.024);
    this.camera = new T.PerspectiveCamera(44, 1, 0.1, 100);
    s.add(new T.HemisphereLight(0xfff0ce, 0x548885, 2.15));
    const sun = new T.DirectionalLight(0xffdda4, 2.6);
    sun.position.set(-6, 12, 5);
    s.add(sun);
    const sky = new T.Mesh(
      new T.SphereGeometry(75, 32, 16),
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        vertexShader:
          'varying float altitude; void main(){altitude=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:
          'varying float altitude; void main(){gl_FragColor=vec4(mix(vec3(1.,.83,.62),vec3(.38,.73,.85),smoothstep(-.03,.43,altitude)),1.);}',
      }),
    );
    s.add(sky);
    const disk = oval(s, 0xffecad, -4.3, 6.4, -31, 1.4, 1.4, 1.4);
    disk.material.emissive.setHex(0xffd695);
    disk.material.emissiveIntensity = 1.1;
    for (let i = 0; i < 16; i++) {
      const x = ((i % 8) - 3.5) * 5,
        z = -22 - Math.floor(i / 8) * 8;
      const h = 4 + Math.sin(i * 1.73) * 2;
      const hill = mesh(s, new T.ConeGeometry(1, h, 7), i < 8 ? 0x779892 : 0xaaa59e, x, h * 0.39, z);
      hill.scale.set(7, 1, 4);
    }
    for (let i = 0; i < 46; i++) {
      const x = (i - 22) * 0.91 + Math.sin(i * 2.3) * 0.35,
        z = -14 - Math.abs(Math.sin(i * 3.45)) * 5;
      const h = 1 + Math.abs(Math.cos(i * 5.8)) * 3;
      const pine = i % 3 ? 0x376e65 : 0x5b8471;
      mesh(s, new T.ConeGeometry(h * 0.26, h * 0.62, 6), pine, x, h * 0.37, z);
      mesh(s, new T.ConeGeometry(h * 0.18, h * 0.58, 6), pine, x, h * 0.65, z);
    }
    // Capture the static shoreline once per viewport. Animated ripples distort
    // that reflection without a second scene render during play.
    s.traverse((object) => object.layers.enable(1));
    this.reflection = new T.WebGLRenderTarget(320, 320);
    this.reflectionCamera = new T.PerspectiveCamera(44, 1, 0.1, 100);
    this.reflectionCamera.layers.set(1);
    const surface = new T.ShaderMaterial({
      uniforms: {
        elapsed: { value: 0 },
        shore: { value: this.reflection.texture },
        reflected: { value: new T.Matrix4() },
      },
      vertexShader: `
        uniform mat4 reflected;
        varying vec3 location;
        varying vec4 reflectionPosition;
        void main(){
          vec4 world=modelMatrix*vec4(position,1.);
          location=world.xyz;
          reflectionPosition=reflected*world;
          gl_Position=projectionMatrix*viewMatrix*world;
        }`,
      fragmentShader: `
        uniform float elapsed;
        uniform sampler2D shore;
        varying vec3 location;
        varying vec4 reflectionPosition;
        void main(){
          vec2 p=location.xz;
          float t=elapsed*.8;
          float swell=sin(p.y*4.+p.x*.8+t)*.5+sin(p.y*9.3-p.x*1.6-t)*.23;
          float smallWave=sin(p.y*15.+sin(p.x*2.+t)*1.7+t*1.8);
          vec2 uv=reflectionPosition.xy/reflectionPosition.w*.5+.5;
          uv+=vec2(.003*swell,.011*swell+.0025*smallWave);
          vec3 reflection=texture2D(shore,clamp(uv,.002,.998)).rgb;
          float farShore=smoothstep(3.,18.,-p.y);
          vec3 depths=mix(vec3(.055,.27,.31),vec3(.18,.45,.44),farShore);
          vec3 water=mix(depths,reflection,.30+.36*farShore);
          float lightPath=exp(-abs(p.x+1.45)*.95);
          float sparkle=smoothstep(.67,.88,swell+.2*smallWave);
          water+=vec3(.31,.24,.13)*lightPath*sparkle;
          water+=vec3(.017,.032,.032)*swell;
          gl_FragColor=vec4(water,1.);
          #include <colorspace_fragment>
        }`,
    });
    this.water = new T.Mesh(new T.PlaneGeometry(110, 100), surface);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.z = -12;
    s.add(this.water);
    for (let i = 0; i < 7; i++)
      mesh(s, new T.BoxGeometry(4.7, 0.22, 0.56), i % 2 ? 0x9b603d : 0xa76e47, 0.2, -0.02, 4.3 + i * 0.59);
    for (const x of [-1.94, 2.34]) pole(s, [x, -1, 4.2], [x, 0.45, 4.2], 0.14, 0x70462e);
    this.rod = new T.Group();
    s.add(this.rod);
    pole(this.rod, [1.25, 0.33, 5.5], [0.95, 0.91, 4.25], 0.09, 0x885132);
    pole(this.rod, [0.95, 0.91, 4.25], [0.22, 2.06, 1.95], 0.052, 0x354b40, 0.016);
    oval(this.rod, 0xc6a15f, 1.04, 0.77, 4.55, 0.19, 0.2, 0.13);
    this.tip = new T.Vector3(0.22, 2.06, 1.95);
    this.line = new T.Line(
      new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(new Float32Array(51), 3)),
      new T.LineBasicMaterial({ color: 0xfff3ce }),
    );
    this.line.frustumCulled = false;
    s.add(this.line);
    this.float = new T.Group();
    s.add(this.float);
    oval(this.float, 0xff5b36, 0, 0.12, 0, 0.15, 0.19, 0.15);
    oval(this.float, 0xfff0c7, 0, 0, 0, 0.145, 0.15, 0.145);
    pole(this.float, [0, 0.18, 0], [0, 0.55, 0], 0.028, 0xff552e);
    this.rings = [];
    for (let i = 0; i < 3; i++) {
      const r = mesh(s, new T.TorusGeometry(1, 0.016, 5, 64), 0xffe5a5, 0, 0.075, 0);
      r.rotation.x = -Math.PI / 2;
      r.material.transparent = true;
      this.rings.push(r);
    }
    this.fish = trout(s);
    // Shade the dimples into the ball so its silhouette stays round.
    const dimples = document.createElement('canvas');
    dimples.width = 256;
    dimples.height = 128;
    const brush = dimples.getContext('2d');
    brush.fillStyle = '#aaa';
    brush.fillRect(0, 0, 256, 128);
    for (let row = 0; row < 9; row++) {
      const y = ((row + 0.5) * 128) / 9;
      const count = Math.max(6, Math.round(25 * Math.sin((Math.PI * y) / 128)));
      for (let j = 0; j < count; j++) {
        const x = ((j + (row % 2) * 0.5) * 256) / count;
        const shade = brush.createRadialGradient(x, y, 0, x, y, 5);
        shade.addColorStop(0, '#444');
        shade.addColorStop(1, '#aaa');
        brush.fillStyle = shade;
        brush.fillRect(x - 5, y - 5, 10, 10);
      }
    }
    this.ball = oval(s, 0xfffae4, 0, 0, 0, 0.21, 0.21, 0.21);
    this.ball.material.flatShading = false;
    this.ball.material.bumpMap = new T.CanvasTexture(dimples);
    this.ball.material.bumpScale = 0.012;
    const mistGeometry = new T.BufferGeometry();
    mistGeometry.setAttribute('position', new T.BufferAttribute(new Float32Array(36 * 3), 3));
    this.mist = new T.Points(
      mistGeometry,
      new T.PointsMaterial({ color: 0xd4eee4, size: 0.022, transparent: true, depthWrite: false }),
    );
    this.mist.frustumCulled = false;
    s.add(this.mist);
  }
  draw(g) {
    const { renderer, camera } = this,
      canvas = renderer.domElement;
    if (this.w !== canvas.clientWidth || this.h !== canvas.clientHeight) {
      this.w = canvas.clientWidth;
      this.h = canvas.clientHeight;
      renderer.setSize(Math.max(2, this.w), Math.max(2, this.h), false);
      camera.aspect = this.w / Math.max(1, this.h);
      camera.updateProjectionMatrix();
      const mirrored = this.reflectionCamera;
      mirrored.aspect = camera.aspect;
      mirrored.updateProjectionMatrix();
      mirrored.position.set(0, -2.65, 7.75);
      mirrored.up.set(0, -1, 0);
      mirrored.lookAt(0, -0.55, -3);
      mirrored.updateMatrixWorld();
      this.water.material.uniforms.reflected.value.multiplyMatrices(
        mirrored.projectionMatrix,
        mirrored.matrixWorldInverse,
      );
      renderer.setRenderTarget(this.reflection);
      renderer.render(this.scene, mirrored);
      renderer.setRenderTarget(null);
    }
    const { phase: p, t, age } = g,
      fighting = p === 'reel',
      landed = p === 'land' && g.result !== 'miss';
    camera.position.set(0, 2.65, 7.75);
    camera.lookAt(0, 0.55, -3);
    const span = Math.min(3.4, Math.max(1.15, camera.aspect * 3.4));
    const x = (p === 'aim' ? g.aim : g.castAim) * span;
    const target = g.target * span;
    const travel = p === 'cast' ? Math.min(1, age / 0.72) : 1;
    const lift = landed ? Math.min(1, age / 0.7) : 0;
    const z = -2 + (fighting ? g.progress * 3 : landed ? 3 : 0);
    const float = this.float;
    float.position.set(
      x * travel + 0.22 * (1 - travel),
      0.09 + Math.sin(t * 4) * 0.05 + Math.sin(travel * Math.PI) * 1.9,
      2 + (z - 2) * travel,
    );
    if (p === 'bite') float.position.y += Math.sin(age * 18) * 0.16;
    if (fighting) float.position.x += Math.sin(t * 7) * 0.23;
    this.rod.rotation.x = fighting
      ? -0.045 * Math.sin(t * 8)
      : p === 'cast'
        ? -0.1 * Math.sin(travel * Math.PI)
        : 0;
    this.rod.visible = !landed;
    float.visible = p !== 'aim' && !landed;
    this.rod.updateMatrixWorld();
    const tip = this.tip.clone().applyMatrix4(this.rod.matrixWorld);
    const end = p === 'aim' ? new T.Vector3(x, 0.12, -2) : float.position;
    const pts = this.line.geometry.attributes.position;
    for (let i = 0; i < 17; i++) {
      const q = i / 16;
      pts.setXYZ(
        i,
        T.MathUtils.lerp(tip.x, end.x, q),
        T.MathUtils.lerp(tip.y, end.y, q) - Math.sin(q * Math.PI) * 0.16,
        T.MathUtils.lerp(tip.z, end.z, q),
      );
    }
    pts.needsUpdate = true;
    this.line.visible = !landed;
    for (let i = 0; i < 3; i++) {
      const r = this.rings[i],
        f = (t * (p === 'bite' ? 1.35 : 0.65) + i / 3) % 1;
      r.position.set(p === 'aim' ? target : float.position.x, 0.075, p === 'aim' ? -2 : float.position.z);
      r.scale.setScalar(0.25 + f * 0.72);
      r.material.opacity = (1 - f) * 0.9;
    }
    const fish = this.fish.g;
    fish.visible = (landed && g.caught > 0) || p === 'wait' || p === 'bite' || fighting;
    const showFish = landed && g.caught > 0;
    fish.position.set(
      showFish ? 0.16 : x + 0.5 * Math.cos(t * 3),
      showFish ? 0.6 + Math.sin(lift * Math.PI) * 0.9 + lift * 0.86 : 0.05 + 0.17 * Math.sin(t * 4),
      showFish ? 1.1 : z - 0.32,
    );
    fish.scale.setScalar(showFish ? Math.min(0.83, 0.43 + camera.aspect * 0.28) : 0.34);
    fish.rotation.set(
      0,
      showFish ? 0.35 * Math.sin(t * 3) : Math.cos(t * 3) * 1.4,
      showFish ? 0.14 * Math.sin(t * 7) : 0.08,
    );
    this.fish.tail.rotation.y = Math.sin(t * 12) * 0.19;
    this.ball.visible = landed && g.result !== 'fish';
    this.ball.position.set(
      showFish ? 0.64 : 0,
      showFish ? 0.92 : 1.35 + Math.sin(lift * Math.PI) * 0.8,
      1.23,
    );
    this.ball.material.color.setHex(g.mode === 'gold' ? 0xffbc33 : 0xfffae4);
    const sprayAge = age / 0.55;
    this.mist.visible = landed && sprayAge < 1;
    if (this.mist.visible) {
      const positions = this.mist.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const spread = 0.35 + ((i * 17) % 29) / 27;
        positions.setXYZ(
          i,
          Math.sin(i * 2.4) * spread * sprayAge,
          0.07 + sprayAge * (1.9 + (i % 7) * 0.16) - 2.2 * sprayAge * sprayAge,
          1 + Math.cos(i * 2.4) * spread * sprayAge,
        );
      }
      positions.needsUpdate = true;
      this.mist.material.opacity = 0.85 * (1 - sprayAge);
    }
    if (landed) {
      for (let i = 0; i < this.rings.length; i++) {
        const ring = this.rings[i],
          rippleAge = Math.max(0, age - i * 0.09);
        ring.position.set(0.04, 0.045, 1);
        ring.scale.setScalar(0.1 + rippleAge * (1.5 + i * 0.13));
        ring.material.opacity = Math.max(0, 0.8 - rippleAge * 0.88);
      }
    }
    this.water.material.uniforms.elapsed.value = t;
    renderer.render(this.scene, camera);
  }
}
