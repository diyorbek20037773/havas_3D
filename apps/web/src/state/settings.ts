import { effect, signal } from '@preact/signals';

const KEY = 'havas.settings';

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Stored {
  sensitivity: number;
  headBob: boolean;
  gyro: boolean;
}

function load(): Stored {
  const d: Stored = { sensitivity: 1, headBob: !prefersReducedMotion(), gyro: false };
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return d;
    const v = JSON.parse(raw) as Partial<Stored>;
    return {
      sensitivity:
        typeof v.sensitivity === 'number'
          ? Math.min(2, Math.max(0.3, v.sensitivity))
          : d.sensitivity,
      headBob: typeof v.headBob === 'boolean' ? v.headBob : d.headBob,
      gyro: false, // always off at start: iOS needs a fresh user gesture to grant it
    };
  } catch {
    return d;
  }
}

const initial = load();
/** Look speed multiplier, 0.3 to 2. */
export const sensitivity = signal(initial.sensitivity);
export const headBob = signal(initial.headBob);
export const gyro = signal(initial.gyro);

effect(() => {
  try {
    globalThis.localStorage?.setItem(
      KEY,
      JSON.stringify({ sensitivity: sensitivity.value, headBob: headBob.value, gyro: gyro.value }),
    );
  } catch {
    /* storage unavailable */
  }
});
