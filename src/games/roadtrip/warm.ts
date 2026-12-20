// Shaders are compiled the first time something is drawn, and a compile costs from 20 to
// a few hundred milliseconds: a hitch the first time a bridge, a bus or a log cabin comes into
// view. So while the title card is up, everything the drive will need is drawn once: what is
// built already, and a throwaway one of each thing that is only built later (each decor
// module's `warm`, and one of each roadside sight here).
//
// First `compileAsync` (the driver links them in the background where it can), then one real
// draw of the whole scene into the world's own target with nothing culled and nothing hidden, so
// the shadow pass's programs and the driver's per-draw state are made too. The throwaways are
// then taken down without disposing their materials: a disposed material lets its program go,
// and the next one of its kind would compile all over again.
import * as THREE from 'three';
import type { DecorCtx, Warm } from './decor';
import { plansFor, SightKind, Plan } from './sights-plan';
import { buildCabin } from './sight-cabin';
import { buildFisher } from './sight-fisher';
import { buildTown } from './traffic-town';
import { buildStakes } from './sight-stakes';
import { buildPicnic } from './sight-picnic';
import { buildRail } from './sight-rail';

const KINDS: SightKind[] = ['town', 'cabin', 'fisher', 'stakes', 'picnic', 'rail'];

/** One of each roadside sight, well down the road (out of sight, and not one the drive builds soon). */
export function warmSights(c: DecorCtx, from: number): Warm {
  const plans = plansFor(c.route);
  const before = new Set(c.world.children);
  for (const k of KINDS) {
    const p = plans.next(k, from) as Plan | null;
    if (!p) continue;
    try {
      if (p.kind === 'cabin') buildCabin(c, p);
      else if (p.kind === 'fisher') buildFisher(c, p);
      else if (p.kind === 'stakes') buildStakes(c, p);
      else if (p.kind === 'picnic') buildPicnic(c, p);
      else if (p.kind === 'rail') buildRail(c, p);
      else buildTown(c, p);
    } catch (e) {
      console.warn('warm: sight', k, e);
    }
  }
  const roots = c.world.children.filter((o) => !before.has(o));
  return {
    roots,
    done() {
      for (const r of roots) {
        r.removeFromParent();
        r.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      }
    },
  };
}

/**
 * Draw everything once (see above). `target` is the render target the world is drawn into
 * (programs depend on it). Resolves when done; returns the milliseconds spent blocking.
 */
export async function warmShaders(o: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera; target: THREE.WebGLRenderTarget; sets: Warm[] }): Promise<number> {
  const { renderer: r, scene, camera, target, sets } = o;
  // (Throwaways with no home go under the ground, out of sight.)
  const holder = new THREE.Group();
  holder.position.y = -1000;
  for (const s of sets) for (const root of s.roots) if (!root.parent) holder.add(root);
  scene.add(holder);
  const kept: [THREE.Object3D, boolean, boolean][] = [];
  const open = () => {
    kept.length = 0;
    scene.traverse((ob) => {
      kept.push([ob, ob.visible, ob.frustumCulled]);
      ob.visible = true;
      ob.frustumCulled = false;
    });
  };
  const close = () => {
    for (const [ob, v, f] of kept) (ob.visible = v), (ob.frustumCulled = f);
  };
  let ms = 0;
  const prev = r.getRenderTarget();
  try {
    let t0 = performance.now();
    open();
    r.setRenderTarget(target);
    const p = r.compileAsync(scene, camera);
    r.setRenderTarget(prev);
    close();
    ms += performance.now() - t0;
    await Promise.race([p, new Promise((res) => setTimeout(res, 6000))]);
    t0 = performance.now();
    open();
    r.setRenderTarget(target);
    r.render(scene, camera);
    r.setRenderTarget(prev);
    close();
    ms += performance.now() - t0;
  } catch (e) {
    close();
    r.setRenderTarget(prev);
    console.warn('warm: failed', e);
  }
  holder.removeFromParent();
  for (const s of sets) s.done();
  return ms;
}
