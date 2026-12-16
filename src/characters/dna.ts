import { sha256Hex, stableStringify } from '../utils/hash';

/**
 * Character DNA — the permanent identity of a character.
 *
 * A scene may move, pose, light and animate a character, but it may never change
 * the values in this manifest. Identity hashes are checked at scene build time;
 * a deliberate redesign must be published as a new version + new hash.
 *
 * A character is either `procedural` (built in code by the shared rig) or `glb`
 * (an externally authored, hash-verified asset). GLB characters declare their
 * embedded clip names and, when they have a bone map, can also receive shared
 * humanoid clips through the retargeter.
 */

export interface CharacterModel {
  kind: 'procedural' | 'glb';
  generator: string;
  /** Public path of the GLB asset (kind === 'glb'). */
  glbPath?: string;
  /** SHA-256 of the GLB file bytes, copied from assets/manifest.json. */
  assetSha256?: string;
  /** Project clip id → clip name inside the GLB. */
  embeddedClips?: Record<string, string>;
  /** Canonical joint name → bone name inside the GLB. Enables shared-clip retargeting. */
  boneMap?: Record<string, string>;
  /** World height the asset is normalised to when placed. Defaults to 1.4. */
  targetHeight?: number;
  /** Extra yaw so the character faces the camera by default. Radians. */
  yawOffset?: number;
}

export interface CharacterDNA {
  id: string;
  name: string;
  version: number;
  description: string;
  model: CharacterModel;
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
  /** Hash of the source asset: the GLB file digest, or the procedural generator descriptor. */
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
  },
  fox: {
    id: 'fox',
    name: 'Fox',
    version: 1,
    description:
      'A low-poly fox from the Khronos glTF sample set. GLB skeletal mesh with its own Survey, Walk and Run clips.',
    model: {
      kind: 'glb',
      generator: 'glb@2',
      glbPath: 'assets/characters/fox/Fox.glb',
      assetSha256: 'd97044e701822bac5a62696459b27d7b375aada5de8574ed4362edbba94771f7',
      embeddedClips: {
        'fox-survey': 'Survey',
        'fox-walk': 'Walk',
        'fox-run': 'Run'
      },
      targetHeight: 0.85,
      yawOffset: 0
    },
    proportions: {
      height: 0.85,
      headRadius: 0.24,
      torsoWidth: 0.4,
      torsoDepth: 0.9,
      limbRadius: 0.07,
      armLength: 0.3,
      legLength: 0.4
    },
    appearance: {
      skin: '#d9772f',
      hair: '#e8894a',
      shirt: '#d9772f',
      pants: '#b45c22',
      shoes: '#2e211b',
      eye: '#241a14',
      accent: '#f6e7d5',
      hairStyle: 'short',
      accessory: 'none'
    }
  },
  cesium: {
    id: 'cesium',
    name: 'CesiumMan',
    version: 1,
    description:
      'A rigged humanoid from the Khronos glTF sample set, authored Z-up inside a glTF Y-up root. Shared humanoid clips are retargeted onto its bones.',
    model: {
      kind: 'glb',
      generator: 'glb@2',
      glbPath: 'assets/characters/cesium-man/CesiumMan.glb',
      assetSha256: 'b7001eaeea8254bd44773bcd247e78696d94169388fbb2a1800fc69434e777d9',
      embeddedClips: {
        'cesium-walk': 'animation_0'
      },
      boneMap: {
        hips: 'Skeleton_torso_joint_1',
        spine: 'Skeleton_torso_joint_2',
        chest: 'torso_joint_3',
        neck: 'Skeleton_neck_joint_1',
        head: 'Skeleton_neck_joint_2',
        armL_upper: 'Skeleton_arm_joint_L__4_',
        armL_fore: 'Skeleton_arm_joint_L__3_',
        handL: 'Skeleton_arm_joint_L__2_',
        armR_upper: 'Skeleton_arm_joint_R',
        armR_fore: 'Skeleton_arm_joint_R__2_',
        handR: 'Skeleton_arm_joint_R__3_',
        legL_upper: 'leg_joint_L_1',
        legL_lower: 'leg_joint_L_2',
        footL: 'leg_joint_L_3',
        legR_upper: 'leg_joint_R_1',
        legR_lower: 'leg_joint_R_2',
        footR: 'leg_joint_R_3'
      },
      targetHeight: 1.62,
      yawOffset: 0
    },
    proportions: {
      height: 1.62,
      headRadius: 0.22,
      torsoWidth: 0.4,
      torsoDepth: 0.25,
      limbRadius: 0.07,
      armLength: 0.5,
      legLength: 0.6
    },
    appearance: {
      skin: '#c9b79d',
      hair: '#3c332c',
      shirt: '#8e9099',
      pants: '#4d525c',
      shoes: '#2b2d33',
      eye: '#2b2f3a',
      accent: '#b9c3d1',
      hairStyle: 'short',
      accessory: 'none'
    }
  }
};

export function buildManifest(dna: CharacterDNA): CharacterManifest {
  const identity = {
    id: dna.id,
    version: dna.version,
    proportions: dna.proportions,
    appearance: dna.appearance,
    model: {
      kind: dna.model.kind,
      generator: dna.model.generator,
      glbPath: dna.model.glbPath ?? null,
      assetSha256: dna.model.assetSha256 ?? null
    }
  };
  const asset = {
    generator: dna.model.generator,
    glbPath: dna.model.glbPath ?? null,
    sha256: dna.model.assetSha256 ?? null
  };
  return {
    ...dna,
    identityHash: sha256Hex(stableStringify(identity)),
    assetHash: dna.model.assetSha256 ?? sha256Hex(stableStringify(asset))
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
  kind: CharacterModel['kind'];
  appearance: CharacterDNA['appearance'];
  clips: string[];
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
      kind: manifest.model.kind,
      appearance: manifest.appearance,
      clips: Object.keys(manifest.model.embeddedClips ?? {})
    };
  });
}

/** GLB paths referenced by a project, for preloading before the synchronous scene build. */
export function glbPathsForCharacters(characterIds: string[]): string[] {
  return characterIds
    .map((id) => CHARACTER_DNA[id]?.model)
    .filter((model): model is CharacterModel => Boolean(model?.glbPath))
    .map((model) => model.glbPath as string);
}
