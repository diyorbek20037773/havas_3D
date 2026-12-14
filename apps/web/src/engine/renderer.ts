import { WebGPURenderer } from 'three/webgpu';

export type BackendName = 'WebGPU' | 'WebGL2';

/** `?forceWebGL=1` forces the WebGL2 fallback backend. */
export function parseForceWebGL(search: string): boolean {
  return new URLSearchParams(search).get('forceWebGL') === '1';
}

export interface RendererHandle {
  renderer: WebGPURenderer;
  backend: BackendName;
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  search: string = window.location.search,
): Promise<RendererHandle> {
  const renderer = new WebGPURenderer({
    canvas,
    // anti-aliasing is done in post (FXAA / SMAA / TRAA per quality tier, engine/post.ts)
    antialias: false,
    forceWebGL: parseForceWebGL(search),
  });
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  await renderer.init();
  return { renderer, backend: getBackendName(renderer) };
}

export function getBackendName(renderer: WebGPURenderer): BackendName {
  return (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
}
