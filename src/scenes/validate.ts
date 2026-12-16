import type { LightingPresetId, ProjectSpec, SceneSpec, Vec3 } from '../types';
import { CLIP_DEFINITIONS } from '../animation/clips';
import { CHARACTER_DNA } from '../characters/dna';
import { LIGHTING_PRESETS } from '../lighting/presets';

export const ENVIRONMENT_IDS = ['garden', 'room', 'meadow'] as const;
export const PROP_IDS = ['toyBall', 'chair', 'table', 'bookStack', 'flowerPot', 'kite'] as const;

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  project?: ProjectSpec;
}

function isVec3(value: unknown): value is Vec3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((component) => typeof component === 'number' && Number.isFinite(component))
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Schema validation for AI- or human-authored scenes.
 * Runs before any scene is built so a bad plan cannot reach the renderer.
 */
export function validateProject(input: unknown): ValidationResult {
  const errors: string[] = [];
  const project = input as Partial<ProjectSpec>;

  if (!project || typeof project !== 'object') {
    return { ok: false, errors: ['Project must be an object'] };
  }
  if (project.schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (typeof project.id !== 'string' || project.id.length === 0) errors.push('id must be a non-empty string');
  if (typeof project.title !== 'string' || project.title.length === 0) errors.push('title must be a non-empty string');
  if (!isFiniteNumber(project.fps) || project.fps < 1 || project.fps > 120) errors.push('fps must be between 1 and 120');
  if (!Array.isArray(project.scenes) || project.scenes.length === 0) errors.push('scenes must be a non-empty array');

  const sharedClipIds = new Set(CLIP_DEFINITIONS.map((clip) => clip.id));

  /**
   * Clips a given character can actually play.
   *
   * Procedural rigs share the joint naming convention, and GLB characters only
   * receive shared clips when they declare a bone map (the retargeter needs one).
   * Anything else must come from the GLB itself.
   */
  const clipsFor = (characterId: string): Set<string> => {
    const dna = CHARACTER_DNA[characterId];
    const allowed = new Set<string>();
    if (!dna) return new Set(sharedClipIds);
    if (dna.model.kind === 'procedural' || dna.model.boneMap) {
      sharedClipIds.forEach((id) => allowed.add(id));
    }
    Object.keys(dna.model.embeddedClips ?? {}).forEach((id) => allowed.add(id));
    return allowed;
  };

  (project.scenes ?? []).forEach((scene, sceneIndex) => {
    const prefix = `scenes[${sceneIndex}]`;
    if (!scene || typeof scene !== 'object') {
      errors.push(`${prefix} must be an object`);
      return;
    }
    const spec = scene as Partial<SceneSpec>;
    if (typeof spec.id !== 'string' || spec.id.length === 0) errors.push(`${prefix}.id is required`);
    if (!isFiniteNumber(spec.duration) || spec.duration <= 0) errors.push(`${prefix}.duration must be > 0`);

    const envId = spec.environment?.id;
    if (!envId || !(ENVIRONMENT_IDS as readonly string[]).includes(envId)) {
      errors.push(`${prefix}.environment.id must be one of ${ENVIRONMENT_IDS.join(', ')}`);
    }

    const preset = spec.lighting?.preset as LightingPresetId | undefined;
    if (!preset || !(preset in LIGHTING_PRESETS)) {
      errors.push(`${prefix}.lighting.preset must be one of ${Object.keys(LIGHTING_PRESETS).join(', ')}`);
    }

    if (!Array.isArray(spec.characters)) {
      errors.push(`${prefix}.characters must be an array`);
    } else {
      spec.characters.forEach((character, characterIndex) => {
        const charPrefix = `${prefix}.characters[${characterIndex}]`;
        if (!character) {
          errors.push(`${charPrefix} is empty`);
          return;
        }
        const characterId = character.characterId;
        const known = characterId in CHARACTER_DNA;
        if (!known) {
          errors.push(`${charPrefix}.characterId "${characterId}" is not a known character`);
        }
        if (!isVec3(character.position)) errors.push(`${charPrefix}.position must be a Vec3`);
        if (character.lookAt && !isVec3(character.lookAt)) errors.push(`${charPrefix}.lookAt must be a Vec3`);

        const allowed = known ? clipsFor(characterId) : sharedClipIds;
        const clipList = [...allowed].join(', ');
        if (!character.animation || !allowed.has(character.animation.clipId)) {
          errors.push(`${charPrefix}.animation.clipId "${character.animation?.clipId}" is not available on "${characterId}" (allowed: ${clipList})`);
        }
        if (character.animation && character.animation.speed !== undefined && !(isFiniteNumber(character.animation.speed) && character.animation.speed > 0)) {
          errors.push(`${charPrefix}.animation.speed must be > 0`);
        }
        const blend = character.animation?.blendTo;
        if (blend && !allowed.has(blend.clipId)) {
          errors.push(`${charPrefix}.animation.blendTo.clipId must be available on "${characterId}" (allowed: ${clipList})`);
        }
        if (blend && (!isFiniteNumber(blend.at) || !isFiniteNumber(blend.duration))) {
          errors.push(`${charPrefix}.animation.blendTo must have numeric at/duration`);
        }

        const layers = character.animation?.layers;
        if (layers !== undefined && !Array.isArray(layers)) {
          errors.push(`${charPrefix}.animation.layers must be an array`);
        } else {
          (layers ?? []).forEach((layer, layerIndex) => {
            const layerPrefix = `${charPrefix}.animation.layers[${layerIndex}]`;
            if (!layer || !allowed.has(layer.clipId)) {
              errors.push(`${layerPrefix}.clipId must be available on "${characterId}" (allowed: ${clipList})`);
            }
            if (!isFiniteNumber(layer?.weight) || layer.weight < 0 || layer.weight > 1) {
              errors.push(`${layerPrefix}.weight must be between 0 and 1`);
            }
            if (layer?.from !== undefined && !isFiniteNumber(layer.from)) errors.push(`${layerPrefix}.from must be a number`);
            if (layer?.to !== undefined && !isFiniteNumber(layer.to)) errors.push(`${layerPrefix}.to must be a number`);
          });
        }

        const expression = character.expression;
        if (expression) {
          const emotions = ['neutral', 'happy', 'surprised', 'sad'];
          if (expression.emotion && !emotions.includes(expression.emotion)) {
            errors.push(`${charPrefix}.expression.emotion must be one of ${emotions.join(', ')}`);
          }
          const dialogue = expression.dialogue;
          if (dialogue) {
            if (typeof dialogue.text !== 'string' || dialogue.text.trim().length === 0) {
              errors.push(`${charPrefix}.expression.dialogue.text must be a non-empty string`);
            }
            if (dialogue.from !== undefined && !isFiniteNumber(dialogue.from)) {
              errors.push(`${charPrefix}.expression.dialogue.from must be a number`);
            }
            if (dialogue.to !== undefined && !isFiniteNumber(dialogue.to)) {
              errors.push(`${charPrefix}.expression.dialogue.to must be a number`);
            }
            if (
              dialogue.from !== undefined &&
              dialogue.to !== undefined &&
              isFiniteNumber(dialogue.from) &&
              isFiniteNumber(dialogue.to) &&
              dialogue.to <= dialogue.from
            ) {
              errors.push(`${charPrefix}.expression.dialogue.to must be greater than from`);
            }
          }
          if (expression.speaking && (!isFiniteNumber(expression.speaking.from) || !isFiniteNumber(expression.speaking.to))) {
            errors.push(`${charPrefix}.expression.speaking requires numeric from/to`);
          }
        }
      });
    }

    if (!Array.isArray(spec.props)) {
      errors.push(`${prefix}.props must be an array`);
    } else {
      spec.props.forEach((prop, propIndex) => {
        const propPrefix = `${prefix}.props[${propIndex}]`;
        if (!prop || !(PROP_IDS as readonly string[]).includes(prop.propId)) {
          errors.push(`${propPrefix}.propId must be one of ${PROP_IDS.join(', ')}`);
        } else if (!isVec3(prop.position)) {
          errors.push(`${propPrefix}.position must be a Vec3`);
        }
      });
    }

    if (!Array.isArray(spec.camera) || spec.camera.length === 0) {
      errors.push(`${prefix}.camera must contain at least one move`);
    } else {
      spec.camera.forEach((move, moveIndex) => {
        const movePrefix = `${prefix}.camera[${moveIndex}]`;
        if (!isFiniteNumber(move?.start) || move.start < 0) errors.push(`${movePrefix}.start must be >= 0`);
        if (!isFiniteNumber(move?.duration) || move.duration <= 0) errors.push(`${movePrefix}.duration must be > 0`);
        if (!move?.from || !isVec3(move.from.position) || !isVec3(move.from.target)) {
          errors.push(`${movePrefix}.from must have Vec3 position and target`);
        }
      });
    }
  });

  return errors.length === 0
    ? { ok: true, errors, project: project as ProjectSpec }
    : { ok: false, errors };
}

export function assertValidProject(input: unknown): ProjectSpec {
  const result = validateProject(input);
  if (!result.ok || !result.project) {
    throw new Error(`Invalid project:\n- ${result.errors.join('\n- ')}`);
  }
  return result.project;
}
