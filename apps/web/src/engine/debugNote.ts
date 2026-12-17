import { effect, signal } from '@preact/signals';
import { debugStats } from './stats';

/** Short scene notes for `?debug=1` (e.g. "blockout"), shown under the debug panel. */
export const sceneNotes = signal<string[]>([]);

export const BUDGET = { drawCalls: 200, triangles: 600_000 } as const;

export function addSceneNote(note: string): void {
  if (!sceneNotes.peek().includes(note)) sceneNotes.value = [...sceneNotes.peek(), note];
}

/** DOM overlay (engine-owned) so the UI panel does not need to know about scene internals. */
export function mountDebugNote(): void {
  if (typeof document === 'undefined') return;
  if (new URLSearchParams(location.search).get('debug') !== '1') return;
  const el = document.createElement('div');
  el.dataset.testid = 'scene-note';
  el.style.cssText =
    'position:fixed;top:196px;left:8px;padding:4px 10px;background:rgba(0,0,0,.6);color:#f0f0ee;' +
    'font:12px/1.5 monospace;border-radius:4px;pointer-events:none;z-index:10;white-space:pre';
  document.body.appendChild(el);
  effect(() => {
    const s = debugStats.value;
    const calls = `${s.drawCalls}/${BUDGET.drawCalls}${s.drawCalls > BUDGET.drawCalls ? ' OVER' : ''}`;
    const tris = `${Math.round(s.triangles / 1000)}k/${BUDGET.triangles / 1000}k${s.triangles > BUDGET.triangles ? ' OVER' : ''}`;
    el.textContent = `scene: ${sceneNotes.value.join(', ') || '...'}\nbudget: calls ${calls}, tris ${tris}`;
  });
}

/** Load-stage timestamps (window.__havasMarks) to correlate frame gaps with loading work. */
export function loadMark(name: string): void {
  const w = window as unknown as { __havasMarks?: [string, number][] };
  const r = (window as unknown as { __havasRenderer?: { _pipelines?: { caches: Map<unknown, unknown> } } })
    .__havasRenderer;
  const m: [string, number] = [name, Math.round(performance.now())];
  // ?debug=1: render pipelines built so far (cold-start profiling)
  if (r?._pipelines) m.push(r._pipelines.caches.size);
  (w.__havasMarks ??= []).push(m);
}

/**
 * Real load progress for the entry screen: <html data-store-progress="0..1" data-store-stage="...">
 * plus a `havas:store-progress` event ({ p, stage }). Monotonic; 1 is set together with storeReady.
 */
export function setLoadProgress(p: number, stage: string): void {
  if (typeof document === 'undefined') return;
  const d = document.documentElement.dataset;
  const q = Math.min(1, Math.max(Number(d.storeProgress ?? 0), p));
  d.storeProgress = q.toFixed(3);
  d.storeStage = stage;
  window.dispatchEvent(new CustomEvent('havas:store-progress', { detail: { p: q, stage } }));
}
