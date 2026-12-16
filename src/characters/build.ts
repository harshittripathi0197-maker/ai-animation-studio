import { buildCharacter, type CharacterInstance } from './rig';
import { buildGlbCharacter } from './glbCharacter';
import type { CharacterManifest } from './dna';

/**
 * Single entry point for scene building. Scene construction is synchronous; GLB
 * assets must be preloaded (`preloadProjectAssets`) before the engine is created.
 */
export function buildCharacterInstance(manifest: CharacterManifest): CharacterInstance {
  return manifest.model.kind === 'glb' ? buildGlbCharacter(manifest) : buildCharacter(manifest);
}
