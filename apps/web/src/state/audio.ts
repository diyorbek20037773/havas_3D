import { effect } from '@preact/signals';
import { music, volume } from './settings';

/**
 * Audio hook. There is no store music track yet, so this is a no-op that receives the settings.
 * TODO(havas): wire to the ambient store music (Web Audio) once a licensed track exists.
 */
export const audioHook = {
  apply(volumeLevel: number, musicOn: boolean): void {
    void volumeLevel; // no track yet
    void musicOn;
  },
};

effect(() => audioHook.apply(volume.value, music.value));
