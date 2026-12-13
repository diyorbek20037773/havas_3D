import { formatPrice } from '../data/format';
import { activePromo } from '../data/promo';
import { promos } from '../data/store';
import { lang, t } from '../i18n';

/** Price with promo styling: struck old price, accent new price, badge. */
export function PriceTag({
  productId,
  price,
  unitPrice,
  oldPrice,
}: {
  productId?: string;
  price?: number;
  unitPrice?: number;
  oldPrice?: number;
}) {
  const promo = productId ? activePromo(promos.value, productId) : undefined;
  const now = unitPrice ?? promo?.newPrice ?? price ?? 0;
  const old = oldPrice ?? (promo ? price : undefined);
  if (old === undefined || old === now) {
    return <span class="price-sm">{formatPrice(now, lang.value)}</span>;
  }
  return (
    <span class="price-promo" data-testid="promo-price">
      <span class="promo-badge">{t('recipes.promoBadge')}</span>{' '}
      <s class="muted">{formatPrice(old, lang.value)}</s>{' '}
      <span class="price-sm promo-new">{formatPrice(now, lang.value)}</span>
    </span>
  );
}
