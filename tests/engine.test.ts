import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildCharacter } from '../src/characters/rig';
import { getManifest } from '../src/characters/dna';
import { AnimationDirector } from '../src/animation/AnimationDirector';
import { evaluateCamera } from '../src/camera/CinematicCamera';
import { Timeline } from '../src/timeline/Timeline';
import { assertValidProject, validateProject } from '../src/scenes/validate';
import { planFromPrompt } from '../src/ai/offlinePlanner';
import type { CameraMove, ProjectSpec } from '../src/types';

const demoProject = JSON.parse(
  readFileSync('public/projects/demo-garden.json', 'utf8')
) as ProjectSpec;

function poseOf(director: AnimationDirector, character: ReturnType<typeof buildCharacter>, time: number): number[] {
  director.seek(time);
  character.root.updateMatrixWorld(true);
  const arm = character.joints['armR_upper'];
  const leg = character.joints['legL_upper'];
  return [...arm.quaternion.toArray(), ...leg.quaternion.toArray(), ...character.joints.hips.position.toArray()];
}

describe('deterministic animation', () => {
  it('reconstructs the same pose for the same timestamp', () => {
    const characterA = buildCharacter(getManifest('pip'));
    const directorA = new AnimationDirector(characterA, { clipId: 'dance', loop: true });
    const first = poseOf(directorA, characterA, 1.25);
    const second = poseOf(directorA, characterA, 1.25);
    expect(second).toEqual(first);

    // A fresh rig asked for the same timestamp must match too.
    const characterB = buildCharacter(getManifest('pip'));
    const directorB = new AnimationDirector(characterB, { clipId: 'dance', loop: true });
    expect(poseOf(directorB, characterB, 1.25)).toEqual(first);
  });

  it('produces different poses at different timestamps', () => {
    const character = buildCharacter(getManifest('pip'));
    const director = new AnimationDirector(character, { clipId: 'dance', loop: true });
    expect(poseOf(director, character, 0.4)).not.toEqual(poseOf(director, character, 1.9));
  });

  it('loops without drift: frame 0 equals frame N of the loop', () => {
    const character = buildCharacter(getManifest('lumi'));
    const director = new AnimationDirector(character, { clipId: 'walk', loop: true });
    expect(poseOf(director, character, 0)).toEqual(poseOf(director, character, 2));
  });

  it('blends between clips at a fixed timestamp deterministically', () => {
    const character = buildCharacter(getManifest('pip'));
    const director = new AnimationDirector(character, {
      clipId: 'idle',
      blendTo: { clipId: 'clap', at: 1, duration: 1 }
    });
    const blended = poseOf(director, character, 1.5);
    expect(poseOf(director, character, 1.5)).toEqual(blended);
  });
});

describe('camera choreography', () => {
  const moves: CameraMove[] = [
    {
      kind: 'dolly',
      start: 0,
      duration: 4,
      from: { position: [0, 2.5, 9], target: [0, 1, 0], fov: 42 },
      to: { position: [0, 1.6, 4], target: [0, 1, 0], fov: 38 },
      easing: 'smooth'
    }
  ];

  it('is a pure function of time', () => {
    const a = evaluateCamera(moves, 1.4, { position: [0, 2, 6], target: [0, 1, 0] });
    const b = evaluateCamera(moves, 1.4, { position: [0, 2, 6], target: [0, 1, 0] });
    expect(a.position.toArray()).toEqual(b.position.toArray());
    expect(a.fov).toBe(b.fov);
  });

  it('dollies inward over the move duration', () => {
    const start = evaluateCamera(moves, 0, { position: [0, 2, 6], target: [0, 1, 0] });
    const end = evaluateCamera(moves, 3.999, { position: [0, 2, 6], target: [0, 1, 0] });
    expect(start.position.z).toBeGreaterThan(end.position.z);
    expect(end.fov).toBeLessThan(start.fov);
  });
});

describe('timeline', () => {
  it('resolves scene-relative time', () => {
    const timeline = new Timeline(demoProject);
    const state = timeline.resolve(2.5);
    expect(state.scene.id).toBe('scene-1');
    expect(state.localTime).toBeCloseTo(2.5, 6);
    expect(timeline.frameCount(24)).toBe(120);
  });

  it('clamps beyond the end of the project', () => {
    const timeline = new Timeline(demoProject);
    const state = timeline.resolve(999);
    expect(state.absoluteTime).toBeLessThanOrEqual(timeline.duration);
    expect(state.sceneIndex).toBe(0);
  });
});

describe('project validation', () => {
  it('accepts the shipped demo project', () => {
    const result = validateProject(demoProject);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('rejects an unknown character', () => {
    const broken = structuredClone(demoProject);
    broken.scenes[0].characters[0].characterId = 'ghost';
    const result = validateProject(broken);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/not a known character/);
  });

  it('rejects an unknown animation clip', () => {
    const broken = structuredClone(demoProject);
    broken.scenes[0].characters[0].animation.clipId = 'backflip';
    expect(validateProject(broken).ok).toBe(false);
  });

  it('throws a readable error from assertValidProject', () => {
    expect(() => assertValidProject({ schemaVersion: 2 })).toThrow(/Invalid project/);
  });
});

describe('offline production director', () => {
  it('turns a prompt into a valid, executable project', () => {
    const project = planFromPrompt('Pip dances in a sunny garden while the camera moves closer', {
      duration: 5
    });
    const validation = validateProject(project);
    expect(validation.errors).toEqual([]);
    expect(project.scenes[0].characters[0].animation.clipId).toBe('dance');
    expect(project.scenes[0].environment.id).toBe('garden');
    expect(project.scenes[0].camera.length).toBeGreaterThan(0);
  });

  it('selects two existing characters when asked for two', () => {
    const project = planFromPrompt('Two friends clap together in a bedroom at night');
    const ids = project.scenes[0].characters.map((character) => character.characterId);
    expect(ids).toEqual(['pip', 'lumi']);
    expect(project.scenes[0].lighting.preset).toBe('night');
    expect(project.scenes[0].environment.id).toBe('room');
  });

  it('never invents a character outside the registry', () => {
    const project = planFromPrompt('A dragon dances with Pip in a magical forest');
    const ids = project.scenes[0].characters.map((character) => character.characterId);
    expect(ids.every((id) => ['pip', 'lumi'].includes(id))).toBe(true);
  });
});

describe('three.js scene sanity', () => {
  it('builds a character rig with the shared joint names', () => {
    const character = buildCharacter(getManifest('pip'));
    const names = ['hips', 'spine', 'chest', 'head', 'armL_upper', 'armR_fore', 'legL_lower', 'footR'];
    names.forEach((name) => {
      expect(character.joints[name], `missing joint ${name}`).toBeTruthy();
    });
    expect(character.root).toBeInstanceOf(THREE.Group);
    expect(character.root.children.length).toBeGreaterThan(0);
  });
});
