/**
 * Shelf geometry shared with Blender: public/data/shelves.json is generated from
 * content/blender/store_model.py by `node content/run.mjs sync` (one source of truth).
 *
 * Planogram semantics (public/data/planogram.json, CLAUDE.md §8):
 *   { productId, shelf, level, slot, facings, depth, stack? }
 *   - slot: 1-based order of the block along the level, left to right as the customer faces the shelf
 *     (= along the shelf's `along` axis). Blocks are spread evenly over the level width.
 *   - facings: units side by side, depth: rows front to back, stack: units on top of each other (default 1).
 *   - Produce tables (kind "produce_table"): slot = crate number, the product is piled into that crate.
 *
 * No three.js import here: plain math so tests and tools can use it. Matrices are column-major 4x4
 * (the layout of three's Matrix4.elements).
 */

export type V3 = [number, number, number];

export interface ShelfLevel {
  level: number;
  /** Top of the supporting surface at its front edge. */
  y: number;
  clearance: number;
  /** Horizontal distance from the origin plane back to the surface's front edge (negative = in front). */
  inset: number;
  /** Usable depth of the surface. */
  depth: number;
  /** Price tag face centre relative to the front edge: [outward offset, dy], or null (no rail). */
  tag: [number, number] | null;
}

export interface Shelf {
  id: string;
  kind:
    | 'gondola'
    | 'endcap'
    | 'open_chiller'
    | 'door_chiller'
    | 'bread_rack'
    | 'produce_table'
    | string;
  department: string;
  /** Front-bottom-centre of the bay. */
  origin: V3;
  /** Faces the customer. */
  normal: V3;
  /** Local +X: left to right as the customer faces the shelf. */
  along: V3;
  width: number;
  depth: number;
  levels: ShelfLevel[];
  /** Degrees; the surface rises towards the back. */
  tilt?: number;
  run?: string;
  slots?: number;
  crate?: V3;
}

export interface Footprint {
  id: string;
  kind: string;
  x: [number, number];
  z: [number, number];
}

export interface Bin {
  shelf: string;
  level: number;
  slot: number;
  /** 3x4 row-major frame of the crate centre. */
  m: number[];
  floorY: number;
  /** Inner width, height, depth. */
  size: V3;
}

export interface ShelvesFile {
  shelves: Shelf[];
  footprints: Footprint[];
  bins: Bin[];
}

export interface PlanogramItem {
  productId: string;
  shelf: string;
  level: number;
  slot: number;
  facings: number;
  depth: number;
  stack?: number;
}

export interface PlanogramFile {
  version: number;
  items: PlanogramItem[];
}

/** Product dimensions as placed: [w, h, d] (w faces the customer). */
export type SizeOf = (productId: string) => V3 | undefined;

/** Gap between neighbouring units of one block and between depth rows. */
export const UNIT_GAP = 0.004;
export const ROW_GAP = 0.003;

export interface ShelfSlot {
  shelfId: string;
  level: number;
  slot: number;
  productId: string;
  /** Frame at the block's front-bottom-centre on the shelf surface (column-major 4x4). */
  matrix: number[];
  /** Block footprint: [width along, clearance, usable depth]. */
  size: V3;
  /** Along-axis range of the block, relative to the shelf origin. */
  x0: number;
  x1: number;
  item: PlanogramItem;
}

const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul3 = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];

/**
 * Frame on a level's surface: origin at (x along, zBack behind the front edge), Y = surface normal,
 * Z = towards the customer (tilted with the surface), X = along.
 */
export function surfaceMatrix(shelf: Shelf, level: ShelfLevel, x: number, zBack: number): number[] {
  const t = ((shelf.tilt ?? 0) * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const up: V3 = [0, 1, 0];
  const n = shelf.normal;
  const nT: V3 = [n[0] * c - up[0] * s, n[1] * c - up[1] * s, n[2] * c - up[2] * s];
  const uT: V3 = [up[0] * c + n[0] * s, up[1] * c + n[1] * s, up[2] * c + n[2] * s];
  const a = shelf.along;
  // front edge point on the surface, then slide along and back along the tilted surface
  let p: V3 = add3(shelf.origin, [0, level.y, 0]);
  p = add3(p, mul3(n, -level.inset));
  p = add3(p, mul3(a, x));
  p = add3(p, mul3(nT, -zBack));
  return [a[0], a[1], a[2], 0, uT[0], uT[1], uT[2], 0, nT[0], nT[1], nT[2], 0, p[0], p[1], p[2], 1];
}

export interface LevelLayoutError {
  shelf: string;
  level: number;
  message: string;
}

/** Width of a block of `facings` units of width w. */
export const blockWidth = (w: number, facings: number): number =>
  facings * w + Math.max(0, facings - 1) * UNIT_GAP;

/** Lays out one level's blocks. Returns placements or errors (overlap, too tall, too deep). */
export function layoutLevel(
  shelf: Shelf,
  level: ShelfLevel,
  items: PlanogramItem[],
  sizeOf: SizeOf,
): { slots: ShelfSlot[]; errors: string[] } {
  const errors: string[] = [];
  const sorted = [...items].sort((a, b) => a.slot - b.slot);
  for (let i = 1; i < sorted.length; i++)
    if (sorted[i]!.slot === sorted[i - 1]!.slot) errors.push(`slot ${sorted[i]!.slot} used twice`);
  if (shelf.kind === 'produce_table') {
    const slots: ShelfSlot[] = [];
    const n = shelf.slots ?? 1;
    const cw = shelf.width / n;
    for (const it of sorted) {
      if (it.slot < 1 || it.slot > n) errors.push(`crate ${it.slot} does not exist (1..${n})`);
      const x0 = -shelf.width / 2 + (it.slot - 1) * cw;
      slots.push({
        shelfId: shelf.id,
        level: level.level,
        slot: it.slot,
        productId: it.productId,
        matrix: surfaceMatrix(shelf, level, x0 + cw / 2, 0),
        size: [cw, level.clearance, level.depth],
        x0,
        x1: x0 + cw,
        item: it,
      });
    }
    return { slots, errors };
  }
  const widths: number[] = [];
  for (const it of sorted) {
    const s = sizeOf(it.productId);
    if (!s) {
      errors.push(`unknown product ${it.productId}`);
      widths.push(0);
      continue;
    }
    if (it.facings < 1 || it.depth < 1) errors.push(`${it.productId}: facings/depth must be >= 1`);
    const stack = it.stack ?? 1;
    if (s[1] * stack > level.clearance - 0.005)
      errors.push(
        `${it.productId}: ${(s[1] * stack).toFixed(3)} m tall > clearance ${level.clearance}`,
      );
    const dNeed = it.depth * s[2] + (it.depth - 1) * ROW_GAP;
    if (dNeed > level.depth + 1e-6)
      errors.push(
        `${it.productId}: ${it.depth} rows need ${dNeed.toFixed(3)} m > depth ${level.depth}`,
      );
    widths.push(blockWidth(s[0], it.facings));
  }
  const total = widths.reduce((a, b) => a + b, 0);
  if (total > shelf.width + 1e-6)
    errors.push(`blocks need ${total.toFixed(3)} m > width ${shelf.width} (overlap)`);
  const gap = sorted.length ? Math.max(0, shelf.width - total) / sorted.length : 0;
  let x = -shelf.width / 2 + gap / 2;
  const slots: ShelfSlot[] = [];
  sorted.forEach((it, i) => {
    const w = widths[i]!;
    slots.push({
      shelfId: shelf.id,
      level: level.level,
      slot: it.slot,
      productId: it.productId,
      matrix: surfaceMatrix(shelf, level, x + w / 2, 0),
      size: [w, level.clearance, level.depth],
      x0: x,
      x1: x + w,
      item: it,
    });
    x += w + gap;
  });
  return { slots, errors };
}

/** shelf id + level + slot -> world transform and size, for the whole planogram. */
export class ShelfIndex {
  readonly shelves = new Map<string, Shelf>();
  readonly errors: LevelLayoutError[] = [];
  private readonly slots = new Map<string, ShelfSlot>();
  readonly list: ShelfSlot[] = [];

  constructor(file: ShelvesFile, items: PlanogramItem[], sizeOf: SizeOf) {
    for (const s of file.shelves) this.shelves.set(s.id, s);
    const groups = new Map<string, PlanogramItem[]>();
    for (const it of items) {
      const shelf = this.shelves.get(it.shelf);
      if (!shelf) {
        this.errors.push({
          shelf: it.shelf,
          level: it.level,
          message: `unknown shelf (${it.productId})`,
        });
        continue;
      }
      if (!shelf.levels.some((l) => l.level === it.level)) {
        this.errors.push({
          shelf: it.shelf,
          level: it.level,
          message: `unknown level (${it.productId})`,
        });
        continue;
      }
      const k = `${it.shelf}/${it.level}`;
      const g = groups.get(k);
      if (g) g.push(it);
      else groups.set(k, [it]);
    }
    for (const [k, g] of groups) {
      const [sid, lv] = k.split('/') as [string, string];
      const shelf = this.shelves.get(sid)!;
      const level = shelf.levels.find((l) => l.level === Number(lv))!;
      const r = layoutLevel(shelf, level, g, sizeOf);
      for (const e of r.errors) this.errors.push({ shelf: sid, level: level.level, message: e });
      for (const s of r.slots) {
        this.slots.set(`${s.shelfId}/${s.level}/${s.slot}`, s);
        this.list.push(s);
      }
    }
  }

  get(shelfId: string, level: number, slot: number): ShelfSlot | undefined {
    return this.slots.get(`${shelfId}/${level}/${slot}`);
  }
}
