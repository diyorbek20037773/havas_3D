/**
 * Loads the store into the engine scene: temporary blockout + lights + store-like environment,
 * then the products. Code-split from the main bundle (engine/scene.ts imports it lazily).
 */
import {
  BackSide,
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  Vector3,
  type PerspectiveCamera,
  type WebGPURenderer,
} from 'three/webgpu';
import { effect } from '@preact/signals';
import { addSceneNote, loadMark, setLoadProgress } from '../engine/debugNote';
import { tierApplied } from '../engine/display';
import { autoSelectTier, qualitySource } from '../engine/quality';
import { camParam, EXTRA_VIEWS, shelfView, yawPitch, type CameraView } from '../engine/views';
import { bootNav, playerState } from '../nav/world';
import { preloadAtlas } from '../products/labels/preload';
import { buildAoDecals } from './aoDecals';
import { captureStoreEnvironment } from './envCapture';
import { loadBlockout } from './blockout';
import type { Shelf, ShelvesFile, V3 } from './shelves';
import { fetchJson } from '../data/fetchJson';

export interface StoreWorldContext {
  renderer: WebGPURenderer;
  scene: Scene;
  camera: PerspectiveCamera;
}

interface LayoutLite {
  hall: { width: number; depth: number; height: number };
  cameras: { eyeHeight: number; views: { id: string; pos: V3; target: V3 }[] };
  ceiling: { lightLines: { y: number; lines: { from: [number, number]; to: [number, number] }[] } };
}

/** Diffuse + specular weight of the captured store environment (the hemisphere light adds the rest). */
const ENV_INTENSITY = 0.45;

function getJson<T>(url: string): Promise<T> {
  return fetchJson<T>(url);
}

/** A coarse grey box of this store with its LED lines, as the specular/diffuse environment. */
function storeEnvironment(renderer: WebGPURenderer, scene: Scene, layout: LayoutLite): void {
  const env = new Scene();
  const { width: W, depth: D, height: H } = layout.hall;
  const room = new Mesh(
    new BoxGeometry(W, H, D),
    new MeshBasicMaterial({ color: new Color(0.42, 0.42, 0.41), side: BackSide }),
  );
  room.position.y = H / 2;
  env.add(room);
  const floor = new Mesh(
    new BoxGeometry(W, 0.01, D),
    new MeshBasicMaterial({ color: new Color(0.3, 0.3, 0.29) }),
  );
  floor.position.y = 0.01;
  env.add(floor);
  const lamp = new MeshBasicMaterial({ color: new Color(6, 6, 5.8) });
  for (const l of layout.ceiling.lightLines.lines) {
    const [x0, z0] = l.from;
    const [x1, z1] = l.to;
    const m = new Mesh(
      new BoxGeometry(Math.abs(x1 - x0) + 0.12, 0.02, Math.abs(z1 - z0) + 0.12),
      lamp,
    );
    m.position.set((x0 + x1) / 2, layout.ceiling.lightLines.y, (z0 + z1) / 2);
    env.add(m);
  }
  const pmrem = new PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.02, 0.1, 60, { position: new Vector3(0, 1.6, 0) });
  pmrem.dispose();
  scene.environment = rt.texture;
  // the hemisphere light already gives the diffuse fill; the environment is mostly for specular
  scene.environmentIntensity = 0.45;
}

function lights(scene: Scene, layout: LayoutLite): Group {
  const g = new Group();
  g.name = 'blockout_lights';
  // TEMPORARY lighting (stage 3 replaces it with Cycles lightmaps): overhead fill + slightly raking key.
  const hemi = new HemisphereLight(new Color('#eef1f4'), new Color('#6e675c'), 0.55);
  g.add(hemi);
  const sun = new DirectionalLight(new Color('#fbfbf8'), 1.8);
  sun.position.set(3.5, 12, 5.5);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const hx = layout.hall.width / 2 + 1;
  const hz = layout.hall.depth / 2 + 1;
  const r = Math.hypot(hx, hz);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 30 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.015;
  sun.shadow.radius = 3;
  // the shadow casters (store shell) are static: render the 4096² map once, not every frame
  sun.shadow.autoUpdate = false;
  g.add(sun, sun.target);
  // aisle fills: ceiling LED lines on both sides of every aisle light the shelf fronts from ~50° above
  // (gondola fronts face ±X, wall fixtures ±Z). Shadowless; the lightmap bake replaces all of this.
  for (const [x, z, i] of [
    [1, 0.15, 0.85],
    [-1, -0.15, 0.85],
    [0.1, 1, 0.45],
    [-0.1, -1, 0.35],
  ] as const) {
    const f = new DirectionalLight(new Color('#f6f8fb'), i);
    f.position.set(x * 8, 9, z * 8);
    f.target.position.set(0, 0, 0);
    g.add(f, f.target);
  }
  scene.add(g);
  return g;
}

/** Resolves `?cam=` to a view (layout views, or the extra shelf views). */
function resolveView(id: string, layout: LayoutLite, shelves: Shelf[]): CameraView | null {
  const v = layout.cameras.views.find((x) => x.id === id);
  if (v) return { id, pos: v.pos, target: v.target };
  const e = EXTRA_VIEWS[id];
  const s = e && shelves.find((x) => x.id === e.shelf);
  if (!e || !s) return null;
  return { id, ...shelfView(s, e.dist, e.lookY, layout.cameras.eyeHeight) };
}

async function applyView(view: CameraView, camera: PerspectiveCamera): Promise<void> {
  const { yaw, pitch } = yawPitch(view.pos, view.target);
  camera.position.set(...view.pos);
  camera.lookAt(...view.target);
  // The player controller (src/player) drives the camera from playerState every frame.
  await bootNav();
  playerState.x = view.pos[0];
  playerState.z = view.pos[2];
  playerState.yaw = yaw;
  playerState.pitch = pitch;
  playerState.vx = playerState.vz = 0;
}

export async function loadStoreWorld(ctx: StoreWorldContext): Promise<void> {
  const { renderer, scene, camera } = ctx;
  setLoadProgress(0.03, 'data');
  preloadAtlas();
  // everything that is only network/decode starts at once: store data, blockout, the product module,
  // and (as soon as shelves.json is in) the catalog + baked label atlas
  const shelvesP = getJson<ShelvesFile>('/data/shelves.json');
  const productsModP = import('../products/productWorld');
  const prefetchP = Promise.all([productsModP, shelvesP]).then(([m, sf]) => m.prefetchProducts(sf));
  prefetchP.catch(() => undefined); // surfaced where it is awaited
  const [layout, shelvesFile, blockout] = await Promise.all([
    getJson<LayoutLite>('/data/store_layout.json'),
    shelvesP,
    loadBlockout(),
  ]);
  loadMark('blockout-loaded');
  setLoadProgress(0.3, 'store');
  // the shell stays out of the scene until its pipelines are compiled (together with the products'),
  // so the frames rendered behind the entry screen never build shaders synchronously
  const shell = new Group();
  shell.name = 'store';
  shell.add(blockout.group, buildAoDecals(shelvesFile, layout.hall));
  lights(scene, layout);
  storeEnvironment(renderer, scene, layout);
  loadMark('env');
  addSceneNote('blockout (temporary, no lightmaps)');

  const cam = camParam(location.search);
  const view = cam ? resolveView(cam, layout, shelvesFile.shelves) : null;
  if (cam && !view) console.warn(`unknown ?cam=${cam}`);
  if (view) await applyView(view, camera);

  const [products, pre] = await Promise.all([productsModP, prefetchP]);
  setLoadProgress(0.4, 'products');
  await products.loadProducts(
    { scene, camera, renderer, shelvesFile },
    pre,
    (f) => setLoadProgress(0.4 + 0.58 * f, 'products'),
    shell,
  );
  loadMark('products-done');
  addSceneNote('products');
  for (const l of scene.getObjectsByProperty('isDirectionalLight', true) as DirectionalLight[]) if (l.castShadow) l.shadow.needsUpdate = true;
  // environment from the store itself (replaces the grey-box stand-in)
  try {
    scene.environment = await captureStoreEnvironment(renderer, scene, new Vector3(0, 1.7, 0));
    scene.environmentIntensity = ENV_INTENSITY;
    addSceneNote('env: store capture');
  } catch (e) {
    console.warn('store environment capture failed', e);
  }
  loadMark('env-captured');
  if (new URLSearchParams(location.search).has('debug'))
    (window as unknown as { __havas?: unknown }).__havas = { scene, renderer, camera };
  setLoadProgress(1, 'ready');
  document.documentElement.dataset.storeReady = '1';
  // settle the quality tier on the real frame rate, then the extras (full-resolution label atlas)
  void autoSelectTier(tierApplied);
  const stop = effect(() => {
    if (qualitySource.value === 'guess') return;
    queueMicrotask(() => {
      stop();
      products.afterReady();
    });
  });
}
