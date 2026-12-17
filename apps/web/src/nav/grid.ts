import type { Pt, StoreLayout } from './layout';

/** Collision grid: row-major (cz * cols + cx). Cell (0,0) has its min corner at (minX, minZ). */
export interface Grid {
  cell: number;
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  /** 1 = blocked. */
  blocked: Uint8Array;
}

/** Axis-aligned footprint, world metres. */
export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** What it is (department id for shelving, else a kind such as "wall" or "checkout"). */
  tag: string;
  department?: string;
}

export const CELL = 0.25;
export const PLAYER_RADIUS = 0.3;
const EPS = 1e-6;

const rect = (x0: number, x1: number, z0: number, z1: number, tag: string, department?: string) => {
  const r: Rect = {
    x0: Math.min(x0, x1),
    x1: Math.max(x0, x1),
    z0: Math.min(z0, z1),
    z1: Math.max(z0, z1),
    tag,
  };
  if (department) r.department = department;
  return r;
};

/** Rect centred at c with size [sx, sz] after rotating by yawDeg (only multiples of 90 are exact; others use the AABB). */
function centred(c: Pt, sx: number, sz: number, yawDeg: number, tag: string): Rect {
  const a = (yawDeg * Math.PI) / 180;
  const hx = (Math.abs(Math.cos(a)) * sx + Math.abs(Math.sin(a)) * sz) / 2;
  const hz = (Math.abs(Math.sin(a)) * sx + Math.abs(Math.cos(a)) * sz) / 2;
  return rect(c[0] - hx, c[0] + hx, c[1] - hz, c[1] + hz, tag);
}

/** Every obstacle footprint of the store, derived only from the layout. */
export function footprints(l: StoreLayout): Rect[] {
  const out: Rect[] = [];
  const hx = l.hall.width / 2;
  const hz = l.hall.depth / 2;

  // Gondola runs, with endcaps at both ends.
  const half = l.gondolas.module.depth / 2;
  const ec = l.gondolas.endcap.depth;
  for (const run of l.gondolas.runs) {
    const dep = run.faces.west.department;
    const dep2 = run.faces.east.department;
    out.push(rect(run.x - half, run.x, run.z[0] - ec, run.z[1] + ec, 'gondola', dep));
    out.push(rect(run.x, run.x + half, run.z[0] - ec, run.z[1] + ec, 'gondola', dep2));
  }

  // Wall units hug their wall.
  for (const u of l.wallUnits) {
    const [a, b] = u.span;
    if (u.wall === 'back') out.push(rect(a, b, -hz, -hz + u.depth, 'wallunit', u.department));
    else if (u.wall === 'front') out.push(rect(a, b, hz - u.depth, hz, 'wallunit', u.department));
    else if (u.wall === 'left') out.push(rect(-hx, -hx + u.depth, a, b, 'wallunit', u.department));
    else out.push(rect(hx - u.depth, hx, a, b, 'wallunit', u.department));
  }

  for (const t of l.produceIsland.tables) {
    const r = centred(t.center, t.size[0], t.size[1], 0, 'island');
    r.department = l.produceIsland.department;
    out.push(r);
  }
  for (const k of l.breadIsland.racks) {
    const r = centred(k.center, k.length, l.breadIsland.depth, k.yaw, 'island');
    r.department = l.breadIsland.department;
    out.push(r);
  }

  // Checkout counters: length runs along Z between z[0]..z[1], width along X.
  for (const lane of l.checkouts.lanes) {
    const w = l.checkouts.counter.width / 2;
    out.push(rect(lane.x - w, lane.x + w, l.checkouts.z[0], l.checkouts.z[1], 'checkout'));
  }

  // Vestibule: side walls and the inner wall with the door gap.
  const v = l.vestibule.rect;
  const wt = 0.1;
  out.push(rect(v.x[0] - wt, v.x[0], v.z[0], v.z[1], 'wall'));
  out.push(rect(v.x[1], v.x[1] + wt, v.z[0], v.z[1], 'wall'));
  out.push(rect(v.x[0] - wt, l.vestibule.innerDoor.span[0], v.z[0] - wt, v.z[0], 'wall'));
  out.push(rect(l.vestibule.innerDoor.span[1], v.x[1] + wt, v.z[0] - wt, v.z[0], 'wall'));
  for (const g of l.vestibule.securityGates)
    out.push(rect(g[0] - 0.15, g[0] + 0.15, g[1] - 0.15, g[1] + 0.15, 'gate'));

  // Carts and baskets.
  const c = l.carts.corral.rect;
  out.push(rect(c.x[0], c.x[1], c.z[0], c.z[1], 'carts'));
  for (const k of l.carts.loose)
    out.push(centred(k.pos, l.carts.size[0], l.carts.size[2], k.yaw, 'cart'));
  for (const k of [...l.baskets.stacks, ...l.baskets.loose]) {
    out.push(centred(k.pos, l.baskets.size[0], l.baskets.size[2], k.yaw, 'basket'));
  }

  // Floor promo pallets and bins.
  for (const p of l.pallets ?? []) out.push(centred(p.pos, 1.24, 0.84, p.yaw ?? 0, 'pallet'));
  for (const b of l.promoBins ?? []) {
    const [w, d] = b.size ?? [0.8, 0.6];
    out.push(centred(b.pos, w + 0.04, d + 0.04, b.yaw ?? 0, 'promo_bin'));
  }
  return out;
}

export function buildGrid(l: StoreLayout, cell = CELL): Grid {
  const minX = -l.hall.width / 2;
  const minZ = -l.hall.depth / 2;
  const cols = Math.ceil(l.hall.width / cell - EPS);
  const rows = Math.ceil(l.hall.depth / cell - EPS);
  const grid: Grid = { cell, minX, minZ, cols, rows, blocked: new Uint8Array(cols * rows) };
  for (const r of footprints(l)) {
    const cx0 = Math.max(0, Math.floor((r.x0 - minX) / cell + EPS));
    const cx1 = Math.min(cols - 1, Math.ceil((r.x1 - minX) / cell - EPS) - 1);
    const cz0 = Math.max(0, Math.floor((r.z0 - minZ) / cell + EPS));
    const cz1 = Math.min(rows - 1, Math.ceil((r.z1 - minZ) / cell - EPS) - 1);
    for (let cz = cz0; cz <= cz1; cz++)
      for (let cx = cx0; cx <= cx1; cx++) grid.blocked[cz * cols + cx] = 1;
  }
  return grid;
}

export const worldToCell = (g: Grid, x: number, z: number): [number, number] => [
  Math.floor((x - g.minX) / g.cell),
  Math.floor((z - g.minZ) / g.cell),
];
export const cellCenter = (g: Grid, cx: number, cz: number): Pt => [
  g.minX + (cx + 0.5) * g.cell,
  g.minZ + (cz + 0.5) * g.cell,
];

/** Out of bounds counts as blocked. */
export function isBlockedCell(g: Grid, cx: number, cz: number): boolean {
  if (cx < 0 || cz < 0 || cx >= g.cols || cz >= g.rows) return true;
  return g.blocked[cz * g.cols + cx] === 1;
}
export const isBlockedAt = (g: Grid, x: number, z: number): boolean => {
  const [cx, cz] = worldToCell(g, x, z);
  return isBlockedCell(g, cx, cz);
};

/** True when a disc of radius r at (x, z) touches no blocked cell. */
export function isCircleFree(g: Grid, x: number, z: number, r = PLAYER_RADIUS): boolean {
  const [cx0, cz0] = worldToCell(g, x - r, z - r);
  const [cx1, cz1] = worldToCell(g, x + r, z + r);
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      if (!isBlockedCell(g, cx, cz)) continue;
      const minx = g.minX + cx * g.cell;
      const minz = g.minZ + cz * g.cell;
      const dx = x - Math.max(minx, Math.min(x, minx + g.cell));
      const dz = z - Math.max(minz, Math.min(z, minz + g.cell));
      if (dx * dx + dz * dz < r * r) return false;
    }
  }
  return true;
}

/** Move by (dx, dz) and slide along obstacles by resolving each axis on its own; large steps are subdivided. */
export function moveWithSlide(
  g: Grid,
  x: number,
  z: number,
  dx: number,
  dz: number,
  r = PLAYER_RADIUS,
): Pt {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (g.cell * 0.5)));
  const sx = dx / steps;
  const sz = dz / steps;
  let px = x;
  let pz = z;
  for (let i = 0; i < steps; i++) {
    if (isCircleFree(g, px + sx, pz, r)) px += sx;
    if (isCircleFree(g, px, pz + sz, r)) pz += sz;
  }
  return [px, pz];
}

/** Grid where every cell closer than r to a blocked cell is also blocked: planning on it keeps the player disc clear. */
export function inflate(g: Grid, r = PLAYER_RADIUS): Grid {
  const out: Grid = { ...g, blocked: new Uint8Array(g.blocked) };
  for (let cz = 0; cz < g.rows; cz++) {
    for (let cx = 0; cx < g.cols; cx++) {
      const [x, z] = cellCenter(g, cx, cz);
      if (!isCircleFree(g, x, z, r)) out.blocked[cz * g.cols + cx] = 1;
    }
  }
  return out;
}

/** Nearest free cell to (x, z) by expanding rings; null when none within maxRing. */
export function nearestFreeCell(
  g: Grid,
  x: number,
  z: number,
  maxRing = 40,
): [number, number] | null {
  const [sx, sz] = worldToCell(g, x, z);
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (let ring = 0; ring <= maxRing; ring++) {
    if (best && ring * g.cell > bestD + g.cell) break;
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        if (isBlockedCell(g, sx + dx, sz + dz)) continue;
        const [cx, cz] = cellCenter(g, sx + dx, sz + dz);
        const d = Math.hypot(cx - x, cz - z);
        if (d < bestD) {
          bestD = d;
          best = [sx + dx, sz + dz];
        }
      }
    }
  }
  return best;
}
