import { useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { isTouchDevice, joystick } from '../player/input';
import { entered, panel } from '../state/ui';

const R = 48; // knob travel in px

export function Joystick() {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState<[number, number]>([0, 0]);
  const id = useRef<number | null>(null);
  if (!entered.value || panel.value || !isTouchDevice()) return null;

  const move = (e: PointerEvent): void => {
    const r = base.current?.getBoundingClientRect();
    if (!r) return;
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const m = Math.hypot(dx, dy);
    if (m > R) {
      dx = (dx / m) * R;
      dy = (dy / m) * R;
    }
    setKnob([dx, dy]);
    const dead = m / R < 0.12;
    joystick.value = dead ? { x: 0, y: 0 } : { x: dx / R, y: -dy / R };
  };
  const end = (e: PointerEvent): void => {
    if (id.current !== e.pointerId) return;
    id.current = null;
    setKnob([0, 0]);
    joystick.value = { x: 0, y: 0 };
  };

  return (
    <div
      class="joystick"
      ref={base}
      role="application"
      aria-label={t('controls.joystick')}
      data-testid="joystick"
      onPointerDown={(e) => {
        if (id.current !== null) return;
        id.current = e.pointerId;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => id.current === e.pointerId && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div class="joystick-knob" style={{ transform: `translate(${knob[0]}px, ${knob[1]}px)` }} />
    </div>
  );
}
