/**
 * Quality tiers (CLAUDE.md §9). Only post effects, resolution and product density change between
 * tiers; lightmaps/PBR materials and AgX tone mapping are the same everywhere (rule: low never
 * turns into a cartoon).
 *
 *   tier    pixel ratio     floor reflection        post                         products
 *   low     1.0             env map (PMREM) only    FXAA, vignette               70 %
 *   medium  min(dpr, 1.5)   SSR, half resolution    SMAA, bloom, vignette        100 %
 *   high    min(dpr, 2)     SSR                     TRAA, GTAO, bloom, vignette  100 %
 *
 * `?quality=low|medium|high` forces a tier; otherwise the start tier is a guess (high on desktop,
 * medium on touch devices) and the frame rate measured right after the store is ready picks the
 * final tier (downgrades only, once).
 */
import { signal } from '@preact/signals';

export type Tier = 'low' | 'medium' | 'high';

export interface TierSpec {
  pixelRatio: (dpr: number) => number;
  ssr: false | { scale: number };
  ao: boolean;
  aa: 'fxaa' | 'smaa' | 'traa';
  bloom: boolean;
  /** Product density (instances drawn), 1 = full planogram depth. */
  density: number;
}

export const TIERS: Record<Tier, TierSpec> = {
  low: { pixelRatio: () => 1, ssr: false, ao: false, aa: 'fxaa', bloom: false, density: 0.7 },
  medium: {
    pixelRatio: (d) => Math.min(d, 1.5),
    ssr: { scale: 0.5 },
    ao: false,
    aa: 'smaa',
    bloom: true,
    density: 1,
  },
  high: {
    pixelRatio: (d) => Math.min(d, 2),
    ssr: { scale: 0.5 },
    ao: true,
    aa: 'traa',
    bloom: true,
    density: 1,
  },
};

export function parseQuality(search: string): Tier | null {
  const q = new URLSearchParams(search).get('quality');
  return q === 'low' || q === 'medium' || q === 'high' ? q : null;
}

const forced = typeof location !== 'undefined' ? parseQuality(location.search) : null;
const touch =
  typeof navigator !== 'undefined' &&
  navigator.maxTouchPoints > 0 &&
  typeof screen !== 'undefined' &&
  Math.min(screen.width, screen.height) < 900;

/** Current tier; the engine loop and the product layer react to it. */
export const qualityTier = signal<Tier>(forced ?? (touch ? 'medium' : 'high'));
/** 'forced' (URL), 'auto' (measured) or 'guess' (not measured yet). */
export const qualitySource = signal<'forced' | 'auto' | 'guess'>(forced ? 'forced' : 'guess');

/** One step down when `fps` measured on `tier` is too low for it (never upgrades). */
export function pickTier(tier: Tier, fps: number): Tier {
  if (tier === 'high') return fps >= 48 ? 'high' : 'medium';
  if (tier === 'medium') return fps >= 26 ? 'medium' : 'low';
  return 'low';
}

/** Frame rates measured by autoSelectTier (debug). */
export const measuredFps: number[] = [];

/** Frame rate from the median frame time (one-off stalls, e.g. a first-use shader, do not count). */
function measure(ms: number, warmup: number): Promise<number> {
  return new Promise((resolve) => {
    const start = performance.now();
    let last = -1;
    const dts: number[] = [];
    const tick = (t: number): void => {
      if (t - start >= warmup) {
        if (last >= 0) dts.push(t - last);
        last = t;
      }
      if (t - start < warmup + ms) return void requestAnimationFrame(tick);
      dts.sort((a, b) => a - b);
      resolve(1000 / Math.max(1, dts[Math.floor(dts.length / 2)] ?? 1000));
    };
    requestAnimationFrame(tick);
  });
}

/**
 * Settles the tier on the real frame rate (frames keep rendering behind the entry screen): measure,
 * step down one tier if needed, wait for the switch (`applied`), measure again. Call once when the
 * store is ready; `applied(tier)` resolves when that tier is live.
 */
export async function autoSelectTier(applied: (t: Tier) => Promise<void>): Promise<void> {
  if (qualitySource.peek() !== 'guess') return;
  for (let step = 0; step < 2; step++) {
    const tier = qualityTier.peek();
    const fps = await measure(1500, 600);
    measuredFps.push(Math.round(fps));
    const next = pickTier(tier, fps);
    if (next === tier) break;
    qualityTier.value = next;
    await applied(next);
  }
  qualitySource.value = 'auto';
}
