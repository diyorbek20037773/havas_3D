import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ShelfIndex,
  layoutLevel,
  surfaceMatrix,
  type PlanogramFile,
  type Shelf,
  type ShelvesFile,
  type V3,
} from './shelves';

const data = (f: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../public/data/${f}`, import.meta.url), 'utf8'));

const shelvesFile = data('shelves.json') as ShelvesFile;
const planogram = data('planogram.json') as PlanogramFile;
const catalog = (data('catalog.json') as { products: { id: string; size: V3; category: string }[] })
  .products;
const sizes = new Map(catalog.map((p) => [p.id, p.size]));
const sizeOf = (id: string): V3 | undefined => sizes.get(id);

const shelf: Shelf = {
  id: 'T1',
  kind: 'gondola',
  department: 'grocery',
  origin: [1, 0, 2],
  normal: [0, 0, 1],
  along: [1, 0, 0],
  width: 1,
  depth: 0.45,
  levels: [{ level: 1, y: 0.5, clearance: 0.3, inset: 0, depth: 0.45, tag: [0.012, -0.019] }],
};

describe('ShelfSlot lookup', () => {
  it('surface frame sits on the level at the front edge, facing the customer', () => {
    const m = surfaceMatrix(shelf, shelf.levels[0]!, 0.25, 0.1);
    expect(m.slice(12, 15)).toEqual([1.25, 0.5, 1.9]);
    expect(m.slice(8, 11)).toEqual([0, 0, 1]); // local Z = normal
  });

  it('tilted surfaces rise towards the back', () => {
    const t: Shelf = { ...shelf, tilt: 15 };
    const front = surfaceMatrix(t, t.levels[0]!, 0, 0);
    const back = surfaceMatrix(t, t.levels[0]!, 0, 0.3);
    expect(back[13]! - front[13]!).toBeCloseTo(0.3 * Math.sin((15 * Math.PI) / 180), 6);
  });

  it('spreads blocks left to right without overlap and flags overflow', () => {
    const items = [
      { productId: 'a', shelf: 'T1', level: 1, slot: 2, facings: 3, depth: 4 },
      { productId: 'b', shelf: 'T1', level: 1, slot: 1, facings: 2, depth: 4 },
    ];
    const size = (id: string): V3 => (id === 'a' ? [0.1, 0.2, 0.1] : [0.2, 0.2, 0.1]);
    const r = layoutLevel(shelf, shelf.levels[0]!, items, size);
    expect(r.errors).toEqual([]);
    const [s1, s2] = r.slots;
    expect(s1!.productId).toBe('b');
    expect(s1!.x1).toBeLessThanOrEqual(s2!.x0);
    expect(s1!.x0).toBeGreaterThanOrEqual(-0.5);
    expect(s2!.x1).toBeLessThanOrEqual(0.5);
    const over = layoutLevel(shelf, shelf.levels[0]!, [{ ...items[0]!, facings: 11 }], size);
    expect(over.errors.join()).toMatch(/overlap/);
    const tall = layoutLevel(shelf, shelf.levels[0]!, [{ ...items[0]!, stack: 2 }], size);
    expect(tall.errors.join()).toMatch(/clearance/);
  });
});

describe('planogram.json', () => {
  it('references only existing products and shelves', () => {
    const shelfIds = new Set(shelvesFile.shelves.map((s) => s.id));
    for (const it of planogram.items) {
      expect(sizes.has(it.productId), it.productId).toBe(true);
      expect(shelfIds.has(it.shelf), it.shelf).toBe(true);
    }
  });

  it('has no overlapping slots, and every block fits its level', () => {
    const index = new ShelfIndex(shelvesFile, planogram.items, sizeOf);
    expect(index.errors).toEqual([]);
    expect(index.list.length).toBe(planogram.items.length);
    const byLevel = new Map<string, { x0: number; x1: number }[]>();
    for (const s of index.list) {
      const k = `${s.shelfId}/${s.level}`;
      byLevel.set(k, [...(byLevel.get(k) ?? []), s]);
    }
    for (const [k, list] of byLevel) {
      list.sort((a, b) => a.x0 - b.x0);
      for (let i = 1; i < list.length; i++)
        expect(list[i]!.x0, k).toBeGreaterThanOrEqual(list[i - 1]!.x1 - 1e-9);
    }
    expect(index.get('A1', 1, 1)?.productId).toBeDefined();
  });

  it('places every catalog product, in its own department', () => {
    const dept: Record<string, string> = { bakery: 'bread', 'tea-coffee': 'tea_coffee' };
    const shelfDept = new Map(shelvesFile.shelves.map((s) => [s.id, s.department]));
    const placed = new Set(planogram.items.map((i) => i.productId));
    for (const p of catalog) expect(placed.has(p.id), p.id).toBe(true);
    const cat = new Map(catalog.map((p) => [p.id, dept[p.category] ?? p.category]));
    for (const it of planogram.items) expect(shelfDept.get(it.shelf)).toBe(cat.get(it.productId));
  });

  it('fills every shelf (no empty bays)', () => {
    const used = new Set(planogram.items.map((i) => i.shelf));
    expect(shelvesFile.shelves.filter((s) => !used.has(s.id)).map((s) => s.id)).toEqual([]);
  });
});
