import { useEffect } from 'preact/hooks';
import { loadData } from '../data/store';
import { CartPanel } from './CartPanel';
import { CheckoutPanel } from './CheckoutPanel';
import { EntryScreen } from './EntryScreen';
import { Hud } from './Hud';
import { ProductCard } from './ProductCard';
import { RecipesPanel } from './RecipesPanel';
import { SearchPanel } from './SearchPanel';
import { closePanel, entered, openPanel, panel } from '../state/ui';

function isTyping(): boolean {
  const el = document.activeElement;
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  );
}

export function App() {
  useEffect(() => {
    void loadData();
    const onKey = (e: KeyboardEvent): void => {
      if (!entered.value || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (panel.value) closePanel();
        return;
      }
      if (isTyping()) return;
      const k = e.key.toLowerCase();
      if (k === 'f' || k === 'а') {
        e.preventDefault();
        openPanel('search');
      } else if (k === 'b' || k === 'и') {
        e.preventDefault();
        openPanel('cart');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const p = panel.value;
  return (
    <>
      <Hud />
      {p === 'search' && <SearchPanel />}
      {p === 'card' && <ProductCard />}
      {p === 'cart' && <CartPanel />}
      {p === 'checkout' && <CheckoutPanel />}
      {p === 'recipes' && <RecipesPanel />}
      <EntryScreen />
    </>
  );
}
