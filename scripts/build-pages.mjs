import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

const LEGACY_SKIP = new Set([
  path.normalize('js/arenaRenderer.js'),
  path.normalize('js/environmentRenderer.js'),
  path.normalize('assets/models/pegasus_hero.glb'),
  path.normalize('assets/models/draco_hero.glb'),
]);

function copyDirFiltered(src, dst, relBase = '') {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const rel = relBase ? path.join(relBase, entry.name) : entry.name;
    if (LEGACY_SKIP.has(path.normalize(rel))) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDirFiltered(s, d, rel);
    else fs.copyFileSync(s, d);
  }
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function collectJsClosure(entryFiles, baseDir) {
  const visited = new Set();
  const queue = [...entryFiles];
  const importRe = /\b(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

  while (queue.length > 0) {
    const abs = path.resolve(queue.shift());
    if (visited.has(abs) || !fs.existsSync(abs)) continue;
    visited.add(abs);

    const code = fs.readFileSync(abs, 'utf8');
    importRe.lastIndex = 0;
    let m;
    while ((m = importRe.exec(code)) !== null) {
      const spec = m[1];
      if (!spec.startsWith('.')) continue;
      let target = path.resolve(path.dirname(abs), spec);
      if (!fs.existsSync(target) && fs.existsSync(`${target}.js`)) target = `${target}.js`;
      if (target.startsWith(baseDir) && fs.existsSync(target) && !visited.has(target)) {
        queue.push(target);
      }
    }
  }
  return visited;
}

function copyThreePackages(targetDir) {
  const threeBuildDir = path.join(rootDir, 'node_modules', 'three', 'build');
  const addonsDir = path.join(rootDir, 'node_modules', 'three', 'examples', 'jsm');

  // 1. Copy three.module.js and any relative imports (three.core.js!)
  const vendorOut = path.join(targetDir, 'vendor');
  fs.mkdirSync(vendorOut, { recursive: true });
  const vendorFiles = collectJsClosure([path.join(threeBuildDir, 'three.module.js')], threeBuildDir);
  for (const f of vendorFiles) {
    const rel = path.relative(threeBuildDir, f);
    const out = path.join(vendorOut, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.copyFileSync(f, out);
  }

  // 2. Discover exact three/addons/* imports used by public/js/*.js and copy full transitive closure
  const jsDir = path.join(rootDir, 'public', 'js');
  const addonEntries = [];
  const addonRe = /from\s+['"]three\/addons\/([^'"]+)['"]/g;
  for (const file of fs.readdirSync(jsDir)) {
    if (!file.endsWith('.js')) continue;
    const code = fs.readFileSync(path.join(jsDir, file), 'utf8');
    addonRe.lastIndex = 0;
    let m;
    while ((m = addonRe.exec(code)) !== null) {
      addonEntries.push(path.join(addonsDir, m[1]));
    }
  }

  const addonOut = path.join(targetDir, 'addons');
  fs.mkdirSync(addonOut, { recursive: true });
  const addonFiles = collectJsClosure(addonEntries, addonsDir);
  for (const f of addonFiles) {
    const rel = path.relative(addonsDir, f);
    const out = path.join(addonOut, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.copyFileSync(f, out);
  }
}

function normalizeBackendUrls(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return { apiBase: '', wsUrl: '' };
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid SPIN_ARENA_BACKEND_URL: "${raw}"`);
  }
  if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
    const httpProto = parsed.protocol === 'wss:' ? 'https:' : 'http:';
    return {
      apiBase: `${httpProto}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, ''),
      wsUrl: `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, ''),
    };
  }
  const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return {
    apiBase: `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, ''),
    wsUrl: `${wsProto}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, ''),
  };
}

export function buildPagesDist(
  targetDir = distDir,
  backendUrl = process.env.SPIN_ARENA_BACKEND_URL || ''
) {
  const netCfg = normalizeBackendUrls(backendUrl);
  fs.rmSync(targetDir, { recursive: true, force: true });

  // Static browser bundle ONLY — never publish server.js or server/ to Cloudflare Pages!
  copyDirFiltered(path.join(rootDir, 'public'), targetDir);
  copyDir(path.join(rootDir, 'shared'), path.join(targetDir, 'shared'));
  copyThreePackages(targetDir);

  fs.writeFileSync(
    path.join(targetDir, 'net-config.js'),
    `window.SPIN_ARENA_NET = ${JSON.stringify(netCfg, null, 2)};\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(targetDir, '_headers'),
    [
      '/*',
      '  X-Content-Type-Options: nosniff',
      '  Referrer-Policy: strict-origin-when-cross-origin',
      '/net-config.js',
      '  Cache-Control: no-store',
      '/assets/*',
      '  Cache-Control: public, max-age=86400',
      '/assets/models/*.glb',
      '  Content-Type: model/gltf-binary',
      '  Cache-Control: public, max-age=86400',
      '/assets/models/*/*.glb',
      '  Content-Type: model/gltf-binary',
      '  Cache-Control: public, max-age=86400',
      '/vendor/*',
      '  Cache-Control: public, max-age=604800',
      '/addons/*',
      '  Cache-Control: public, max-age=604800',
      '',
    ].join('\n'),
    'utf8'
  );
  return targetDir;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const out = buildPagesDist();
  const mode = process.env.SPIN_ARENA_BACKEND_URL
    ? process.env.SPIN_ARENA_BACKEND_URL
    : 'unconfigured (Online shows unavailable until SPIN_ARENA_BACKEND_URL is set on Pages build)';
  console.log(`Built static Spin Arena bundle at ${out} [backend: ${mode}]`);
}
