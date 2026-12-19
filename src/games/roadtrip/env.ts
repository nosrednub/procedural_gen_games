// The shared state of the world around the car: season and weather. The weather
// module writes it every frame; everything else reads it (scenery colours,
// driving speed, the window, the music). One object, so modules never import
// each other for it.

export const env = {
  /** The year, 0..4 going round: 0 spring, 1 summer, 2 autumn, 3 winter (fractions blend). */
  season: 1.3,
  /** 0..1 snow lying on the ground. */
  snowCover: 0,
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
  /** 0..1 how much the weather should slow the car (the driving reads this). */
  caution: 0,
};
export type Env = typeof env;
