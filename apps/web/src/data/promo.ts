import type { Promo } from './types';

const TASHKENT = '+05:00'; // Asia/Tashkent has no DST

/** Same rules as the server: "YYYY-MM-DD" = whole day in Asia/Tashkent; full ISO used as is. */
function boundary(v: string | undefined, endOfDay: boolean): number | undefined {
  if (typeof v !== 'string') return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const start = Date.parse(`${v}T00:00:00${TASHKENT}`);
    return endOfDay ? start + 24 * 3600 * 1000 : start;
  }
  const t = Date.parse(v);
  return Number.isNaN(t) ? undefined : t;
}

/** startsAt inclusive, endsAt inclusive for date-only values (exclusive for timestamps). */
export function isPromoActive(p: Promo, now: Date): boolean {
  const t = now.getTime();
  const s = boundary(p.startsAt, false);
  const e = boundary(p.endsAt, true);
  return (s === undefined || t >= s) && (e === undefined || t < e);
}

export function activePromo(
  promos: readonly Promo[],
  productId: string,
  now: Date = new Date(),
): Promo | undefined {
  return promos.find((p) => p.productId === productId && isPromoActive(p, now));
}

export function effectivePrice(
  catalogPrice: number,
  promos: readonly Promo[],
  productId: string,
  now: Date = new Date(),
): number {
  return activePromo(promos, productId, now)?.newPrice ?? catalogPrice;
}
