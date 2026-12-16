import type { AssetEntry, AssetManifest } from './types';
import { sha256HexBytes } from '../utils/hash';

/**
 * Runtime asset registry.
 *
 * `fetchVerifiedAsset(path)` downloads bytes and verifies them against the
 * committed manifest before the loader sees them. A mismatch is a hard error —
 * the studio never renders an unverified character.
 */

let manifestPromise: Promise<AssetManifest> | null = null;
const verifiedCache = new Map<string, ArrayBuffer>();

export async function loadAssetManifest(): Promise<AssetManifest> {
  if (!manifestPromise) {
    manifestPromise = (async () => {
      const response = await fetch('assets/manifest.json', { cache: 'no-store' });
      if (!response.ok) throw new Error(`Could not load assets/manifest.json: HTTP ${response.status}`);
      const manifest = (await response.json()) as AssetManifest;
      if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.assets)) {
        throw new Error('assets/manifest.json has an unexpected shape');
      }
      return manifest;
    })();
  }
  return manifestPromise;
}

export async function findAsset(path: string): Promise<AssetEntry> {
  const manifest = await loadAssetManifest();
  const normalized = path.replace(/^\/+/, '');
  const entry = manifest.assets.find((asset) => asset.path === normalized);
  if (!entry) {
    throw new Error(
      `Asset "${normalized}" is not registered in assets/manifest.json. Run \`npm run assets:hash\` after adding it.`
    );
  }
  return entry;
}

export async function fetchVerifiedAsset(path: string): Promise<ArrayBuffer> {
  const normalized = path.replace(/^\/+/, '');
  const cached = verifiedCache.get(normalized);
  if (cached) return cached;

  const entry = await findAsset(normalized);
  const response = await fetch(normalized, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Could not fetch "${normalized}": HTTP ${response.status}`);

  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength !== entry.bytes) {
    throw new Error(
      `Asset "${normalized}" size mismatch: got ${bytes.byteLength} bytes, manifest records ${entry.bytes}.`
    );
  }
  const digest = sha256HexBytes(bytes);
  if (digest !== entry.sha256) {
    throw new Error(
      `Asset "${normalized}" failed its integrity check.\n  expected ${entry.sha256}\n  actual   ${digest}`
    );
  }

  verifiedCache.set(normalized, buffer);
  return buffer;
}

/** For tests and diagnostics: drop the verified cache. */
export function clearAssetCache(): void {
  verifiedCache.clear();
  manifestPromise = null;
}
