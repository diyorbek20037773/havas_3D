import type { Product } from '../data/types';

/**
 * Normalise for matching: lowercase, ё->е, every apostrophe variant removed
 * (o' / o‘ / oʻ / o’ / o` all become "o"), other punctuation -> space.
 */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/['`´‘’ʻʼʹ′]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function tokenize(s: string): string[] {
  const n = normalize(s);
  return n ? n.split(' ') : [];
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min((cur[j - 1] ?? 0) + 1, (prev[j] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    prev = cur;
  }
  return prev[b.length] ?? 0;
}

function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 1 : 1 - levenshtein(a, b) / max;
}

/** Score 0..1 of one query token against one name token. */
export function tokenScore(q: string, tok: string): number {
  if (q === tok) return 1;
  if (tok.startsWith(q)) return 0.9;
  if (q.length >= 3 && tok.includes(q)) return 0.7;
  if (q.length < 4) return 0; // too short for typo tolerance
  // typo tolerance, also against a same-length prefix so partially typed words still match
  const full = similarity(q, tok);
  const prefix = similarity(q, tok.slice(0, q.length)) * 0.95;
  const best = Math.max(full, prefix);
  return best >= 0.7 ? best * 0.85 : 0;
}

/** Score 0..1 of a query against a text; 0 when any query token has no match. */
export function textScore(query: string, text: string): number {
  const qs = tokenize(query);
  const ts = tokenize(text);
  if (!qs.length || !ts.length) return 0;
  let sum = 0;
  for (const q of qs) {
    let best = 0;
    for (const t of ts) best = Math.max(best, tokenScore(q, t));
    if (best === 0) return 0;
    sum += best;
  }
  return sum / qs.length;
}

export function searchProducts(query: string, list: readonly Product[], limit = 20): Product[] {
  if (!normalize(query)) return [];
  return list
    .map((p) => ({ p, s: Math.max(textScore(query, p.name.uz), textScore(query, p.name.ru)) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.p.name.uz.localeCompare(b.p.name.uz))
    .slice(0, limit)
    .map((x) => x.p);
}
