import { describe, expect, it } from 'vitest';
import { levenshtein, normalize, searchProducts } from './fuzzy';
import type { Product } from '../data/types';

const mk = (id: string, uz: string, ru: string): Product => ({
  id,
  name: { uz, ru },
  category: 'x',
  price: 1,
  unit: 'dona',
});
const list = [
  mk('milk', 'Sut 3,2% 1 l', 'Молоко 3,2% 1 л'),
  mk('oil', "Kungaboqar yog'i 1 l", 'Подсолнечное масло 1 л'),
  mk('kefir', 'Kefir 1 l', 'Кефир 1 л'),
  mk('flat', 'Patir non', 'Лепёшка (патыр)'),
];
const ids = (q: string) => searchProducts(q, list).map((p) => p.id);

describe('fuzzy search', () => {
  it('levenshtein', () => {
    expect(levenshtein('kefir', 'kefr')).toBe(1);
    expect(levenshtein('', 'abc')).toBe(3);
  });
  it('normalises apostrophes and yo', () => {
    expect(normalize("O'zbek")).toBe(normalize('Oʻzbek'));
    expect(normalize('o‘zbek')).toBe(normalize("o'zbek"));
    expect(normalize('Лепёшка')).toBe('лепешка');
  });
  it('finds by uz and ru names', () => {
    expect(ids('sut')[0]).toBe('milk');
    expect(ids('молоко')[0]).toBe('milk');
  });
  it('tolerates typos and partial words', () => {
    expect(ids('kefr')[0]).toBe('kefir');
    expect(ids('малоко')).toContain('milk');
    expect(ids('kungabo')[0]).toBe('oil');
  });
  it('apostrophe and yo variants are equal', () => {
    expect(ids('yogi')[0]).toBe('oil');
    expect(ids("yog'i")[0]).toBe('oil');
    expect(ids('yogʻi')[0]).toBe('oil');
    expect(ids('лепёшка')[0]).toBe('flat');
    expect(ids('лепешка')[0]).toBe('flat');
  });
  it('returns nothing for gibberish and empty', () => {
    expect(ids('zzzzqq')).toEqual([]);
    expect(ids('   ')).toEqual([]);
  });
});
