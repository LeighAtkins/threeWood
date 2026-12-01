import * as THREE from 'three';
import { ClubRig } from './club.js';
import { createGolfer, disposeGolfer, GOLFER_SCALE } from './golfer.js';

// Capture the player's meter timing and the actual first part of the ball flight.
export class DriverRecording {
  constructor(look) {
    this.look = { ...look };
    this.frames = [];
    this.elapsed = 0;
    this.transform = null;
    this.struck = false;
  }

  sample(game, dt) {
    const golfer = game.camper.imported;
    if (!golfer || !game.clubRig.driver) return;
    if (!this.transform) this.transform = game.camper.group.matrixWorld.clone().invert();
    const pos = game.ballMesh.position.clone().applyMatrix4(this.transform).multiplyScalar(GOLFER_SCALE);
    const frame = { t: this.elapsed, pose: golfer.driverTime, ball: pos };
    this.elapsed += dt;
    // A held meter can wait indefinitely. Retain just the ends of each hold.
    const still = (f) => f && f.pose === frame.pose && f.ball.distanceToSquared(pos) < 1e-9;
    if (still(this.frames.at(-1)) && still(this.frames.at(-2))) this.frames.pop();
    this.frames.push(frame);
  }
}

export async function createDriverReplay(renderer, recording) {
  const golfer = await createGolfer({ renderer, look: recording.look });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb9d6de);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x526f49 }));
  floor.rotation.x = -Math.PI / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const paint = canvas.getContext('2d');
  const shade = paint.createRadialGradient(32,32,0,32,32,32);
  shade.addColorStop(0, 'rgba(20,34,20,.42)');
  shade.addColorStop(1, 'rgba(20,34,20,0)');
  paint.fillStyle = shade;
  paint.fillRect(0,0,64,64);
  const shadowMap = new THREE.CanvasTexture(canvas);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1,.7),
    new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false }));
  shadow.position.y = .002;
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(.05, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff }));
  const light = new THREE.DirectionalLight(0xfff1da, 2.3);
  light.position.set(3, 6, 4);
  scene.add(floor, ball, golfer.scene, light, new THREE.HemisphereLight(0xffffff, 0x667755, 1.8));
  golfer.scene.scale.multiplyScalar(GOLFER_SCALE);
  const club = new ClubRig(scene);
  club.group.visible = true;
  club.wood.visible = true;
  club.iron.visible = club.putter.visible = false;
  const camera = new THREE.PerspectiveCamera(34, 1, .1, 100);
  const frames = recording.frames;
  const end = frames.at(-1).t;
  let time = 0, index = 0, sideView = true, playing = true;
  const arms = { driver: true, kind: 'wood', reviewTime: 0 };
  golfer.update(1, 'address', { arms });
  function render(dt) {
    if (time > end + .7) { time = 0; index = 0; }
    while (index + 1 < frames.length && frames[index + 1].t <= time) index++;
    const a = frames[index], b = frames[index + 1] || a;
    const k = THREE.MathUtils.clamp((time-a.t) / (b.t-a.t || 1), 0, 1);
    arms.reviewTime = THREE.MathUtils.lerp(a.pose, b.pose, k);
    golfer.update(dt, 'address', { arms });
    club.attachAuthored(golfer.club.grip, golfer.club.head, golfer.club.side, golfer.environment);
    ball.position.lerpVectors(a.ball, b.ball, k);
    camera.aspect = renderer.domElement.clientWidth / renderer.domElement.clientHeight;
    const distance = Math.max(5.3, 3.5 / camera.aspect);
    camera.position.set(sideView ? -distance : 0, 1.48, sideView ? .35 : distance);
    camera.lookAt(0, 1.10, 0);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    if (playing) time += dt * .65;
  }
  function dispose() {
    shadowMap.dispose();
    scene.remove(golfer.scene);
    disposeGolfer(golfer);
    const materials = new Set();
    scene.traverse((obj) => {
      obj.geometry?.dispose();
      for (const m of [].concat(obj.material || [])) materials.add(m);
    });
    for (const m of materials) m.dispose();
  }
  return {
    render, dispose, duration: end,
    get time() { return Math.min(time, end); },
    get playing() { return playing; },
    toggle() { playing = !playing; },
    seek(value) {
      time = THREE.MathUtils.clamp(value, 0, end);
      index = 0;
      playing = false;
    },
    switchView() { sideView = !sideView; return sideView; },
  };
}

