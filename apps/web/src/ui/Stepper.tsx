import { t } from '../i18n';

interface Props {
  value: number;
  min?: number;
  max?: number;
  onChange: (n: number) => void;
  decLabel?: string;
  incLabel?: string;
  label?: string;
}

export function Stepper({ value, min = 1, max = 50, onChange, decLabel, incLabel, label }: Props) {
  return (
    <div class="stepper" role="group" aria-label={label ?? t('product.qty')}>
      <button
        type="button"
        class="btn icon"
        aria-label={decLabel ?? t('product.dec')}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        −
      </button>
      <output aria-live="polite">{value}</output>
      <button
        type="button"
        class="btn icon"
        aria-label={incLabel ?? t('product.inc')}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        +
      </button>
    </div>
  );
}
