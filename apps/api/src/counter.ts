import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Persistent order sequence (HV-000001...) stored in a small file. */
export class OrderCounter {
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  next(): Promise<string> {
    const run = this.chain.then(() => this.increment());
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async increment(): Promise<string> {
    let current = 0;
    try {
      current = Number.parseInt((await readFile(this.filePath, 'utf8')).trim(), 10) || 0;
    } catch {
      /* first run */
    }
    const n = current + 1;
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    await writeFile(tmp, String(n));
    await rename(tmp, this.filePath);
    return `HV-${String(n).padStart(6, '0')}`;
  }
}
