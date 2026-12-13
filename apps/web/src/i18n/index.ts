import { effect, signal } from '@preact/signals';
import { uz, type Dict } from './uz';
import { ru } from './ru';

export type Lang = 'uz' | 'ru';
export type { Dict };

export const dictionaries: Record<Lang, Dict> = { uz, ru };

const STORAGE_KEY = 'havas.lang';

function initialLang(): Lang {
  try {
    const v = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (v === 'uz' || v === 'ru') return v;
  } catch {
    /* storage unavailable */
  }
  return 'uz';
}

export const lang = signal<Lang>(initialLang());

effect(() => {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, lang.value);
  } catch {
    /* storage unavailable */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = lang.value;
});

export type Params = Record<string, string | number>;

function interpolate(s: string, params?: Params): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/** Resolve a dotted key (e.g. "debug.fps") in the given language; falls back to uz, then the key. */
export function translate(l: Lang, key: string, params?: Params): string {
  const find = (d: unknown): string | undefined => {
    let cur: unknown = d;
    for (const part of key.split('.')) {
      if (typeof cur !== 'object' || cur === null) return undefined;
      cur = (cur as Record<string, unknown>)[part];
    }
    return typeof cur === 'string' ? cur : undefined;
  };
  return interpolate(find(dictionaries[l]) ?? find(dictionaries.uz) ?? key, params);
}

/** Reads lang.value, so components calling it re-render on language change. */
export function t(key: string, params?: Params): string {
  return translate(lang.value, key, params);
}
