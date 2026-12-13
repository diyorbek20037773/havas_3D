import { computed, effect, signal } from '@preact/signals';
import { activePromo } from '../data/promo';
import { productById, promos } from '../data/store';

export const MAX_QTY = 50;
const STORAGE_KEY = 'havas.cart.v1';

export type CartMap = Record<string, number>;

export function clampQty(n: number): number {
  return Math.min(MAX_QTY, Math.max(1, Math.floor(n) || 1));
}

function load(): CartMap {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: CartMap = {};
    for (const [id, q] of Object.entries(parsed)) {
      if (typeof q === 'number' && q >= 1) out[id] = clampQty(q);
    }
    return out;
  } catch {
    return {};
  }
}

export const cart = signal<CartMap>(load());

effect(() => {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(cart.value));
  } catch {
    /* storage unavailable */
  }
});

export function addToCart(productId: string, qty = 1): void {
  const cur = cart.value[productId] ?? 0;
  cart.value = { ...cart.value, [productId]: clampQty(cur + qty) };
}

export function setQty(productId: string, qty: number): void {
  cart.value = { ...cart.value, [productId]: clampQty(qty) };
}

export function removeFromCart(productId: string): void {
  const next = { ...cart.value };
  delete next[productId];
  cart.value = next;
}

export function clearCart(): void {
  cart.value = {};
}

export function addMany(items: { productId: string; qty: number }[]): void {
  const next = { ...cart.value };
  for (const it of items) next[it.productId] = clampQty((next[it.productId] ?? 0) + it.qty);
  cart.value = next;
}

/** Number of distinct lines. */
export const cartCount = computed(() => Object.keys(cart.value).length);

export const cartLines = computed(() =>
  Object.entries(cart.value).flatMap(([id, qty]) => {
    const product = productById.value.get(id);
    if (!product) return [];
    const promo = activePromo(promos.value, id);
    const unitPrice = promo?.newPrice ?? product.price;
    return [
      {
        product,
        qty,
        unitPrice,
        oldPrice: promo ? product.price : undefined,
        sum: unitPrice * qty,
      },
    ];
  }),
);

/** Display only: the server recomputes the real total from catalog.json. */
export const cartTotal = computed(() => cartLines.value.reduce((s, l) => s + l.sum, 0));

export function cartItemsForOrder(): { productId: string; qty: number }[] {
  return Object.entries(cart.value).map(([productId, qty]) => ({ productId, qty }));
}
