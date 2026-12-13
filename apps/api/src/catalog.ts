import { readFile, stat } from 'node:fs/promises';

export type Lang = 'uz' | 'ru';

export interface Product {
  id: string;
  name: Record<Lang, string>;
  price: number; // so'm, integer
  unit: string;
}

/**
 * catalog.json format: `{ "version": 1, "products": [ ...CLAUDE.md §8 items ] }`
 * (a bare array is also accepted). Only id, name and price are used here.
 */
export class Catalog {
  private products = new Map<string, Product>();
  private mtimeMs = -1;

  constructor(private readonly filePath: string) {}

  /** Reloads the file when it changed on disk. */
  async get(id: string): Promise<Product | undefined> {
    await this.refresh();
    return this.products.get(id);
  }

  async refresh(): Promise<void> {
    const st = await stat(this.filePath);
    if (st.mtimeMs === this.mtimeMs) return;
    const raw: unknown = JSON.parse(await readFile(this.filePath, 'utf8'));
    const list = Array.isArray(raw)
      ? raw
      : ((raw as { products?: unknown }).products as unknown[] | undefined);
    if (!Array.isArray(list)) throw new Error('catalog: products array missing');
    const next = new Map<string, Product>();
    for (const item of list as Record<string, unknown>[]) {
      const name = item.name as Record<string, unknown> | undefined;
      const price = item.price;
      if (
        typeof item.id !== 'string' ||
        typeof name?.uz !== 'string' ||
        typeof name.ru !== 'string' ||
        typeof price !== 'number' ||
        !Number.isInteger(price) ||
        price < 0
      ) {
        throw new Error(`catalog: invalid product ${String(item.id)}`);
      }
      next.set(item.id, {
        id: item.id,
        name: { uz: name.uz, ru: name.ru },
        price,
        unit: typeof item.unit === 'string' ? item.unit : 'dona',
      });
    }
    this.products = next;
    this.mtimeMs = st.mtimeMs;
  }
}
