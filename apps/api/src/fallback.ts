import { appendFile, mkdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';

export const MAX_FALLBACK_BYTES = 5 * 1024 * 1024;

/** Appends a JSON line; rotates the file to orders-YYYYMMDD-HHMM.jsonl at 5 MB. */
export async function appendFallback(
  filePath: string,
  line: string,
  maxBytes = MAX_FALLBACK_BYTES,
  now = new Date(),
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
    }
  } catch {
    /* no file yet */
  }
  await appendFile(filePath, line + '\n');
}
