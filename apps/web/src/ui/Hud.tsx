import { t } from '../i18n';
import { cartCount } from '../state/cart';
import { entered, openPanel } from '../state/ui';

export function Hud() {
  return (
    <>
      <div class="badge" data-testid="demo-badge">
        {t('demoPrices')}
      </div>
      {entered.value && (
        <nav class="hud" aria-label="HUD">
          <button class="btn hud-btn" type="button" onClick={() => openPanel('search')}>
            {t('hud.search')} <kbd>F</kbd>
          </button>
          <button class="btn hud-btn" type="button" onClick={() => openPanel('recipes')}>
            {t('hud.recipes')}
          </button>
          <button
            class="btn hud-btn"
            type="button"
            data-testid="cart-button"
            aria-label={`${t('hud.cart')}. ${t('hud.cartCount', { n: cartCount.value })}`}
            onClick={() => openPanel('cart')}
          >
            {t('hud.cart')} <kbd>B</kbd>
            <span class="count" data-testid="cart-count">
              {cartCount.value}
            </span>
          </button>
        </nav>
      )}
    </>
  );
}
