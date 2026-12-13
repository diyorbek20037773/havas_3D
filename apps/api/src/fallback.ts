import { appendFile, mkdir, readdir, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

const ROTATED = /^orders-\d{8}-\d{4}(-\d+)?\.jsonl$/;

/** Deletes rotated orders-*.jsonl files older than `days` days. */
export async function pruneRotated(dir: string, days: number, now = new Date()): Promise<void> {
  const cutoff = now.getTime() - days * 24 * 3600 * 1000;
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return;
  }
  for (const n of names) {
    if (!ROTATED.test(n)) continue;
    const p = path.join(dir, n);
    try {
      if ((await stat(p)).mtimeMs < cutoff) await unlink(p);
    } catch {
      /* ignore */
    }
  }
}

export const MAX_FALLBACK_BYTES = 5 * 1024 * 1024;

/** Appends a JSON line; rotates the file to orders-YYYYMMDD-HHMM.jsonl at 5 MB. */
export async function appendFallback(
  filePath: string,
  line: string,
  maxBytes = MAX_FALLBACK_BYTES,
  now = new Date(),
  retentionDays = 30,
): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  try {
    if ((await stat(filePath)).size >= maxBytes) {
      const ts = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
      let target = path.join(dir, `orders-${ts}.jsonl`);
      for (
        let n = 1;
        await stat(target).then(
          () => true,
          () => false,
        );
        n++
      ) {
        target = path.join(dir, `orders-${ts}-${n}.jsonl`);
      }
      await rename(filePath, target);
      await pruneRotated(dir, retentionDays, now);
    }
  } catch {
    /* no file yet */
  }
  await appendFile(filePath, line + '\n');
}
