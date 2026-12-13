import { useState } from 'preact/hooks';
import { lang, t, type Lang } from '../i18n';
import { gyroSupported, setGyro } from '../player/gyro';
import { gyro, headBob, prefersReducedMotion, sensitivity } from '../state/settings';
import { Modal } from './Modal';

const LANGS: { code: Lang; label: string }[] = [
  { code: 'uz', label: "O'zbekcha" },
  { code: 'ru', label: 'Русский' },
];

export function SettingsPanel() {
  const [gyroError, setGyroError] = useState(false);
  return (
    <Modal title={t('settings.title')} testId="settings-panel">
      <label class="field">
        <span class="label">
          {t('settings.sensitivity')}: {sensitivity.value.toFixed(1)}
        </span>
        <input
          type="range"
          min="0.3"
          max="2"
          step="0.1"
          data-autofocus
          value={sensitivity.value}
          onInput={(e) => (sensitivity.value = Number((e.target as HTMLInputElement).value))}
        />
      </label>
      <label class="check">
        <input
          type="checkbox"
          checked={headBob.value && !prefersReducedMotion()}
          disabled={prefersReducedMotion()}
          onChange={(e) => (headBob.value = (e.target as HTMLInputElement).checked)}
        />
        <span>{t('settings.headBob')}</span>
      </label>
      {gyroSupported() && (
        <label class="check">
          <input
            type="checkbox"
            checked={gyro.value}
            onChange={(e) => {
              const on = (e.target as HTMLInputElement).checked;
              void setGyro(on).then((ok) => setGyroError(on && !ok));
            }}
          />
          <span>{t('settings.gyro')}</span>
        </label>
      )}
      {gyroError && (
        <p class="error banner" role="alert">
          {t('settings.gyroDenied')}
        </p>
      )}
      <div class="row">
        <span id="settings-lang">{t('settings.language')}</span>
        <div class="seg" role="group" aria-labelledby="settings-lang">
          {LANGS.map((l) => (
            <button
              key={l.code}
              type="button"
              class="btn seg-btn"
              aria-pressed={lang.value === l.code}
              onClick={() => (lang.value = l.code)}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
