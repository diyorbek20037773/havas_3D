/**
 * What goes into the label atlas, computed identically by the runtime and the content-time bake
 * (labels/bake.ts): placed products, archetype reference sizes, shelf prices, body/cap colours.
 * `inputsHash` fingerprints all of it so a stale baked atlas is detected and regenerated at runtime.
 */
import { brand } from '../config/brand';
import { ShelfIndex, type PlanogramFile, type ShelvesFile } from '../world/shelves';
import { ARCHETYPES, type V3 } from './archetypes';
import { buildSize, type AtlasInput } from './labels/atlas';
import { fnv1a } from './labels/ean13';
import { PRODUCE } from './produce';
import type { CatalogProduct, PromoLite } from './types';

/** Refined sunflower/cotton oil seen through ~1 cm of PET: pale, low-saturation gold. */
export const OIL = '#b8a060';
/** Bump when the label drawing code changes, so baked atlases are re-made. */
export const LABEL_DRAW_VERSION = 3;

const median = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)] ?? 0;
};

/** Produce products resolve to `p:<shape>`; packaged goods use their archetype id. */
export function produceKey(p: CatalogProduct): string | null {
  if (p.pack !== 'fruit' && p.pack !== 'bunch') return null;
  const s = p.shape ?? 'apple';
  return PRODUCE[s] ? `p:${s}` : 'p:apple';
}

export const bodyColor = (p: CatalogProduct): string =>
  p.label.body ?? p.label.crust ?? p.label.liquid ?? (p.pack === 'oil_bottle' ? OIL : undefined) ?? p.label.glass ?? p.label.bg;

export interface Prepared {
  products: Map<string, CatalogProduct>;
  promos: Map<string, PromoLite>;
  index: ShelfIndex;
  used: Map<string, CatalogProduct[]>;
  refSize: Map<string, V3>;
  placed: CatalogProduct[];
  atlasInputs: AtlasInput[];
  inputsHash: string;
}

export const ATLAS_ACCENT = brand.yellow;

export function prepare(
  catalog: { products: CatalogProduct[] },
  planogram: PlanogramFile,
  promoList: PromoLite[],
  shelvesFile: ShelvesFile,
): Prepared {
  const products = new Map(catalog.products.map((p) => [p.id, p]));
  const promos = new Map(promoList.map((p) => [p.productId, p]));
  const index = new ShelfIndex(shelvesFile, planogram.items, (id) => products.get(id)?.size);
  const used = new Map<string, CatalogProduct[]>();
  for (const s of index.list) {
    const p = products.get(s.productId);
    if (!p) continue;
    const k = produceKey(p) ?? p.pack;
    const l = used.get(k);
    if (!l) used.set(k, [p]);
    else if (!l.includes(p)) l.push(p);
  }
  const refSize = new Map<string, V3>();
  for (const [k, ps] of used) {
    if (!ARCHETYPES[k]) continue;
    const sz = ps.map(buildSize);
    refSize.set(k, [median(sz.map((s) => s[0])), median(sz.map((s) => s[1])), median(sz.map((s) => s[2]))]);
  }
  const placed = catalog.products.filter((p) => used.has(produceKey(p) ?? p.pack));
  const atlasInputs: AtlasInput[] = placed.map((p) => {
    const promo = promos.get(p.id);
    return {
      product: p,
      arch: ARCHETYPES[p.pack] ?? null,
      ref: refSize.get(p.pack) ?? null,
      price: promo ? promo.newPrice : p.price,
      oldPrice: promo ? promo.oldPrice : null,
    };
  });
  const fp = JSON.stringify([
    LABEL_DRAW_VERSION,
    ATLAS_ACCENT,
    atlasInputs.map((a) => [a.product.id, a.product.pack, a.product.size, a.product.name, a.product.label, a.product.lay, a.ref, a.price, a.oldPrice]),
  ]);
  const inputsHash = fnv1a(fp).toString(16) + '-' + fp.length.toString(16);
  return { products, promos, index, used, refSize, placed, atlasInputs, inputsHash };
}

export const atlasColors = (p: CatalogProduct): { cap: string; body: string } => ({ cap: p.label.fg, body: bodyColor(p) });
