import { AnimationClip, Matrix4, Quaternion, Vector3 } from 'three';

// The export stores wrist and phalanges as rig-space siblings. Pose each
// segment about its own knuckle, preserving the lengths of the raised hand.
export function makePeacePose(raisedArmClip, jointNames) {
  const tracks = raisedArmClip.tracks.map(source => {
    const track = source.clone();
    track.values = source.createInterpolant().evaluate(1 / 3).slice();
    track.times = new Float32Array([0]);
    return track;
  });
  const bindings = new Map(tracks.map(track => [track.name, track.values]));
  const binding = (joint, property) => bindings.get(jointNames['BlenderChan Rig_rig|' + joint + '.r'] + '.' + property);
  const pos = joint => new Vector3().fromArray(binding(joint, 'position'));
  const fingerName = (finger, i) => i === 1 ? finger + '1' : 'c_' + finger + i;
  function move(joint, target, rotation) {
    target.toArray(binding(joint, 'position'));
    const q = binding(joint, 'quaternion');
    new Quaternion().fromArray(q).premultiply(rotation).normalize().toArray(q);
  }
  function basis(up, across) {
    up.normalize();
    across.addScaledVector(up, -up.dot(across)).normalize();
    return new Matrix4().makeBasis(across, up, new Vector3().crossVectors(across, up));
  }
  const wrist = pos('hand');
  const palm = basis(pos('middle1').sub(wrist), pos('index1').sub(pos('pinky1')));
  const forward = basis(new Vector3(.12, 1, .20), new Vector3(1, 0, 0));
  const turn = new Quaternion().setFromRotationMatrix(forward.multiply(palm.transpose()));
  const rotatePoint = p => p.sub(wrist).applyQuaternion(turn).add(wrist);
  move('hand', wrist, turn);
  const directions = {
    index: [[.46, 1, .10], [.47, 1, .08], [.48, 1, .08]],
    middle: [[-.23, 1, .14], [-.25, 1, .10], [-.26, 1, .08]],
    ring: [[-.08, .52, .85], [.03, -.76, .55], [.06, -.9, -.40]],
    pinky: [[-.18, .4, .9], [.04, -.8, .50], [.12, -.9, -.42]],
    thumb: [[.63, .5, .43], [-.4, .64, .58], [-.83, .38, .18]],
  };
  for (const [finger, angles] of Object.entries(directions)) {
    if (finger !== 'thumb') {
      const base = 'c_' + finger + '1_base';
      move(base, rotatePoint(pos(base)), turn);
    }
    const points = [1, 2, 3].map(i => pos(fingerName(finger, i)));
    const target = rotatePoint(points[0].clone());
    for (let i = 0; i < 3; i++) {
      const j = Math.min(i, 1);
      const segment = points[j + 1].clone().sub(points[j]);
      const length = segment.length();
      const direction = new Vector3(...angles[i]).normalize();
      const bend = new Quaternion().setFromUnitVectors(segment.normalize().applyQuaternion(turn), direction);
      move(fingerName(finger, i + 1), target, bend.multiply(turn));
      target.addScaledVector(direction, length);
    }
  }
  return new AnimationClip('CampPeace', 1, tracks);
}
