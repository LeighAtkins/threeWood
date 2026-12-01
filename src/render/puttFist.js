import { AnimationClip, Quaternion, Vector3 } from 'three';

// The rig exports independent rig-space joints. Move the entire authored
// closed hand with the upper arm, using the idle shoulder as the attachment.
export function makePuttFist(idle, cheer, joints) {
  const tracks = new Map(cheer.tracks.map(t => [t.name, t]));
  const rightArm = new Set(Object.entries(joints).filter(([name]) =>
    /\|(arm_stretch|forearm_stretch|forearm_twist|c_arm_twist_offset|hand|(?:c_)?(?:index|middle|ring|pinky|thumb)\d(?:_base)?)\.r$/.test(name)
  ).map(([, node]) => node));
  const sample = (track, t) => track.createInterpolant().evaluate(t).slice();
  const shoulderTrack = joints['BlenderChan Rig_rig|arm_stretch.r'] + '.position';
  const from = new Vector3().fromArray(sample(tracks.get(shoulderTrack), .35));
  const to = new Vector3().fromArray(sample(idle.tracks.find(t => t.name === shoulderTrack), .4));
  const axis = new Vector3(.35, .15, 1).normalize();
  const times = [0, .18, .38, .75, 1];
  const angles = [1.23, .80, .84, .86, 1.05];
  return new AnimationClip('PuttFist', 1, idle.tracks.map(original => {
    const track = original.clone();
    const [node, property] = track.name.split('.');
    if (!rightArm.has(node)) {
      track.values = sample(original, .4);
      track.times = new Float32Array([0]);
      return track;
    }
    const source = sample(tracks.get(track.name), .35);
    const values = angles.map(angle => {
      const turn = new Quaternion().setFromAxisAngle(axis, angle);
      if (property === 'position') return new Vector3().fromArray(source).sub(from).applyQuaternion(turn).add(to).toArray();
      if (property === 'quaternion') return new Quaternion().fromArray(source).premultiply(turn).toArray();
      return Array.from(source);
    });
    track.times = new Float32Array(times);
    track.values = new Float32Array(values.flat());
    return track;
  }));
}
