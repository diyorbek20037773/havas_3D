import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface KeyEntry {
  orderId: string;
  delivered: boolean;
  hash: string;
  fallbackWritten: boolean;
  ts: number;
}

const TTL_MS = 24 * 3600 * 1000;
export const MAX_ENTRIES = 10_000;

/**
 * Persisted idempotency-key store. Append-only JSONL journal (O(1) write per
 * order; the last line for a key wins). Entries older than 24 h are pruned,
 * at most MAX_ENTRIES are kept (oldest evicted first), and the journal is
 * compacted when it grows past 2x the cap, so the file stays bounded.
 */
export class IdempotencyStore {
  private map: Map<string, KeyEntry> | undefined;
  private journalLines = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private locks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly filePath: string,
    private readonly maxEntries = MAX_ENTRIES,
  ) {}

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
    const e = m.get(key);
    if (e && e.ts < Date.now() - TTL_MS) return undefined; // expired, not yet pruned
    return e;
  }

  /** All journal writes and compaction run through one queue. */
  set(key: string, entry: KeyEntry): Promise<void> {
    const run = this.queue.then(() => this.doSet(key, entry));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async doSet(key: string, entry: KeyEntry): Promise<void> {
    const m = await this.load();
    m.delete(key); // re-insert so Map order == recency
    m.set(key, entry);
    this.prune(m);
    await mkdir(path.dirname(this.filePath), { recursive: true });
    if (this.journalLines + 1 > this.maxEntries * 2) {
      await this.compact(m);
    } else {
      await appendFile(this.filePath, JSON.stringify({ k: key, ...entry }) + '\n');
      this.journalLines++;
    }
  }

  private prune(m: Map<string, KeyEntry>): void {
    const cutoff = Date.now() - TTL_MS;
    for (const [k, v] of m) if (v.ts < cutoff) m.delete(k);
    while (m.size > this.maxEntries) {
      const oldest = m.keys().next().value;
      if (oldest === undefined) break;
      m.delete(oldest);
    }
  }

  private async load(): Promise<Map<string, KeyEntry>> {
    if (!this.map) {
      this.map = new Map();
      try {
        const text = await readFile(this.filePath, 'utf8');
        for (const line of text.split('\n')) {
          if (!line) continue;
          this.journalLines++;
          try {
            const { k, ...entry } = JSON.parse(line) as { k: string } & KeyEntry;
            this.map.delete(k);
            this.map.set(k, entry);
          } catch {
            /* skip a torn line */
          }
        }
      } catch {
        /* first run */
      }
    }
    return this.map;
  }

  private async compact(m: Map<string, KeyEntry>): Promise<void> {
    const body = [...m].map(([k, v]) => JSON.stringify({ k, ...v })).join('\n');
    const tmp = `${this.filePath}.tmp`;
    await writeFile(tmp, body ? body + '\n' : '');
    await rename(tmp, this.filePath);
    this.journalLines = m.size;
  }
}
