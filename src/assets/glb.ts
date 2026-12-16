import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fetchVerifiedAsset, findAsset } from './manifest';

/**
 * Verified GLB loading.
 *
 * Bytes are downloaded through the asset registry (size + SHA-256 checked before
 * parsing), parsed once, and cached per path. Scene builds clone from the cache
 * with `SkeletonUtils.clone`, so two instances of the same character never share
 * a skeleton.
 */

export interface LoadedGlbAsset {
  path: string;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  sha256: string;
  bytes: number;
}

const pending = new Map<string, Promise<LoadedGlbAsset>>();
const resolved = new Map<string, LoadedGlbAsset>();

export function loadGlbAsset(path: string): Promise<LoadedGlbAsset> {
  const normalized = path.replace(/^\/+/, '');
  const existing = pending.get(normalized);
  if (existing) return existing;

  const task = (async (): Promise<LoadedGlbAsset> => {
    const entry = await findAsset(normalized);
    const buffer = await fetchVerifiedAsset(normalized);
    const loader = new GLTFLoader();
    const gltf = await new Promise<GLTF>((resolveGltf, rejectGltf) => {
      loader.parse(
        buffer.slice(0),
        '',
        (result) => resolveGltf(result),
        (error) => rejectGltf(error instanceof Error ? error : new Error(String(error)))
      );
    });

    const asset: LoadedGlbAsset = {
      path: normalized,
      scene: gltf.scene,
      animations: gltf.animations,
      sha256: entry.sha256,
      bytes: entry.bytes
    };
    resolved.set(normalized, asset);
    return asset;
  })();

  pending.set(normalized, task);
  return task;
}

/** Synchronous access for scene building; throws a readable error if not preloaded. */
export function requireLoadedGlb(path: string): LoadedGlbAsset {
  const normalized = path.replace(/^\/+/, '');
  const asset = resolved.get(normalized);
  if (!asset) {
    throw new Error(
      `GLB asset "${normalized}" is not loaded yet. Call preloadProjectAssets(project) before building the scene.`
    );
  }
  return asset;
}

export function getLoadedGlb(path: string): LoadedGlbAsset | null {
  return resolved.get(path.replace(/^\/+/, '')) ?? null;
}

export async function preloadGlb(paths: string[]): Promise<LoadedGlbAsset[]> {
  return Promise.all([...new Set(paths)].map((path) => loadGlbAsset(path)));
}

export function loadedGlbCount(): number {
  return resolved.size;
}
