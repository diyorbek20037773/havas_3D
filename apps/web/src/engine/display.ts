/**
 * What reaches the screen: the per-tier post pipeline (engine/post.ts, lazy chunk), tier switches and
 * shader precompilation for the pass the scene is actually drawn with.
 *
 * Every pipeline is compiled asynchronously before it is first drawn (WebGPU otherwise builds it
 * synchronously inside a frame and stalls for hundreds of ms): the store/products at load, and the
 * whole scene again before a tier switch (the frame is held meanwhile).
 */
import { effect } from '@preact/signals';
import {
  InstancedMesh,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';
import type { Post } from './post';
import { qualityTier, TIERS, type Tier } from './quality';

interface Display {
  renderer: WebGPURenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  post: Post | null;
  tier: Tier | null;
  hold: boolean;
}

let d: Display | null = null;
let chain: Promise<void> = Promise.resolve();
let postMod: Promise<typeof import('./post')> | null = null;
const tierListeners = new Set<(t: Tier) => void>();

/** Called with the tier once it is live (after the switch), e.g. product density. */
export function onTierApplied(fn: (t: Tier) => void): void {
  tierListeners.add(fn);
  if (d?.tier) fn(d.tier);
}

/** Resolves once `tier` is the live tier. */
export function tierApplied(tier: Tier): Promise<void> {
  if (d?.tier === tier) return Promise.resolve();
  return new Promise((resolve) => {
    const fn = (t: Tier): void => {
      if (t !== tier) return;
      tierListeners.delete(fn);
      resolve();
    };
    tierListeners.add(fn);
  });
}

export function currentTier(): Tier | null {
  return d?.tier ?? null;
}

function inScene(o: Object3D, scene: Scene): boolean {
  for (let p: Object3D | null = o; p; p = p.parent) if (p === scene) return true;
  return false;
}

async function compileWith(
  post: Post | null,
  root: Object3D,
  onProgress?: (f: number) => void,
): Promise<void> {
  const { renderer, scene, camera } = d!;
  const saved = new Map<InstancedMesh, [number, boolean]>();
  root.traverse((o) => {
    if ((o as InstancedMesh).isInstancedMesh) {
      const im = o as InstancedMesh;
      saved.set(im, [im.count, im.visible]);
      im.count = Math.max(1, im.count);
      im.visible = true;
    }
  });
  try {
    const prog = (e: ProgressEvent): void => onProgress?.(e.loaded / Math.max(1, e.total));
    if (post) await post.precompile(root, prog);
    else await renderer.compileAsync(root, camera, scene, prog);
  } catch (e) {
    console.warn('precompile failed', e);
  } finally {
    for (const [im, [c, v]] of saved) {
      im.count = c;
      im.visible = v;
    }
  }
}

/**
 * Compiles every pipeline of `root` for the current display pass. Instanced layers that are empty or
 * hidden right now (LODs, far cards) are compiled too.
 */
let compileQueue: Promise<unknown> = Promise.resolve();

export function precompile(
  root: Object3D,
  onProgress?: (f: number) => void,
  parallel = false,
): Promise<void> {
  // queued by default: callers may start several (cart, products, detail); they run in call order.
  // `parallel`: start now, next to a running compile (renderer.compileAsync snapshots and re-applies
  // its own target/MRT around every chunk, so two can interleave; Dawn then builds both sets of
  // pipelines on its worker threads at once)
  if (parallel) return precompileNow(root, onProgress);
  const run = compileQueue.then(() => precompileNow(root, onProgress));
  compileQueue = run.catch(() => undefined);
  return run;
}

async function precompileNow(root: Object3D, onProgress?: (f: number) => void): Promise<void> {
  if (!d) throw new Error('display not initialised');
  await chain;
  // forced instances must not be drawn while the compile yields to the frame loop
  const hold = inScene(root, d.scene);
  if (hold) d.hold = true;
  try {
    await compileWith(d.post, root, onProgress);
  } finally {
    if (hold) d.hold = false;
  }
}

async function apply(tier: Tier): Promise<void> {
  if (!d || d.tier === tier) return;
  const mod = await (postMod ??= import('./post'));
  const { renderer, scene, camera } = d;
  const spec = TIERS[tier];
  const next = mod.createPost(renderer, scene, camera, spec);
  if (d.post) {
    // compile the whole store for the new pass before the first frame with it
    d.hold = true;
    await compileWith(next, scene);
  }
  renderer.setPixelRatio(spec.pixelRatio(window.devicePixelRatio || 1));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  d.post?.dispose();
  d.post = next;
  d.tier = tier;
  d.hold = false;
  for (const fn of tierListeners) fn(tier);
}

export function initDisplay(
  renderer: WebGPURenderer,
  scene: Scene,
  camera: PerspectiveCamera,
): void {
  d = { renderer, scene, camera, post: null, tier: null, hold: false };
  postMod = import('./post');
  effect(() => {
    const t = qualityTier.value;
    chain = chain
      .then(() => apply(t))
      .catch((e: unknown) => console.error('quality tier switch failed', e));
  });
}

export function renderFrame(): void {
  if (!d || d.hold) return;
  // an async precompile leaves its pass render target + MRT set on the renderer between its chunks;
  // frames must not inherit them
  const { renderer } = d;
  const m = renderer.getMRT();
  const rt = renderer.getRenderTarget();
  const cf = renderer.getActiveCubeFace();
  const ml = renderer.getActiveMipmapLevel();
  if (m) renderer.setMRT(null);
  if (rt) renderer.setRenderTarget(null);
  if (d.post) d.post.render();
  else renderer.render(d.scene, d.camera);
  if (rt) renderer.setRenderTarget(rt, cf, ml);
  if (m) renderer.setMRT(m);
}
