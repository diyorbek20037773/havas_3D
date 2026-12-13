import type { Order } from './order.js';

/** 14990 -> "14 990 so'm" */
export function formatPrice(n: number): string {
  return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatTashkent(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(iso));
  const g = (t: string): string => parts.find((p) => p.type === t)?.value ?? '';
  return `${g('day')}.${g('month')}.${g('year')} ${g('hour')}:${g('minute')}`;
}

/** Telegram HTML message; every user-supplied field is escaped. */
export function formatTelegramMessage(o: Order): string {
  const lines = o.items.map(
    (i) =>
      `• ${escapeHtml(i.name)} — ${i.qty} × ${
        i.oldPrice !== undefined ? `<s>${formatPrice(i.oldPrice)}</s> ` : ''
      }${formatPrice(i.unitPrice)} = ${formatPrice(i.sum)}`,
  );
  return [
    '🧪 <b>DEMO BUYURTMA</b>',
    `<b>${escapeHtml(o.orderId)}</b>`,
    '',
    `Mijoz: ${escapeHtml(o.customer.name)}`,
    `Telefon: ${escapeHtml(o.customer.phone)}`,
    `Manzil: ${escapeHtml(o.customer.address)}`,
    `Til: ${o.lang}`,
    '',
    ...lines,
    '',
    `<b>Jami: ${formatPrice(o.total)}</b>`,
    `Vaqt: ${formatTashkent(o.createdAt)} (Asia/Tashkent)`,
  ].join('\n');
}
