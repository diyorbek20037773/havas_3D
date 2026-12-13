import { computed, signal } from '@preact/signals';
import type { Product, Promo, Recipe } from './types';

export const products = signal<Product[]>([]);
export const recipes = signal<Recipe[]>([]);
export const promos = signal<Promo[]>([]);
export const dataState = signal<'loading' | 'ready' | 'error'>('loading');

export const productById = computed(() => new Map(products.value.map((p) => [p.id, p])));

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
}

export async function loadData(): Promise<void> {
  try {
    const [c, r, p] = await Promise.all([
      getJson<{ products: Product[] }>('/data/catalog.json'),
      getJson<{ recipes: Recipe[] }>('/data/recipes.json'),
      getJson<{ promos: Promo[] }>('/data/promos.json'),
    ]);
    products.value = c.products;
    recipes.value = r.recipes;
    promos.value = p.promos;
    dataState.value = 'ready';
  } catch (e) {
    console.error(e);
    dataState.value = 'error';
  }
}
