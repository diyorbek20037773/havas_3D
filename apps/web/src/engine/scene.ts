import {
  AgXToneMapping,
  Color,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Timer,
  type WebGPURenderer,
} from 'three/webgpu';
import { addSceneNote, mountDebugNote } from './debugNote';
import { runFrameHooks } from './frame';
import { debugStats } from './stats';
import type { BackendName } from './renderer';

export const EYE_HEIGHT = 1.65;
export const FOV = 68;

export function createEmptyScene(): { scene: Scene; camera: PerspectiveCamera } {
  const scene = new Scene();
  // seen only through the storefront glazing until the store HDR exists (stage 3)
  scene.background = new Color('#c9cfd3');
  const camera = new PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.03, 90);
  camera.position.set(11, EYE_HEIGHT, 8);
  camera.lookAt(11, 1.55, 0);
  return { scene, camera };
}

export function startLoop(
  renderer: WebGPURenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  backend: BackendName,
): void {
  // CLAUDE.md §2 rule 10: AgX + sRGB output even before the post stack (stage 4).
  renderer.toneMapping = AgXToneMapping;
  // whites of the temporary rig sit around 0.8 instead of clipping (stage 4 recalibrates to the bake)
  renderer.toneMappingExposure = 0.82;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const onResize = (): void => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', onResize);
  mountDebugNote();

  // The store (blockout + products) is code-split so the first JS stays small (CLAUDE.md §15).
  import('../world/storeWorld')
    .then((m) => m.loadStoreWorld({ renderer, scene, camera }))
    .catch((e: unknown) => {
      console.error('store load failed', e);
      addSceneNote('store load FAILED');
    });

  const timer = new Timer();
  let frames = 0;
  let last = performance.now();
  renderer.setAnimationLoop(() => {
    timer.update();
    runFrameHooks(Math.min(0.1, timer.getDelta()), timer.getElapsed());
    renderer.render(scene, camera);
    frames++;
    const now = performance.now();
    if (now - last >= 500) {
      const info = renderer.info.render;
      debugStats.value = {
        fps: Math.round((frames * 1000) / (now - last)),
        drawCalls: info.drawCalls,
        triangles: info.triangles,
        backend,
        quality: 'auto',
      };
      frames = 0;
      last = now;
    }
  });
}
