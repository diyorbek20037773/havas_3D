// Shared by scripts/shots.mjs and content/tools/bake_labels.mjs: reuse the web dev server when one
// answers, otherwise start `npm run dev -w apps/web` and stop the whole process tree afterwards
// (on Windows `child.kill()` only ends the cmd.exe wrapper and leaves vite running).
import { spawn, spawnSync } from 'node:child_process';

export async function isUp(base) {
  try {
    const r = await fetch(base, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

/** Returns a stop() function (no-op when an existing server was reused). */
export async function ensureDevServer(root, base = 'https://localhost:5173', tag = 'dev') {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // local self-signed dev certificate only
  if (await isUp(base)) return () => {};
  console.log(`[${tag}] starting web dev server...`);
  const win = process.platform === 'win32';
  // start it on the port of `base` (5173 may belong to another local project)
  const port = new URL(base).port || '5173';
  const child = spawn(win ? 'npm.cmd' : 'npm', ['run', 'dev', '-w', 'apps/web', '--', '--port', port, '--strictPort'], {
    cwd: root,
    stdio: 'ignore',
    shell: win,
    detached: !win,
  });
  const stop = () => {
    if (child.exitCode !== null) return;
    if (win) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill();
      }
    }
  };
  for (let i = 0; i < 120; i++) {
    if (await isUp(base)) return stop;
    await new Promise((r) => setTimeout(r, 500));
  }
  stop();
  throw new Error(`dev server did not answer on ${base}`);
}
