import { sha256Hex, stableStringify } from '../utils/hash';

/**
 * Character DNA — the permanent identity of a character.
 *
 * A scene may move, pose, light and animate a character, but it may never change
 * the values in this manifest. Identity hashes are checked at scene build time;
 * a deliberate redesign must be published as a new version + new hash.
 */

export interface CharacterDNA {
  id: string;
  name: string;
  version: number;
  description: string;
  model: {
    kind: 'procedural' | 'glb';
    generator: string;
    glbPath?: string;
  };
  proportions: {
    height: number;
    headRadius: number;
    torsoWidth: number;
    torsoDepth: number;
    limbRadius: number;
    armLength: number;
    legLength: number;
  };
  appearance: {
    skin: string;
    hair: string;
    shirt: string;
    pants: string;
    shoes: string;
    eye: string;
    accent: string;
    hairStyle: 'bob' | 'pigtails' | 'short' | 'bun';
    accessory: 'none' | 'bow' | 'hat' | 'scarf';
  };
}

export interface CharacterManifest extends CharacterDNA {
  /** Hash of the identity-defining fields. Changing appearance without a version bump is detected. */
  identityHash: string;
  /** Hash of the source asset (generator version or GLB bytes hash, when present). */
  assetHash: string;
}

export const CHARACTER_DNA: Record<string, CharacterDNA> = {
  pip: {
    id: 'pip',
    name: 'Pip',
    version: 1,
    description:
      'A small round-cheeked nursery character: teal dungarees, ginger bob hair, oversized head and soft toy-like proportions.',
    model: { kind: 'procedural', generator: 'procedural-rig@1' },
    proportions: {
      height: 1.42,
      headRadius: 0.34,
      torsoWidth: 0.44,
      torsoDepth: 0.3,
      limbRadius: 0.085,
      armLength: 0.46,
      legLength: 0.4
    },
    appearance: {
      skin: '#f4c7a1',
      hair: '#d9713c',
      shirt: '#2fb3a3',
      pants: '#1f4b63',
      shoes: '#e05a4a',
      eye: '#2b2f3a',
      accent: '#ffcf4d',
      hairStyle: 'bob',
      accessory: 'bow'
    }
  },
  lumi: {
    id: 'lumi',
    name: 'Lumi',
    version: 1,
    description:
      'A slightly taller companion character with a plum dress, dark bun hair and warm golden accents.',
    model: { kind: 'procedural', generator: 'procedural-rig@1' },
    proportions: {
      height: 1.56,
      headRadius: 0.32,
      torsoWidth: 0.42,
      torsoDepth: 0.29,
      limbRadius: 0.082,
      armLength: 0.5,
      legLength: 0.48
    },
    appearance: {
      skin: '#e8b18d',
      hair: '#2f2338',
      shirt: '#8b4a9c',
      pants: '#3a2a4d',
      shoes: '#ffcf4d',
      eye: '#3a2c2a',
      accent: '#ffe39a',
      hairStyle: 'bun',
      accessory: 'scarf'
    }
  }
};

export function buildManifest(dna: CharacterDNA): CharacterManifest {
  const identity = {
    id: dna.id,
    version: dna.version,
    proportions: dna.proportions,
    appearance: dna.appearance,
    model: { kind: dna.model.kind, generator: dna.model.generator }
  };
  const asset = {
    generator: dna.model.generator,
    glbPath: dna.model.glbPath ?? null
  };
  return {
    ...dna,
    identityHash: sha256Hex(stableStringify(identity)),
    assetHash: sha256Hex(stableStringify(asset))
  };
}

export function getManifest(characterId: string): CharacterManifest {
  const dna = CHARACTER_DNA[characterId];
  if (!dna) {
    throw new Error(
      `Unknown character "${characterId}". Known characters: ${Object.keys(CHARACTER_DNA).join(', ')}`
    );
  }
  return buildManifest(dna);
}

export interface CharacterSummary {
  id: string;
  name: string;
  version: number;
  description: string;
  identityHash: string;
  assetHash: string;
  appearance: CharacterDNA['appearance'];
}

export function listCharacters(): CharacterSummary[] {
  return Object.values(CHARACTER_DNA).map((dna) => {
    const manifest = buildManifest(dna);
    return {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      identityHash: manifest.identityHash,
      assetHash: manifest.assetHash,
      appearance: manifest.appearance
    };
  });
}

/**
 * Phase-2 hook: an externally authored GLB character can be dropped in without
 * touching the scene schema. The loader is intentionally not implemented yet —
 * claiming GLB support without a tested asset would be a fake feature.
 */
export interface GlbCharacterSource {
  glbPath: string;
  identity: CharacterDNA;
}
