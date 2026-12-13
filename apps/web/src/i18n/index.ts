import { signal } from '@preact/signals';
import { uz, type Dict } from './uz';
import { ru } from './ru';

export type Lang = 'uz' | 'ru';
export type { Dict };

export const dictionaries: Record<Lang, Dict> = { uz, ru };
export const lang = signal<Lang>('uz');

/** Resolve a dotted key (e.g. "debug.fps") in the given language; falls back to uz, then the key. */
export function translate(l: Lang, key: string): string {
  const find = (d: unknown): string | undefined => {
    let cur: unknown = d;
    for (const part of key.split('.')) {
      if (typeof cur !== 'object' || cur === null) return undefined;
      cur = (cur as Record<string, unknown>)[part];
    }
    return typeof cur === 'string' ? cur : undefined;
  };
  return find(dictionaries[l]) ?? find(dictionaries.uz) ?? key;
}

/** Reads lang.value, so components calling it re-render on language change. */
export function t(key: string): string {
  return translate(lang.value, key);
}
