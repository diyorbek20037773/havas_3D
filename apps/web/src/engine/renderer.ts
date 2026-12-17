import { WebGPURenderer } from 'three/webgpu';
import { startEarlyPrefetch } from '../world/prefetch';
import { loadMark } from './debugNote';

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
  // the store's downloads start now: the WebGPU device init below can take seconds in a cold browser
  startEarlyPrefetch();
  loadMark('renderer-init-start');
  await renderer.init();
  loadMark('renderer-ready');
  if (new URLSearchParams(search).has('debug'))
    (window as unknown as { __havasRenderer?: unknown }).__havasRenderer = renderer;
  return { renderer, backend: getBackendName(renderer) };
}

export function getBackendName(renderer: WebGPURenderer): BackendName {
  return (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
}
