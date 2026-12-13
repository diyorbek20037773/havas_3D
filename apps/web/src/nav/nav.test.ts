import { describe, expect, it } from 'vitest';
import layout from '../../public/data/store_layout.json';
import { findCellPath, findPath, pathLength } from './astar';
import {
  buildGrid,
  inflate,
  isBlockedAt,
  isBlockedCell,
  isCircleFree,
  moveWithSlide,
  nearestFreeCell,
  worldToCell,
} from './grid';
import type { StoreLayout } from './layout';
import { layoutAnchors, layoutZones } from './targets';
import { makeView } from './mapmath';

const L = layout as unknown as StoreLayout;
const grid = buildGrid(L);
const plan = inflate(grid);

describe('collision grid', () => {
  it('has the hall size at 0.25 m', () => {
    expect(grid.cols).toBe(128);
    expect(grid.rows).toBe(88);
  });
  it('spawn is free', () => {
    const [sx, , sz] = L.spawn.pos;
    expect(isBlockedAt(grid, sx, sz)).toBe(false);
    expect(isCircleFree(grid, sx, sz)).toBe(true);
  });
  it('aisle cells are free', () => {
    // aisle between G1 (x -12.5) and G2 (x -9.3), halfway: x = -10.9
    for (const z of [-6, -2, 0, 2]) expect(isBlockedAt(grid, -10.9, z)).toBe(false);
    // cross aisle in front of the gondolas
    expect(isBlockedAt(grid, -6, 5)).toBe(false);
  });
  it('gondola, wall unit, checkout, island and wall cells are blocked', () => {
    expect(isBlockedAt(grid, -9.3, -3)).toBe(true); // G2 body
    expect(isBlockedAt(grid, -9.3, 3.3)).toBe(true); // G2 front endcap
    expect(isBlockedAt(grid, -8, -10.6)).toBe(true); // dairy multideck
    expect(isBlockedAt(grid, -15.8, -2)).toBe(true); // drinks doors
    expect(isBlockedAt(grid, -11, 7)).toBe(true); // checkout K1
    expect(isBlockedAt(grid, 10.6, 2.25)).toBe(true); // produce table
    expect(isBlockedAt(grid, 11.2, -6)).toBe(true); // bread rack
    expect(isBlockedAt(grid, 0, -11.2)).toBe(true); // outside the hall
    expect(isBlockedAt(grid, 11, 8.6)).toBe(false); // vestibule door gap
    expect(isBlockedAt(grid, 9.4, 8.6)).toBe(true); // vestibule inner wall
  });
  it('vestibule doors are passable at player radius', () => {
    expect(isCircleFree(grid, 11, 8.6)).toBe(true);
    expect(isCircleFree(grid, 11, 9.8)).toBe(true);
  });
  it('slides along a wall instead of stopping', () => {
    // walk diagonally into the back wall units from the open floor
    const [x, z] = moveWithSlide(grid, -8, -9.6, 1, -1);
    expect(x).toBeGreaterThan(-7.5);
    expect(z).toBeGreaterThan(-10.2);
    expect(isCircleFree(grid, x, z)).toBe(true);
  });
  it('never ends inside a blocked cell for any big step', () => {
    const [x, z] = moveWithSlide(grid, -10.9, 0, 5, 0);
    expect(isCircleFree(grid, x, z)).toBe(true);
    expect(x).toBeLessThan(-10.9 + 0.01 + 5);
  });
  it('nearestFreeCell finds a free neighbour of a blocked point', () => {
    const c = nearestFreeCell(plan, -9.3, -3);
    expect(c).not.toBeNull();
    expect(isBlockedCell(plan, ...(c as [number, number]))).toBe(false);
  });
});

describe('A*', () => {
  it('reaches the checkout area from the spawn without crossing blocked cells', () => {
    const [sx, , sz] = L.spawn.pos;
    const path = findPath(plan, [sx, sz], [-1, 7]);
    expect(path).not.toBeNull();
    for (const p of path as [number, number][]) expect(isBlockedAt(grid, p[0], p[1])).toBe(false);
    expect(pathLength(path as [number, number][])).toBeGreaterThan(12);
  });
  it('is octile-optimal in the open and refuses corner cutting', () => {
    const open = {
      cell: 1,
      minX: 0,
      minZ: 0,
      cols: 5,
      rows: 5,
      blocked: new Uint8Array(25),
    };
    const p = findCellPath(open, [0, 0], [4, 2]);
    expect(p?.length).toBe(5); // 2 diagonals + 2 straight
    const walled = { ...open, blocked: new Uint8Array(25) };
    walled.blocked[1 * 5 + 2] = 1; // (2,1)
    walled.blocked[2 * 5 + 1] = 1; // (1,2)
    // (1,1) -> (2,2) would cut between two blocked cells
    const q = findCellPath(walled, [1, 1], [2, 2]);
    expect(q?.length).toBeGreaterThan(2);
  });
  it('returns null when the goal is walled off', () => {
    const g = { cell: 1, minX: 0, minZ: 0, cols: 3, rows: 3, blocked: new Uint8Array(9) };
    g.blocked[1] = g.blocked[3] = g.blocked[4] = 1;
    expect(findCellPath(g, [0, 0], [2, 2])).toBeNull();
  });
  it('every department is reachable from the spawn', () => {
    const [sx, , sz] = L.spawn.pos;
    for (const d of L.departments) {
      const a = layoutAnchors(L).filter((x) => x.department === d.id);
      expect(a.length, d.id).toBeGreaterThan(0);
      const ok = a.some((x) => {
        const c = nearestFreeCell(plan, x.pos[0], x.pos[1]);
        return c && findCellPath(plan, worldToCell(plan, sx, sz), c);
      });
      expect(ok, d.id).toBeTruthy();
    }
  });
});

describe('zones and map view', () => {
  it('every department has a zone inside the hall', () => {
    const z = layoutZones(L);
    expect(z.map((q) => q.department).sort()).toEqual(L.departments.map((d) => d.id).sort());
  });
  it('view round-trips', () => {
    const v = makeView(32, 22, 960, 660, 14);
    const [px, py] = v.toPx(3, -4);
    const [x, z] = v.toWorld(px, py);
    expect(x).toBeCloseTo(3);
    expect(z).toBeCloseTo(-4);
  });
});
