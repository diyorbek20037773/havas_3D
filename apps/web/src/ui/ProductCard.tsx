import { useState } from 'preact/hooks';
import { productById } from '../data/store';
import { lang, t } from '../i18n';
import { addToCart, cart } from '../state/cart';
import { navigateTo } from '../nav/navigator';
import { cardProductId, closeAllPanels, closePanel } from '../state/ui';
import { PriceTag } from './PriceTag';
import { Modal } from './Modal';
import { Stepper } from './Stepper';

export function ProductCard() {
  const product = cardProductId.value ? productById.value.get(cardProductId.value) : undefined;
  const [qty, setQty] = useState(1);
  if (!product) {
    return (
      <Modal title={t('product.notFound')}>
        <button class="btn" type="button" onClick={closePanel}>
          {t('close')}
        </button>
      </Modal>
    );
  }
  const name = product.name[lang.value];
  const unit = t(`units.${product.unit}`);
  const inCart = cart.value[product.id] ?? 0;
  return (
    <Modal title={name} testId="product-card">
      <p class="price" data-testid="card-price">
        <PriceTag productId={product.id} price={product.price} />
      </p>
      <p class="muted">{t('product.perUnit', { unit })}</p>
      <div class="row">
        <span id="qty-label">{t('product.qty')}</span>
        <Stepper value={qty} onChange={setQty} />
      </div>
      <button
        class="btn primary wide"
        type="button"
        data-autofocus
        onClick={() => {
          addToCart(product.id, qty);
          setQty(1);
        }}
      >
        {t('product.add')}
      </button>
      <button
        class="btn wide"
        type="button"
        data-testid="navigate-btn"
        onClick={() => {
          void navigateTo({ kind: 'product', id: product.id });
          closeAllPanels();
        }}
      >
        {t('nav.go')}
      </button>
      {inCart > 0 && (
        <p class="muted" role="status">
          {t('product.inCart', { n: inCart })}
        </p>
      )}
    </Modal>
  );
}
