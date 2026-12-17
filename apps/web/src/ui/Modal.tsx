import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import { closePanel } from '../state/ui';
import { Icon } from './Icon';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';

interface Props {
  title: string;
  children: ComponentChildren;
  testId?: string;
  /** Extra class on the dialog (e.g. 'modal-wide'). */
  className?: string;
  footer?: ComponentChildren;
}

export function Modal({ title, children, testId, className, footer }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const root = ref.current;
    const first = root?.querySelector<HTMLElement>('[data-autofocus]') ?? root;
    first?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab' || !root) return;
      const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const a = items[0];
      const b = items[items.length - 1];
      if (!a || !b) return;
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        b.focus();
      } else if (!e.shiftKey && document.activeElement === b) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, []);

  return (
    <div class="backdrop" onPointerDown={(e) => e.target === e.currentTarget && closePanel()}>
      <div
        class={`modal${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={ref}
        data-testid={testId}
      >
        <header class="modal-head">
          <h2>{title}</h2>
          <span class="chip chip-light" aria-hidden="true">
            Esc
          </span>
          <button
            class="btn icon close-btn"
            type="button"
            onClick={closePanel}
            aria-label={t('close')}
          >
            <Icon name="close" size={20} />
          </button>
        </header>
        <div class="modal-body">{children}</div>
        {footer && <footer class="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}
