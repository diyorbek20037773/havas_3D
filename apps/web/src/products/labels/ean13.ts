/**
 * EAN-13 for demo products. Numbers come from the product id hash with GS1 prefix 2 (restricted
 * circulation, in-store use), so they can never collide with a real manufacturer's barcode.
 * content/tools/demo_catalog.py mirrors ean13FromId.
 */

/** FNV-1a 32-bit over UTF-8 bytes. */
export function fnv1a(s: string): number {
  let h = 2166136261;
  for (const b of new TextEncoder().encode(s)) {
    h ^= b;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function checkDigit(body12: string): number {
  let s = 0;
  for (let i = 0; i < 12; i++) s += Number(body12[i]) * (i % 2 ? 3 : 1);
  return (10 - (s % 10)) % 10;
}

export function ean13FromId(id: string): string {
  const body = '2' + String(fnv1a(id) % 1e11).padStart(11, '0');
  return body + String(checkDigit(body));
}

const L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];
const G = [
  '0100111',
  '0110011',
  '0011011',
  '0100001',
  '0011101',
  '0111001',
  '0000101',
  '0010001',
  '0001001',
  '0010111',
];
const R = [
  '1110010',
  '1100110',
  '1101100',
  '1000010',
  '1011100',
  '1001110',
  '1010000',
  '1000100',
  '1001000',
  '1110100',
];
const PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
];

/** 95 modules ('1' = bar) of a 13-digit EAN. */
export function ean13Modules(code: string): string {
  if (!/^\d{13}$/.test(code)) throw new Error(`bad EAN-13 ${code}`);
  const d = [...code].map(Number);
  const par = PARITY[d[0]!]!;
  let out = '101';
  for (let i = 1; i <= 6; i++) out += (par[i - 1] === 'L' ? L : G)[d[i]!]!;
  out += '01010';
  for (let i = 7; i <= 12; i++) out += R[d[i]!]!;
  return out + '101';
}
