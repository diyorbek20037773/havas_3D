import { debugStats } from '../engine/stats';
import { t } from '../i18n';

export function DebugPanel() {
  const s = debugStats.value;
  return (
    <div
      style={{
        position: 'fixed',
        top: 64,
        left: 8,
        padding: '6px 10px',
        background: 'rgba(0,0,0,0.6)',
        color: '#f0f0ee',
        font: '12px/1.5 monospace',
        borderRadius: 4,
        pointerEvents: 'none',
        zIndex: 10,
      }}
    >
      <div>
        {t('debug.fps')}: {s.fps}
      </div>
      <div>
        {t('debug.drawCalls')}: {s.drawCalls}
      </div>
      <div>
        {t('debug.triangles')}: {s.triangles}
      </div>
      <div>
        {t('debug.backend')}: {s.backend}
      </div>
      <div>
        {t('debug.quality')}: {s.quality}
      </div>
    </div>
  );
}
