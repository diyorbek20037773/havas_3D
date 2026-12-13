import { signal } from '@preact/signals';
import { productById } from '../data/store';
import { findPath, pathLength } from './astar';
import { nearestFreeCell, cellCenter, isBlockedAt } from './grid';
import type { Pt } from './layout';
import { categoryDepartment, nearest, yawOf, type Anchor } from './targets';
import { bootNav, playerState, pose, type NavWorld } from './world';

export type NavTarget =
  | { kind: 'department'; id: string }
  | { kind: 'product'; id: string }
  | { kind: 'point'; x: number; z: number };

export interface NavPath {
  points: Pt[];
  length: number;
  target: Pt;
}

export const navPath = signal<NavPath | null>(null);
/** True while the screen is faded for a teleport. */
export const fadeOut = signal(false);

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Standing point (and facing) for a target, nearest to `from`. */
export function resolveTarget(w: NavWorld, t: NavTarget, from: Pt): Anchor | undefined {
  if (t.kind === 'point') return { department: '', pos: [t.x, t.z], face: [0, -1] };
  if (t.kind === 'department')
    return nearest(
      w.anchors.filter((a) => a.department === t.id),
      from,
    );
  const exact = w.productAnchors.get(t.id);
  if (exact) return exact;
  const p = productById.value.get(t.id);
  if (!p) return undefined;
  const dep = categoryDepartment(p.category);
  return nearest(
    w.anchors.filter((a) => a.department === dep),
    from,
  );
}

/** Department of a product (for map markers). */
export const departmentOf = (productId: string): string | undefined => {
  const p = productById.value.get(productId);
  return p ? categoryDepartment(p.category) : undefined;
};

/** Plans a path on the inflated grid from the player to the free cell nearest to the target. */
export function planPath(w: NavWorld, from: Pt, to: Pt): NavPath | null {
  const a = nearestFreeCell(w.plan, from[0], from[1]);
  const b = nearestFreeCell(w.plan, to[0], to[1]);
  if (!a || !b) return null;
  const start = cellCenter(w.plan, ...a);
  const end = cellCenter(w.plan, ...b);
  const pts = findPath(w.plan, start, end);
  if (!pts) return null;
  const points: Pt[] = [from, ...pts.slice(1)];
  return { points, length: pathLength(points), target: end };
}

export async function navigateTo(t: NavTarget): Promise<boolean> {
  const w = await bootNav();
  const here: Pt = [playerState.x, playerState.z];
  const dest = resolveTarget(w, t, here);
  if (!dest) return false;
  const path = planPath(w, here, dest.pos);
  navPath.value = path;
  return path !== null;
}

export function clearPath(): void {
  navPath.value = null;
}

/** Fade out, jump, fade in. `face` is the direction to look at afterwards. */
export function teleportTo(x: number, z: number, face?: Pt): void {
  const apply = (): void => {
    playerState.x = x;
    playerState.z = z;
    playerState.vx = 0;
    playerState.vz = 0;
    if (face) playerState.yaw = yawOf(face);
    playerState.pitch = 0;
    pose.value = { x, z, yaw: playerState.yaw };
    navPath.value = null;
  };
  if (reducedMotion()) {
    apply();
    return;
  }
  fadeOut.value = true;
  window.setTimeout(() => {
    apply();
    fadeOut.value = false;
  }, 220);
}

/** Quick travel to the department's shelving (nearest standing point to its centre). */
export async function teleportToDepartment(id: string): Promise<boolean> {
  const w = await bootNav();
  const zone = w.zones.find((z) => z.department === id);
  const list = w.anchors.filter((a) => a.department === id);
  const dest = nearest(list, zone?.center ?? [0, 0]);
  if (!dest) return false;
  const c = nearestFreeCell(w.plan, dest.pos[0], dest.pos[1]);
  const p = c ? cellCenter(w.plan, ...c) : dest.pos;
  teleportTo(p[0], p[1], dest.face);
  return true;
}

/** True when the world cell under (x, z) is blocked (debug / tests). */
export const blockedAt = (w: NavWorld, x: number, z: number): boolean => isBlockedAt(w.grid, x, z);
