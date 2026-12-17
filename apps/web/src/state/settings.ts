import { effect, signal } from '@preact/signals';

const KEY = 'havas.settings';

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Stored {
  sensitivity: number;
  headBob: boolean;
  gyro: boolean;
  invertY: boolean;
  volume: number;
  music: boolean;
}

function load(): Stored {
  const d: Stored = {
    sensitivity: 1,
    headBob: !prefersReducedMotion(),
    gyro: false,
    invertY: false,
    volume: 0.7,
    music: true,
  };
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
      invertY: typeof v.invertY === 'boolean' ? v.invertY : d.invertY,
      volume: typeof v.volume === 'number' ? Math.min(1, Math.max(0, v.volume)) : d.volume,
      music: typeof v.music === 'boolean' ? v.music : d.music,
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
/** Swap up/down look direction. */
export const invertY = signal(initial.invertY);
/** Master volume 0..1 and the store music toggle (see state/audio.ts). */
export const volume = signal(initial.volume);
export const music = signal(initial.music);

effect(() => {
  try {
    globalThis.localStorage?.setItem(
      KEY,
      JSON.stringify({
        sensitivity: sensitivity.value,
        headBob: headBob.value,
        gyro: gyro.value,
        invertY: invertY.value,
        volume: volume.value,
        music: music.value,
      }),
    );
  } catch {
    /* storage unavailable */
  }
});
