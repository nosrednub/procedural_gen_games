// What the hand is doing, as asked by the game: the gameplay decides an intent
// from what is under the hand (a wire, a fence post, a river, an animal...), and
// the hand painter (hand2d.ts) animates into that pose. Shared contract between
// the two; neither imports the other.

export type HandPose =
  | 'flat' // the wing, riding a line (default)
  | 'point' // index finger out at something
  | 'pinch' // thumb and index together, as if plucking a wire or a fence post
  | 'fist' // a clenched fist (pushing into the wind, or holding on)
  | 'open' // fingers spread wide
  | 'palmUp' // the hand turned over, palm to the sky (catching rain, snow, light)
  | 'wave' // waving at someone (an animal, a passing car)
  | 'grip' // fingers curled as if holding a rail
  | 'hold'; // closed round the stick of something held out of the window (held.ts); not asked by the game

export interface HandIntent {
  pose: HandPose;
  /** Where the hand is attending, in reference coordinates (1344 x 756), if anywhere. */
  aim?: [number, number];
  /** 0..1 how strongly to hold the pose (blend from the current one). */
  strength?: number;
}
