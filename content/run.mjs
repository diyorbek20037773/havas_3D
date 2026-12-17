#!/usr/bin/env node
// Havas content pipeline driver (`npm run content`).
//
//   node content/run.mjs [steps...] [--res 1600x900] [--samples 128] [--views entrance,aisle] [--cpu]
//
// steps (default: all of the stage-2 steps, in order):
//   validate   layout JSON schema + semantic checks (no Blender needed); also runs sync
//   sync       copies store_layout.json to apps/web/public/data/ and runs content/tools/export_web.py
//              (shelves.json, blockout parts + textures, subset fonts) -- one source of truth for web + Blender
//   planogram  regenerates the DEMO apps/web/public/data/planogram.json (content/tools/gen_planogram.mjs)
//   labels     bakes the product label atlas to apps/web/public/assets/labels (content/tools/bake_labels.mjs)
//   cameras    writes qa/cameras.json from the layout (no Blender needed)
//   textures   downloads missing CC0 textures / OFL font (content/textures/fetch_textures.mjs)
//   build      Blender: build_store.py   -> content/build/store_base.blend
//   materials  Blender: materials.py     -> content/build/store.blend
//   render     Blender: render_test.py   -> qa/renders/stage2/*.png
//   bake       Blender: bake_lightmaps.py (lighting.py rig, UV2, Cycles bake + lm_filter.py, probes, store HDR)
//              -> content/build/store_lit.blend + content/build/lightmaps/   [--size 4096] [--samples 384]
//   export     Blender: export_gltf.py   -> content/build/web/ (store_raw.glb, store_detail_raw.glb, lm_*.webp, manifest)
//   optimize   gltf-transform (WebP textures 512 core / 1024 detail, meshopt with 16-bit UVs)
//              -> apps/web/public/assets/store/ (store.glb, store_detail.glb, ...)
//   scans      Blender: produce_scans.py (CC0 Poly Haven fruit/veg scans -> low-poly LODs + 512 px albedo/normal/rough
//              atlas) -> apps/web/public/assets/produce/
// Lighting (lighting.py) is applied inside render and bake, so both always use the same rig.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONTENT = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(CONTENT);
const BLENDER_DIR = join(CONTENT, 'blender');
const BUILD = join(CONTENT, 'build');
const LAYOUT = join(CONTENT, 'layout', 'store_layout.json');
const CAMERAS = join(ROOT, 'qa', 'cameras.json');
const WEB_DATA = join(ROOT, 'apps', 'web', 'public', 'data');
const ALL = ['validate', 'sync', 'planogram', 'labels', 'cameras', 'textures', 'build', 'materials', 'render', 'bake', 'export', 'optimize', 'scans'];
const NEEDS_BLENDER = new Set(['build', 'materials', 'render', 'bake', 'export', 'scans']);
// pinned; fetched into the npx cache (TODO: move to root devDependencies, see the stage 3 report)
const GLTF_TRANSFORM = '@gltf-transform/cli@4.5.1';
const WEB_ASSETS = join(ROOT, 'apps', 'web', 'public', 'assets', 'store');

const argv = process.argv.slice(2);
const opts = {};
const steps = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) opts[a.slice(2)] = true;
    else opts[a.slice(2)] = argv[++i];
  } else steps.push(a);
}
const run = steps.length ? steps : ALL;
for (const s of run) if (!ALL.includes(s)) fail(`unknown step "${s}". Steps: ${ALL.join(', ')}`);

function fail(msg) {
  console.error(`\n[content] ERROR: ${msg}`);
  process.exit(1);
}
const log = (m) => console.log(`[content] ${m}`);

// ---------------------------------------------------------------------------------------------
// Blender discovery

function findBlender() {
  const env = process.env.BLENDER_BIN;
  if (env) {
    if (!existsSync(env)) fail(`BLENDER_BIN is set but does not exist: ${env}`);
    return env;
  }
  const candidates = [];
  if (process.platform === 'win32') {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], 'C:\\Program Files', 'D:\\Program Files']) {
      if (!base) continue;
      const dir = join(base, 'Blender Foundation');
      if (!existsSync(dir)) continue;
      for (const d of readdirSync(dir).sort().reverse()) candidates.push(join(dir, d, 'blender.exe'));
    }
    const steam = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Blender\\blender.exe';
    candidates.push(steam);
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Blender.app/Contents/MacOS/Blender');
  } else {
    candidates.push('/usr/bin/blender', '/usr/local/bin/blender', '/snap/bin/blender');
  }
  const hit = candidates.find((c) => existsSync(c));
  if (hit) return hit;
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['blender'], { encoding: 'utf8' });
  if (which.status === 0 && which.stdout.trim()) return which.stdout.trim().split(/\r?\n/)[0];
  return null;
}

function blenderVersion(bin) {
  const r = spawnSync(bin, ['-b', '--factory-startup', '--version'], { encoding: 'utf8' });
  const m = /Blender\s+(\d+)\.(\d+)(?:\.(\d+))?/.exec(r.stdout ?? '');
  if (!m) fail(`could not run "${bin} --version": ${r.error?.message ?? r.stderr}`);
  return { major: +m[1], minor: +m[2], text: m[0] };
}

function blender(bin, blend, script, args = [], timeoutS = 0) {
  const cli = ['-b'];
  if (blend) {
    if (!existsSync(blend)) fail(`${relative(ROOT, blend)} not found; run the previous step first`);
    cli.push(blend);
  }
  cli.push('--factory-startup', '--python-exit-code', '1', '-P', join(BLENDER_DIR, script), '--', ...args);
  log(`blender ${script} ${args.join(' ')}`);
  const t0 = Date.now();
  const r = spawnSync(bin, cli, { stdio: 'inherit', cwd: ROOT, ...(timeoutS ? { timeout: timeoutS * 1000, killSignal: 'SIGKILL' } : {}) });
  if (r.error?.code === 'ETIMEDOUT') fail(`${script} ${args.join(' ')} exceeded the hard timeout of ${timeoutS} s and was killed`);
  if (r.error) fail(`failed to start Blender: ${r.error.message}`);
  if (r.status !== 0) fail(`${script} exited with code ${r.status} (see Blender output above)`);
  log(`${script} done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

// ---------------------------------------------------------------------------------------------
// Layout validation (schema level; store_model.py does the geometric checks inside Blender)

const REQUIRED_DEPTS = ['produce', 'bread', 'dairy', 'meat', 'grocery', 'drinks', 'sweets', 'tea_coffee', 'household'];
const REQUIRED_VIEWS = ['entrance', 'produce', 'dairy', 'aisle', 'checkout'];
const num = { type: 'number' };
const str = { type: 'string' };
const vec2 = { type: 'array', items: num, len: 2 };
const vec3 = { type: 'array', items: num, len: 3 };
const range2 = { type: 'array', items: num, len: 2, ordered: true };
const name2 = { type: 'object', required: { uz: str, ru: str } };
const SCHEMA = {
  type: 'object',
  required: {
    schemaVersion: { type: 'number', min: 1, max: 1 },
    meta: { type: 'object', required: { units: str, axes: str } },
    hall: {
      type: 'object',
      required: {
        width: { type: 'number', min: 10, max: 120 },
        depth: { type: 'number', min: 10, max: 120 },
        height: { type: 'number', min: 3.5, max: 4.5 },
        wallThickness: { type: 'number', min: 0.1, max: 0.6 },
        floorTile: { type: 'number', min: 0.3, max: 1.2 },
        skirtingHeight: num,
        skirtingThickness: num,
      },
    },
    openings: { type: 'array', items: { type: 'object', required: { id: str, wall: { enum: ['front', 'back', 'left', 'right'] }, span: range2, y: range2, kind: { enum: ['sliding_door', 'window', 'door_closed'] } } } },
    vestibule: { type: 'object', required: { rect: { type: 'object', required: { x: range2, z: range2 } }, height: num, innerDoor: { type: 'object', required: { span: range2, height: num } } } },
    departments: { type: 'array', items: { type: 'object', required: { id: str, name: name2 } } },
    signs: { type: 'object', required: { size: vec3, bottomY: { type: 'number', min: 2.3, max: 3.4 }, items: { type: 'array', items: { type: 'object', required: { department: str, pos: vec2 } } } } },
    gondolas: {
      type: 'object',
      required: {
        module: { type: 'object', required: { length: num, depth: num, height: { type: 'number', min: 1.8, max: 2.0 }, baseHeight: num, shelfDepth: num, levels: { type: 'number', min: 3, max: 7 }, uprightSize: vec2 } },
        endcap: { type: 'object', required: { depth: num, levels: num, height: num } },
        runs: { type: 'array', items: { type: 'object', required: { id: str, x: num, z: range2, faces: { type: 'object', required: { west: { type: 'object', required: { letter: str, department: str } }, east: { type: 'object', required: { letter: str, department: str } } } } } } },
      },
    },
    wallUnits: { type: 'array', items: { type: 'object', required: { id: str, type: { enum: ['open_multideck', 'door_cabinet', 'bread_rack', 'crate_wall'] }, wall: { enum: ['front', 'back', 'left', 'right'] }, span: range2, module: num, depth: num, height: num, levels: num, department: str, shelfPrefix: str } } },
    produceIsland: { type: 'object', required: { department: str, shelfPrefix: str, tables: { type: 'array', items: { type: 'object', required: { center: vec2, size: vec2, facing: { enum: ['west', 'east', 'south', 'north'] } } } } } },
    breadIsland: { type: 'object', required: { department: str, shelfPrefix: str, racks: { type: 'array', items: { type: 'object', required: { center: vec2, length: num } } } } },
    checkouts: { type: 'object', required: { counter: { type: 'object', required: { length: num, width: num, height: num } }, z: range2, lanes: { type: 'array', items: { type: 'object', required: { id: str, x: num } } } } },
    ceiling: { type: 'object', required: { lightLines: { type: 'object', required: { y: num, profile: vec2, cct: { type: 'number', min: 5000, max: 6500 }, lines: { type: 'array', items: { type: 'object', required: { from: vec2, to: vec2 } } } } } } },
    spawn: { type: 'object', required: { pos: vec3, target: vec3 } },
    cameras: { type: 'object', required: { eyeHeight: { type: 'number', min: 1.65, max: 1.65 }, fov: { type: 'number', min: 65, max: 70 }, views: { type: 'array', items: { type: 'object', required: { id: str, label: name2, pos: vec3, target: vec3 } } } } },
  },
};

function check(v, s, path, errs) {
  if (s.enum) {
    if (!s.enum.includes(v)) errs.push(`${path}: expected one of ${s.enum.join('|')}, got ${JSON.stringify(v)}`);
    return;
  }
  if (s.type === 'array') {
    if (!Array.isArray(v)) return errs.push(`${path}: expected array`);
    if (s.len && v.length !== s.len) errs.push(`${path}: expected ${s.len} items`);
    if (s.ordered && v[0] > v[1]) errs.push(`${path}: expected [min, max]`);
    v.forEach((x, i) => check(x, s.items, `${path}[${i}]`, errs));
    return;
  }
  if (s.type === 'object') {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return errs.push(`${path}: expected object`);
    for (const [k, sub] of Object.entries(s.required ?? {})) {
      if (!(k in v)) errs.push(`${path}.${k}: missing`);
      else check(v[k], sub, `${path}.${k}`, errs);
    }
    return;
  }
  if (typeof v !== s.type || (s.type === 'number' && !Number.isFinite(v))) return errs.push(`${path}: expected ${s.type}`);
  if (s.min !== undefined && v < s.min) errs.push(`${path}: ${v} < ${s.min}`);
  if (s.max !== undefined && v > s.max) errs.push(`${path}: ${v} > ${s.max}`);
}

function validateLayout() {
  let L;
  try {
    L = JSON.parse(readFileSync(LAYOUT, 'utf8'));
  } catch (e) {
    fail(`cannot parse ${relative(ROOT, LAYOUT)}: ${e.message}`);
  }
  const errs = [];
  check(L, SCHEMA, 'layout', errs);
  if (!errs.length) {
    const ids = L.departments.map((d) => d.id);
    for (const d of REQUIRED_DEPTS) if (!ids.includes(d)) errs.push(`department "${d}" missing`);
    const views = L.cameras.views.map((v) => v.id);
    // the five Korzinka-paired views come first; extra QA views (e.g. drinks) may follow
    if (views.slice(0, REQUIRED_VIEWS.length).join() !== REQUIRED_VIEWS.join()) errs.push(`camera views must start with ${REQUIRED_VIEWS.join(', ')} (got ${views.join(', ')})`);
    for (const v of [...L.cameras.views, { id: 'spawn', pos: L.spawn.pos }])
      if (Math.abs(v.pos[1] - L.cameras.eyeHeight) > 1e-6) errs.push(`${v.id}: eye height must be ${L.cameras.eyeHeight}`);
    const refs = [...L.gondolas.runs.flatMap((r) => [r.faces.west.department, r.faces.east.department]), ...L.wallUnits.map((u) => u.department), L.produceIsland.department, L.breadIsland.department, ...L.signs.items.map((s) => s.department)];
    for (const r of refs) if (!ids.includes(r)) errs.push(`unknown department "${r}"`);
    const letters = L.gondolas.runs.flatMap((r) => [r.faces.west.letter, r.faces.east.letter, ...Object.values(r.endcaps ?? {})]);
    const prefixes = [...L.wallUnits.map((u) => u.shelfPrefix), L.produceIsland.shelfPrefix, L.breadIsland.shelfPrefix];
    const dupe = [...letters, ...prefixes].filter((x, i, a) => a.indexOf(x) !== i);
    if (dupe.length) errs.push(`duplicate shelf letters/prefixes: ${[...new Set(dupe)].join(', ')}`);
    for (const p of [...letters, ...prefixes]) if (!/^[A-Z]{1,2}\d{0,2}$/.test(p)) errs.push(`bad shelf id/prefix "${p}"`);
    const runs = [...L.gondolas.runs].sort((a, b) => a.x - b.x);
    for (let i = 1; i < runs.length; i++) {
      const gap = runs[i].x - runs[i - 1].x - L.gondolas.module.depth;
      if (gap < 1.8 - 1e-6 || gap > 2.2 + 1e-6) errs.push(`aisle ${runs[i - 1].id}-${runs[i].id} is ${gap.toFixed(2)} m (need 1.8-2.2)`);
    }
    if (runs.length !== 7) errs.push(`expected 7 gondola runs, got ${runs.length}`);
    if (L.checkouts.lanes.length !== 4) errs.push(`expected 4 checkouts, got ${L.checkouts.lanes.length}`);
  }
  if (errs.length) fail(`layout validation failed:\n  - ${errs.join('\n  - ')}`);
  log(`layout ok: ${L.hall.width}x${L.hall.depth}x${L.hall.height} m, ${L.gondolas.runs.length} gondola runs, ${L.wallUnits.length} wall units, ${L.checkouts.lanes.length} checkouts, ${L.departments.length} departments`);
  // optional deep check with a system Python (Blender's Python repeats it in the build step)
  const py = spawnSync(process.platform === 'win32' ? 'python' : 'python3', [join(BLENDER_DIR, 'store_model.py'), '--check'], { encoding: 'utf8' });
  if (py.status === 0) log('geometric checks ok (store_model.py, system Python)');
  else if (py.error) log('system Python not found; geometric checks will run inside Blender');
  else fail(`store_model.py checks failed:\n${py.stdout}${py.stderr}`);
  return L;
}

function sync() {
  mkdirSync(WEB_DATA, { recursive: true });
  copyFileSync(LAYOUT, join(WEB_DATA, 'store_layout.json'));
  log(`copied store_layout.json -> ${relative(ROOT, WEB_DATA)}/store_layout.json`);
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const r = spawnSync(py, [join(CONTENT, 'tools', 'export_web.py'), ...(opts['no-textures'] ? ['--no-textures'] : [])], { stdio: 'inherit', cwd: ROOT });
  if (r.error) log('WARNING: system Python not found; shelves.json / blockout parts.json were NOT regenerated (need Python 3 + Pillow + fontTools)');
  else if (r.status !== 0) fail('export_web.py failed (see output above)');
}

function writeCameras(L) {
  const views = L.cameras.views.map((v) => ({ id: v.id, label: v.label, position: v.pos, target: v.target, fov: L.cameras.fov }));
  const out = {
    generatedFrom: 'content/layout/store_layout.json (node content/run.mjs cameras)',
    units: 'metres, Y up, three.js/glTF axes',
    fov: L.cameras.fov,
    fovAxis: L.cameras.fovAxis ?? 'vertical',
    eyeHeight: L.cameras.eyeHeight,
    aspect: 16 / 9,
    spawn: { position: L.spawn.pos, target: L.spawn.target },
    views,
  };
  mkdirSync(dirname(CAMERAS), { recursive: true });
  writeFileSync(CAMERAS, JSON.stringify(out, null, 2) + '\n');
  log(`wrote ${relative(ROOT, CAMERAS)} (${views.length} views)`);
}

function gt(args, what) {
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  log(`gltf-transform ${args.join(' ')}`);
  const r = spawnSync(npx, ['-y', GLTF_TRANSFORM, ...args], { stdio: 'inherit', cwd: ROOT, shell: process.platform === 'win32' });
  if (r.status !== 0) fail(`gltf-transform ${what} failed`);
}

// store.glb (core: gates "ready") and store_detail.glb (signs, chiller interiors, props: streamed after entry).
// No simplified variant: every baked mesh is cut along lightmap-UV seams (the meshopt simplifier keeps
// them, -1 %), so the low tier saves triangles on the products instead (products/productWorld.ts).
const STORE_PARTS = [
  { src: 'store_raw.glb', out: 'store', textureSize: 512 },
  { src: 'store_detail_raw.glb', out: 'store_detail', textureSize: 1024 },
];

/** Materials covering most of the frame (floor, walls, ceiling, gondola and chiller panels). */
const LARGE_SURFACES = ['floor_tile', 'wall_paint', 'wall_panel', 'ceiling_tile', 'gondola_paint', 'gondola_back', 'chiller_body', 'checkout_body', 'wood_veneer'];

function optimize() {
  const src = join(BUILD, 'web');
  if (!existsSync(join(src, 'store_raw.glb'))) fail('content/build/web/store_raw.glb missing; run the export step first');
  mkdirSync(WEB_ASSETS, { recursive: true });
  let total = 0;
  for (const part of STORE_PARTS) {
    const raw = join(src, part.src);
    if (!existsSync(raw)) fail(`content/build/web/${part.src} missing; run the export step first`);
    // roughness/normal maps at 512 (tiling detail, 1-2 mm/px on the floor); the rest at the part's size
    const half = join(src, `${part.out}_tmp_resized.glb`);
    gt(['resize', raw, half, '--width', '512', '--height', '512', '--pattern', '*_{rough,normal}*'], 'resize');
    const size = String(opts['texture-size'] ?? part.textureSize);
    const sized = join(src, `${part.out}_tmp_sized.glb`);
    gt(['resize', half, sized, '--width', size, '--height', size], 'resize');
    // only seen far away or as thin strips (outside the door, ceiling T-bars): 256 is enough
    const small = join(src, `${part.out}_tmp_small.glb`);
    gt(['resize', sized, small, '--width', '256', '--height', '256', '--pattern', '{exterior_paving,tbar}_*'], 'resize');
    const opt = join(src, `${part.out}_tmp_opt.glb`);
    gt(['optimize', small, opt, '--compress', 'false', '--texture-compress', 'false',
      // keep one mesh per (atlas, material): joining would merge meshes of different lightmap atlases
      '--join', 'false', '--instance', 'false', '--flatten', 'false', '--palette', 'false', '--simplify', 'false', '--prune-solid-textures', 'false',
      // TEXCOORD_1 (lightmap UV) is not referenced by any glTF material: keep it
      '--prune-attributes', 'false'], 'optimize');
    // textures are exported lossless (PNG) and encoded to WebP exactly once here. Albedo of the large
    // surfaces at high quality: their paint/plaster/terrazzo variation is only 2-3 % (rule 1) and the
    // default quality flattened it to one colour; the other albedos (small or dark parts) at q86, so the
    // core glb stays inside the 6 s ready budget. `--formats png` keeps the second pass off the q94 ones.
    const large = join(src, `${part.out}_tmp_large.glb`);
    gt(['webp', opt, large, '--pattern', `{${LARGE_SURFACES.join(',')}}_albedo*`, '--quality', '94'], 'webp');
    const alb = join(src, `${part.out}_tmp_alb.glb`);
    gt(['webp', large, alb, '--pattern', '*_albedo*', '--formats', 'png', '--quality', '86'], 'webp');
    const tex = join(src, `${part.out}_tmp_tex.glb`);
    gt(['webp', alb, tex, '--pattern', '*_{rough,normal,alpha}*', '--formats', 'png'], 'webp');
    // 16-bit UVs: TEXCOORD_1 addresses a 4096 lightmap atlas (12 bit = 1 texel steps -> seams/streaks);
    // TEXCOORD_0 is [0,1]-normalised by export_gltf.py so it quantizes too
    const q = ['--level', 'high', '--quantize-texcoord', '16', '--quantize-position', '14', '--quantize-normal', '10'];
    gt(['meshopt', tex, join(WEB_ASSETS, `${part.out}.glb`), ...q], 'meshopt');
    total += statSync(join(WEB_ASSETS, `${part.out}.glb`)).size;
  }
  for (const f of readdirSync(src)) {
    if (f.endsWith('.glb')) continue;
    copyFileSync(join(src, f), join(WEB_ASSETS, f));
    total += statSync(join(src, f)).size;
  }
  log(`store assets -> ${relative(ROOT, WEB_ASSETS)} (${(total / 1e6).toFixed(1)} MB incl. both lightmap resolutions)`);
}

// ---------------------------------------------------------------------------------------------

let layout = null;
let bin = null;
if (run.some((s) => NEEDS_BLENDER.has(s))) {
  bin = findBlender();
  if (!bin)
    fail(
      'Blender not found. Install Blender 4.2 LTS or newer 4.x, then set BLENDER_BIN, e.g.\n' +
        '  PowerShell: $env:BLENDER_BIN = "C:\\Program Files\\Blender Foundation\\Blender 4.5\\blender.exe"\n' +
        '  bash:       export BLENDER_BIN="/c/Program Files/Blender Foundation/Blender 4.5/blender.exe"\n' +
        'Steps that work without Blender: node content/run.mjs validate cameras textures',
    );
  const v = blenderVersion(bin);
  log(`using ${v.text} at ${bin}`);
  if (v.major < 4 || (v.major === 4 && v.minor < 2)) fail(`${v.text} is too old; need Blender 4.2+`);
  if (v.major > 4) log(`note: CLAUDE.md names Blender 4.x; scripts are verified on Blender 5.3`);
}

const pass = (name) => opts[name] !== undefined && opts[name] !== true ? [`--${name}`, String(opts[name])] : opts[name] === true ? [`--${name}`] : [];

for (const step of run) {
  log(`--- ${step} ---`);
  if (step === 'validate') {
    layout = validateLayout();
    if (!run.includes('sync')) sync();
  } else if (step === 'sync') sync();
  else if (step === 'planogram') {
    const r = spawnSync(process.execPath, [join(CONTENT, 'tools', 'gen_planogram.mjs')], { stdio: 'inherit' });
    if (r.status !== 0) fail('gen_planogram.mjs failed');
  }
  else if (step === 'labels') {
    // bakes apps/web/public/assets/labels/* (headless Chrome + the runtime label generator)
    const r = spawnSync(process.execPath, [join(CONTENT, 'tools', 'bake_labels.mjs')], { stdio: 'inherit' });
    if (r.status !== 0) fail('bake_labels.mjs failed');
  }
  else if (step === 'cameras') writeCameras(layout ?? validateLayout());
  else if (step === 'textures') {
    const r = spawnSync(process.execPath, [join(CONTENT, 'textures', 'fetch_textures.mjs')], { stdio: 'inherit' });
    if (r.status !== 0) fail('texture download failed (network?) -- re-run `node content/run.mjs textures`');
  } else if (step === 'build') blender(bin, null, 'build_store.py', ['--out', join(BUILD, 'store_base.blend')]);
  else if (step === 'materials') blender(bin, join(BUILD, 'store_base.blend'), 'materials.py', ['--out', join(BUILD, 'store.blend')]);
  else if (step === 'bake')
    blender(bin, join(BUILD, 'store.blend'), 'bake_lightmaps.py', [...pass('size'), ...pass('samples'), ...pass('probe-samples'), ...pass('steps'), ...pass('atlases'), '--out', join(BUILD, 'store_lit.blend')]);
  else if (step === 'export') blender(bin, join(BUILD, 'store_lit.blend'), 'export_gltf.py', ['--out-dir', join(BUILD, 'web')]);
  else if (step === 'optimize') optimize();
  else if (step === 'scans') blender(bin, null, 'produce_scans.py', [...pass('cpu')]);
  else if (step === 'render') {
    // one Blender process per view with a hard wall-clock timeout (Cycles' own time limit + scene load + denoise)
    const views = String(opts.views && opts.views !== true ? opts.views : 'entrance,produce,dairy,aisle,checkout').split(',');
    const hard = Number(opts['hard-timeout'] ?? 240);
    for (const v of views)
      blender(bin, join(BUILD, 'store.blend'), 'render_test.py', [...pass('res'), ...pass('samples'), ...pass('time-limit'), ...pass('exposure'), ...pass('sky'), '--views', v, ...pass('cpu'), ...pass('out-dir')], hard);
  }
}
log(`done: ${run.join(' -> ')}`);
if (run.includes('render')) log(`renders in qa/renders/stage2/ -- look at every one before reporting`);
