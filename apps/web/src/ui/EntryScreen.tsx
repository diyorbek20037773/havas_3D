import { useState } from 'preact/hooks';
import { lang, t, type Lang } from '../i18n';
import { isTouchDevice } from '../player/input';
import { entered, storeProgress, storeReady, storeStage } from '../state/ui';
import { Icon } from './Icon';

const LANGS: { code: Lang; label: string }[] = [
  { code: 'uz', label: "O'zbekcha" },
  { code: 'ru', label: 'Русский' },
];

const CHEATS_DESKTOP: { cap: string; label: string }[] = [
  { cap: 'WASD', label: 'controls.move' },
  { cap: 'mouse', label: 'controls.look' },
  { cap: 'E', label: 'controls.pick' },
  { cap: 'B', label: 'controls.cart' },
  { cap: 'F', label: 'controls.search' },
];
const CHEATS_TOUCH: { cap: string; label: string }[] = [
  { cap: 'joy', label: 'entry.cheatMoveTouch' },
  { cap: 'drag', label: 'entry.cheatLookTouch' },
  { cap: 'tap', label: 'entry.cheatPickTouch' },
];

const STAGES = new Set(['data', 'store', 'products', 'ready']);

export function EntryScreen() {
  const [leaving, setLeaving] = useState(false);
  if (entered.value) return null;

  const enter = (): void => {
    setLeaving(true);
    window.setTimeout(() => {
      entered.value = true;
    }, 450);
  };
  const touch = isTouchDevice();
  const stage = STAGES.has(storeStage.value) ? storeStage.value : 'data';
  const pct = Math.round(storeProgress.value * 100);

  return (
    <div class={`entry${leaving ? ' leaving' : ''}`} data-testid="entry-screen">
      <div class="entry-card">
        <img class="entry-logo" src="/brand/havas-logo.svg" alt="HAVAS" width="200" height="246" />
        <p class="entry-tagline">{t('entry.tagline')}</p>
        <div class="seg dark" role="group" aria-label={t('entry.language')}>
          {LANGS.map((l) => (
            <button
              key={l.code}
              type="button"
              class="seg-btn"
              aria-pressed={lang.value === l.code}
              onClick={() => (lang.value = l.code)}
            >
              {l.label}
            </button>
          ))}
        </div>
        {storeReady.value ? (
          <button class="btn cta big" type="button" data-testid="enter" onClick={enter} autofocus>
            {t('entry.enter')}
            <Icon name="arrow" size={22} />
          </button>
        ) : (
          <div
            class="loadbar"
            role="progressbar"
            aria-label={t('loading')}
            data-testid="entry-loading"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            <div class="loadbar-fill" style={{ '--p': storeProgress.value }} />
            <span class="loadbar-text">
              {t(`entry.stage.${stage}`)} <b>{pct} %</b>
            </span>
          </div>
        )}
      </div>
      <ul class="cheats" aria-label={t('entry.controls')}>
        {(touch ? CHEATS_TOUCH : CHEATS_DESKTOP).map((c) => (
          <li key={c.label}>
            {c.cap === 'mouse' ? (
              <span class="keycap mouse">
                <Icon name="mouse" size={18} />
              </span>
            ) : c.cap.length > 4 || ['joy', 'drag', 'tap'].includes(c.cap) ? null : (
              <kbd class="keycap">{c.cap}</kbd>
            )}
            <span>{t(c.label)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
