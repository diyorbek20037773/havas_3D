import type { Lang } from '../i18n';

export interface Customer {
  name: string;
  phone: string;
  address: string;
}

export type FieldKey = 'name' | 'phone' | 'address';

export type OrderResult =
  | { kind: 'ok'; orderId: string }
  | { kind: 'validation'; fields: Partial<Record<FieldKey, true>>; code: string }
  | { kind: 'rate_limited' }
  | { kind: 'telegram_unavailable'; orderId?: string }
  | { kind: 'conflict' }
  | { kind: 'network' }
  | { kind: 'error' };

const CODE_FIELD: Record<string, FieldKey> = {
  invalid_name: 'name',
  invalid_phone: 'phone',
  invalid_address: 'address',
};

/** "+998 90 123 45 67" / "901234567" -> "+998 90 123 45 67" (partial input allowed). */
export function formatPhone(input: string): string {
  let d = input.replace(/\D/g, '');
  if (d.startsWith('998')) d = d.slice(3);
  d = d.slice(0, 9);
  const parts = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean);
  return d || input.trim().startsWith('+')
    ? `+998${parts.length ? ' ' + parts.join(' ') : ''}`
    : '';
}

export function isValidPhone(input: string): boolean {
  return /^\+998 \d{2} \d{3} \d{2} \d{2}$/.test(formatPhone(input));
}

/** Only ids and quantities are sent: the server computes every price. */
export async function submitOrder(
  items: { productId: string; qty: number }[],
  customer: Customer,
  lang: Lang,
  idempotencyKey?: string,
): Promise<OrderResult> {
  const body = {
    items,
    customer: {
      name: customer.name.trim(),
      phone: formatPhone(customer.phone).replace(/ /g, ''),
      address: customer.address.trim(),
    },
    lang,
    ...(idempotencyKey ? { idempotencyKey } : {}),
  };
  let res: Response;
  try {
    res = await fetch('/api/order', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return { kind: 'network' };
  }
  let data: { orderId?: string; error?: string } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    /* non-JSON body */
  }
  if (res.ok && typeof data.orderId === 'string') return { kind: 'ok', orderId: data.orderId };
  if (res.status === 400) {
    const code = data.error ?? 'validation_error';
    const field = CODE_FIELD[code];
    return { kind: 'validation', code, fields: field ? { [field]: true } : {} };
  }
  if (res.status === 429) return { kind: 'rate_limited' };
  if (res.status === 409) return { kind: 'conflict' };
  if (res.status === 502 && data.error === 'telegram_unavailable') {
    return { kind: 'telegram_unavailable', ...(data.orderId ? { orderId: data.orderId } : {}) };
  }
  return { kind: 'error' };
}
