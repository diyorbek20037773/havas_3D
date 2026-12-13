/** Per-frame hooks run by the engine loop before rendering (dt in seconds, t = elapsed seconds). */
export type FrameHook = (dt: number, t: number) => void;

const hooks = new Set<FrameHook>();

export function onFrame(fn: FrameHook): () => void {
  hooks.add(fn);
  return () => hooks.delete(fn);
}

export function runFrameHooks(dt: number, t: number): void {
  for (const fn of hooks) fn(dt, t);
}
