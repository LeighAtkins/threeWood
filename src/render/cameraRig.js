import * as THREE from 'three';

/**
 * Camera direction. Each mode produces a desired position + look-at; the rig
 * eases toward them (or cuts when told to). Kept above the ground everywhere.
 *
 *   aim      behind the ball, looking down the shot line
 *   putt     low behind the ball, hole in frame
 *   chase    following a full shot through the air
 *   landing  parked past the finish, watching the ball arrive
 *   watch    fixed position, tracking the ball (chips, putts)
 *   flyover  hole intro, green back to tee
 *   orbit    slow circle around a point (celebrations, title)
 */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3(0, 30, 0);
    this.look = new THREE.Vector3();
    this.wantPos = new THREE.Vector3();
    this.wantLook = new THREE.Vector3();
    this.mode = 'aim';
    this.world = null;
    this.snap = true;
    this.stiffness = 6;
    this.shake = 0;
    this.t = 0;
    this.portrait = true;
    this._v = new THREE.Vector3();
    // A scratch camera for asking "where would this land on screen?" of a
    // framing before it is used
    this.dogCamera = new THREE.Vector3();
    this.dogLook = new THREE.Vector3();
    this.addressCamera = new THREE.Vector3();
    this.addressLook = new THREE.Vector3();
    this._cam = new THREE.PerspectiveCamera();
  }

  /** Screen position (NDC) of a world point as seen from wantPos looking at wantLook. */
  ndc(x, y, z) {
    const c = this._cam;
    c.projectionMatrix.copy(this.camera.projectionMatrix);
    c.position.copy(this.wantPos);
    c.up.set(0, 1, 0);
    c.lookAt(this.wantLook);
    c.updateMatrixWorld();
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    return this._v.set(x, y, z).project(c);
  }

  /**
   * Tip the view down until the point sits no lower than `minY` on screen
   * (-1 bottom, 1 top). The ball has to be in the picture on every screen
   * shape: a wide monitor's narrow field of view used to drop it off the
   * bottom of the aim view.
   */
  fit(x, y, z, minY) {
    for (let i = 0; i < 5; i++) {
      const v = this.ndc(x, y, z);
      if (v.z < 1 && v.y >= minY) break;
      const dist = this.wantPos.distanceTo(this.wantLook);
      const halfTan = Math.tan((this.camera.fov * Math.PI / 360));
      const short = v.z >= 1 ? 0.4 : Math.min(1.5, minY - v.y);
      this.wantLook.y -= short * halfTan * dist;
    }
  }

  /**
   * Shot preview: from behind the ball, high enough and far enough back that
   * the whole path (ball, apex, landing) is on screen. `points` is the flat
   * path; the view looks along (dirX, dirZ).
   */
  frame(ball, dirX, dirZ, points) {
    this.mode = 'preview';
    this.stiffness = 4.5;
    let ex = ball.x, ey = ball.y, ez = ball.z;
    let apexX = ex, apexY = ey, apexZ = ez;
    for (let i = 0; i < points.length; i += 3) {
      ex = points[i]; ey = points[i + 1]; ez = points[i + 2];
      if (ey > apexY) { apexX = ex; apexY = ey; apexZ = ez; }
    }
    const span = Math.max(4, Math.hypot(ex - ball.x, ez - ball.z));
    const mx = (ball.x + ex) / 2, mz = (ball.z + ez) / 2, my = (ball.y + ey) / 2;
    // Give lofted approaches room above the green while retaining the takeoff point.
    let back = span * 0.22 + 3;
    for (let i = 0; i < 8; i++) {
      const up = back * 0.9 + 2.5;
      this.wantPos.set(ball.x - dirX * back, Math.max(ball.y, ey) + up, ball.z - dirZ * back);
      this.wantLook.set(mx, my + Math.max(0, apexY - my) * .28, mz);
      let ok = true;
      for (const [x, y, z] of [[ball.x, ball.y, ball.z], [apexX, apexY, apexZ], [ex, ey, ez]]) {
        const v = this.ndc(x, y, z);
        if (v.z >= 1 || Math.abs(v.x) > 0.8 || v.y < -0.78 || v.y > 0.82) { ok = false; break; }
      }
      if (ok) break;
      back *= 1.2;
    }
  }


  /**
   * The tee with friends: everyone in the picture. From high behind my ball,
   * looking down the line, pulled back until every spot fits (the back row,
   * behind me, needs the lens further back still).
   */
  gallery(ball, dirX, dirZ, spots) {
    this.mode = 'gallery';
    this.stiffness = 3.5;
    let cx = ball.x, cz = ball.z;
    for (const s of spots) { cx += s.x; cz += s.z; }
    cx /= spots.length + 1; cz /= spots.length + 1;
    // (portrait: the bottom of the frame is the club pill and the swing
    // button, so everyone's feet must sit well above it)
    const minY = this.portrait ? -0.45 : -0.8;
    let back = 9;
    for (let i = 0; i < 9; i++) {
      this.wantPos.set(ball.x - dirX * back, ball.y + back * 0.62 + 1.5, ball.z - dirZ * back);
      this.wantLook.set(cx + dirX * 10, ball.y + 0.4, cz + dirZ * 10);
      let ok = true;
      for (const s of [ball, ...spots]) {
        for (const lift of [0, 1.6]) {
          const v = this.ndc(s.x, s.y + lift, s.z);
          if (v.z >= 1 || Math.abs(v.x) > 0.86 || v.y < minY || v.y > 0.85) { ok = false; break; }
        }
        if (!ok) break;
      }
      if (ok) break;
      back *= 1.22;
    }
  }

  /**
   * Crazy golf, lining up a putt: a bird's-eye view of the lane, high above
   * and a little behind, framing the ball and the whole roll it will take
   * (rebounds and all), so a bank can be planned off the rails.
   */
  birdseye(ball, dirX, dirZ, points) {
    this.mode = 'birdseye';
    this.stiffness = 3.5;
    const projection = this.camera.projectionMatrix.elements;
    const tanX = 1 / projection[0], tanY = 1 / projection[5];
    // Frame the extents, including the ball. A long, slow tail in a banked
    // preview produces many samples near its end and biases a sample average.
    let left = 0, right = 0, back = 0, front = 0;
    const ceiling = this.world?.ceilingAt;
    const headroom = ceiling ? ceiling(ball.x, ball.z) - ball.y - 4 : Infinity;
    for (let i = 0; i < points.length; i += 3) {
      const dx = points[i] - ball.x, dz = points[i + 2] - ball.z;
      const across = -dx * dirZ + dz * dirX, along = dx * dirX + dz * dirZ;
      // A low cave roof limits the overview to the first playable stretch.
      if (Math.abs(across) > headroom * tanX || Math.abs(along) > headroom * tanY) break;
      left = Math.min(left, across); right = Math.max(right, across);
      back = Math.min(back, along); front = Math.max(front, along);
    }
    const midSide = (left + right) / 2, midAlong = (back + front) / 2;
    const cx = ball.x + dirX * midAlong - dirZ * midSide;
    const cz = ball.z + dirZ * midAlong + dirX * midSide;
    let h = Math.max(14, (right - left + 3) / (1.52 * tanX), (front - back + 3) / (1.08 * tanY));
    for (let k = 0; k < 6; k++) {
      const height = Math.min(h, headroom);
      // Leave the bottom of the viewport free for the putt controls.
      const bias = (.21 + projection[9]) * height * tanY;
      this.wantLook.set(cx - dirX * bias, ball.y, cz - dirZ * bias);
      this.wantPos.set(this.wantLook.x - dirX * height * .28, ball.y + height, this.wantLook.z - dirZ * height * .28);
      let fits = true;
      for (const side of [left, right]) for (const along of [back, front]) {
        const v = this.ndc(ball.x + dirX * along - dirZ * side, ball.y, ball.z + dirZ * along + dirX * side);
        if (Math.abs(v.x) > .82 || v.y < -.38 || v.y > .81) fits = false;
      }
      if (fits || height === headroom) break;
      h *= 1.12;
    }
  }

  /** `placed`: big set pieces from the scenery, which can block a camera just as a tree can. */
  setWorld(world, placed = []) {
    this.world = world;
    this.blockers = [
      ...world.trees.map((t) => ({ x: t.x, y: t.cy, z: t.z, r: t.cr + 0.6 })),
      ...placed.filter(p => p.type === 'feature' || (p.type === 'prop' && p.r >= .7))
        .map(p => ({ x: p.x, y: p.y + p.h * .4, z: p.z,
          r: p.type === 'prop' ? p.r * (p.scale || 1.8) : p.r })),
    ];
  }

  /** Is the straight line from a to b free of trees and set pieces? */
  clearLine(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len2 = dx * dx + dy * dy + dz * dz || 1;
    for (const o of this.blockers) {
      const t = Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.y - ay) * dy + (o.z - az) * dz) / len2));
      const px = ax + dx * t - o.x, py = ay + dy * t - o.y, pz = az + dz * t - o.z;
      if (px * px + py * py + pz * pz < o.r * o.r) return false;
    }
    return true;
  }

  setAspect(aspect) {
    this.portrait = aspect < 1;
    this.camera.aspect = aspect;
    // Portrait needs a taller field of view to keep the hole in frame
    this.camera.fov = this.portrait ? 64 : 48;
    // The thumb controls own the bottom of a portrait screen: slide the whole
    // picture up so the ball sits clear of them.
    const w = window.innerWidth, h = window.innerHeight;
    if (this.portrait) this.camera.setViewOffset(w, h, 0, h * 0.15, w, h);
    else this.camera.setViewOffset(w, h, 0, h * 0.1, w, h);
    this.camera.updateProjectionMatrix();
  }

  cut() {
    this.pos.copy(this.wantPos);
    this.look.copy(this.wantLook);
    this.snap = true;
  }

  addShake(amount) { this.shake = Math.max(this.shake, amount); }

  ground(x, z) { return this.world ? this.world.heightAt(x, z) : 0; }

  /** Behind the ball, looking along (dirX, dirZ). `reach` = shot length. */
  aim(ball, dirX, dirZ, reach, options = {}) {
    this.mode = 'aim';
    this.stiffness = 7;
    const k = Math.max(0, Math.min(1, reach / 150));
    this.swingZoom = THREE.MathUtils.clamp(options.swingZoom ?? 0, 0, 1);
    const dog = options.dogFocus;
    this.dogWeight = dog?.pos && dog.camperPos ? THREE.MathUtils.clamp(dog.weight ?? 0, 0, 1) : 0;
    const back = (4.2 + 4.2 * k + (this.portrait ? 0.8 : 0)) * (1 - .24 * this.swingZoom);
    const teeSlope = .45;
    const up = back * teeSlope;
    const ahead = 6 + 30 * k;
    const { spec, tee } = this.world;
    const onTee = tee && Math.hypot(ball.x - tee.x, ball.z - tee.z) < 2;
    this.longTee = onTee && (spec?.par >= 4 || reach >= 135);
    let shoulder = onTee ? (this.portrait ? .8 : .55) : 0;
    let yaw = 0;
    if (onTee && spec) {
      const bend = ['doglegL', 'doglegR', 'cape'].includes(spec.archetype);
      const focal = bend ? spec.green : spec.water?.[0];
      if (focal) {
        const gx = focal.x - ball.x, gz = focal.z - ball.z;
        const turn = Math.atan2(dirX * gz - dirZ * gx, dirX * gx + dirZ * gz);
        yaw = THREE.MathUtils.clamp(.38 * turn, -.125, .125);
        if (Math.abs(turn) > .02) shoulder *= -Math.sign(turn);
      }
    }
    // Bias the distant shot line left of the portrait minimap while keeping
    // the near-ball shoulder parallax that separates the golfer and landing.
    if (onTee && this.camera.aspect < .75) yaw = .006 + Math.max(0, yaw) * .18;
    this.wantPos.set(ball.x - dirX * back - dirZ * shoulder, ball.y + up,
      ball.z - dirZ * back + dirX * shoulder);
    // Never park the lens inside a tree: tuck in tight behind the ball instead
    for (const t of this.world.trees) {
      if (Math.hypot(this.wantPos.x - t.x, this.wantPos.z - t.z) < t.cr + 1.2) {
        this.wantPos.set(ball.x - dirX * 2.6, ball.y + 1.5, ball.z - dirZ * 2.6);
        break;
      }
    }
    const cameraBack = Math.hypot(ball.x - this.wantPos.x, ball.z - this.wantPos.z);
    const lx = ball.x + dirX * reach, lz = ball.z + dirZ * reach;
    const targetY = this.ground(lx, lz);
    this.aimLanding = options.landing ?? { x: lx, y: targetY, z: lz };
    this.aimArcCrown = onTee ? options.arcCrown : null;
    this.aimCup = options.cup ?? this.world.cup ?? this.aimLanding;
    this.teeCrestSlope = -Infinity;
    this.teeHasCrest = false;
    const teeGround = this.ground(ball.x, ball.z);
    this.onTee = onTee;
    this.downhillTee = onTee && targetY < teeGround - .5;
    if (this.downhillTee) {
      this.wantPos.y = Math.max(this.ground(this.wantPos.x, this.wantPos.z) + .9,
        Math.min(this.wantPos.y, ball.y + cameraBack * .32));
    }
    const originalY = this.wantPos.y;
    for (const fraction of [.10, .20, .25, .35, .50, .65, .75, .80]) {
      if (reach <= 0) break;
      const along = reach * fraction;
      const terrain = this.ground(ball.x + dirX * along, ball.z + dirZ * along);
      // Level turf already falls below the landing ray. Reserve the extra
      // clearance for terrain rising above the tee-to-landing grade.
      const grade = THREE.MathUtils.lerp(teeGround, targetY, fraction);
      if (terrain > grade + .2) this.teeHasCrest = true;
      const clearance = this.longTee && terrain <= grade ? .15 : 1.25;
      const slope = (terrain + clearance - targetY) / (reach - along);
      this.teeCrestSlope = Math.max(this.teeCrestSlope, slope);
      // Solve for the camera elevation that clears this crest on the landing sightline.
      this.wantPos.y = Math.max(this.wantPos.y, targetY + slope * (reach + cameraBack));
    }
    this.teeCrestFloor = targetY + this.teeCrestSlope * reach;
    this.crestLift = this.wantPos.y - originalY;
    // When a distant crest raises the lens, pull back along the same landing
    // sightline until the ball and landing can share the vertical field of view.
    const landingSlope = (this.wantPos.y - targetY) / Math.max(1, reach + cameraBack);
    const excessHeight = this.wantPos.y - ball.y - teeSlope * cameraBack;
    if (!this.downhillTee && excessHeight > 0 && landingSlope < teeSlope && cameraBack >= back - .001) {
      const retreat = Math.min(back, excessHeight / (teeSlope - landingSlope));
      const x = this.wantPos.x - dirX * retreat, z = this.wantPos.z - dirZ * retreat;
      if (!this.world.trees.some(t => Math.hypot(x - t.x, z - t.z) < t.cr + 1.2)) {
        this.wantPos.set(x, this.wantPos.y + landingSlope * retreat, z);
      }
    }
    // Aim just below the landing sightline to leave room above the green.
    const distanceBack = Math.hypot(ball.x - this.wantPos.x, ball.z - this.wantPos.z);
    this.wantLook.set(ball.x + dirX * ahead, this.wantPos.y - (ahead + distanceBack) * (landingSlope + .08), ball.z + dirZ * ahead);
    this.wantLook.x = ball.x + ahead * (dirX * Math.cos(yaw) - dirZ * Math.sin(yaw));
    this.wantLook.z = ball.z + ahead * (dirX * Math.sin(yaw) + dirZ * Math.cos(yaw));
    // The ball itself must be in the picture, whatever the screen's shape
    this.fit(ball.x, ball.y, ball.z, -0.5);
    this.fitAimTargets(ball, dirX, dirZ);
    if (this.dogWeight > 0) {
      const a = dog.camperPos, b = dog.pos;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      const my = ((a.y ?? this.ground(a.x, a.z)) + (b.y ?? this.ground(b.x, b.z))) / 2;
      // Face the line between the two subjects so neither hides the other.
      const dx = b.x - a.x, dz = b.z - a.z, separation = Math.hypot(dx, dz);
      const side = dz * dirX - dx * dirZ > 0 ? -1 : 1;
      const nx = separation > .01 ? side * dz / separation : -dirX;
      const nz = separation > .01 ? -side * dx / separation : -dirZ;
      this.addressCamera.copy(this.wantPos);
      this.addressLook.copy(this.wantLook);
      const halfWidth = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * .5)) * this.camera.aspect;
      const pairDistance = Math.max(4.9, (separation * .5 + .65) / Math.max(.12, halfWidth * .72));
      this.dogCamera.set(mx + nx * pairDistance, my + 1.35, mz + nz * pairDistance);
      this.dogLook.set(mx, my + .78, mz);
      this.blendDogFocus();
    }
  }

  blendDogFocus() {
    this.wantPos.lerp(this.dogCamera, this.dogWeight);
    this.wantLook.lerp(this.dogLook, this.dogWeight);
  }

  fitAimTargets(ball, dirX, dirZ, feet = ball) {
    const limit = this.portrait ? .76 : .72;
    const proj = this.camera.projectionMatrix.elements;
    const cup = this.aimCup, land = this.aimLanding;
    for (let i = 0; i < 12; i++) {
      let top = limit;
      for (const target of [land, cup]) {
        const y = target.y ?? this.ground(target.x, target.z);
        const p = this.ndc(target.x, y + (target === cup ? 4.1 : 0), target.z);
        if (Math.abs(p.z) < 1) top = Math.max(top, p.y);
      }
      if (this.aimArcCrown) {
        const { x, y, z } = this.aimArcCrown;
        // Keep the top of the airborne line inside the image. The flag and
        // landing sit farther below the top edge to leave space for labels.
        const p = this.ndc(x, y, z);
        if (Math.abs(p.z) < 1) top = Math.max(top, p.y - (.88 - limit));
      }
      const distance = Math.hypot(this.wantLook.x - this.wantPos.x, this.wantLook.z - this.wantPos.z);
      if (top > limit) {
        const pitch = Math.atan2(this.wantLook.y - this.wantPos.y, distance);
        const correction = Math.atan((top + proj[9]) / proj[5]) - Math.atan((limit + proj[9]) / proj[5]);
        this.wantLook.y = this.wantPos.y + distance * Math.tan(pitch + correction);
      }
      const radius = (feet.scale ?? 0) * .35;
      let low = 1, high = -1, bottom = 1;
      for (const x of [feet.x - radius, feet.x + radius]) {
        for (const z of [feet.z - radius, feet.z + radius]) {
          const p = this.ndc(x, feet.y, z);
          low = Math.min(low, p.x);
          high = Math.max(high, p.x);
          bottom = Math.min(bottom, p.y);
        }
      }
      for (const target of [ball, land, cup]) {
        const p = this.ndc(target.x, (target.y ?? this.ground(target.x, target.z)) + (target === cup ? 4.1 : 0), target.z);
        low = Math.min(low, p.x);
        high = Math.max(high, p.x);
      }
      const feetFit = bottom >= -.68 && this.ndc(feet.x, feet.y, feet.z).y >= -.63;
      if (feetFit && low >= -.9 && high <= .9) break;
      if (low < -.9 || high > .9) {
        const shift = (Math.min(0, low + .89) + Math.max(0, high - .89)) * distance / proj[0];
        this.wantLook.x -= dirZ * shift;
        this.wantLook.z += dirX * shift;
        if (high - low < 1.78 && feetFit) continue;
      }
      // Back up along the landing sightline when raising pitch costs foreground room.
      const retreat = Math.max(.6, this.wantPos.distanceTo(ball) * .12);
      const along = (land.x - this.wantPos.x) * dirX + (land.z - this.wantPos.z) * dirZ;
      this.wantPos.y += retreat * (this.wantPos.y - (land.y ?? this.ground(land.x, land.z))) / Math.max(1, along);
      this.wantPos.x -= dirX * retreat;
      this.wantPos.z -= dirZ * retreat;
    }
  }

  /** Putting view: ball near the bottom of frame, cup beyond it. */
  putt(ball, dirX, dirZ, distance, lift = 0, golfer = null) {
    if (this.mode !== 'putt') this.snap = true;
    this.mode = 'putt';
    this.stiffness = 7;
    const d = Math.min(distance, 28);
    const back = 3.0 + d * 0.2;
    const up = 1.2 + d * 0.15 + (this.portrait ? 0.35 : 0);
    // A little off to the side away from the golfer (who stands on the left
    // of the line), so they share the frame with the ball instead of
    // blocking it from the left edge
    const off = 0.55;
    this.wantPos.set(ball.x - dirX * back - dirZ * off, ball.y + up, ball.z - dirZ * back + dirX * off);
    const ahead = Math.max(1.5, d * 0.62);
    this.wantLook.set(ball.x + dirX * ahead, ball.y + lift, ball.z + dirZ * ahead);
    this.fit(ball.x, ball.y, ball.z, -0.42);
    const cup = this.world?.cup;
    const cupX = cup?.x ?? ball.x + dirX * distance;
    const cupZ = cup?.z ?? ball.z + dirZ * distance;
    this.puttCup = { x: cupX, y: cup?.y ?? this.ground(cupX, cupZ), z: cupZ };
    if (golfer && distance <= 5 && !this.world?.lane) {
      // Centre the cast of a short putt: shoes, ball and cup. Aiming the
      // optical axis down the shot line alone leaves half the phone empty.
      this.wantLook.set((golfer.x * 2 + ball.x + cupX) / 4,
        (golfer.y + ball.y) / 2 + golfer.scale * .32,
        (golfer.z * 2 + ball.z + cupZ) / 4);
      this.wantPos.set(ball.x - dirX * 2.15 - dirZ * .72, ball.y + 1.38,
        ball.z - dirZ * 2.15 + dirX * .72);
      const points = [ball, this.puttCup];
      for (const side of [-.22, .22]) {
        const x = golfer.x + side * dirX, z = golfer.z + side * dirZ;
        points.push({ x, y: golfer.y, z }, { x, y: golfer.y + golfer.scale * 1.03, z });
      }
      for (let i = 0; i < 24; i++) {
        this.wantPos.y = Math.max(this.wantPos.y, this.ground(this.wantPos.x, this.wantPos.z) + .85);
        if (points.every(p => {
          const v = this.ndc(p.x, p.y, p.z);
          return v.z > -1 && v.z < 1 && Math.abs(v.x) < .81 && v.y > -.43 && v.y < .66;
        })) break;
        this.wantPos.sub(this.wantLook).multiplyScalar(1.08).add(this.wantLook);
      }
      return;
    }
    if (golfer) this.frameHuman(ball, dirX, dirZ, golfer);
  }

  /** Keep the whole address pose and the cup clear of the putting controls. */
  frameHuman(ball, dirX, dirZ, golfer) {
    if (this.mode === 'putt') {
      const points = [ball, this.puttCup];
      const radius = golfer.scale * .35;
      for (const x of [golfer.x - radius, golfer.x + radius]) {
        for (const z of [golfer.z - radius, golfer.z + radius]) {
          for (const y of [golfer.y - .03, golfer.y + golfer.scale * 1.05]) points.push({ x, y, z });
        }
      }
      for (let i = 0; i < 32; i++) {
        this.wantPos.y = Math.max(this.wantPos.y, this.ground(this.wantPos.x, this.wantPos.z) + .9);
        if (points.every(({ x, y, z }) => {
          const p = this.ndc(x, y, z);
          return p.z > -1 && p.z < 1 && p.x >= -.55 && p.x <= .71 && p.y >= -.51 && p.y <= .71;
        })) break;
        // Dolly along the optical axis so every point converges toward the safe area.
        this.wantPos.sub(this.wantLook).multiplyScalar(1.12).add(this.wantLook);
      }
      return;
    }
    if (this.mode === 'aim' && this.dogWeight > 0) {
      this.wantPos.copy(this.addressCamera);
      this.wantLook.copy(this.addressLook);
    }
    if (this.mode === 'aim' && this.onTee && this.camera.aspect < .75) {
      // Put the lens between the player and ball laterally. Panning alone to
      // clear the minimap would crop the golfer's outside shoulder.
      const side = (golfer.z - this.wantPos.z) * dirX - (golfer.x - this.wantPos.x) * dirZ;
      const x = this.wantPos.x - dirZ * side * .7, z = this.wantPos.z + dirX * side * .7;
      if (!this.world.trees.some(tree => Math.hypot(x - tree.x, z - tree.z) < tree.cr + 1.2)) {
        this.wantPos.set(x, Math.max(this.wantPos.y, this.ground(x, z) + .9), z);
      }
    }
    if (this.mode === 'aim' && (this.longTee || this.downhillTee)) {
      // Size the address pose while retaining its shoulder offset and crest clearance.
      const footY = this.ndc(golfer.x, golfer.y, golfer.z).y;
      const span = this.ndc(golfer.x, golfer.y + golfer.scale * .96, golfer.z).y - footY;
      const targetSpan = (this.portrait ? .38 : .46) / (1 - .24 * this.swingZoom);
      const back = (ball.x - this.wantPos.x) * dirX + (ball.z - this.wantPos.z) * dirZ;
      if (span > 0 && span < targetSpan && back > 0) {
        const advance = back * (1 - span / targetSpan);
        const x = this.wantPos.x + dirX * advance, z = this.wantPos.z + dirZ * advance;
        if (!this.world.trees.some(t => Math.hypot(x - t.x, z - t.z) < t.cr + 1.2)) {
          const y = ball.y + (this.wantPos.y - ball.y) * (1 - advance / back);
          this.wantPos.set(x, Math.max(this.ground(x, z) + .9, y, this.teeCrestFloor + this.teeCrestSlope * (back - advance)), z);
        }
      }
      this.fit(golfer.x, golfer.y, golfer.z, -.53);
    }
    if (this.mode === 'aim' && (this.crestLift > 0 || this.longTee || this.downhillTee)) {
      this.fitAimTargets(ball, dirX, dirZ, golfer);
      if (this.onTee) this.keepTeeAddressReadable(ball, dirX, dirZ, golfer);
      if (this.dogWeight > 0) this.blendDogFocus();
      return;
    }
    const center = { x: golfer.x, y: golfer.y + golfer.scale * .48, z: golfer.z };
    // Keep the landing sightline while sizing the golfer at address.
    for (let i = 0; i < 8; i++) {
      const foot = this.ndc(golfer.x, golfer.y, golfer.z).clone();
      const head = this.ndc(golfer.x, golfer.y + golfer.scale * .96, golfer.z).clone();
      const span = head.y - foot.y;
      const min = this.portrait ? .44 : .48, max = this.portrait ? .72 : .85;
      if (span > min && span < max) break;
      const target = (span < min ? min : max) / (1 - .24 * (this.swingZoom ?? 0));
      const factor = Math.max(.8, Math.min(1.25, span / target));
      this.wantPos.sub(ball).multiplyScalar(factor).add(ball);
      this.fit(ball.x, ball.y, ball.z, -.42);
    }
    if (this.portrait) {
      const p = this.ndc(center.x, center.y, center.z);
      if (p.x < -.65) {
        const halfWidth = this.wantPos.distanceTo(this.wantLook) / this.camera.projectionMatrix.elements[0];
        const shift = (-.65 - p.x) * halfWidth;
        this.wantLook.x += dirZ * shift;this.wantLook.z -= dirX * shift;
      }
    }
    if (this.mode === 'aim') {
      this.fitAimTargets(ball, dirX, dirZ, golfer);
      if (this.onTee) this.keepTeeAddressReadable(ball, dirX, dirZ, golfer);
      if (this.dogWeight > 0) this.blendDogFocus();
    }
  }

  keepTeeAddressReadable(ball, dirX, dirZ, golfer) {
    const foot = this.ndc(golfer.x, golfer.y, golfer.z).y;
    const height = this.ndc(golfer.x, golfer.y + .96 * golfer.scale, golfer.z).y - foot;
    const minimum = this.portrait ? .32 : .40;
    if (height >= minimum && foot >= -.68) return;

    // A distant ridge can require a bird's-eye view to see the landing.
    // When that would hide the address, frame the player and the shot line.
    const back = golfer.scale * .96 * this.camera.projectionMatrix.elements[5]
      / (minimum * 1.14) * (1 - .24 * this.swingZoom);
    const side = ((golfer.z - ball.z) * dirX - (golfer.x - ball.x) * dirZ) * .65;
    const x = ball.x - dirX * back - dirZ * side;
    const z = ball.z - dirZ * back + dirX * side;
    if (this.world.trees.some(tree => Math.hypot(x - tree.x, z - tree.z) < tree.cr + 1.2)) return;
    const addressPitch = this.aimArcCrown && !this.teeHasCrest ? .16 : .32;
    this.wantPos.set(x, Math.max(this.ground(x, z) + .9, ball.y + addressPitch * back), z);
    const offset = this.camera.aspect < .75 ? .5 : 0;
    this.wantLook.set(ball.x + dirX * 32 - dirZ * offset, ball.y,
      ball.z + dirZ * 32 + dirX * offset);
    this.fit(golfer.x, golfer.y, golfer.z, -.53);
    if (this.aimArcCrown) this.fitAimTargets(ball, dirX, dirZ, golfer);
  }

  /** Follow a ball in flight from behind and above. */
  chase(ball, dt = 1 / 60) {
    const entering = this.mode !== 'chase';
    if (entering) {
      this.mode = 'chase';
      this.chaseT = 0;
      this.chaseDir = { x: 0, z: 0 };
    }
    this.chaseT += dt;
    // Ease in from the address view, then stay tight on the ball
    this.stiffness = Math.min(9, 2.5 + this.chaseT * 9);
    const vh = Math.hypot(ball.vx, ball.vz) || 1;
    // Direction of travel, smoothed: a ball rising almost straight up (a
    // wedge) has little sideways speed, and the camera must not spin with it
    const ndx = ball.vx / vh, ndz = ball.vz / vh;
    const follow = entering ? 1 : 1 - Math.exp(-6.32 * dt);
    this.chaseDir.x += (ndx - this.chaseDir.x) * follow;
    this.chaseDir.z += (ndz - this.chaseDir.z) * follow;
    const dl = Math.hypot(this.chaseDir.x, this.chaseDir.z) || 1;
    const dx = this.chaseDir.x / dl, dz = this.chaseDir.z / dl;
    const height = Math.max(0, ball.y - this.ground(ball.x, ball.z));
    // A steep flight: pull back and look down the line rather than up at the
    // ball against the sky, so the ground and the target stay in frame
    const steep = Math.min(1, Math.max(0, (ball.vy / vh - 0.5) / 1.5));
    const back = 7 + height * (0.3 + 0.5 * steep);
    // (lifted clear for the first second, so it never sweeps through the golfer)
    const clear = 2.6 * Math.max(0, 1 - this.chaseT / 1.1);
    this.wantPos.set(ball.x - dx * back, ball.y + 2.2 + height * (0.1 + 0.25 * steep) + clear, ball.z - dz * back);
    this.wantLook.set(ball.x + dx * (6 + 10 * steep), ball.y - height * (0.15 + 0.45 * steep), ball.z + dz * (6 + 10 * steep));
  }

  /**
   * The reverse angle: down by the landing area, looking back up the flight
   * as the ball comes in, pitches a few yards in front of the lens and runs
   * out. Placed off the landing point (not the finish), so the ball is big in
   * frame when it lands however far it then rolls, and moved if a tree or a
   * building would be in the way.
   */
  landing(ball, plan, fromX, fromZ, dt = 1 / 60) {
    if (this.mode !== 'landing') {
      this.mode = 'landing';
      this.lookLift = 0.25;
      let dx = plan.landX - fromX, dz = plan.landZ - fromZ;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const roll = Math.hypot(plan.restX - plan.landX, plan.restZ - plan.landZ);
      // A short shot (an approach, a pitch) is watched from behind and above,
      // looking at the target: the reverse angle would show only sky behind
      // a ball dropping in steeply. Longer shots keep the reverse angle.
      const short = len < 85;
      const ahead = short ? -Math.min(16, 6 + len * 0.12) : Math.max(6, Math.min(13, 5 + roll * 0.55));
      const ly = this.ground(plan.landX, plan.landZ) + 0.6;
      let best = null;
      const spots = short ? [[2.2, 5.5], [-2.2, 5.5], [0, 8]] : [[3.6, 1.7], [-3.6, 1.7], [5.5, 4.5], [-5.5, 4.5], [0, 9]];
      for (const [side, up] of spots) {
        const px = plan.landX + dx * ahead - dz * side;
        const pz = plan.landZ + dz * ahead + dx * side;
        const py = this.ground(px, pz) + up;
        best = best || [px, py, pz];
        // Clear to where it lands, and to where the ball is right now
        if (this.clearLine(px, py, pz, plan.landX, ly, plan.landZ) && this.clearLine(px, py, pz, ball.x, ball.y, ball.z)) {
          best = [px, py, pz];
          break;
        }
      }
      this.pos.set(best[0], best[1], best[2]);
      this.wantPos.copy(this.pos);
      this.look.set(ball.x, ball.y, ball.z);
    }
    // Tight on the ball in the air, a little looser once it is running
    this.stiffness = ball.mode === 'air' ? 14 : 6;
    // Once it is down, frame it a little below centre: the callout ("FAIRWAY!")
    // sits a third of the way down the screen and must not cover the ball
    const dist = Math.hypot(this.pos.x - ball.x, this.pos.z - ball.z);
    const lift = ball.mode === 'air' ? 0.25 : 0.25 + dist * 0.17;
    this.lookLift = (this.lookLift ?? 0.25) + (lift - (this.lookLift ?? 0.25)) * (1 - Math.exp(-5 * dt));
    // A ball still high above its landing spot: look between the two, so the
    // ground it is falling onto stays in frame instead of an empty sky
    const ly = this.ground(plan.landX, plan.landZ);
    const up = ball.mode === 'air' ? Math.min(1, Math.max(0, (ball.y - ly - 3) / 10)) * 0.6 : 0;
    this.wantLook.set(ball.x + (plan.landX - ball.x) * up, ball.y + this.lookLift + (ly - ball.y) * up, ball.z + (plan.landZ - ball.z) * up);
    // A long run-out: truck along behind it rather than watch it shrink
    if (ball.mode !== 'air') {
      const dx = this.pos.x - ball.x, dz = this.pos.z - ball.z;
      const d = Math.hypot(dx, dz);
      if (d > 5.5) {
        const x = ball.x + (dx / d) * 5.5, z = ball.z + (dz / d) * 5.5;
        this.wantPos.set(x, this.ground(x, z) + 1.4, z);
      }
    }
  }

  /**
   * A short shot (a pitch, an approach): stay behind the golfer, rise a
   * little, and look between the ball and where it will land, so the green
   * is in frame the whole way and the ball drops into it. (Chasing a wedge
   * up into the sky showed nothing but sky and backdrop.)
   */
  approach(ball, plan) {
    if (this.mode !== 'approach') {
      this.mode = 'approach';
      this.approachFrom = this.pos.clone();
    }
    this.stiffness = 2.2;
    const f = this.approachFrom;
    this.wantPos.set(f.x, f.y + 1.2, f.z);
    const ly = this.ground(plan.landX, plan.landZ);
    this.wantLook.set((ball.x + plan.landX) / 2, Math.min(ball.y, (ball.y + ly) / 2 + 1), (ball.z + plan.landZ) / 2);
  }

  /** Hold position, keep the ball in frame. */
  watch(ball, lead = 0) {
    this.mode = 'watch';
    this.stiffness = 5;
    this.wantLook.set(ball.x + ball.vx * lead, ball.y, ball.z + ball.vz * lead);
  }

  /**
   * Hole intro: t 0..1. Starts at the flag and pulls back down the hole to
   * the tee, so the whole thing is revealed in the order you will play it.
   */
  flyover(t) {
    this.mode = 'flyover';
    this.stiffness = 5;
    const { tee, cup } = this.world;
    const e = t * t * (3 - 2 * t);
    let dx = cup.x - tee.x, dz = cup.z - tee.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    // Travel from just short of the green back to behind the tee
    const along = (len - 24) * (1 - e) - 9 * e;
    const side = Math.sin(e * Math.PI) * Math.min(26, len * 0.1);
    const x = tee.x + dx * along - dz * side;
    const z = tee.z + dz * along + dx * side;
    const y = this.ground(x, z) + 5 + Math.sin(e * Math.PI) * Math.min(30, len * 0.11) + (1 - e) * 5;
    this.wantPos.set(x, y, z);
    // Keep the flag in shot, then settle onto the line of the tee shot
    const k = Math.max(0, Math.min(1, (e - 0.72) / 0.28));
    const lk = k * k * (3 - 2 * k);
    const farX = tee.x + dx * Math.min(len, 60), farZ = tee.z + dz * Math.min(len, 60);
    this.wantLook.set(cup.x + (farX - cup.x) * lk, cup.y + 1.5, cup.z + (farZ - cup.z) * lk);
  }

  orbit(x, y, z, radius, height, angle) {
    this.mode = 'orbit';
    this.stiffness = 4;
    this.wantPos.set(x + Math.cos(angle) * radius, y + height, z + Math.sin(angle) * radius);
    this.wantLook.set(x, y + 0.3, z);
  }

  update(dt) {
    this.t += dt;
    // Never let the lens dip under the turf
    const minY = this.ground(this.wantPos.x, this.wantPos.z) + 0.9;
    if (this.wantPos.y < minY) this.wantPos.y = minY;
    // ...nor through a cave's roof
    const roof = this.world?.ceilingAt ? this.world.ceilingAt(this.wantPos.x, this.wantPos.z) - 3 : Infinity;
    if (this.wantPos.y > roof) this.wantPos.y = Math.max(minY, roof);

    if (this.snap) {
      this.pos.copy(this.wantPos);
      this.look.copy(this.wantLook);
      this.snap = false;
    } else {
      const k = 1 - Math.exp(-this.stiffness * dt);
      this.pos.lerp(this.wantPos, k);
      this.look.lerp(this.wantLook, Math.min(1, k * 1.4));
    }
    const floor = this.ground(this.pos.x, this.pos.z) + 0.7;
    if (this.pos.y < floor) this.pos.y = floor;
    if (this.world?.ceilingAt) this.pos.y = Math.min(this.pos.y, Math.max(floor, this.world.ceilingAt(this.pos.x, this.pos.z) - 2.5));

    this.camera.position.copy(this.pos);
    if (this.shake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-9 * dt);
    }
    this.camera.lookAt(this.look);
  }
}
