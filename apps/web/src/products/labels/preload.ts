/**
 * Starts the baked label atlas downloads at the very beginning of the store load (no dependencies,
 * tiny module), so they overlap the blockout and catalog fetches instead of queueing behind them.
 */
export const ATLAS_BASE = '/assets/labels/';
let started: { json: Promise<Response>; small: Promise<Response> } | null = null;

export function preloadAtlas(): typeof started {
  if (started) return started;
  if (typeof location === 'undefined' || new URLSearchParams(location.search).get('labels') === 'runtime') return null;
  const swallow = (p: Promise<Response>): Promise<Response> => {
    p.catch(() => undefined);
    return p;
  };
  started = { json: swallow(fetch(`${ATLAS_BASE}atlas.json`)), small: swallow(fetch(`${ATLAS_BASE}atlas-2048.webp`)) };
  return started;
}
