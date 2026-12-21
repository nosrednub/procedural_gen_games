// The child in the back seat, as one body: every length the arm (hand3d-mesh.ts, hand3d.ts), the
// legs and torso (body3d.ts) and the eye (car.ts EYE, head.ts) are built from. Change a proportion
// here and the whole figure follows; nothing else should carry its own copy.
//
// An 8-year-old, about 1.27 m tall. The arm from the usual ratios for a child that size (shoulder to
// elbow about 0.17 of stature, elbow to wrist about 0.135, wrist to fingertip about 0.105; the
// forearm 5-6 cm across, the shoulders about 0.29 m apart). The legs are body3d's own, which read
// right in the picture: by the same ratios they would suit a child a little taller (about 1.4 m), a
// difference kept on purpose (the thighs are seen foreshortened from the eye above them).
// Car space: x forward, y up, z right (the door the child sits by is at +z).

type V3 = [number, number, number];

export const CHILD = {
  /** Years, and standing height (m): what the ratios are taken from. */
  age: 8,
  stature: 1.27,
  /** Shoulder joint to elbow, elbow to wrist (m). The hand, wrist to the middle fingertip, is hand3d-mesh.ts FINGERS' (0.131). */
  upperArm: 0.215,
  forearm: 0.172,
  /** The arm's thickness against the sculpt's first (made for a 10-year-old's 0.245 / 0.185 arm): a multiplier across the forearm and upper arm. */
  armGirth: 0.92,
  /** The right shoulder joint from the eye (m): right of it (toward the door), below it and a little behind it. */
  shoulderFromEye: [-0.05, -0.16, 0.16] as V3,
  /** The middle of the shoulders from the right shoulder joint (m): in from it by half the shoulders' width, a little lower and further back (the child sits turned toward the window). */
  chestFromShoulder: [-0.085, -0.05, -0.145] as V3,
  /** The hip joints on the rear seat (right, left; m). */
  hips: [
    [-0.71, 0.7, 0.605],
    [-0.71, 0.7, 0.435],
  ] as V3[],
  /** Thigh (hip to knee) and shin (knee to ankle), m. */
  thigh: 0.36,
  shin: 0.33,
};
