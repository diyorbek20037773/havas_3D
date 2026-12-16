import { signal } from '@preact/signals';

export type Panel = 'search' | 'cart' | 'recipes' | 'checkout' | 'card' | 'map' | 'settings' | null;

export const panel = signal<Panel>(null);
export const cardProductId = signal<string | null>(null);
export const entered = signal(false);

/** Store load progress 0..1 and the current stage label (3D side: engine/debugNote.ts setLoadProgress). */
export const storeProgress = signal(0);
export const storeStage = signal('');

/** True once the 3D side sets <html data-store-ready="1">, or after a long timeout so a failed load never traps the user. */
export const storeReady = signal(false);
if (typeof document !== 'undefined') {
  const el = document.documentElement;
  const check = (): void => {
    if (el.dataset.storeReady === '1') storeReady.value = true;
  };
  check();
  new MutationObserver(check).observe(el, {
    attributes: true,
    attributeFilter: ['data-store-ready'],
  });
  window.addEventListener('havas:store-progress', (e) => {
    const d = (e as CustomEvent<{ p: number; stage: string }>).detail;
    storeProgress.value = d.p;
    storeStage.value = d.stage;
  });
  window.setTimeout(() => (storeReady.value = true), 90_000);
}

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
  // productWorld.ts and Minimap.tsx react to highlightedIds.
  highlightedIds.value = ids;
}

// Debug/e2e hook (only with ?debug=1): read the current highlight set.
if (typeof window !== 'undefined' && new URLSearchParams(location.search).get('debug') === '1') {
  (window as unknown as { __havasUi?: unknown }).__havasUi = {
    highlighted: (): string[] => highlightedIds.peek(),
  };
}
