import type { Pt } from './layout';
import { footprints } from './grid';
import type { NavWorld } from './world';

export interface MapView {
  scale: number;
  ox: number;
  oy: number;
  toPx(x: number, z: number): Pt;
  toWorld(px: number, py: number): Pt;
}

/** Plan view: +X to the right, +Z (entrance) at the bottom. Fits the hall into w x h with padding. */
export function makeView(hallW: number, hallD: number, w: number, h: number, pad: number): MapView {
  const scale = Math.min((w - 2 * pad) / hallW, (h - 2 * pad) / hallD);
  const ox = w / 2;
  const oy = h / 2;
  return {
    scale,
    ox,
    oy,
    toPx: (x, z) => [ox + x * scale, oy + z * scale],
    toWorld: (px, py) => [(px - ox) / scale, (py - oy) / scale],
  };
}

/** Department whose shelving is nearest to (x, z), within maxDist metres; else undefined. */
export function departmentAt(w: NavWorld, x: number, z: number, maxDist = 2.5): string | undefined {
  let best: string | undefined;
  let bestD = maxDist;
  for (const r of footprints(w.layout)) {
    if (!r.department) continue;
    const dx = Math.max(r.x0 - x, 0, x - r.x1);
    const dz = Math.max(r.z0 - z, 0, z - r.z1);
    const d = Math.hypot(dx, dz);
    if (d < bestD) {
      bestD = d;
      best = r.department;
    }
  }
  return best;
}
