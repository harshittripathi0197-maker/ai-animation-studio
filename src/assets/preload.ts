import type { ProjectSpec } from '../types';
import { glbPathsForCharacters } from '../characters/dna';
import { preloadGlb, type LoadedGlbAsset } from './glb';

/**
 * Preload every GLB a project needs, after verifying its hash.
 * Call this before constructing the engine (scene building is synchronous).
 */
export async function preloadProjectAssets(project: ProjectSpec): Promise<LoadedGlbAsset[]> {
  const characterIds = project.scenes.flatMap((scene) => scene.characters.map((c) => c.characterId));
  return preloadGlb(glbPathsForCharacters(characterIds));
}
