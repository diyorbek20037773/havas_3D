// Round 2: Telegram split + bidi + IPv6 /64 key unit checks. docker exec -i havas-api-1 node --input-type=module - < this
const { formatTelegramMessages } = await import('/app/apps/api/dist/format.js');
const { cleanText } = await import('/app/apps/api/dist/order.js');
const { rateLimitKey } = await import('/app/apps/api/dist/ratelimit.js');
const evil = '<b>x</b> <a href="tg://user?id=1">y</a> &amp; ‮abc⁦​﻿z‍q';
console.log('cleanText:', JSON.stringify(cleanText(evil)));
const items = Array.from({ length: 100 }, (_, i) => ({ productId: 'p' + i, name: 'Очень длинное название товара номер ' + i + ' <&> ' + 'я'.repeat(30), qty: 50, unitPrice: 123456, oldPrice: 150000, sum: 6172800 }));
const o = { orderId: 'HV-000001', createdAt: new Date().toISOString(), lang: 'ru', customer: { name: 'a'.repeat(80), phone: '+998901234567', address: '<'.repeat(300) }, items, total: 1 };
const parts = formatTelegramMessages(o);
console.log('parts', parts.length, 'lengths', parts.map((p) => p.length).join(','), 'max<=4096:', parts.every((p) => p.length <= 4096));
const bal = (p) => ['b', 's'].every((t) => (p.match(new RegExp('<' + t + '>', 'g')) ?? []).length === (p.match(new RegExp('</' + t + '>', 'g')) ?? []).length);
console.log('tags balanced per part:', parts.every(bal), '| lines kept:', parts.join('\n').split('•').length - 1, 'of 100');
console.log('raw "<" outside b/s tags:', parts.some((p) => /<(?!\/?(b|s)>)/.test(p)));
for (const ip of ['2001:db8:1:2:aaaa::1', '2001:db8:1:2:bbbb::9', '2001:0db8:0001:0002::', '2001:db8:1:3::1', '::ffff:1.2.3.4', '1.2.3.4', '::1', 'fe80::1%eth0', '::'])
  console.log(ip.padEnd(24), '->', rateLimitKey(ip));
