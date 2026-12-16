import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { AssetEntry, AssetManifest } from '../src/assets/types';

/**
 * Regenerates public/assets/manifest.json.
 *
 *   npm run assets:hash           # write the manifest
 *   npm run assets:hash -- --check  # fail if the committed manifest is stale
 *
 * The manifest is deterministic: paths are sorted, no timestamps, no absolute
 * paths, so two machines produce byte-identical output.
 */

const ASSET_ROOT = resolve('public/assets');
const MANIFEST_PATH = join(ASSET_ROOT, 'manifest.json');
const IGNORED = new Set(['manifest.json', 'README.md', 'ATTRIBUTION.md']);

const PROVENANCE: Record<string, { license?: string; source?: string }> = {
  'characters/fox/Fox.glb': {
    license: 'CC-BY 4.0',
    source:
      'Model by PixelMannen, rigged and animated by @tomkranis, export fixes by @AsoboStudio and @scurest (Khronos glTF Sample Assets).'
  },
  'characters/cesium-man/CesiumMan.glb': {
    license: 'CC-BY 4.0',
    source: 'CesiumMan sample model, Khronos glTF Sample Assets (Cesium).'
  }
};

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (!IGNORED.has(entry.name)) out.push(full);
  }
  return out;
}

const files = walk(ASSET_ROOT).sort();
const assets: AssetEntry[] = files.map((file) => {
  const bytes = readFileSync(file);
  const path = `assets/${relative(ASSET_ROOT, file).split(sep).join('/')}`;
  const provenance = PROVENANCE[relative(ASSET_ROOT, file).split(sep).join('/')] ?? {};
  return {
    path,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    ...provenance
  };
});

const manifest: AssetManifest = {
  schemaVersion: 1,
  generatedBy: 'scripts/hash-assets.ts',
  assets
};

const json = `${JSON.stringify(manifest, null, 2)}\n`;
const check = process.argv.includes('--check');

if (check) {
  const current = existsSync(MANIFEST_PATH) ? readFileSync(MANIFEST_PATH, 'utf8') : '';
  if (current !== json) {
    console.error('[assets] manifest.json is stale. Run `npm run assets:hash` and commit the result.');
    process.exit(1);
  }
  console.log(`[assets] manifest verified · ${assets.length} files`);
  process.exit(0);
}

writeFileSync(MANIFEST_PATH, json);
const total = assets.reduce((sum, asset) => sum + asset.bytes, 0);
console.log(`[assets] wrote ${assets.length} entries · ${(total / 1024 / 1024).toFixed(2)} MB`);
for (const asset of assets) console.log(`  ${asset.path}  ${asset.bytes} B  ${asset.sha256.slice(0, 16)}…`);
