// The weather and the seasons: a slow clock for the year (a full one in about two
// hours of driving) and a seeded run of weather states, each easing into the next
// (clear, fair cumulus, overcast, drizzle, rain, a storm, fog, snow, a blizzard,
// clearing with a rainbow). Biome-aware: deserts stay mostly clear, coasts and
// lakes fog over at times, mountains and winter turn rain into snow.
//
// This module is the only WRITER of `env` (env.ts); everything else reads it.
// Skylife (decor) calls `update` every frame, just before main applies the sky.
import * as THREE from 'three';
import { RNG, clamp, lerp, smoothstep } from '../../engine/rng';
import { env } from './env';
import type { Route, Biome } from './route';
import { choices } from './choices';

export type WeatherName = 'clear' | 'fair' | 'overcast' | 'drizzle' | 'lightrain' | 'rain' | 'heavyrain' | 'storm' | 'fog' | 'snow' | 'blizzard' | 'clearing';

interface State {
  /** Cloud cover 0..1, and how dark/heavy the clouds are 0..1. */
  cover: number;
  dark: number;
  /** Precipitation 0..1 (rain or snow, by how cold it is). */
  precip: number;
  fog: number;
  wind: number;
  /** Forces snow (the state only comes when it's cold). */
  cold?: boolean;
  lightning?: boolean;
  rainbow?: boolean;
  /** Seconds this state lasts (range). */
  dur: [number, number];
}

export const STATES: Record<WeatherName, State> = {
  clear: { cover: 0.08, dark: 0, precip: 0, fog: 0, wind: 0.2, dur: [100, 240] },
  fair: { cover: 0.42, dark: 0, precip: 0, fog: 0, wind: 0.35, dur: [100, 220] },
  overcast: { cover: 0.88, dark: 0.3, precip: 0, fog: 0.12, wind: 0.4, dur: [70, 160] },
  drizzle: { cover: 0.94, dark: 0.4, precip: 0.32, fog: 0.2, wind: 0.4, dur: [70, 150] },
  lightrain: { cover: 0.97, dark: 0.45, precip: 0.5, fog: 0.18, wind: 0.4, dur: [70, 140] },
  rain: { cover: 1, dark: 0.6, precip: 0.8, fog: 0.25, wind: 0.6, dur: [60, 130] },
  heavyrain: { cover: 1, dark: 0.78, precip: 1, fog: 0.42, wind: 0.7, dur: [45, 100] },
  storm: { cover: 1, dark: 0.85, precip: 1, fog: 0.2, wind: 0.85, lightning: true, dur: [50, 110] },
  fog: { cover: 0.55, dark: 0.1, precip: 0, fog: 0.9, wind: 0.05, dur: [70, 150] },
  snow: { cover: 0.9, dark: 0.15, precip: 0.45, fog: 0.25, wind: 0.3, cold: true, dur: [90, 200] },
  blizzard: { cover: 1, dark: 0.35, precip: 1, fog: 0.45, wind: 0.85, cold: true, dur: [45, 100] },
  clearing: { cover: 0.4, dark: 0.05, precip: 0, fog: 0.05, wind: 0.3, rainbow: true, dur: [55, 95] },
};

/** What tends to follow what (weights; biome and season reweight them). */
const NEXT: Record<WeatherName, Partial<Record<WeatherName, number>>> = {
  clear: { fair: 3, clear: 0.5, fog: 0.6 },
  fair: { clear: 1.5, overcast: 2, fair: 1, fog: 0.4 },
  overcast: { drizzle: 2, lightrain: 1.2, rain: 0.8, fair: 1.2, fog: 0.8, snow: 1.5 },
  drizzle: { lightrain: 1.2, rain: 1, overcast: 1, clearing: 1.2 },
  lightrain: { rain: 1.4, drizzle: 0.8, heavyrain: 0.5, clearing: 1 },
  rain: { storm: 1, heavyrain: 0.8, lightrain: 0.8, drizzle: 0.6, clearing: 1.4 },
  heavyrain: { rain: 1.4, storm: 0.6, clearing: 0.6 },
  storm: { rain: 1.2, heavyrain: 0.8, clearing: 1.2 },
  fog: { clear: 1.2, fair: 1.2, overcast: 1 },
  snow: { blizzard: 1, overcast: 1, snow: 0.6, clearing: 0.8 },
  blizzard: { snow: 2 },
  clearing: { clear: 1.4, fair: 1.6 },
};

const DRY_BIOMES: Biome[] = ['desert', 'canyon'];
const DAMP_BIOMES: Biome[] = ['coast', 'lake', 'wetland'];

/** A clock that keeps going under __rt.step (no wall time): the glass and particles use it. */
export const clock = { t: 0, speed: 0 };
/** How bright the air is (the sky sets it), so drops and flakes match the hour. */
export const airLight = new THREE.Color(1, 1, 1);
/** The colour wet things reflect: the sky low down, through the haze (the sky sets it). */
export const skyTint = new THREE.Color(0.6, 0.64, 0.7);

/** Seconds a change the player asks for takes to come over the land (Weather.glide). */
const QUICK = 2;
/** Seconds of driving for a whole year. */
const YEAR = 7200;
/** How white a ploughed road stays in the cold (env.roadSnow): a dusting at the edges, too little to slow the car (skylife.ts). */
const ROAD_DUST = 0.1;

/** Circular distance between two season values (0..2). */
const sdist = (a: number, b: number) => Math.abs(((a - b + 6) % 4) - 2);
/** How wintry / summery a season value is (0..1). */
export const winterness = (season: number) => smoothstep(0.95, 0.35, sdist(season, 3));
export const summerness = (season: number) => smoothstep(0.95, 0.35, sdist(season, 1));

export class Weather {
  private rng: RNG;
  name: WeatherName = 'clear';
  private left = 0;
  private target: State = STATES.clear;
  private forced: WeatherName | null = null;
  private fixedSeason: number | null = null;
  private dryFor = 99;
  private wetFor = 0;
  /** Seconds since snow last fell (the ploughs and the traffic have been at the road this long). */
  private sinceSnow = 999;
  private winTarget = 0;
  private nextFlash = 5;
  private flashT = 99;
  private flashMag = 0;
  private cold = 0;
  private windBase = 0.3;
  /** Seconds since the player asked for the window (the hand gets in before the glass moves). */
  private userFor = 0;
  private userWas = -1;
  /** The player chose another weather or season (choices.ts): seconds left of its coming over the land. */
  private quick = 0;
  /** What was going on by itself before the player chose, to go back to: the weather, and the time of year (it goes on meanwhile). */
  private wasOn: { name: WeatherName; left: number } | null = null;
  private year: number | null = null;

  constructor(private seed: number, private route: Route, startS: number) {
    this.rng = new RNG((seed ^ 0x5eaf00d) >>> 0);
    const r = this.rng;
    const season = choices.num('season');
    this.fixedSeason = season !== undefined ? clamp(season, 0, 3.999) : null;
    env.season = this.fixedSeason ?? r.range(0, 4);
    const asked = choices.get('weather');
    if (asked in STATES) this.forced = asked as WeatherName;
    this.name = this.forced ?? r.pick(['clear', 'fair', 'fair', 'clear', 'fair'] as WeatherName[]);
    this.target = STATES[this.name];
    this.left = r.range(...this.target.dur) * 0.6;
    this.cold = this.coldAt(startS);
    // Start settled: what a moment like this would already look like.
    this.settle(startS);
    const w = winterness(env.season);
    env.snowCover = Math.max(env.snow > 0.1 ? 0.75 : 0, w > 0.6 ? r.range(0.4, 0.85) : 0);
    env.roadSnow = this.roadSnowTarget();
  }

  /** Jump straight to the state's look (no easing): the start, and testing. */
  private settle(s: number): void {
    const st = this.target;
    const snowFrac = this.snowFrac(st);
    env.weather = this.name;
    env.cover = st.cover;
    env.storm = st.dark;
    env.rain = st.precip * (1 - snowFrac);
    env.snow = st.precip * snowFrac;
    env.fog = this.fogTarget(st, s);
    env.wind = st.wind;
    env.wet = env.rain > 0.1 ? 0.9 : 0;
    if (env.snow > 0.1) env.snowCover = Math.max(env.snowCover, 0.75);
    this.sinceSnow = env.snow > 0.05 ? 0 : 999;
    env.roadSnow = this.roadSnowTarget();
    env.rainbow = st.rainbow ? 1 : 0;
    this.winTarget = env.rain + env.snow > 0.12 ? 1 : 0;
    env.window = this.winTarget;
    env.windowWant = this.winTarget;
    this.caution();
  }

  /** Testing: a state now, eased into (or settled at once); 'auto' hands back to the seeded run. */
  set(name: WeatherName | 'auto', now = false, s = 0): void {
    if (name === 'auto') {
      this.forced = null;
      this.left = 0;
      return;
    }
    this.forced = name;
    this.name = name;
    this.target = STATES[name];
    if (now) this.settle(s);
  }

  /** The player chose (choices.ts): the weather and the season asked for, or as they were going by themselves. */
  chosen(): void {
    const asked = choices.get('weather');
    if (asked in STATES) {
      if (!this.forced) this.wasOn = { name: this.name, left: this.left };
      this.forced = this.name = asked as WeatherName;
    } else if (this.forced) {
      this.forced = null;
      this.name = this.wasOn?.name ?? this.rng.pick(['clear', 'fair', 'overcast'] as WeatherName[]);
      this.left = this.wasOn?.left ?? this.rng.range(...STATES[this.name].dur);
      this.wasOn = null;
    }
    this.target = STATES[this.name];
    const season = choices.num('season');
    if (season !== undefined) {
      if (this.fixedSeason === null) this.year ??= env.season;
      this.fixedSeason = clamp(season, 0, 3.999);
    } else if (this.fixedSeason !== null) {
      // (Held by the address since the start: the season this seed would have had.)
      this.year ??= new RNG((this.seed ^ 0x5eaf00d) >>> 0).range(0, 4);
      this.fixedSeason = null;
    }
    this.quick = QUICK;
  }

  /** What the player chose is still coming over the land. */
  get coming(): boolean {
    return this.quick > 0;
  }

  /**
   * A choice comes over the land in a couple of seconds, the ride waiting or not: clouds, rain, fog, the time of year,
   * and what they leave on the ground. The window and the hand are not hurried: they follow the rain as ever, once the
   * ride goes on.
   */
  glide(dt: number, s: number): void {
    if (this.quick <= 0) return;
    this.quick -= dt;
    const k = this.quick <= 0 ? 1 : 1 - Math.exp(-dt / 0.4);
    const to = (v: number, x: number) => v + (x - v) * k;
    const year = this.fixedSeason ?? this.year;
    if (year !== null) env.season = (env.season + (((year - env.season + 6) % 4) - 2) * k + 4) % 4;
    if (this.quick <= 0 && this.fixedSeason === null) this.year = null;
    this.cold = this.coldAt(s);
    const st = this.target;
    const frac = this.snowFrac(st);
    env.weather = this.name;
    env.cover = to(env.cover, st.cover);
    env.storm = to(env.storm, st.dark);
    env.rain = to(env.rain, st.precip * (1 - frac));
    env.snow = to(env.snow, st.precip * frac);
    env.fog = to(env.fog, this.fogTarget(st, s));
    env.wind = this.windBase = to(this.windBase, st.wind);
    env.rainbow = to(env.rainbow, st.rainbow ? 1 : 0);
    // On the ground: snow lies while it snows and all winter, and is gone where it is warm; rain wets it, and it dries in its own time.
    const snowing = st.precip * frac > 0.1;
    const lies = snowing ? 0.75 : winterness(year ?? env.season) > 0.6 ? 0.6 : 0;
    env.snowCover = to(env.snowCover, lies ? Math.max(lies, env.snowCover) : this.cold > 0.4 ? env.snowCover : 0);
    if (st.precip * (1 - frac) > 0.1) env.wet = to(env.wet, 0.9);
    this.sinceSnow = snowing ? 0 : 999;
    env.roadSnow = to(env.roadSnow, this.roadSnowTarget());
    this.caution();
  }

  /** How cold it is at s: winter, mountains, altitude. */
  private coldAt(s: number): number {
    const w = winterness(env.season);
    const high = this.route.amount(s, 'mountain') + this.route.amount(s, 'pine') * 0.4;
    const alt = smoothstep(250, 900, this.route.roadY(s));
    const summer = summerness(env.season);
    return clamp(Math.max(w, high * (1 - summer * 0.35) * 0.9, alt), 0, 1);
  }

  private snowFrac(st: State): number {
    return st.cold ? 1 : smoothstep(0.45, 0.8, this.cold);
  }

  private sum(s: number, bs: Biome[]): number {
    return bs.reduce((a, b) => a + this.route.amount(s, b), 0);
  }

  private fogTarget(st: State, s: number): number {
    const damp = this.sum(s, DAMP_BIOMES);
    const dry = this.sum(s, DRY_BIOMES);
    // (A forced state, for testing, is shown as asked, wherever the car is.)
    let f = Math.min(1, st.fog * (1 + damp * 0.3)) * (this.forced ? 1 : 1 - dry * 0.7);
    // Early mornings bring a little low mist.
    const d = env.day;
    const dawn = smoothstep(0.88, 0.94, d) * (1 - smoothstep(0.985, 1, d)) + (d < 0.08 ? 1 - smoothstep(0, 0.08, d) : 0);
    f += dawn * 0.22 * (1 - dry) * (st.precip > 0 ? 0 : 1);
    return clamp(f, 0, 1);
  }

  private pickNext(s: number): WeatherName {
    const dry = this.sum(s, DRY_BIOMES);
    const damp = this.sum(s, DAMP_BIOMES);
    const high = this.route.amount(s, 'mountain');
    const lush = (this.route.amount(s, 'paddy') + this.route.amount(s, 'bamboo') + this.route.amount(s, 'forest')) * 0.5;
    const winter = winterness(env.season);
    const summer = summerness(env.season);
    const cold = this.coldAt(s);
    const ws: [WeatherName, number][] = [];
    for (const [k, w0] of Object.entries(NEXT[this.name]) as [WeatherName, number][]) {
      let w = w0;
      const st = STATES[k];
      if (st.precip > 0) w *= (1 - dry * 0.92) * (1 + lush * 0.6);
      if (k === 'clear') w *= 1 + dry * 3;
      if (k === 'fog') w *= (1 + damp * 2.5) * (1 - dry * 0.9) * (1 - summer * 0.4);
      if (st.cold) w *= cold > 0.4 ? 1 + high * 1.5 + winter : 0;
      if (k === 'storm') w *= (1 + summer * 0.8) * (1 - cold * 0.8);
      if (k === 'heavyrain') w *= (1 + summer * 0.4 + lush * 0.5) * (1 - cold * 0.6);
      if (k === 'clearing' && cold > 0.6) w *= 0.6;
      ws.push([k, Math.max(0, w)]);
    }
    const total = ws.reduce((a, b) => a + b[1], 0);
    if (total <= 0) return 'fair';
    let x = this.rng.next() * total;
    for (const [k, w] of ws) if ((x -= w) <= 0) return k;
    return ws[ws.length - 1][0];
  }

  update(dt: number, s: number, speed: number): void {
    clock.t += dt;
    clock.speed = speed;
    if (this.year !== null) this.year = (this.year + (dt * 4) / YEAR) % 4;
    this.glide(dt, s);
    if (this.fixedSeason === null && this.year === null) env.season = (env.season + (dt * 4) / YEAR) % 4;
    this.cold = lerp(this.cold, this.coldAt(s), Math.min(1, dt / 20));
    // The run of states.
    if (!this.forced && (this.left -= dt) <= 0) {
      this.name = this.pickNext(s);
      this.target = STATES[this.name];
      this.left = this.rng.range(...this.target.dur);
    }
    const st = this.target;
    env.weather = this.name;
    // Ease toward the state: clouds gather slowly, rain comes and goes a little faster.
    const ease = (v: number, to: number, tau: number) => v + (to - v) * Math.min(1, dt / tau);
    const snowFrac = this.snowFrac(st);
    // Rain waits for the clouds to arrive.
    const ready = smoothstep(0.6, 0.88, env.cover);
    env.cover = ease(env.cover, st.cover, 18);
    env.storm = ease(env.storm, st.dark, 16);
    env.rain = ease(env.rain, st.precip * (1 - snowFrac) * ready, 9);
    env.snow = ease(env.snow, st.precip * snowFrac * ready, 9);
    env.fog = ease(env.fog, this.fogTarget(st, s), 14);
    const gust = (Math.sin(clock.t * 0.31) * 0.5 + Math.sin(clock.t * 0.83 + 1.3) * 0.3) * 0.12 * (0.3 + st.wind);
    this.windBase = ease(this.windBase, st.wind, 10);
    env.wind = clamp(this.windBase + gust, 0, 1);
    env.rainbow = ease(env.rainbow, st.rainbow ? 1 : 0, st.rainbow ? 10 : 6);
    // Wet surfaces linger; snow lies, then melts when it's warm (faster in the sun).
    if (env.rain > 0.05) env.wet = Math.min(1, env.wet + (env.rain * dt) / 25);
    else env.wet = Math.max(0, env.wet - (dt / 260) * (1 + (1 - env.cover)));
    const warm = 1 - this.cold;
    env.snowCover = clamp(env.snowCover + (env.snow * dt) / 80 - (warm * warm * dt * (0.6 + (1 - env.cover))) / 200, 0, 1);
    // The road whitens after the ground does (traffic and its warmth keep it clear a while), from its
    // edges and the centre line in; it clears faster than the fields once it's warm. Once the snow
    // stops, the ploughs and the traffic clear it even in the cold (the fields stay white): a
    // dusting is left at the edges, and the car is back to its speed within a few minutes.
    if (env.snow > 0.05) this.sinceSnow = 0;
    else this.sinceSnow += dt;
    const rs = this.roadSnowTarget();
    const plough = smoothstep(20, 120, this.sinceSnow);
    env.roadSnow = clamp(env.roadSnow + (rs > env.roadSnow ? (rs - env.roadSnow) * Math.min(1, dt / 45) : -dt * (0.004 + warm * warm * 0.012 + plough * 0.008)), 0, 1);
    // Lightning: soft, distant flashes now and then in a storm.
    this.flashT += dt;
    if (st.lightning && env.storm > 0.6 && env.rain > 0.5 && (this.nextFlash -= dt) <= 0) {
      this.flashT = 0;
      this.flashMag = this.rng.range(0.35, 0.8);
      env.flashAz = this.rng.range(0, Math.PI * 2);
      this.nextFlash = this.rng.range(6, 22);
    }
    // Two quick pulses, then a slow fade.
    const f = this.flashT;
    const pulse = f < 0.06 ? 1 : f < 0.12 ? 0.25 : f < 0.2 ? 0.85 : Math.exp(-(f - 0.2) * 9) * 0.6;
    env.lightning = f < 1.2 ? pulse * this.flashMag : 0;
    // The window: up a moment after it starts raining or snowing (time for the hand to come
    // in), down again a while after it stops.
    const falling = env.rain + env.snow;
    if (falling > 0.12) (this.wetFor += dt), (this.dryFor = 0);
    else if (falling < 0.04) (this.dryFor += dt), (this.wetFor = 0);
    if (this.wetFor > 2.5) this.winTarget = 1;
    if (this.dryFor > 14) this.winTarget = 0;
    // What the window is about to do: 1 from the first drops (the hand can come in before the glass moves).
    env.windowWant = falling > 0.12 || (this.winTarget === 1 && this.dryFor <= 14) ? 1 : 0;
    // The player wound it themselves (the touch menu): the hand comes in first, then the glass goes up.
    if (env.windowUser === 0 || env.windowUser === 1) {
      if (env.windowUser !== this.userWas) (this.userWas = env.windowUser), (this.userFor = 0);
      this.userFor += dt;
      env.windowWant = env.windowUser;
      if (env.windowUser === 0 || this.userFor > 1.2) this.winTarget = env.windowUser;
    }
    // A power window: steady speed (about 3 s end to end), easing at the ends.
    const d = this.winTarget - env.window;
    const v = (1 / 3) * clamp(Math.abs(d) * 14, 0.25, 1);
    if (!(env.windowWait && d > 0)) env.window = clamp(env.window + Math.sign(d) * Math.min(Math.abs(d), v * dt), 0, 1);
    this.caution();
  }

  /** How white the road would get under the snow lying now (it lags behind). */
  private roadSnowTarget(): number {
    const lying = clamp((env.snowCover - 0.2) * 1.35 + env.snow * 0.25, 0, 1) * (env.snowCover > 0.05 ? 1 : 0);
    // (Ploughed: down to a dusting, ROAD_DUST, a while after the snow stops.)
    return Math.min(lying, lerp(1, ROAD_DUST, smoothstep(20, 120, this.sinceSnow)));
  }

  /** How much the weather in the air slows the car (rain, falling snow, fog); the snow on the road slows it apart (skylife.ts). */
  private caution(): void {
    env.caution = clamp(env.rain ** 1.5 * 0.4 + env.snow * 0.45 + smoothstep(0.3, 0.9, env.fog) * 0.6 + env.wet * 0.08, 0, 1);
  }
}
