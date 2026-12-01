// Personalities: every character gets a little temperament the first time the
// engine looks at it (a click, or the idle pass). A primary and a secondary
// trait plus two small numbers, all drawn from a seed that is stable for that
// character, so the same seed of a scene always has the same shy elf and the
// same greedy dog. Reactions (interact.ts) are picked from these.
import type * as THREE from 'three';
import { RNG, hash3 } from './rng';

export type Trait = 'cheerful' | 'shy' | 'grumpy' | 'playful' | 'sleepy' | 'curious' | 'hungry' | 'proud' | 'clumsy' | 'polite';
export const TRAITS: readonly Trait[] = ['cheerful', 'shy', 'grumpy', 'playful', 'sleepy', 'curious', 'hungry', 'proud', 'clumsy', 'polite'];

/**
 * Broad sorts of character. Engine figures are tagged by actors.ts
 * (`userData.kind`); other creatures are inferred (see kindOf). A scene may set
 * `userData.kind` to anything, including its own names ('octopus'), and
 * register reactions for it.
 */
export type Kind = 'person' | 'child' | 'elf' | 'santa' | 'mrs' | 'dog' | 'beast' | 'bird' | 'fish' | 'crawler' | 'thing' | (string & {});

export interface Personality {
  kind: Kind;
  primary: Trait;
  secondary: Trait;
  /** 0..1: how lively (sleepy ones low, playful ones high). */
  energy: number;
  /** 0..1: how much they like company (shy ones low, cheerful ones high). */
  sociability: number;
  /** For this character's own reaction stream. */
  seed: number;
}

/** Trait odds per kind: Santa is never grumpy, birds are rarely proud. */
const ODDS: Record<string, Partial<Record<Trait, number>>> = {
  person: { cheerful: 3, shy: 2, grumpy: 1.5, playful: 1.5, sleepy: 1.5, curious: 2, hungry: 1.5, proud: 1.5, clumsy: 1.5, polite: 2.5 },
  child: { cheerful: 3, shy: 2, grumpy: 0.6, playful: 4, sleepy: 1, curious: 3, hungry: 2, proud: 1, clumsy: 2, polite: 1 },
  elf: { cheerful: 3, shy: 1.5, grumpy: 1, playful: 3, sleepy: 1, curious: 2.5, hungry: 1.5, proud: 2, clumsy: 2, polite: 1.5 },
  santa: { cheerful: 4, polite: 3, hungry: 2.5, sleepy: 1.5, proud: 1, curious: 1, playful: 1.5 },
  mrs: { cheerful: 3, polite: 4, curious: 2, proud: 1, sleepy: 1, playful: 1, hungry: 0.5 },
  dog: { playful: 4, hungry: 3, cheerful: 3, sleepy: 2, curious: 2.5, shy: 1, proud: 0.6, clumsy: 1.5, grumpy: 0.5 },
  beast: { shy: 3, curious: 3, sleepy: 2, proud: 2, hungry: 2.5, grumpy: 1, playful: 1, cheerful: 1 },
  bird: { shy: 3, curious: 3, cheerful: 2, hungry: 2.5, playful: 2, grumpy: 0.6, proud: 0.6 },
  fish: { shy: 3, curious: 3, playful: 2, hungry: 2, sleepy: 1.5, cheerful: 1 },
  crawler: { shy: 3, grumpy: 2.5, curious: 2, hungry: 2, sleepy: 1.5, proud: 1.5 },
  thing: { cheerful: 2, proud: 2, playful: 1, polite: 1 },
};

/** How each trait leans the two numbers [energy, sociability]. */
const LEAN: Record<Trait, [number, number]> = {
  cheerful: [0.65, 0.85], shy: [0.4, 0.15], grumpy: [0.4, 0.25], playful: [0.9, 0.75], sleepy: [0.15, 0.45],
  curious: [0.65, 0.6], hungry: [0.5, 0.5], proud: [0.55, 0.45], clumsy: [0.6, 0.6], polite: [0.45, 0.7],
};

function weighted(rng: RNG, odds: Partial<Record<Trait, number>>, not?: Trait): Trait {
  let sum = 0;
  for (const t of TRAITS) if (t !== not) sum += odds[t] ?? 0;
  let r = rng.next() * sum;
  for (const t of TRAITS) {
    if (t === not) continue;
    r -= odds[t] ?? 0;
    if (r < 0) return t;
  }
  return TRAITS.find((t) => t !== not && (odds[t] ?? 0) > 0) ?? 'cheerful';
}

/** Make a personality for a kind from a seed (pure: same inputs, same character). */
export function makePersonality(kind: Kind, seed: number): Personality {
  const rng = new RNG(hash3(seed, 0x7e5, 0x9a1));
  const odds = ODDS[kind] ?? ODDS.person;
  const primary = weighted(rng, odds);
  const secondary = weighted(rng, odds, primary);
  const a = LEAN[primary];
  const b = LEAN[secondary];
  const jitter = () => rng.range(-0.12, 0.12);
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  return {
    kind,
    primary,
    secondary,
    energy: clamp01(a[0] * 0.7 + b[0] * 0.3 + jitter()),
    sociability: clamp01(a[1] * 0.7 + b[1] * 0.3 + jitter()),
    seed: rng.next() * 4294967296 >>> 0,
  };
}

/** Does this character have the trait (as either of its two)? */
export const has = (p: Personality, t: Trait) => p.primary === t || p.secondary === t;

/** How strongly a trait shows: 1 primary, 0.5 secondary, 0 not at all. */
export const weightOf = (p: Personality, t: Trait) => (p.primary === t ? 1 : p.secondary === t ? 0.5 : 0);

type Leave = { fig?: { head?: unknown; tail?: unknown }; fly?: boolean; sfx?: string };

/**
 * What sort of character an object is: its own `userData.kind` if a scene or
 * the engine set one, otherwise a guess from how it was tagged.
 */
export function kindOf(o: THREE.Object3D, underwater: boolean): Kind {
  const k = o.userData.kind as Kind | undefined;
  if (k) return k;
  const leave = o.userData.leave as Leave | undefined;
  if (!leave) return 'thing';
  if (leave.fly) return underwater ? 'fish' : 'bird';
  const fig = leave.fig;
  if (fig?.head && fig?.tail) return 'beast';
  if (underwater) return 'crawler';
  if (leave.sfx === 'paw') return 'beast';
  return 'thing';
}

/**
 * The character's personality, made on first use and kept in its userData.
 * `fallbackSeed` is used for creatures the engine didn't build (no
 * `userData.pseed`): interact.ts passes a hash of the scene seed and where the
 * creature was first seen, so it is stable for a given seed and view.
 */
export function personalityOf(o: THREE.Object3D, underwater: boolean, fallbackSeed: number): Personality {
  let p = o.userData.personality as Personality | undefined;
  if (p && p.seed !== undefined) return p;
  const kind = kindOf(o, underwater);
  const made = makePersonality(kind, (o.userData.pseed as number | undefined) ?? fallbackSeed);
  // A scene may have pre-set some of it ({ primary: 'grumpy' }): keep those.
  p = { ...made, ...(p ?? {}) };
  o.userData.personality = p;
  return p;
}

/** A short description, for debugging and the report ("shy, hungry dog"). */
export const describe = (p: Personality) => `${p.primary}, ${p.secondary} ${p.kind}`;
