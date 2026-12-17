import { useEffect } from 'preact/hooks';
import { t } from '../i18n';
import { navPath } from '../nav/navigator';
import { isTouchDevice } from '../player/input';
import { cartCount } from '../state/cart';
import { hideHint, showHint } from '../state/hints';
import { entered, openPanel, type Panel } from '../state/ui';
import { Icon, type IconName } from './Icon';
import { MiniMap } from './Minimap';

function IconButton(props: {
  icon: IconName;
  label: string;
  chip?: string;
  panel: Exclude<Panel, 'card' | null>;
  testId?: string;
}) {
  return (
    <button
      class="icon-btn"
      type="button"
      data-tip={props.chip ? `${props.label} (${props.chip})` : props.label}
      data-testid={props.testId}
      aria-label={props.label}
      onClick={() => openPanel(props.panel)}
    >
      <Icon name={props.icon} />
      {props.chip && <span class="chip">{props.chip}</span>}
    </button>
  );
}

export function Hud() {
  const on = entered.value;

  // First-minute hints: look, move, pick up. Each fades out by itself.
  useEffect(() => {
    if (!on) return;
    const touch = isTouchDevice();
    const ids = [
      window.setTimeout(() => showHint(touch ? 'hint.lookTouch' : 'hint.look'), 600),
      window.setTimeout(() => showHint(touch ? 'hint.moveTouch' : 'hint.move'), 6000),
      window.setTimeout(() => showHint(touch ? 'hint.pickTouch' : 'hint.pick'), 11400),
    ];
    return () => {
      ids.forEach((i) => window.clearTimeout(i));
      hideHint();
    };
  }, [on]);

  const hasPath = navPath.value !== null;
  useEffect(() => {
    if (on && hasPath) showHint(isTouchDevice() ? 'hint.pathTouch' : 'hint.path');
  }, [on, hasPath]);

  return (
    <>
      <div class={`demo-note${on ? ' below-logo' : ''}`} data-testid="demo-badge">
        {t('demoPrices')}
      </div>
      {on && (
        <>
          <MiniMap />
          <div class="logo-badge" aria-hidden="true">
            <img src="/brand/havas-logo.svg" alt="" width="46" height="57" />
          </div>
          <nav class="hud" aria-label="HUD">
            <IconButton icon="search" label={t('hud.search')} chip="F" panel="search" />
            <IconButton icon="book" label={t('hud.recipes')} panel="recipes" />
            <IconButton
              icon="sliders"
              label={t('hud.settings')}
              chip="H"
              panel="settings"
              testId="settings-button"
            />
            <button
              class="cart-btn"
              type="button"
              data-testid="cart-button"
              data-tip={`${t('hud.cart')} (B)`}
              aria-label={`${t('hud.cart')}. ${t('hud.cartCount', { n: cartCount.value })}`}
              onClick={() => openPanel('cart')}
            >
              <Icon name="basket" size={24} />
              <span class="cart-label">{t('hud.cart')}</span>
              <span class="chip">B</span>
              <span class="count" data-testid="cart-count">
                {cartCount.value}
              </span>
            </button>
          </nav>
        </>
      )}
    </>
  );
}
