/**
 * Store environment from the store itself (CLAUDE.md §9: no generic HDRI): one cube capture of the
 * loaded blockout + products at eye height in the hall centre, prefiltered to a PMREM. Stand-in until
 * the Blender HDR of the baked store exists (stage 3).
 */
import {
  CubeCamera,
  CubeRenderTarget,
  HalfFloatType,
  PMREMGenerator,
  type PerspectiveCamera,
  type Scene,
  type Texture,
  type Vector3,
  type WebGPURenderer,
} from 'three/webgpu';

export async function captureStoreEnvironment(
  renderer: WebGPURenderer,
  scene: Scene,
  at: Vector3,
  size = 256,
): Promise<Texture> {
  const rt = new CubeRenderTarget(size, { type: HalfFloatType });
  const cube = new CubeCamera(0.05, 60, rt);
  cube.position.copy(at);
  cube.updateMatrixWorld(true);
  // compile for the cube target first (async), else the capture builds every pipeline in one frame
  const prevRT = renderer.getRenderTarget();
  const prevMRT = renderer.getMRT();
  renderer.setRenderTarget(rt, 0);
  renderer.setMRT(null);
  let p: Promise<void>;
  try {
    p = renderer.compileAsync(scene, cube.children[0] as PerspectiveCamera, scene);
  } finally {
    renderer.setRenderTarget(prevRT);
    renderer.setMRT(prevMRT);
  }
  try {
    await p;
  } catch (e) {
    console.warn('environment precompile failed', e);
  }
  if (renderer.getRenderTarget() === rt) renderer.setRenderTarget(prevRT);
  cube.update(renderer, scene);
  const pmrem = new PMREMGenerator(renderer);
  const env = pmrem.fromCubemap(rt.texture);
  pmrem.dispose();
  rt.dispose();
  return env.texture;
}
