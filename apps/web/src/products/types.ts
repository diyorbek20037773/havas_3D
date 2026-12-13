/** Catalog item as the 3D side reads it (public/data/catalog.json, CLAUDE.md §8). */
export interface CatalogLabel {
  bg: string;
  fg: string;
  title: string;
  sub: string;
  brand?: string;
  style?: string;
  /** Tray/jar content (meat kind name or a hex colour). */
  content?: string;
  casing?: string;
  body?: string;
  glass?: string;
  liquid?: string;
  pet?: string;
  crust?: string;
  metallized?: boolean;
}

export interface CatalogProduct {
  id: string;
  name: { uz: string; ru: string };
  category: string;
  price: number;
  unit: string;
  pack: string;
  /** [w, h, d] metres as placed (w faces the customer). */
  size: [number, number, number];
  material: string;
  label: CatalogLabel;
  photo?: string;
  shape?: string;
  lay?: 'flat';
  cap?: boolean;
  demo?: boolean;
}

export interface PromoLite {
  productId: string;
  oldPrice: number;
  newPrice: number;
  endsAt: string;
  startsAt?: string;
}
