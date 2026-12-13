import {
  Color,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  type WebGPURenderer,
} from 'three/webgpu';
import { debugStats } from './stats';
import type { BackendName } from './renderer';

export const EYE_HEIGHT = 1.65;
export const FOV = 68;

export function createEmptyScene(): { scene: Scene; camera: PerspectiveCamera } {
  const scene = new Scene();
  scene.background = new Color('#9a9a9a');

  const floor = new Mesh(
    new PlaneGeometry(40, 40),
    new MeshStandardMaterial({ color: '#8a8a8a', roughness: 0.9 }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const camera = new PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.05, 100);
  camera.position.set(0, EYE_HEIGHT, 4);
  camera.lookAt(0, EYE_HEIGHT, 0);
  return { scene, camera };
}

export function startLoop(
  renderer: WebGPURenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  backend: BackendName,
): void {
  const onResize = (): void => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', onResize);

  let frames = 0;
  let last = performance.now();
  renderer.setAnimationLoop(() => {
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
