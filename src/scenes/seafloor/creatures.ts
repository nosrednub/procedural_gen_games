// The full pool of seafloor activities. Each chunk draws a few of these by
// weight (rare ones have a low weight), so every patch of seabed has its own
// small cast, and every seed a different one.
import type { ActivityDef } from '../../engine/world';
import { CRAWLERS } from './crawlers';
import { SWIMMERS } from './swimmers';
import { REEF } from './reef';
import { MORE } from './more';

export const POOL: ActivityDef[] = [...CRAWLERS, ...SWIMMERS, ...REEF, ...MORE];
