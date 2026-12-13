import type { Lang } from '../i18n';

export type LocalText = Record<Lang, string>;

export interface Product {
  id: string;
  name: LocalText;
  category: string;
  price: number;
  unit: 'dona' | 'kg' | string;
  demo?: boolean;
}

export interface Recipe {
  id: string;
  name: LocalText;
  /** Portions the item quantities are written for. */
  servings: number;
  items: { productId: string; qty: number }[];
  /** Ingredients not in the catalog yet (shown as text only). */
  missing?: LocalText[];
}

export interface Promo {
  id: string;
  productId: string;
  oldPrice: number;
  newPrice: number;
  /** ISO date (YYYY-MM-DD), first day (inclusive), optional. */
  startsAt?: string;
  /** ISO date (YYYY-MM-DD), last day (inclusive). */
  endsAt: string;
}
