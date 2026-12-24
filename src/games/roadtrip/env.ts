// The shared state of the world around the car: season and weather. The weather
// module writes it every frame; everything else reads it (scenery colours,
// driving speed, the window, the music). One object, so modules never import
// each other for it.

export const env = {
  /** The year, 0..4 going round: 0 spring, 1 summer, 2 autumn, 3 winter (fractions blend). */
  season: 1.3,
  /** 0..1 snow lying on the ground. */
  snowCover: 0,
  /** 0..1 snow on the road: it lags the ground, settles from the edges and the centre line in, the wheel tracks last. */
  roadSnow: 0,
  /** 0..1 how hard it is raining / snowing right now. */
  rain: 0,
  snow: 0,
  /** 0..1 fog or mist. */
  fog: 0,
  /** 0..1 wind strength. */
  wind: 0.3,
  /** 0..1 wetness of surfaces (lingers after rain). */
  wet: 0,
  /** 0..1 how far up the side window is (0 down as in the pictures, 1 closed). */
  window: 0,
  /** 0 or 1: where the window is headed. Turns 1 the moment rain or snow starts, a few seconds before the glass moves (the hand should come in on this). */
  windowWant: 0,
  /** The player's own choice for the window (the touch menu): -1 the weather decides, 0 down, 1 up. */
  windowUser: -1,
  /** Something held is still out of the window (held.ts): the glass waits for it to come in. */
  windowWait: false,
  /** 0..1 how much the weather should slow the car (the driving reads this). */
  caution: 0,
  /** The weather state's name (clear, fair, overcast, drizzle, rain, storm, fog, snow, blizzard, clearing). */
  weather: 'fair' as string,
  /** 0..1 cloud cover, and how dark and heavy the clouds are (storm). */
  cover: 0.35,
  storm: 0,
  /** 0..1 a lightning flash right now (soft, distant), and its direction (radians, world azimuth). */
  lightning: 0,
  flashAz: 0,
  /** 0..1 a rainbow after rain (the sky draws it opposite the sun). */
  rainbow: 0,
  /** 0..1 the time of day as the sky last drew it (0.3 afternoon .. 0.36 sunset .. 0.93 sunrise). */
  day: 0.3,
};
export type Env = typeof env;
