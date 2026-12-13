// Unit-level check of Telegram HTML formatting (no network). Run inside the api container:
//  docker exec -i havas-api-1 node --input-type=module - < telegram-format-poc.mjs
import { readFileSync } from 'node:fs';
const { formatTelegramMessage, escapeHtml } = await import('/app/apps/api/dist/format.js');
const { cleanText } = await import('/app/apps/api/dist/order.js');
const evil = '<b>x</b> <a href="tg://user?id=1">y</a> <tg-spoiler>s</tg-spoiler> &amp; <code>c</code> "q" \' ‮⁦ \u0000 \n<pre>';
const mk = (name, addr, items = []) => ({ orderId: 'HV-000001', createdAt: new Date().toISOString(), lang: 'uz',
  customer: { name: cleanText(name), phone: '+998901234567', address: cleanText(addr) }, items, total: 0 });
const m = formatTelegramMessage(mk(evil, evil));
console.log(m.split('\n').filter((l) => /Mijoz|Manzil/.test(l)).join('\n'));
// any raw tag other than our own whitelisted ones?
const own = /<\/?(b|s)>/g;
const stripped = m.replace(own, '');
console.log('raw "<" outside own tags:', /</.test(stripped), '| raw "&" not entity:', /&(?!amp;|lt;|gt;|quot;)/.test(stripped));
// length: Telegram sendMessage text limit is 4096 chars after entity parsing
const cat = JSON.parse(readFileSync('/app/data/catalog.json', 'utf8')).products;
const items = cat.slice(0, 100).map((p) => ({ productId: p.id, name: p.name.ru, qty: 50, unitPrice: p.price, sum: p.price * 50 }));
const big = mk('a'.repeat(80), 'b'.repeat(300), items);
big.total = items.reduce((a, b) => a + b.sum, 0);
const bm = formatTelegramMessage(big);
console.log(`catalog has ${cat.length} products; 100-line order message length = ${bm.length} (limit 4096)`);
for (const n of [20, 30, 40, 50, 60]) { const o = mk('a', 'b', items.slice(0, n)); console.log(n, 'lines ->', formatTelegramMessage(o).length); }
