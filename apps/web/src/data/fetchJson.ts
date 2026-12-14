/**
 * Shared JSON fetch for /data/*.json: each URL is downloaded once per page load,
 * and every caller gets its own deep copy, so one module mutating the result cannot affect another.
 */
const cache = new Map<string, Promise<unknown>>();

export function fetchJson<T>(url: string): Promise<T> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url).then(async (res) => {
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return (await res.json()) as unknown;
    });
    // A failed request must not stay cached, so a later call can retry.
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p.then((v) => structuredClone(v) as T);
}
