import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlanogramFile, ShelvesFile } from '../world/shelves';
import { prepare } from './atlasInputs';
import type { CatalogProduct, PromoLite } from './types';

const read = (f: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../public/${f}`, import.meta.url), 'utf8'));

const catalog = read('data/catalog.json') as { products: CatalogProduct[] };
const planogram = read('data/planogram.json') as PlanogramFile;
const promos = (read('data/promos.json') as { promos: PromoLite[] }).promos;
const shelves = read('data/shelves.json') as ShelvesFile;

describe('baked label atlas', () => {
  const prep = prepare(catalog, planogram, promos, shelves);

  it('is deterministic', () => {
    expect(prepare(catalog, planogram, promos, shelves).inputsHash).toBe(prep.inputsHash);
  });

  it('matches the current catalog, planogram and promos (else run `node content/run.mjs labels`)', () => {
    const baked = read('assets/labels/atlas.json') as {
      inputsHash: string;
      entries: Record<string, unknown>;
      images: Record<string, string>;
    };
    expect(baked.inputsHash).toBe(prep.inputsHash);
    for (const p of prep.placed) expect(baked.entries[p.id], p.id).toBeTruthy();
    expect(baked.images['2048']).toBe('atlas-2048.webp');
  });

  it('changes when a price changes', () => {
    const p0 = catalog.products[0]!;
    const changed = { products: [{ ...p0, price: p0.price + 1000 }, ...catalog.products.slice(1)] };
    expect(prepare(changed, planogram, promos, shelves).inputsHash).not.toBe(prep.inputsHash);
  });
});
