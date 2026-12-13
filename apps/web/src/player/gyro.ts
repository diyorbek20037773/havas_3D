import { playerState } from '../nav/world';
import { gyro } from '../state/settings';

interface IOSDeviceOrientation {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export const gyroSupported = (): boolean => typeof DeviceOrientationEvent !== 'undefined';

let prev: { alpha: number; beta: number; gamma: number } | null = null;
const wrap = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;

function onOrientation(e: DeviceOrientationEvent): void {
  if (e.alpha == null || e.beta == null || e.gamma == null) return;
  const cur = { alpha: e.alpha, beta: e.beta, gamma: e.gamma };
  if (prev) {
    const angle = screen.orientation?.angle ?? 0;
    const landscape = angle === 90 || angle === 270;
    const dYaw = wrap(cur.alpha - prev.alpha);
    const dPitch = landscape
      ? (cur.gamma - prev.gamma) * (angle === 90 ? -1 : 1)
      : cur.beta - prev.beta;
    playerState.yaw += (dYaw * Math.PI) / 180;
    playerState.pitch = Math.max(-1.2, Math.min(1.2, playerState.pitch - (dPitch * Math.PI) / 180));
  }
  prev = cur;
}

/** Must be called from a user gesture (iOS asks for permission). Returns whether the gyroscope is now on. */
export async function setGyro(on: boolean): Promise<boolean> {
  window.removeEventListener('deviceorientation', onOrientation);
  prev = null;
  if (!on || !gyroSupported()) {
    gyro.value = false;
    return false;
  }
  const ctor = DeviceOrientationEvent as unknown as IOSDeviceOrientation;
  if (typeof ctor.requestPermission === 'function') {
    try {
      if ((await ctor.requestPermission()) !== 'granted') {
        gyro.value = false;
        return false;
      }
    } catch {
      gyro.value = false;
      return false;
    }
  }
  window.addEventListener('deviceorientation', onOrientation);
  gyro.value = true;
  return true;
}
