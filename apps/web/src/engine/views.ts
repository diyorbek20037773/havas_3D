/**
 * Fixed QA camera views (`?cam=<id>`), used by `npm run shots` (scripts/shots.mjs).
 * The five comparison views come from store_layout.json cameras.views (= qa/cameras.json);
 * `shelf1m` stands 1 m in front of a full gondola bay at eye height (CLAUDE.md §20 stage 5 check).
 */
import type { V3 } from '../world/shelves';

export interface CameraView {
  id: string;
  pos: V3;
  target: V3;
}

/** Extra views not in the layout: bay `shelf` seen from `dist` m at eye height. */
export const EXTRA_VIEWS: Record<
  string,
  { shelf: string; dist: number; lookY: number; side?: number }
> = {
  shelf1m: { shelf: 'E6', dist: 1.0, lookY: 1.05 },
  dairy1m: { shelf: 'DY3', dist: 1.1, lookY: 1.0 },
  bread1m: { shelf: 'BI2', dist: 1.2, lookY: 0.8 },
  drinks1m: { shelf: 'DR8', dist: 1.0, lookY: 1.0 },
  produce1m: { shelf: 'PT1', dist: 1.0, lookY: 0.8 },
  veg1m: { shelf: 'PT2', dist: 1.0, lookY: 0.8 },
  producewall: { shelf: 'PW2', dist: 1.4, lookY: 0.9 },
};

export const camParam = (search: string): string | null => new URLSearchParams(search).get('cam');

/** Yaw (0 looks to -Z, like the player) and pitch for a position/target pair. */
export function yawPitch(pos: V3, target: V3): { yaw: number; pitch: number } {
  const dx = target[0] - pos[0];
  const dy = target[1] - pos[1];
  const dz = target[2] - pos[2];
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

export function shelfView(
  shelf: { origin: V3; normal: V3 },
  dist: number,
  lookY: number,
  eye = 1.65,
): { pos: V3; target: V3 } {
  const [ox, , oz] = shelf.origin;
  const [nx, , nz] = shelf.normal;
  return { pos: [ox + nx * dist, eye, oz + nz * dist], target: [ox, lookY, oz] };
}
