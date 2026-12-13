import { cellCenter, isBlockedCell, worldToCell, type Grid } from './grid';
import type { Pt } from './layout';

const SQRT2 = Math.SQRT2;
const octile = (ax: number, az: number, bx: number, bz: number): number => {
  const dx = Math.abs(ax - bx);
  const dz = Math.abs(az - bz);
  return dx + dz + (SQRT2 - 2) * Math.min(dx, dz);
};

/** Binary min-heap keyed by f; entries are cell indices. */
class Heap {
  private ids: number[] = [];
  private fs: number[] = [];
  get size(): number {
    return this.ids.length;
  }
  push(id: number, f: number): void {
    let i = this.ids.length;
    this.ids.push(id);
    this.fs.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((this.fs[p] as number) <= f) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): number {
    const top = this.ids[0] as number;
    const lastId = this.ids.pop() as number;
    const lastF = this.fs.pop() as number;
    if (this.ids.length) {
      this.ids[0] = lastId;
      this.fs[0] = lastF;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.ids.length && (this.fs[l] as number) < (this.fs[m] as number)) m = l;
        if (r < this.ids.length && (this.fs[r] as number) < (this.fs[m] as number)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number): void {
    [this.ids[a], this.ids[b]] = [this.ids[b] as number, this.ids[a] as number];
    [this.fs[a], this.fs[b]] = [this.fs[b] as number, this.fs[a] as number];
  }
}

/** A* over cells, 8-connected, octile heuristic. Diagonals are refused when either side cell is blocked (no corner cutting). */
export function findCellPath(
  g: Grid,
  from: [number, number],
  to: [number, number],
): [number, number][] | null {
  if (isBlockedCell(g, ...from) || isBlockedCell(g, ...to)) return null;
  const n = g.cols * g.rows;
  const gs = new Float32Array(n).fill(Infinity);
  const parent = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const idx = (cx: number, cz: number): number => cz * g.cols + cx;
  const start = idx(...from);
  const goal = idx(...to);
  gs[start] = 0;
  const open = new Heap();
  open.push(start, octile(from[0], from[1], to[0], to[1]));
  while (open.size) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) break;
    const cx = cur % g.cols;
    const cz = (cur - cx) / g.cols;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (isBlockedCell(g, nx, nz)) continue;
        if (dx && dz && (isBlockedCell(g, cx + dx, cz) || isBlockedCell(g, cx, cz + dz))) continue;
        const ni = idx(nx, nz);
        if (closed[ni]) continue;
        const ng = (gs[cur] as number) + (dx && dz ? SQRT2 : 1);
        if (ng < (gs[ni] as number)) {
          gs[ni] = ng;
          parent[ni] = cur;
          open.push(ni, ng + octile(nx, nz, to[0], to[1]));
        }
      }
    }
  }
  if (!closed[goal]) return null;
  const path: [number, number][] = [];
  for (let c = goal; c !== -1; c = parent[c] as number) {
    const cx = c % g.cols;
    path.push([cx, (c - cx) / g.cols]);
  }
  return path.reverse();
}

/** Straight line of cells between two cells is free (supercover-ish: samples at quarter cells). */
function lineFree(g: Grid, a: Pt, b: Pt): boolean {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (g.cell * 0.25));
  for (let i = 0; i <= steps; i++) {
    const f = steps ? i / steps : 0;
    const [cx, cz] = worldToCell(g, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f);
    if (isBlockedCell(g, cx, cz)) return false;
  }
  return true;
}

/** Greedy line-of-sight smoothing so the floor line has few corners. */
export function smoothPath(g: Grid, pts: Pt[]): Pt[] {
  if (pts.length < 3) return pts;
  const out: Pt[] = [pts[0] as Pt];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !lineFree(g, pts[i] as Pt, pts[j] as Pt)) j--;
    out.push(pts[j] as Pt);
    i = j;
  }
  return out;
}

/** World-space path between two free cells (planned on the inflated grid), or null. */
export function findPath(g: Grid, from: Pt, to: Pt): Pt[] | null {
  const cells = findCellPath(g, worldToCell(g, ...from), worldToCell(g, ...to));
  if (!cells) return null;
  const pts = cells.map(([cx, cz]) => cellCenter(g, cx, cz));
  pts[0] = from;
  pts[pts.length - 1] = to;
  return smoothPath(g, pts);
}

export function pathLength(p: Pt[]): number {
  let s = 0;
  for (let i = 1; i < p.length; i++)
    s += Math.hypot((p[i] as Pt)[0] - (p[i - 1] as Pt)[0], (p[i] as Pt)[1] - (p[i - 1] as Pt)[1]);
  return s;
}
