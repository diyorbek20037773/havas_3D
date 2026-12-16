#!/usr/bin/env node
// Re-downloads the CC0 PBR source textures listed in manifest.json.
// No dependencies (Node >= 20: global fetch + zlib). Idempotent: existing files are kept
// unless --force is given. Also regenerates LICENSES.md from the manifest.
//
//   node content/textures/fetch_textures.mjs [--force] [--only name1,name2]
// Also fetches the CC0 Poly Haven produce scans (manifest "models") as glTF into content/textures/scans/<name>/.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const UA = 'havas-3d-content-fetch/1.0';
const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const onlyIdx = args.indexOf('--only');
const ONLY = onlyIdx >= 0 ? new Set(args[onlyIdx + 1].split(',')) : null;

// manifest map name -> ambientCG file suffix / Poly Haven API key
const ACG_SUFFIX = {
  color: '_Color.jpg',
  roughness: '_Roughness.jpg',
  normal: '_NormalGL.jpg',
  metalness: '_Metalness.jpg',
  ao: '_AmbientOcclusion.jpg',
  opacity: '_Opacity.jpg',
};
const PH_KEY = { color: 'Diffuse', roughness: 'Rough', normal: 'nor_gl', ao: 'AO' };

const exists = (p) => access(p).then(() => true, () => false);

async function get(url, { json = false, retries = 3 } = {}) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(180_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return json ? await res.json() : Buffer.from(await res.arrayBuffer());
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw lastErr;
}

// Minimal ZIP reader (central directory + deflate/stored). Enough for ambientCG archives.
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip (no EOCD)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central directory');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    files.set(name, () => {
      if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error('bad local header');
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + csize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error(`unsupported zip method ${method} for ${name}`);
    });
  }
  return files;
}

async function fetchAmbientCG(set, outDir) {
  const zipName = `${set.id}_${set.res}-JPG.zip`;
  const url = `https://ambientcg.com/get?file=${zipName}`;
  const targets = set.maps.map((m) => ({ m, out: join(outDir, `${set.name}_${m}.jpg`) }));
  if (!FORCE && (await Promise.all(targets.map((t) => exists(t.out)))).every(Boolean)) return 'cached';
  const zip = readZip(await get(url));
  for (const { m, out } of targets) {
    const entry = [...zip.keys()].find((k) => k.endsWith(ACG_SUFFIX[m]));
    if (!entry) throw new Error(`${set.id}: map "${m}" not in archive (${[...zip.keys()].join(', ')})`);
    await writeFile(out, zip.get(entry)());
  }
  set.sourceUrl = `https://ambientcg.com/view?id=${set.id}`;
  set.author = 'ambientCG (Lennart Demes)';
  return 'downloaded';
}

async function fetchPolyHaven(set, outDir) {
  const files = await get(`https://api.polyhaven.com/files/${set.id}`, { json: true });
  const info = await get(`https://api.polyhaven.com/info/${set.id}`, { json: true });
  set.author = Object.keys(info.authors ?? {}).join(', ') || 'Poly Haven';
  set.sourceUrl = `https://polyhaven.com/a/${set.id}`;
  if (Array.isArray(info.dimensions)) set.realSizeSource = info.dimensions.map((d) => d / 1000);
  let did = false;
  for (const m of set.maps) {
    const out = join(outDir, `${set.name}_${m}.jpg`);
    if (!FORCE && (await exists(out))) continue;
    const entry = files[PH_KEY[m]]?.[set.res]?.jpg;
    if (!entry) throw new Error(`${set.id}: no ${PH_KEY[m]} ${set.res} jpg`);
    await writeFile(out, await get(entry.url));
    did = true;
  }
  return did ? 'downloaded' : 'cached';
}

/** Poly Haven model: the glTF of resolution `res` plus every file it includes (bin, textures). */
async function fetchPolyHavenModel(model, outDir) {
  const files = await get(`https://api.polyhaven.com/files/${model.id}`, { json: true });
  const info = await get(`https://api.polyhaven.com/info/${model.id}`, { json: true });
  model.author = Object.keys(info.authors ?? {}).join(', ') || 'Poly Haven';
  model.sourceUrl = `https://polyhaven.com/a/${model.id}`;
  const g = files.gltf?.[model.res]?.gltf;
  if (!g) throw new Error(`${model.id}: no ${model.res} glTF`);
  const main = join(outDir, `${model.id}.gltf`);
  if (!FORCE && (await exists(main))) return 'cached';
  for (const [rel, f] of Object.entries(g.include ?? {})) {
    const out = join(outDir, rel);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, await get(f.url));
  }
  await writeFile(main, await get(g.url));
  return 'downloaded';
}

function licensesMd(sets, fonts, models = []) {
  const rows = sets.map(
    (s) =>
      `| \`${s.name}/\` | ${s.provider === 'ambientcg' ? 'ambientCG' : 'Poly Haven'} \`${s.id}\` (${s.res}) | ${s.author ?? (s.provider === 'ambientcg' ? 'ambientCG (Lennart Demes)' : 'Poly Haven')} | CC0 1.0 | ${s.sourceUrl ?? (s.provider === 'ambientcg' ? `https://ambientcg.com/view?id=${s.id}` : `https://polyhaven.com/a/${s.id}`)} | ${s.use} |`,
  );
  return [
    '# Texture licences',
    '',
    'Generated by `fetch_textures.mjs` from `manifest.json`. Every source texture is **CC0 1.0 Universal** (public domain dedication):',
    'ambientCG — https://docs.ambientcg.com/license/ ; Poly Haven — https://polyhaven.com/license .',
    'Attribution is not required by CC0; it is recorded here for provenance. Non-CC0 textures are forbidden in this project (CLAUDE.md §4).',
    '',
    '| Folder | Source asset | Author | Licence | URL | Used for |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    '## Fonts (content/fonts/)',
    '',
    '| File | Licence | Author | Source | Used for |',
    '| --- | --- | --- | --- | --- |',
    ...fonts.map((f) => `| \`${f.file}\` | ${f.license} (\`${f.licenseFile}\`) | ${f.author} | ${f.url} | ${f.use} |`),
    '',
    '## Produce scans (content/textures/scans/)',
    '',
    'Photoscanned CC0 models from Poly Haven, rebaked to low-poly instance meshes + one produce atlas by',
    '`content/blender/produce_scans.py` (derived meshes and textures inherit CC0).',
    '',
    '| Folder | Source asset | Author | Licence | URL | Used for |',
    '| --- | --- | --- | --- | --- | --- |',
    ...models.map((m) => `| \`scans/${m.name}/\` | Poly Haven \`${m.id}\` (glTF ${m.res}) | ${m.author ?? 'Poly Haven'} | CC0 1.0 | ${m.sourceUrl ?? `https://polyhaven.com/a/${m.id}`} | ${m.use} |`),
    '',
    'Derived textures (normalised albedo, composed floor tiles, wear-mixed roughness, wire/slot masks) are generated at build time',
    'by `content/blender/material_specs.py` into `content/build/textures/` and inherit CC0.',
    '',
  ].join('\n');
}

async function main() {
  const manifest = JSON.parse(await readFile(join(HERE, 'manifest.json'), 'utf8'));
  let failed = 0;
  for (const set of manifest.sets) {
    if (ONLY && !ONLY.has(set.name)) continue;
    const outDir = join(HERE, set.name);
    await mkdir(outDir, { recursive: true });
    try {
      const how = set.provider === 'ambientcg' ? await fetchAmbientCG(set, outDir) : await fetchPolyHaven(set, outDir);
      console.log(`  ${how.padEnd(10)} ${set.name} (${set.provider} ${set.id} ${set.res})`);
    } catch (e) {
      failed++;
      console.error(`  FAILED     ${set.name}: ${e.message}`);
    }
  }
  for (const model of manifest.models ?? []) {
    if (ONLY && !ONLY.has(model.name)) continue;
    const outDir = join(HERE, 'scans', model.name);
    await mkdir(outDir, { recursive: true });
    try {
      const how = await fetchPolyHavenModel(model, outDir);
      console.log(`  ${how.padEnd(10)} scans/${model.name} (polyhaven ${model.id} ${model.res})`);
    } catch (e) {
      failed++;
      console.error(`  FAILED     scans/${model.name}: ${e.message}`);
    }
  }
  // OFL fonts for signs -> content/fonts/
  const fontDir = join(HERE, '..', 'fonts');
  await mkdir(fontDir, { recursive: true });
  for (const f of manifest.fonts ?? []) {
    if (ONLY) break;
    try {
      for (const [url, name] of [[f.url, f.file], [f.licenseUrl, f.licenseFile]]) {
        const out = join(fontDir, name);
        if (FORCE || !(await exists(out))) await writeFile(out, await get(url));
      }
      console.log(`  ok         font ${f.file} (${f.license})`);
    } catch (e) {
      failed++;
      console.error(`  FAILED     font ${f.file}: ${e.message}`);
    }
  }
  if (!ONLY) await writeFile(join(HERE, 'LICENSES.md'), licensesMd(manifest.sets, manifest.fonts ?? [], manifest.models ?? []));
  if (failed) {
    console.error(`${failed} texture set(s) failed; re-run to retry.`);
    process.exit(1);
  }
  console.log('textures ok');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
