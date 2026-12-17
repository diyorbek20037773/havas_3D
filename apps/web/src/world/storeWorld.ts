/**
 * Loads the store into the engine scene, then the products. Code-split from the main bundle.
 *
 * Default: the baked Blender store (store.glb + Cycles lightmaps + store HDR + product probes, see
 * storeGlb.ts). `?blockout=1`, or a build without /assets/store/, keeps the temporary Three.js blockout
 * with its stand-in lights.
 */
import { attachFpCart } from './fpCart';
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
import { precompile, tierApplied } from '../engine/display';
import { autoSelectTier, qualitySource, qualityTier } from '../engine/quality';
import { camParam, EXTRA_VIEWS, shelfView, yawPitch, type CameraView } from '../engine/views';
import { bootNav, playerState } from '../nav/world';
import { preloadAtlas } from '../products/labels/preload';
import { buildAoDecals } from './aoDecals';
import { captureStoreEnvironment } from './envCapture';
import { loadBlockout } from './blockout';
import {
  fetchStoreManifest,
  loadBakedStore,
  loadStoreEnvironment,
  STORE_BASE,
  type BakedStore,
} from './storeGlb';
import { loadProbes } from './probes';
import { BAKED_EXPOSURE } from '../engine/scene';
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
  loadMark('store-world-start');
  preloadAtlas();
  const useBlockout = new URLSearchParams(location.search).has('blockout');
  // everything that is only network/decode starts at once: store data, store geometry, the product
  // module, and (as soon as shelves.json is in) the catalog + baked label atlas
  const shelvesP = getJson<ShelvesFile>('/data/shelves.json');
  const productsModP = import('../products/productWorld');
  const prefetchP = Promise.all([productsModP, shelvesP]).then(([m, sf]) => m.prefetchProducts(sf));
  prefetchP.catch(() => undefined); // surfaced where it is awaited
  const layoutP = getJson<LayoutLite>('/data/store_layout.json');
  const manifest = useBlockout ? null : await fetchStoreManifest();
  // load progress: store download 0.05-0.5, product build + pipeline compile 0.5-0.98 (they overlap)
  let fStore = 0;
  let fProducts = 0;
  const progress = (): void =>
    setLoadProgress(0.05 + 0.45 * fStore + 0.48 * fProducts, fStore < 1 ? 'store' : 'products');
  const bakedP = manifest ? loadBakedStore(manifest, (f) => ((fStore = f), progress())) : null;
  const probesP = manifest ? loadProbes(STORE_BASE) : Promise.resolve(false);
  const [layout, shelvesFile] = await Promise.all([layoutP, shelvesP]);

  const cam = camParam(location.search);
  const view = cam ? resolveView(cam, layout, shelvesFile.shelves) : null;
  if (cam && !view) console.warn(`unknown ?cam=${cam}`);
  if (view) await applyView(view, camera);

  // the products (CPU unit build + pipeline compile) do not need the store: they build while the store
  // geometry is still downloading, the shell's compile follows once it is in (§15 "kirish <= 6 s").
  // The stand-in environment is rendered first: a PMREM render must not interleave with an async compile.
  storeEnvironment(renderer, scene, layout);
  // the first-person cart needs nothing from the store: its pipelines compile first, while the store
  // and product data are still downloading (it joins the shell once that is compiled)
  const cart = new Group();
  cart.name = 'fp-cart';
  attachFpCart(cart, camera);
  const cartCompiled = precompile(cart).then(() => loadMark('cart-compiled'));
  const productsP = Promise.all([productsModP, prefetchP, probesP]).then(
    async ([products, pre]) => {
      await products.loadProducts(
        { scene, camera, renderer, shelvesFile },
        pre,
        (f) => ((fProducts = f), progress()),
      );
      return products;
    },
  );
  productsP.catch(() => undefined); // surfaced where it is awaited

  const store = await (bakedP ?? loadBlockout());
  const baked = manifest ? (store as BakedStore) : null;
  fStore = 1;
  progress();
  loadMark(baked ? 'store-loaded' : 'blockout-loaded');
  // the shell stays out of the scene until its pipelines are compiled, so the frames rendered behind
  // the entry screen never build shaders synchronously
  const shell = new Group();
  shell.name = 'store';
  if (baked) {
    shell.add(baked.group);
    // all store light is baked: no dynamic lights; reflections + background from the Blender HDR
    // the store HDR (reflections only on baked surfaces) is not on the critical path: the grey-box
    // environment stands in until it arrives (§15: store enterable first, the rest in the background)
    renderer.toneMappingExposure = BAKED_EXPOSURE;
    const hasProbes = await probesP;
    addSceneNote(`baked store (${baked.meshes} meshes, lightmaps${hasProbes ? ', probes' : ''})`);
  } else {
    shell.add(
      (store as Awaited<ReturnType<typeof loadBlockout>>).group,
      buildAoDecals(shelvesFile, layout.hall),
    );
    lights(scene, layout);
    addSceneNote('blockout (temporary, no lightmaps)');
  }
  loadMark('env');
  // the shell compiles as soon as it is in, alongside the product pipelines still building
  await cartCompiled;
  shell.add(cart);
  loadMark('store-compile-start');
  const [products] = await Promise.all([productsP, precompile(shell, undefined, true)]);
  scene.add(shell);
  loadMark('store-compiled');
  if (baked) products.setStoreTriangles(baked.triangles);
  loadMark('products-done');
  addSceneNote('products');
  if (!baked) {
    for (const l of scene.getObjectsByProperty('isDirectionalLight', true) as DirectionalLight[])
      if (l.castShadow) l.shadow.needsUpdate = true;
    // environment from the store itself (replaces the grey-box stand-in)
    try {
      scene.environment = await captureStoreEnvironment(renderer, scene, new Vector3(0, 1.7, 0));
      scene.environmentIntensity = ENV_INTENSITY;
      addSceneNote('env: store capture');
    } catch (e) {
      console.warn('store environment capture failed', e);
    }
    loadMark('env-captured');
  }
  if (new URLSearchParams(location.search).has('debug'))
    (window as unknown as { __havas?: unknown }).__havas = { scene, renderer, camera };
  setLoadProgress(1, 'ready');
  document.documentElement.dataset.storeReady = '1';
  // §15: enterable first; then the rest in the background, one download at a time so it does not
  // compete with the first frames: store detail (signs, chiller interiors, props), then the store HDR
  if (baked && manifest)
    void (async () => {
      try {
        const tris = await baked.loadDetail((root) => precompile(root));
        products.setStoreTriangles(baked.triangles);
        addSceneNote(`store detail (+${Math.round(tris / 1000)}k tris)`);
        loadMark('store-detail');
      } catch (e) {
        console.warn('store detail failed', e);
      }
      const env = await loadStoreEnvironment(renderer, manifest).catch(
        (e: unknown) => (console.warn('store HDR failed', e), null),
      );
      if (env) {
        scene.environment = env;
        scene.environmentIntensity = 1;
        addSceneNote('store HDR');
        loadMark('store-hdr');
      }
    })();
  // settle the quality tier on the real frame rate, then the extras (full-resolution label atlas and lightmaps)
  void autoSelectTier(tierApplied);
  const stop = effect(() => {
    if (qualitySource.value === 'guess') return;
    queueMicrotask(() => {
      stop();
      products.afterReady();
      if (baked && qualityTier.peek() !== 'low') void baked.upgradeLightmaps();
    });
  });
}
