import { readFile, stat } from 'node:fs/promises';

export interface Promo {
  productId: string;
  newPrice: number;
  startsAt?: number; // epoch ms, inclusive
  endsAt?: number; // epoch ms, exclusive
}

const TASHKENT = '+05:00'; // Asia/Tashkent has no DST

/** "2027-01-31" = whole day in Asia/Tashkent; a full ISO timestamp is used as is. */
function parseBoundary(v: unknown, endOfDay: boolean): number | undefined {
  if (typeof v !== 'string') return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const start = Date.parse(`${v}T00:00:00${TASHKENT}`);
    return endOfDay ? start + 24 * 3600 * 1000 : start;
  }
  const t = Date.parse(v);
  return Number.isNaN(t) ? undefined : t;
}

/** promos.json: `{ version, promos: [{ id, productId, oldPrice, newPrice, startsAt?, endsAt }] }` */
export class Promos {
  private list: Promo[] = [];
  private mtimeMs = -1;

  constructor(private readonly filePath: string) {}

  /** Active promo price for a product, or undefined. A missing file means no promos. */
  async activeFor(productId: string, now: Date): Promise<number | undefined> {
    await this.refresh();
    const t = now.getTime();
    return this.list.find(
      (p) =>
        p.productId === productId &&
        (p.startsAt === undefined || t >= p.startsAt) &&
        (p.endsAt === undefined || t < p.endsAt),
    )?.newPrice;
  }

  private async refresh(): Promise<void> {
    let mtime: number;
    try {
      mtime = (await stat(this.filePath)).mtimeMs;
    } catch {
      this.list = [];
      this.mtimeMs = -1;
      return;
    }
    if (mtime === this.mtimeMs) return;
    const raw = JSON.parse(await readFile(this.filePath, 'utf8')) as { promos?: unknown };
    const src = Array.isArray(raw) ? raw : Array.isArray(raw.promos) ? raw.promos : [];
    this.list = (src as Record<string, unknown>[]).flatMap((p) =>
      typeof p.productId === 'string' &&
      typeof p.newPrice === 'number' &&
      Number.isInteger(p.newPrice) &&
      p.newPrice >= 0
        ? [
            {
              productId: p.productId,
              newPrice: p.newPrice,
              startsAt: parseBoundary(p.startsAt, false),
              endsAt: parseBoundary(p.endsAt, true),
            },
          ]
        : [],
    );
    this.mtimeMs = mtime;
  }
}
