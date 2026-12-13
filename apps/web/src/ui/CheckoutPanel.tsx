import { useRef, useState } from 'preact/hooks';
import { formatPhone, isValidPhone, submitOrder, type FieldKey } from '../api/order';
import { formatPrice } from '../data/format';
import { lang, t } from '../i18n';
import { cartItemsForOrder, cartTotal, clearCart } from '../state/cart';
import { closePanel, openPanel } from '../state/ui';
import { Modal } from './Modal';

type Failure =
  | 'telegram'
  | 'network'
  | 'rateLimited'
  | 'generic'
  | 'server'
  | 'unknownProduct'
  | 'qty'
  | 'conflict';

const RETRYABLE: Failure[] = ['telegram', 'network'];

function fieldError(key: FieldKey, value: string): boolean {
  if (key === 'phone') return !isValidPhone(value);
  return value.trim().length === 0;
}

export function CheckoutPanel() {
  const [values, setValues] = useState({ name: '', phone: '', address: '' });
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [serverFields, setServerFields] = useState<Partial<Record<FieldKey, true>>>({});
  const [status, setStatus] = useState<'idle' | 'sending' | 'done'>('idle');
  const [failure, setFailure] = useState<Failure | null>(null);
  const [orderId, setOrderId] = useState('');
  const [pendingId, setPendingId] = useState('');
  // One idempotency key per checkout attempt: reused on retry while body is unchanged.
  const attempt = useRef<{ sig: string; key: string } | null>(null);
  const refs = {
    name: useRef<HTMLInputElement>(null),
    phone: useRef<HTMLInputElement>(null),
    address: useRef<HTMLTextAreaElement>(null),
  };

  const invalid = (k: FieldKey): boolean =>
    (touched[k] === true && fieldError(k, values[k])) || serverFields[k] === true;

  const set = (k: FieldKey, v: string): void => {
    setValues((s) => ({ ...s, [k]: v }));
    setServerFields((s) => ({ ...s, [k]: undefined }));
  };
  const blur = (k: FieldKey): void => setTouched((s) => ({ ...s, [k]: true }));

  async function submit(e: Event): Promise<void> {
    e.preventDefault();
    if (status === 'sending') return;
    setTouched({ name: true, phone: true, address: true });
    const firstBad = (['name', 'phone', 'address'] as FieldKey[]).find((k) =>
      fieldError(k, values[k]),
    );
    if (firstBad) {
      refs[firstBad].current?.focus();
      return;
    }
    setStatus('sending');
    setFailure(null);
    const items = cartItemsForOrder();
    const sig = JSON.stringify([
      items,
      values.name.trim(),
      formatPhone(values.phone),
      values.address.trim(),
      lang.value,
    ]);
    if (attempt.current?.sig !== sig) attempt.current = { sig, key: crypto.randomUUID() };
    const res = await submitOrder(items, values, lang.value, attempt.current.key);
    switch (res.kind) {
      case 'ok':
        setOrderId(res.orderId);
        clearCart();
        setStatus('done');
        return;
      case 'validation': {
        setServerFields(res.fields);
        setFailure(
          res.code === 'unknown_product'
            ? 'unknownProduct'
            : res.code === 'invalid_qty'
              ? 'qty'
              : 'server',
        );
        const k = (Object.keys(res.fields) as FieldKey[])[0];
        if (k) refs[k].current?.focus();
        break;
      }
      case 'rate_limited':
        setFailure('rateLimited');
        break;
      case 'telegram_unavailable':
        setPendingId(res.orderId ?? '');
        setFailure('telegram');
        break;
      case 'conflict':
        attempt.current = null;
        setFailure('conflict');
        break;
      case 'network':
        setFailure('network');
        break;
      default:
        setFailure('generic');
    }
    setStatus('idle');
  }

  if (status === 'done') {
    return (
      <Modal title={t('order.done')} testId="order-done">
        <p class="muted">{t('order.orderId')}</p>
        <p class="price" data-testid="order-id">
          {orderId}
        </p>
        <p>{t('order.doneNote')}</p>
        <button class="btn primary wide" type="button" data-autofocus onClick={closePanel}>
          {t('order.backToStore')}
        </button>
      </Modal>
    );
  }

  const retryLabel = failure && RETRYABLE.includes(failure);
  const err = (k: FieldKey): string => (invalid(k) ? t(`order.errors.${k}`) : '');

  return (
    <Modal title={t('order.title')} testId="checkout-panel">
      <form onSubmit={(e) => void submit(e)} noValidate>
        <div class="total">
          <span>{t('cart.total')}</span>
          <strong>{formatPrice(cartTotal.value, lang.value)}</strong>
        </div>
        <label class="field">
          <span class="label">{t('order.name')}</span>
          <input
            ref={refs.name}
            data-autofocus
            type="text"
            name="name"
            autocomplete="name"
            maxLength={80}
            placeholder={t('order.namePlaceholder')}
            value={values.name}
            aria-invalid={invalid('name')}
            aria-describedby="err-name"
            onInput={(e) => set('name', (e.target as HTMLInputElement).value)}
            onBlur={() => blur('name')}
          />
          <span id="err-name" class="error" role="alert">
            {err('name')}
          </span>
        </label>
        <label class="field">
          <span class="label">{t('order.phone')}</span>
          <input
            ref={refs.phone}
            type="tel"
            name="phone"
            inputMode="tel"
            autocomplete="tel"
            maxLength={17}
            placeholder="+998 90 123 45 67"
            value={values.phone}
            aria-invalid={invalid('phone')}
            aria-describedby="err-phone hint-phone"
            onInput={(e) => {
              const raw = (e.target as HTMLInputElement).value;
              const digits = raw.replace(/\D/g, '');
              const deleting = raw.length < values.phone.length;
              set('phone', deleting && digits.length <= 3 ? '' : formatPhone(raw));
            }}
            onBlur={() => blur('phone')}
          />
          <span id="hint-phone" class="muted small">
            {t('order.phoneFormat')}
          </span>
          <span id="err-phone" class="error" role="alert">
            {err('phone')}
          </span>
        </label>
        <label class="field">
          <span class="label">{t('order.address')}</span>
          <textarea
            ref={refs.address}
            name="address"
            rows={3}
            maxLength={300}
            autocomplete="street-address"
            placeholder={t('order.addressPlaceholder')}
            value={values.address}
            aria-invalid={invalid('address')}
            aria-describedby="err-address"
            onInput={(e) => set('address', (e.target as HTMLTextAreaElement).value)}
            onBlur={() => blur('address')}
          />
          <span id="err-address" class="error" role="alert">
            {err('address')}
          </span>
        </label>
        {failure && (
          <p class="error banner" role="alert" data-testid="order-error">
            {t(`order.errors.${failure}`, { id: pendingId })}
          </p>
        )}
        <p class="muted small">{t('order.demoNote')}</p>
        <div class="actions">
          <button class="btn" type="button" onClick={() => openPanel('cart')}>
            {t('order.back')}
          </button>
          <button class="btn primary" type="submit" disabled={status === 'sending'}>
            {status === 'sending'
              ? t('order.sending')
              : retryLabel
                ? t('order.retry')
                : t('order.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
