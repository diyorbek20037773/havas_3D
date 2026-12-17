import { signal } from '@preact/signals';

/** Contextual hint toast (bottom centre). `id` changes on every show so repeats re-trigger. */
export const hint = signal<{ key: string; id: number } | null>(null);

let seq = 0;
let timer: number | undefined;

export function showHint(key: string, ms = 4800): void {
  const id = ++seq;
  hint.value = { key, id };
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (hint.value?.id === id) hint.value = null;
  }, ms);
}

export function hideHint(): void {
  window.clearTimeout(timer);
  hint.value = null;
}
