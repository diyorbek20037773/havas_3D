import { describe, expect, it } from 'vitest';
import { activePromo, effectivePrice, isPromoActive } from './promo';
import type { Promo } from './types';

const p: Promo = {
  id: 'a',
  productId: 'x',
  oldPrice: 100,
  newPrice: 80,
  startsAt: '2027-01-10',
  endsAt: '2027-01-31',
};

describe('promo window (Asia/Tashkent)', () => {
  it('startsAt is inclusive at Tashkent midnight', () => {
    expect(isPromoActive(p, new Date('2027-01-09T18:59:59Z'))).toBe(false); // 23:59:59 on the 9th
    expect(isPromoActive(p, new Date('2027-01-09T19:00:00Z'))).toBe(true); // 00:00 on the 10th
  });
  it('endsAt date is inclusive through the whole day', () => {
    expect(isPromoActive(p, new Date('2027-01-31T18:59:59Z'))).toBe(true); // 23:59:59 on the 31st
    expect(isPromoActive(p, new Date('2027-01-31T19:00:00Z'))).toBe(false);
  });
  it('startsAt is optional', () => {
    const rest: Promo = { ...p };
    delete rest.startsAt;
    expect(isPromoActive(rest, new Date('2020-01-01T00:00:00Z'))).toBe(true);
  });
  it('effectivePrice falls back to the catalog price', () => {
    const now = new Date('2027-01-15T00:00:00Z');
    expect(effectivePrice(100, [p], 'x', now)).toBe(80);
    expect(effectivePrice(100, [p], 'y', now)).toBe(100);
    expect(activePromo([p], 'x', new Date('2028-01-01T00:00:00Z'))).toBeUndefined();
  });
});
