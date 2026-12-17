import { useRef } from 'preact/hooks';
import { t } from '../i18n';
import { hint } from '../state/hints';
import { entered } from '../state/ui';

/** Bottom-centre contextual hint; keeps its last text while it fades out. */
export function Toast() {
  const last = useRef('');
  const h = hint.value;
  if (h) last.current = h.key;
  const on = !!h && entered.value;
  return (
    <div
      class={`toast${on ? ' on' : ''}`}
      role="status"
      aria-live="polite"
      data-testid="hint-toast"
    >
      {last.current ? t(last.current) : ''}
    </div>
  );
}
