import { formatPrice } from '../data/format';
import { lang, t } from '../i18n';
import { cartLines, cartTotal, clearCart, removeFromCart, setQty } from '../state/cart';
import { openPanel } from '../state/ui';
import { PriceTag } from './PriceTag';
import { Modal } from './Modal';
import { Stepper } from './Stepper';

export function CartPanel() {
  const lines = cartLines.value;
  return (
    <Modal title={t('cart.title')} testId="cart-panel">
      {lines.length === 0 ? (
        <p class="muted">{t('cart.empty')}</p>
      ) : (
        <>
          <ul class="list">
            {lines.map(({ product, qty, sum, unitPrice, oldPrice }) => (
              <li key={product.id} class="cart-line" data-testid="cart-line">
                <div class="cart-name">
                  <strong>{product.name[lang.value]}</strong>
                  <PriceTag unitPrice={unitPrice} oldPrice={oldPrice} />
                </div>
                <Stepper
                  value={qty}
                  onChange={(n) => setQty(product.id, n)}
                  label={`${t('product.qty')}: ${product.name[lang.value]}`}
                />
                <span class="price-sm">{formatPrice(sum, lang.value)}</span>
                <button
                  class="btn"
                  type="button"
                  onClick={() => removeFromCart(product.id)}
                  aria-label={`${t('cart.remove')}: ${product.name[lang.value]}`}
                >
                  {t('cart.remove')}
                </button>
              </li>
            ))}
          </ul>
          <div class="total">
            <span>{t('cart.total')}</span>
            <strong data-testid="cart-total">{formatPrice(cartTotal.value, lang.value)}</strong>
          </div>
          <p class="muted small">{t('cart.totalNote')}</p>
          <div class="actions">
            <button class="btn" type="button" onClick={clearCart}>
              {t('cart.clear')}
            </button>
            <button
              class="btn primary"
              type="button"
              data-autofocus
              onClick={() => openPanel('checkout')}
            >
              {t('cart.checkout')}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
