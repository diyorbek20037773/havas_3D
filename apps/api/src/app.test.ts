import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.js';
import { formatTelegramMessage } from './format.js';
import type { Order } from './order.js';
import type { TelegramSender } from './telegram.js';

const catalog = {
  version: 1,
  products: [
    { id: 'milk', name: { uz: 'Sut', ru: 'Молоко' }, price: 14990, unit: 'dona' },
    { id: 'bread', name: { uz: 'Non <b>', ru: 'Хлеб' }, price: 5000, unit: 'dona' },
  ],
};

let dir: string;
let sent: Order[];
let telegram: TelegramSender;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'havas-api-'));
  await writeFile(path.join(dir, 'catalog.json'), JSON.stringify(catalog));
  sent = [];
  telegram = { send: vi.fn(async (o: Order) => void sent.push(o)) };
});

const make = (tg: TelegramSender = telegram) =>
  buildApp({
    catalogPath: path.join(dir, 'catalog.json'),
    fallbackPath: path.join(dir, 'fb', 'orders-fallback.jsonl'),
    telegram: tg,
  });

const valid = () => ({
  items: [{ productId: 'milk', qty: 2 }],
  customer: { name: 'Ali', phone: '+998 90-123-45-67', address: 'Toshkent' },
  lang: 'uz',
});

const post = (app: ReturnType<typeof make>, payload: unknown) =>
  app.inject({ method: 'POST', url: '/api/order', payload: payload as object });

describe('POST /api/order', () => {
  it('health', async () => {
    const r = await make().inject({ method: 'GET', url: '/api/health' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true });
  });

  it('happy path: server-side total, sequential id, normalized phone', async () => {
    const app = make();
    const body = valid();
    body.items.push({ productId: 'milk', qty: 1 }, { productId: 'bread', qty: 3 });
    const r = await post(app, body);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ orderId: 'HV-000001' });
    expect(sent[0]?.total).toBe(3 * 14990 + 3 * 5000); // duplicates merged
    expect(sent[0]?.customer.phone).toBe('+998901234567');
    const r2 = await post(app, valid());
    expect(r2.json()).toEqual({ orderId: 'HV-000002' });
  });

  it('rejects client-sent prices', async () => {
    const body = valid();
    (body.items[0] as Record<string, unknown>).price = 1;
    expect((await post(make(), body)).statusCode).toBe(400);
    expect((await post(make(), { ...valid(), total: 1 })).statusCode).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('rejects bad phone', async () => {
    for (const phone of ['+99890123456', '998901234567', '+998 90 123 45 6x', '+7 900 000 00 00']) {
      const b = valid();
      b.customer.phone = phone;
      expect((await post(make(), b)).statusCode).toBe(400);
    }
  });

  it('rejects qty 0 and 51', async () => {
    for (const qty of [0, 51, 1.5]) {
      const b = valid();
      b.items[0]!.qty = qty;
      expect((await post(make(), b)).statusCode).toBe(400);
    }
  });

  it('rejects unknown product', async () => {
    const b = valid();
    b.items[0]!.productId = 'nope';
    const r = await post(make(), b);
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('unknown_product');
  });

  it('rejects oversized body', async () => {
    const b = valid();
    b.customer.address = 'x'.repeat(40 * 1024);
    expect((await post(make(), b)).statusCode).toBe(413);
  });

  it('telegram failure: 502, fallback line written, id returned', async () => {
    const app = make({ send: async () => Promise.reject(new Error('down')) });
    const r = await post(app, { ...valid(), lang: 'ru' });
    expect(r.statusCode).toBe(502);
    const j = r.json();
    expect(j).toMatchObject({ error: 'telegram_unavailable', orderId: 'HV-000001', retry: true });
    expect(j.message).toMatch(/Заказ/);
    const line = (await readFile(path.join(dir, 'fb', 'orders-fallback.jsonl'), 'utf8')).trim();
    expect(JSON.parse(line)).toMatchObject({ orderId: 'HV-000001', total: 2 * 14990 });
  });

  it('rate limit: 6th request in a minute is 429', async () => {
    const app = make();
    for (let i = 0; i < 5; i++) expect((await post(app, valid())).statusCode).toBe(200);
    expect((await post(app, valid())).statusCode).toBe(429);
  });
});

describe('telegram message', () => {
  it('escapes HTML in every user field', () => {
    const o: Order = {
      orderId: 'HV-000001',
      createdAt: '2026-01-01T10:00:00Z',
      lang: 'uz',
      customer: { name: '<script>', phone: '+998901234567', address: 'a & b <i>' },
      items: [{ productId: 'x', name: 'Non <b>', qty: 1, unitPrice: 14990, sum: 14990 }],
      total: 14990,
    };
    const m = formatTelegramMessage(o);
    expect(m).not.toContain('<script>');
    expect(m).toContain('&lt;script&gt;');
    expect(m).toContain('a &amp; b &lt;i&gt;');
    expect(m).toContain('Non &lt;b&gt;');
    expect(m).toContain("14 990 so'm");
    expect(m).toContain('15:00'); // Asia/Tashkent = UTC+5
  });
});
