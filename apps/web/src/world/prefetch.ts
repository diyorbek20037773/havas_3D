/**
 * Early, shared downloads for the store load (CLAUDE.md §15 "kirish <= 6 s").
 *
 * `renderer.init()` (WebGPU adapter + device in a cold browser) and the first JS evaluation take seconds
 * before the store loader even starts; on 4G that is seconds of idle network. `startEarlyPrefetch()` runs
 * before the renderer init and starts every byte that gates "ready" (store data, store glb, half
 * lightmaps, probes, label atlas, produce scans, the store/product JS chunks). The loaders then `take()`
 * the in-flight response instead of fetching again; each response body is consumed exactly once, so this
 * also works with the HTTP cache disabled. Tiny module on purpose: it is part of the entry chunk.
 */
import { fetchJson } from '../data/fetchJson';
import { preloadAtlas } from '../products/labels/preload';

const STORE = '/assets/store/';

const pending = new Map<string, Promise<Response>>();

/** Starts (once) a GET for `url`; the response is kept for the first `take(url)`. */
export function prefetch(url: string): Promise<Response> {
  let p = pending.get(url);
  if (!p) {
    p = fetch(url);
    p.catch(() => undefined); // surfaced where it is taken
    pending.set(url, p);
  }
  return p;
}

/** The prefetched response for `url` (consumed: later calls fetch again), or a fresh fetch. */
export function take(url: string): Promise<Response> {
  const p = pending.get(url);
  if (p) {
    pending.delete(url);
    return p;
  }
  return fetch(url);
}

/** Body of `r` with download progress (0..1 of the transfer; gzip makes the decoded size larger). */
export async function readWithProgress(
  r: Response,
  onProgress?: (f: number) => void,
): Promise<ArrayBuffer> {
  const total = Number(r.headers.get('content-length') ?? 0);
  if (!onProgress || !r.body || !total) return r.arrayBuffer();
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.byteLength;
    onProgress(Math.min(0.99, n / total));
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  onProgress(1);
  return out.buffer;
}

interface ManifestLite {
  glb: string;
  lightmaps: Record<string, { files: { half?: string; full: string } }>;
}

let started = false;

/** Kicks off every download the store needs before "ready". Safe to call more than once. */
export function startEarlyPrefetch(): void {
  if (started || typeof location === 'undefined') return;
  started = true;
  const q = new URLSearchParams(location.search);
  // the store glb is the largest byte on the critical path: it starts first, before the manifest that
  // names it arrives (export_gltf.py always writes "store.glb"; a renamed glb is simply fetched again)
  if (!q.has('blockout')) {
    void prefetch(STORE + 'store.glb');
    void prefetch(STORE + 'store_manifest.json');
  }
  // JS chunks of the store and product worlds (they load lazily behind the renderer init otherwise)
  void import('./storeWorld').catch(() => undefined);
  // product data, label atlas and produce scans decode while the GPU device is still being created
  void import('../products/productWorld')
    .then(async (m) => {
      const sf = await fetchJson<Parameters<typeof m.prefetchProducts>[0]>('/data/shelves.json');
      await m.prefetchProducts(sf);
      // ...and the CPU unit build runs then too (its pipeline compile waits for the renderer)
      m.startProductsEarly(sf);
    })
    .catch(() => undefined);
  void import('../engine/post').catch(() => undefined);
  // store data: the shared JSON cache (one download per URL, every caller gets a copy)
  for (const f of ['shelves', 'store_layout', 'catalog', 'planogram', 'promos'])
    fetchJson(`/data/${f}.json`).catch(() => undefined);
  preloadAtlas();
  if (q.has('blockout')) return;
  void prefetch(STORE + 'probes.json');
  void prefetch(STORE + 'probes.bin');
  void prefetch(STORE + 'store_manifest.json')
    .then((r) => (r.ok ? (r.clone().json() as Promise<ManifestLite>) : null))
    .then((m) => {
      if (!m) return;
      void prefetch(STORE + m.glb);
      for (const lm of Object.values(m.lightmaps)) void prefetch(STORE + (lm.files.half ?? lm.files.full));
    })
    .catch(() => undefined);
}

/** Decodes an image response off the main thread (no flip, no colour conversion: data stays as baked). */
export async function bitmapFrom(r: Response): Promise<ImageBitmap> {
  if (!r.ok) throw new Error(`${r.url}: ${r.status}`);
  return createImageBitmap(await r.blob(), {
    imageOrientation: 'none',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
}
