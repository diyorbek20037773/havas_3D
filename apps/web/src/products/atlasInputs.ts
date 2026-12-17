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
export const OIL = '#c8a442';
/** Bump when the label drawing code changes, so baked atlases are re-made. */
export const LABEL_DRAW_VERSION = 4;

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
  p.label.body ??
  p.label.crust ??
  p.label.liquid ??
  (p.pack === 'oil_bottle' ? OIL : undefined) ??
  p.label.glass ??
  p.label.bg;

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

// ---- packaging colour (art direction: shelves read as rich, varied packaging, not rows of white/cream)
const hexRgb = (h: string): [number, number, number] => {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const rgbHex = (c: [number, number, number]): string =>
  '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
const lum = (c: [number, number, number]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const chroma = (c: [number, number, number]): number => Math.max(...c) - Math.min(...c);
/** Print colours per category for labels whose own accent is near-black (deep, printable, not neon). */
const PALETTE: Record<string, string[]> = {
  dairy: ['#1f5fae', '#2a7bc4', '#3a8f4a', '#c7362f'],
  grocery: ['#b8432a', '#2f6e3a', '#c7861f', '#7a3b2a', '#1f5c8a'],
  sweets: ['#8c1f3a', '#5a2a7a', '#c0392b', '#d1661c', '#6b3a1f'],
  tea_coffee: ['#7a1f1f', '#2e5a2e', '#4a2c1a', '#b0451f'],
  drinks: ['#1f6fb8', '#d24a1c', '#2b8a3e', '#c21f2f', '#6a2a8a'],
  household: ['#1f7fa8', '#6a2fa0', '#2a9a7a', '#c23a6a', '#1f4f9a'],
  meat: ['#9a1f1f', '#6b2a1a', '#2f5a2a'],
  bread: ['#b5651d', '#7a4a1f', '#2f5a8a'],
};
/**
 * A pale-background demo label (most of the catalog) becomes, for ~3 in 4 products, an inverted print:
 * the label's own accent (or a category print colour when the accent is ink) fills the pack and the pale
 * colour becomes the lettering. Deterministic per product id; real white packs (1 in 4) stay white.
 * TODO(havas): real pack photos (CLAUDE.md §8) make this unnecessary.
 */
export function richLabel(p: CatalogProduct): CatalogProduct {
  const bg = hexRgb(p.label.bg);
  if (lum(bg) < 0.62 || p.pack === 'fruit' || p.pack === 'bunch') return p;
  const h = fnv1a(p.id);
  if (h % 100 < 24) return p;
  let main = hexRgb(p.label.fg);
  if (chroma(main) < 0.22 || lum(main) < 0.05) {
    const pal = PALETTE[p.category] ?? PALETTE.grocery!;
    main = hexRgb(pal[(h >>> 7) % pal.length]!);
  }
  // per-product shade variation (+-12 %), kept inside printable albedo (no neon, no black)
  const k = 0.88 + ((h >>> 13) % 25) / 100;
  main = main.map((v) => Math.min(0.92, Math.max(0.06, v * k))) as [number, number, number];
  return { ...p, label: { ...p.label, bg: rgbHex(main), fg: p.label.bg } };
}

export function prepare(
  catalog: { products: CatalogProduct[] },
  planogram: PlanogramFile,
  promoList: PromoLite[],
  shelvesFile: ShelvesFile,
): Prepared {
  const all = catalog.products.map(richLabel);
  const products = new Map(all.map((p) => [p.id, p]));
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
    refSize.set(k, [
      median(sz.map((s) => s[0])),
      median(sz.map((s) => s[1])),
      median(sz.map((s) => s[2])),
    ]);
  }
  const placed = all.filter((p) => used.has(produceKey(p) ?? p.pack));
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
    atlasInputs.map((a) => [
      a.product.id,
      a.product.pack,
      a.product.size,
      a.product.name,
      a.product.label,
      a.product.lay,
      a.ref,
      a.price,
      a.oldPrice,
    ]),
  ]);
  const inputsHash = fnv1a(fp).toString(16) + '-' + fp.length.toString(16);
  return { products, promos, index, used, refSize, placed, atlasInputs, inputsHash };
}

export const atlasColors = (p: CatalogProduct): { cap: string; body: string } => ({
  cap: p.label.fg,
  body: bodyColor(p),
});
