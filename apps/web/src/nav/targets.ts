import type { Pt, StoreLayout } from './layout';
import { footprints } from './grid';

/** A place a customer can stand, and the direction they should face (unit vector in x, z). */
export interface Anchor {
  department: string;
  pos: Pt;
  face: Pt;
  /** Shelf id when known (from shelves.json), else undefined. */
  shelf?: string;
}

export interface Zone {
  department: string;
  /** Mean centre of that department's footprints, for labels. */
  center: Pt;
}

const STAND = 0.95; // distance from the shelf face to the customer's centre

/** Customer standing points in front of every shelving face, derived from the layout only. */
export function layoutAnchors(l: StoreLayout): Anchor[] {
  const out: Anchor[] = [];
  const half = l.gondolas.module.depth / 2;
  const ec = l.gondolas.endcap.depth;
  const samples = (a: number, b: number, step: number): number[] => {
    const n = Math.max(1, Math.round((b - a) / step));
    return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  };
  for (const run of l.gondolas.runs) {
    for (const z of samples(run.z[0] - ec, run.z[1] + ec, 2.5)) {
      out.push({
        department: run.faces.west.department,
        pos: [run.x - half - STAND, z],
        face: [1, 0],
      });
      out.push({
        department: run.faces.east.department,
        pos: [run.x + half + STAND, z],
        face: [-1, 0],
      });
    }
  }
  const hx = l.hall.width / 2;
  const hz = l.hall.depth / 2;
  for (const u of l.wallUnits) {
    const d = u.depth + STAND;
    for (const s of samples(u.span[0], u.span[1], 2.5)) {
      if (u.wall === 'back')
        out.push({ department: u.department, pos: [s, -hz + d], face: [0, -1] });
      else if (u.wall === 'front')
        out.push({ department: u.department, pos: [s, hz - d], face: [0, 1] });
      else if (u.wall === 'left')
        out.push({ department: u.department, pos: [-hx + d, s], face: [-1, 0] });
      else out.push({ department: u.department, pos: [hx - d, s], face: [1, 0] });
    }
  }
  for (const t of l.produceIsland.tables) {
    const side = t.center[0] < 11.2 ? -1 : 1;
    out.push({
      department: l.produceIsland.department,
      pos: [t.center[0] + side * (t.size[0] / 2 + 0.8), t.center[1]],
      face: [-side, 0],
    });
  }
  for (const k of l.breadIsland.racks) {
    for (const side of [-1, 1]) {
      out.push({
        department: l.breadIsland.department,
        pos: [k.center[0] + side * (l.breadIsland.depth / 2 + 0.8), k.center[1]],
        face: [-side, 0],
      });
    }
  }
  return out;
}

export function layoutZones(l: StoreLayout): Zone[] {
  const acc = new Map<string, { x: number; z: number; n: number }>();
  for (const r of footprints(l)) {
    if (!r.department) continue;
    const a = acc.get(r.department) ?? { x: 0, z: 0, n: 0 };
    a.x += (r.x0 + r.x1) / 2;
    a.z += (r.z0 + r.z1) / 2;
    a.n++;
    acc.set(r.department, a);
  }
  return [...acc].map(([department, a]) => ({ department, center: [a.x / a.n, a.z / a.n] as Pt }));
}

/** Catalog category to department id. */
export function categoryDepartment(category: string): string {
  if (category === 'bakery') return 'bread';
  if (category === 'tea-coffee') return 'tea_coffee';
  return category;
}

export const nearest = <T extends { pos: Pt }>(list: T[], from: Pt): T | undefined =>
  list.reduce<T | undefined>(
    (best, a) =>
      !best ||
      Math.hypot(a.pos[0] - from[0], a.pos[1] - from[1]) <
        Math.hypot(best.pos[0] - from[0], best.pos[1] - from[1])
        ? a
        : best,
    undefined,
  );

/** Heading (radians, 0 = looking toward -Z) for a facing vector. */
export const yawOf = (face: Pt): number => Math.atan2(-face[0], -face[1]);
