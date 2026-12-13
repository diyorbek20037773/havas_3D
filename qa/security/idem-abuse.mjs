// Idempotency abuse + price check + growth. Run inside api container with SPOOF (see fuzz-order.mjs).
//  docker exec -i havas-api-1 env BASE=http://127.0.0.1:3000 N=3000 node --input-type=module - < idem-abuse.mjs
import { randomUUID } from 'node:crypto';
import { statSync, readFileSync } from 'node:fs';
const BASE = process.env.BASE ?? 'http://127.0.0.1:3000';
const N = Number(process.env.N ?? 1000);
let i = 0;
const body = (pid, qty, key, name = 'T') => ({ ...(key ? { idempotencyKey: key } : {}), items: [{ productId: pid, qty }], customer: { name, phone: '+998901234567', address: 'x' }, lang: 'uz' });
async function post(b, extra = {}) {
  i++;
  const r = await fetch(BASE + '/api/order', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.1.${(i >> 8) & 255}.${i & 255}`, ...extra }, body: JSON.stringify(b) });
  return [r.status, (await r.text()).slice(0, 120)];
}
const k = randomUUID();
console.log('first      ', await post(body('milk-32-1l', 1, k)));
console.log('same       ', await post(body('milk-32-1l', 1, k)));
console.log('diff qty   ', await post(body('milk-32-1l', 2, k)));
console.log('diff cust  ', await post(body('milk-32-1l', 1, k, 'Other')));
console.log('diff prod  ', await post(body('rice-1kg', 1, k)));
// growth
const f = '/orders/idempotency.json';
const t0 = Date.now();
let lastLat = 0;
for (let j = 0; j < N; j++) {
  const s = Date.now();
  await post(body('milk-32-1l', 1, randomUUID()));
  lastLat = Date.now() - s;
}
console.log(`sent ${N} distinct keys in ${Date.now() - t0} ms, last request ${lastLat} ms`);
console.log('idempotency.json bytes', statSync(f).size, 'entries', Object.keys(JSON.parse(readFileSync(f, 'utf8'))).length);
