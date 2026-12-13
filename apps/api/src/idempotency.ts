import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface KeyEntry {
  orderId: string;
  delivered: boolean;
  hash: string;
  fallbackWritten: boolean;
  ts: number;
}

const TTL_MS = 24 * 3600 * 1000;

/** Persisted idempotency-key store; entries older than 24 h are pruned. */
export class IdempotencyStore {
  private map: Map<string, KeyEntry> | undefined;
  private locks = new Map<string, Promise<unknown>>();

  constructor(private readonly filePath: string) {}

  /** Serializes work per key so concurrent retries cannot double-send. */
  async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => undefined);
    this.locks.set(key, tail);
    try {
      return await run;
    } finally {
      if (this.locks.get(key) === tail) this.locks.delete(key);
    }
  }

  async get(key: string): Promise<KeyEntry | undefined> {
    const m = await this.load();
    return m.get(key);
  }

  async set(key: string, entry: KeyEntry): Promise<void> {
    const m = await this.load();
    m.set(key, entry);
    await this.save(m);
  }

  private async load(): Promise<Map<string, KeyEntry>> {
    if (!this.map) {
      this.map = new Map();
      try {
        const raw = JSON.parse(await readFile(this.filePath, 'utf8')) as Record<string, KeyEntry>;
        for (const [k, v] of Object.entries(raw)) this.map.set(k, v);
      } catch {
        /* first run */
      }
    }
    const cutoff = Date.now() - TTL_MS;
    for (const [k, v] of this.map) if (v.ts < cutoff) this.map.delete(k);
    return this.map;
  }

  private async save(m: Map<string, KeyEntry>): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    await writeFile(tmp, JSON.stringify(Object.fromEntries(m)));
    await rename(tmp, this.filePath);
  }
}
