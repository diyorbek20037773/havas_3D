import { describe, expect, it } from 'vitest';
import { ARCHETYPES, type V3 } from './index';
import { bounds, triCount } from './geo';
import { PRODUCE } from '../produce';

/** Typical catalog sizes per archetype ([w, h, d] metres). */
const SIZES: Record<string, V3> = {
  brick: [0.07, 0.19, 0.07],
  box: [0.16, 0.22, 0.05],
  bottle_pet: [0.09, 0.31, 0.09],
  bottle_hdpe: [0.08, 0.22, 0.08],
  bottle_glass: [0.065, 0.24, 0.065],
  oil_bottle: [0.08, 0.29, 0.08],
  can: [0.066, 0.122, 0.066],
  jar: [0.085, 0.11, 0.085],
  tub: [0.1, 0.075, 0.1],
  flat_bottle: [0.085, 0.24, 0.05],
  detergent: [0.16, 0.3, 0.1],
  bag_flour: [0.2, 0.32, 0.09],
  bag_rice: [0.16, 0.24, 0.06],
  pillow_chips: [0.17, 0.25, 0.07],
  sachet: [0.12, 0.17, 0.02],
  egg_tray: [0.3, 0.07, 0.11],
  tray: [0.18, 0.05, 0.13],
  chub: [0.3, 0.06, 0.06],
  loaf: [0.24, 0.1, 0.11],
  round_bread: [0.24, 0.05, 0.24],
};

describe('packaging archetypes', () => {
  it('has at least 18 archetypes', () => {
    expect(Object.keys(ARCHETYPES).length).toBeGreaterThanOrEqual(18);
  });

  for (const [id, a] of Object.entries(ARCHETYPES)) {
    it(`${id}: real size, sane triangle counts, valid regions/uvs`, () => {
      const s = SIZES[id];
      expect(s, `size for ${id}`).toBeTruthy();
      const m0 = a.build(s!, 0);
      const m1 = a.build(s!, 1);
      const t0 = triCount(m0);
      const t1 = triCount(m1);
      expect(t0).toBeGreaterThanOrEqual(150);
      expect(t0).toBeLessThanOrEqual(1500);
      expect(t1).toBeLessThan(t0);
      // built at the requested size (±15% for caps, lips, handles), standing on y = 0
      const b = bounds(m0);
      expect(b.min[1]).toBeGreaterThanOrEqual(-0.002);
      expect(b.max[1]).toBeGreaterThan(s![1] * 0.85);
      expect(b.max[1]).toBeLessThan(s![1] * 1.15);
      expect(b.max[0]! - b.min[0]!).toBeLessThan(s![0] * 1.2);
      for (const r of m0.region) expect([0, 1, 2, 3, 4]).toContain(r);
      for (const u of m0.uv) expect(Number.isFinite(u)).toBe(true);
      expect(m0.nor.length).toBe(m0.pos.length);
      if (a.mat.clear) expect(m0.idx[1].length).toBeGreaterThan(0);
      const lay = a.label(s!);
      expect(lay.w).toBeGreaterThan(0);
      expect(lay.faces.front ?? lay.faces.top).toBeTruthy();
    });
  }

  it('produce shapes: LOD0 <= 1500 tris, LOD1 lighter, LOD2 no heavier', () => {
    for (const [id, p] of Object.entries(PRODUCE)) {
      const s: V3 =
        id === 'banana'
          ? [0.2, 0.08, 0.14]
          : id === 'grape'
            ? [0.13, 0.18, 0.1]
            : [0.08, 0.08, 0.08];
      const t0 = p.build(s, 0).idx.length / 3;
      const t1 = p.build(s, 1).idx.length / 3;
      const t2 = p.build(s, 2).idx.length / 3;
      expect(t0, id).toBeLessThanOrEqual(1500);
      expect(t1, id).toBeLessThan(t0);
      expect(t2, id).toBeLessThanOrEqual(t1);
    }
  });
});
