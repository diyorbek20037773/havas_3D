import { createHash } from 'node:crypto';
import type { Catalog, Lang } from './catalog.js';
import type { Promos } from './promos.js';

export interface OrderBody {
  idempotencyKey?: string;
  items: { productId: string; qty: number }[];
  customer: { name: string; phone: string; address: string };
  lang: Lang;
}

export const orderBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'customer', 'lang'],
  properties: {
    idempotencyKey: {
      type: 'string',
      pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
    },
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['productId', 'qty'],
        properties: {
          productId: { type: 'string', minLength: 1, maxLength: 64 },
          qty: { type: 'integer', minimum: 1, maximum: 50 },
        },
      },
    },
    customer: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'phone', 'address'],
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 80 },
        phone: { type: 'string', minLength: 1, maxLength: 30 },
        address: { type: 'string', minLength: 1, maxLength: 300 },
      },
    },
    lang: { type: 'string', enum: ['uz', 'ru'] },
  },
} as const;

export interface PricedLine {
  productId: string;
  name: string; // in order language
  qty: number;
  unitPrice: number;
  /** Regular catalog price, present only when a promo price was applied. */
  oldPrice?: number;
  sum: number;
}

export interface Order {
  orderId: string;
  createdAt: string; // ISO
  lang: Lang;
  customer: { name: string; phone: string; address: string };
  items: PricedLine[];
  total: number;
}

export class OrderError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

export function cleanText(s: string): string {
  return s
    .replace(CONTROL, ' ')
    .replace(/(?![\u200c\u200d])\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "+998 90-123-45-67" -> "+998901234567"; null when not a valid UZ number. */
export function normalizePhone(raw: string): string | null {
  const s = raw.trim().replace(/[ -]/g, '');
  return /^\+998\d{9}$/.test(s) ? s : null;
}

export function maskPhone(phone: string): string {
  return phone.length > 7 ? `${phone.slice(0, 4)}*****${phone.slice(-2)}` : '***';
}

/**
 * Validates semantics beyond JSON schema and prices the order from the catalog.
 * Duplicate productIds are MERGED (qty summed); a merged qty > 50 is rejected.
 */
export async function buildOrder(
  body: OrderBody,
  catalog: Catalog,
  promos: Promos,
  orderId: string,
  now: Date = new Date(),
): Promise<Order> {
  const name = cleanText(body.customer.name);
  const address = cleanText(body.customer.address);
  if (!name) throw new OrderError('invalid_name', 'Name is empty');
  if (!address) throw new OrderError('invalid_address', 'Address is empty');
  const phone = normalizePhone(body.customer.phone);
  if (!phone) throw new OrderError('invalid_phone', 'Phone must be +998 followed by 9 digits');

  const merged = new Map<string, number>();
  for (const it of body.items) {
    merged.set(it.productId, (merged.get(it.productId) ?? 0) + it.qty);
  }
  const items: PricedLine[] = [];
  let total = 0;
  for (const [productId, qty] of merged) {
    if (qty > 50) throw new OrderError('invalid_qty', `Quantity for ${productId} exceeds 50`);
    const p = await catalog.get(productId);
    if (!p) throw new OrderError('unknown_product', `Unknown product: ${productId}`);
    const promo = await promos.activeFor(productId, now);
    const unitPrice = promo ?? p.price;
    const sum = unitPrice * qty;
    total += sum;
    items.push({
      productId,
      name: p.name[body.lang],
      qty,
      unitPrice,
      ...(promo !== undefined && promo !== p.price ? { oldPrice: p.price } : {}),
      sum,
    });
  }
  return {
    orderId,
    createdAt: now.toISOString(),
    lang: body.lang,
    customer: { name, phone, address },
    items,
    total,
  };
}

/** Stable hash of what the customer ordered (items merged+sorted, customer, lang). */
export function orderHash(o: Order): string {
  const items = o.items.map((i) => [i.productId, i.qty]).sort();
  return createHash('sha256')
    .update(JSON.stringify([items, o.customer, o.lang]))
    .digest('hex');
}
