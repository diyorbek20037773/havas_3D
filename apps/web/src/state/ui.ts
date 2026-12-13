import { signal } from '@preact/signals';

export type Panel = 'search' | 'cart' | 'recipes' | 'checkout' | 'card' | 'map' | 'settings' | null;

export const panel = signal<Panel>(null);
export const cardProductId = signal<string | null>(null);
export const entered = signal(false);

export function openPanel(p: Exclude<Panel, 'card' | null>): void {
  panel.value = p;
}
let cardReturn: Panel = null;
export function openProductCard(productId: string): void {
  const cur = panel.value;
  cardReturn = cur === 'search' || cur === 'recipes' || cur === 'cart' ? cur : null;
  cardProductId.value = productId;
  panel.value = 'card';
}
/** Close everything, including the search or recipes list a card would return to. */
export function closeAllPanels(): void {
  cardReturn = null;
  panel.value = null;
}
export function closePanel(): void {
  if (panel.value === 'card' && cardReturn) {
    panel.value = cardReturn;
    cardReturn = null;
    return;
  }
  panel.value = null;
}

/** Stub for the 3D agent: softly highlight these products on the shelves. */
export const highlightedIds = signal<string[]>([]);
export function highlightProducts(ids: string[]): void {
  // TODO(3D): drive the shelf outline effect and the minimap markers from highlightedIds.
  highlightedIds.value = ids;
}
