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

export const TELEGRAM_LIMIT = 4096;

/**
 * Telegram HTML messages; every user-supplied field is escaped. Split into
 * several messages (in order) when over the 4096-char limit; each part is a
 * valid HTML fragment because it breaks only between whole lines.
 */
export function formatTelegramMessages(o: Order, limit = TELEGRAM_LIMIT): string[] {
  const { head, items, foot } = telegramParts(o);
  const budget = limit - 40; // room for the "(i/n)" continuation header
  const blocks = [head, ...items, foot];
  const chunks: string[] = [];
  let cur = '';
  for (const b of blocks) {
    if (cur && cur.length + 1 + b.length > budget) {
      chunks.push(cur);
      cur = b;
    } else {
      cur = cur ? `${cur}\n${b}` : b;
    }
  }
  chunks.push(cur);
  if (chunks.length === 1) return chunks;
  return chunks.map((c, i) =>
    i === 0
      ? `${c}\n(1/${chunks.length})`
      : `<b>${escapeHtml(o.orderId)}</b> (${i + 1}/${chunks.length})\n${c}`,
  );
}

export function formatTelegramMessage(o: Order): string {
  const { head, items, foot } = telegramParts(o);
  return [head, ...items, foot].join('\n');
}

function telegramParts(o: Order): { head: string; items: string[]; foot: string } {
  const lines = o.items.map(
    (i) =>
      `• ${escapeHtml(i.name)} — ${i.qty} × ${
        i.oldPrice !== undefined ? `<s>${formatPrice(i.oldPrice)}</s> ` : ''
      }${formatPrice(i.unitPrice)} = ${formatPrice(i.sum)}`,
  );
  const head = [
    '🧪 <b>DEMO BUYURTMA</b>',
    `<b>${escapeHtml(o.orderId)}</b>`,
    '',
    `Mijoz: ${escapeHtml(o.customer.name)}`,
    `Telefon: ${escapeHtml(o.customer.phone)}`,
    `Manzil: ${escapeHtml(o.customer.address)}`,
    `Til: ${o.lang}`,
  ].join('\n');
  const foot = [
    `<b>Jami: ${formatPrice(o.total)}</b>`,
    `Vaqt: ${formatTashkent(o.createdAt)} (Asia/Tashkent)`,
  ].join('\n');
  return { head: `${head}\n`, items: lines, foot: `\n${foot}` };
}
