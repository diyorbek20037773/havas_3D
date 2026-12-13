// Fuzz POST /api/order. Usage:
//   through nginx (rate limited):  BASE=https://localhost node fuzz-order.mjs
//   inside api container (spoofable XFF, avoids 5/min limit):
//   docker exec -i havas-api-1 env BASE=http://127.0.0.1:3000 SPOOF=1 node - < fuzz-order.mjs
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // localhost self-signed only
const BASE = process.env.BASE ?? 'https://localhost';
const SPOOF = !!process.env.SPOOF;
let n = 0;
const uuid = () => '12345678-1234-4' + String(1000 + n).slice(0, 3) + '-8abc-' + String(100000000000 + n).slice(0, 12);
const ok = () => ({
  items: [{ productId: PID, qty: 1 }],
  customer: { name: 'Test', phone: '+998901234567', address: 'Test street 1' },
  lang: 'uz',
});
let PID = process.env.PID ?? 'milk-32-1l';
async function post(raw, ct = 'application/json', extra = {}) {
  n++;
  const headers = { 'content-type': ct, ...extra };
  if (SPOOF) headers['x-forwarded-for'] = `10.${(n >> 8) & 255}.${n & 255}.9`;
  try {
    const r = await fetch(BASE + '/api/order', { method: 'POST', headers, body: raw });
    const t = await r.text();
    return `${r.status} ${t.slice(0, 160)}`;
  } catch (e) { return 'ERR ' + e.message; }
}
const J = JSON.stringify;
const mut = (f) => { const o = ok(); f(o); return o; };
const cases = {
  empty_body: ['', 'application/json'],
  empty_obj: [J({})],
  null_body: ['null'],
  array_body: ['[]'],
  string_body: ['"x"'],
  bad_json: ['{"items":'],
  text_plain: [J(ok()), 'text/plain'],
  form: ['items=1', 'application/x-www-form-urlencoded'],
  xml: ['<a/>', 'application/xml'],
  no_ct: [J(ok()), ''],
  items_string: [J(mut((o) => (o.items = 'x')))],
  items_obj: [J(mut((o) => (o.items = { productId: PID, qty: 1 })))],
  items_empty: [J(mut((o) => (o.items = [])))],
  items_101: [J(mut((o) => (o.items = Array.from({ length: 101 }, (_, i) => ({ productId: 'p' + i, qty: 1 })))))],
  qty_str: [J(mut((o) => (o.items[0].qty = '1')))],
  qty_float: [J(mut((o) => (o.items[0].qty = 1.5)))],
  qty_neg: [J(mut((o) => (o.items[0].qty = -1)))],
  qty_zero: [J(mut((o) => (o.items[0].qty = 0)))],
  qty_51: [J(mut((o) => (o.items[0].qty = 51)))],
  qty_huge: ['{"items":[{"productId":"' + PID + '","qty":1e400}],"customer":{"name":"a","phone":"+998901234567","address":"a"},"lang":"uz"}'],
  qty_big_int: ['{"items":[{"productId":"' + PID + '","qty":99999999999999999999}],"customer":{"name":"a","phone":"+998901234567","address":"a"},"lang":"uz"}'],
  qty_1_0: ['{"items":[{"productId":"' + PID + '","qty":1.0}],"customer":{"name":"a","phone":"+998901234567","address":"a"},"lang":"uz"}'],
  qty_null: [J(mut((o) => (o.items[0].qty = null)))],
  qty_bool: [J(mut((o) => (o.items[0].qty = true)))],
  qty_arr: [J(mut((o) => (o.items[0].qty = [1])))],
  dup_merge_over50: [J(mut((o) => (o.items = [{ productId: PID, qty: 30 }, { productId: PID, qty: 30 }])))],
  price_field: [J(mut((o) => (o.items[0].price = 1)))],
  total_field: [J(mut((o) => (o.total = 1)))],
  unitPrice_field: [J(mut((o) => (o.items[0].unitPrice = 1)))],
  promo_field: [J(mut((o) => (o.promo = true)))],
  proto_top: ['{"__proto__":{"admin":true},"items":[{"productId":"' + PID + '","qty":1}],"customer":{"name":"a","phone":"+998901234567","address":"a"},"lang":"uz"}'],
  proto_nested: ['{"items":[{"productId":"' + PID + '","qty":1,"__proto__":{"price":1}}],"customer":{"name":"a","phone":"+998901234567","address":"a"},"lang":"uz"}'],
  constructor_key: ['{"constructor":{"prototype":{"x":1}},"items":[{"productId":"' + PID + '","qty":1}],"customer":{"name":"a","phone":"+998901234567","address":"a"},"lang":"uz"}'],
  pid_proto: [J(mut((o) => (o.items[0].productId = '__proto__')))],
  pid_ctor: [J(mut((o) => (o.items[0].productId = 'constructor')))],
  pid_toString: [J(mut((o) => (o.items[0].productId = 'toString')))],
  pid_long: [J(mut((o) => (o.items[0].productId = 'a'.repeat(65))))],
  pid_traversal: [J(mut((o) => (o.items[0].productId = '../../etc/passwd')))],
  pid_html: [J(mut((o) => (o.items[0].productId = '<b>x</b>')))],
  dup_keys_qty: ['{"items":[{"productId":"' + PID + '","qty":1000,"qty":1}],"customer":{"name":"a","phone":"+998901234567","address":"a"},"lang":"uz"}'],
  dup_keys_pid: ['{"items":[{"productId":"nope","productId":"' + PID + '","qty":1}],"customer":{"name":"a","phone":"+998901234567","address":"a"},"lang":"uz"}'],
  phone_bad: [J(mut((o) => (o.customer.phone = '12345')))],
  phone_plus_letters: [J(mut((o) => (o.customer.phone = '+998abcdefghi')))],
  phone_unicode_digits: [J(mut((o) => (o.customer.phone = '+998٩٠١٢٣٤٥٦٧')))],
  phone_newline: [J(mut((o) => (o.customer.phone = '+998901234567\n')))],
  phone_trailing_nl_inside: [J(mut((o) => (o.customer.phone = '+998 90\n1234567')))],
  phone_long: [J(mut((o) => (o.customer.phone = '+998' + '9'.repeat(40))))],
  name_empty: [J(mut((o) => (o.customer.name = '')))],
  name_ws: [J(mut((o) => (o.customer.name = '   \t\n')))],
  name_ctrl_only: [J(mut((o) => (o.customer.name = '\u0000\u0001\u001f')))],
  name_81: [J(mut((o) => (o.customer.name = 'a'.repeat(81))))],
  name_obj: [J(mut((o) => (o.customer.name = { a: 1 })))],
  name_html: [J(mut((o) => (o.customer.name = '<script>alert(1)</script><a href="tg://user?id=1">x</a>')))],
  name_bidi: [J(mut((o) => (o.customer.name = 'abc‮def⁦')))],
  name_emoji_astral: [J(mut((o) => (o.customer.name = '\u{1F600}'.repeat(80))))],
  name_nul_escape: ['{"items":[{"productId":"' + PID + '","qty":1}],"customer":{"name":"a\\u0000b","phone":"+998901234567","address":"a"},"lang":"uz"}'],
  lang_bad: [J(mut((o) => (o.lang = 'en')))],
  lang_proto: [J(mut((o) => (o.lang = '__proto__')))],
  lang_missing: [J(mut((o) => delete o.lang))],
  customer_extra: [J(mut((o) => (o.customer.email = 'a@b')))],
  idem_nonuuid: [J(mut((o) => (o.idempotencyKey = 'not-a-uuid')))],
  idem_long: [J(mut((o) => (o.idempotencyKey = 'a'.repeat(100000))))],
  idem_proto: [J(mut((o) => (o.idempotencyKey = '__proto__')))],
  idem_num: [J(mut((o) => (o.idempotencyKey = 1)))],
  oversize_33k: [J(mut((o) => (o.customer.address = 'a'.repeat(33 * 1024))))],
  oversize_1m: [J(mut((o) => (o.customer.address = 'a'.repeat(1024 * 1024))))],
  deep_nesting: ['{"a":'.repeat(5000) + '1' + '}'.repeat(5000)],
  utf8_bom: ['﻿' + J(ok())],
  invalid_utf8_charset: [J(ok()), 'application/json; charset=utf-16'],
};
const only = process.argv[2];
for (const [k, [raw, ct]] of Object.entries(cases)) {
  if (only && k !== only) continue;
  console.log(k.padEnd(26), await post(raw, ct ?? 'application/json'));
}
