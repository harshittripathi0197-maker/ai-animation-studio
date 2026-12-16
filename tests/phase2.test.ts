import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildCharacter } from '../src/characters/rig';
import { buildManifest, getManifest } from '../src/characters/dna';
import {
  CANONICAL_JOINTS,
  CESIUM_MAN_BONE_MAP,
  captureMappedRest,
  captureRestPose,
  retargetClip,
  type BoneMap
} from '../src/animation/retarget';
import {
  buildPhonemeTrack,
  planVisemes,
  sampleVisemes
} from '../src/animation/visemes';
import { validateProject } from '../src/scenes/validate';
import type { ProjectSpec } from '../src/types';

function project(name: string): ProjectSpec {
  return JSON.parse(readFileSync(`public/projects/${name}.json`, 'utf8')) as ProjectSpec;
}

function findMorphedMesh(root: THREE.Object3D, morphName: string): THREE.Mesh {
  let found: THREE.Mesh | null = null;
  root.traverse((child) => {
    if (found || !(child instanceof THREE.Mesh)) return;
    if (child.morphTargetDictionary && morphName in child.morphTargetDictionary) found = child;
  });
  if (!found) throw new Error(`No mesh with morph target "${morphName}"`);
  return found;
}

describe('text → viseme track', () => {
  it('is deterministic and produces mouth shapes from text', () => {
    const plan = planVisemes('Hello studio');
    expect(plan.length).toBeGreaterThan(4);
    expect(plan.map((entry) => entry.viseme).join(' ')).toBe(planVisemes('Hello studio').map((e) => e.viseme).join(' '));
    expect(plan.some((entry) => entry.viseme === 'L')).toBe(true);
    expect(plan.some((entry) => entry.viseme === 'OH')).toBe(true);
  });

  it('fits the track exactly into the requested window', () => {
    const track = buildPhonemeTrack('Welcome to the animation studio', 0.4, 3.2);
    expect(track.length).toBeGreaterThan(5);
    expect(track[0].start).toBeCloseTo(0.4, 6);
    expect(track[track.length - 1].end).toBeCloseTo(3.2, 6);
    for (let i = 1; i < track.length; i++) {
      expect(track[i].start).toBeCloseTo(track[i - 1].end, 6);
    }
  });

  it('returns no track for an empty window', () => {
    expect(buildPhonemeTrack('Hello', 2, 2)).toEqual([]);
    expect(sampleVisemes([], 1)).toEqual({});
  });

  it('normalises sampled weights and opens the mouth on a vowel', () => {
    const track = buildPhonemeTrack('aaa', 0, 1);
    const weights = sampleVisemes(track, 0.5);
    const total = Object.values(weights).reduce((sum, value) => sum + (value ?? 0), 0);
    expect(total).toBeCloseTo(1, 5);
    expect(weights.AA ?? 0).toBeGreaterThan(0.5);
  });
});

describe('morph-target face', () => {
  it('builds mouth, eyelid and brow morph targets', () => {
    const pip = buildCharacter(getManifest('pip'));
    const mouth = findMorphedMesh(pip.root, 'jawOpen');
    expect(Object.keys(mouth.morphTargetDictionary ?? {}).sort()).toEqual(
      ['jawOpen', 'press', 'pucker', 'smile'].sort()
    );
    expect(mouth.geometry.morphAttributes.normal).toBeDefined();
    expect(mouth.geometry.morphAttributes.normal?.length).toBe(4);

    expect(findMorphedMesh(pip.root, 'close')).toBeTruthy();
    expect(findMorphedMesh(pip.root, 'raise')).toBeTruthy();
  });

  it('drives jawOpen from viseme weights, not from a clock', () => {
    const pip = buildCharacter(getManifest('pip'));
    const mouth = findMorphedMesh(pip.root, 'jawOpen');
    const index = mouth.morphTargetDictionary!.jawOpen;

    pip.face!.seek(1.25, {
      emotion: 'neutral',
      talking: false,
      visemes: { AA: 1 },
      head: pip.joints.head
    });
    const open = mouth.morphTargetInfluences![index];
    expect(open).toBeGreaterThan(0.8);

    pip.face!.seek(1.25, {
      emotion: 'neutral',
      talking: false,
      visemes: { MM: 1 },
      head: pip.joints.head
    });
    expect(mouth.morphTargetInfluences![index]).toBeLessThan(0.05);
  });
});

describe('retargeting', () => {
  function twoBoneRig(
    nameA: string,
    nameB: string,
    rotationA?: THREE.Euler,
    rotationB?: THREE.Euler,
    childPosition: [number, number, number] = [0, 1, 0]
  ) {
    const root = new THREE.Object3D();
    const a = new THREE.Object3D();
    a.name = nameA;
    if (rotationA) a.quaternion.setFromEuler(rotationA);
    root.add(a);
    const b = new THREE.Object3D();
    b.name = nameB;
    b.position.set(...childPosition);
    if (rotationB) b.quaternion.setFromEuler(rotationB);
    a.add(b);
    root.updateMatrixWorld(true);
    return { root, a, b };
  }

  it('preserves the world-space rotation delta on a differently oriented skeleton', () => {
    const source = twoBoneRig('A', 'B');
    // Twist about the bone's own axis: the limb still points +Y, so direction
    // alignment is the identity and the world-space delta must match exactly.
    const target = twoBoneRig(
      'tA',
      'tB',
      new THREE.Euler(0, 1.2, 0, 'XYZ'),
      new THREE.Euler(0.35, 0.15, -0.4, 'XYZ')
    );

    const boneMap: BoneMap = { A: 'tA', B: 'tB' };
    const sourceRest = captureRestPose(source.root, ['A', 'B']);
    const targetRest = captureMappedRest(target.root, boneMap);

    const key = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 1.1, 0, 'XYZ'));
    const clip = new THREE.AnimationClip('wave', 1, [
      new THREE.QuaternionKeyframeTrack('A.quaternion', [0, 1], [
        ...new THREE.Quaternion().toArray(),
        ...key.toArray()
      ])
    ]);

    const retargeted = retargetClip(clip, {
      boneMap,
      sourceRest,
      targetRest,
      name: 'wave@target'
    });
    expect(retargeted.tracks.map((track) => track.name)).toEqual(['tA.quaternion']);

    const track = retargeted.tracks.find((candidate) => candidate.name === 'tA.quaternion')!;
    const values = track.values as Float32Array;
    target.a.quaternion.fromArray(values, 4).normalize();
    target.root.updateMatrixWorld(true);

    // Applying the retargeted track must reproduce the source's world-space delta:
    // targetWorld = key * targetRestWorld.
    const actualWorld = target.a.getWorldQuaternion(new THREE.Quaternion());
    const expectedWorld = key.clone().multiply(targetRest.world.get('A')!);
    expect(actualWorld.angleTo(expectedWorld)).toBeLessThan(1e-4);

    // Rest is not the output — the clip actually moved the joint.
    expect(actualWorld.angleTo(targetRest.world.get('A')!)).toBeGreaterThan(0.9);
  });

  it('aims the limb where the source limb points when rest poses differ', () => {
    // Source child points +Y (arm down); target child points +X (A-pose out).
    const source = twoBoneRig('A', 'B');
    const target = twoBoneRig('tA', 'tB', undefined, undefined, [1, 0, 0]);
    const sourceRest = captureRestPose(source.root, ['A', 'B']);
    const targetRest = captureMappedRest(target.root, { A: 'tA', B: 'tB' });

    // Rotate the source limb +90° about Z: its direction goes from +Y to -X.
    const key = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2, 'XYZ'));
    const clip = new THREE.AnimationClip('aim', 1, [
      new THREE.QuaternionKeyframeTrack('A.quaternion', [0, 1], [
        ...new THREE.Quaternion().toArray(),
        ...key.toArray()
      ])
    ]);

    const retargeted = retargetClip(clip, {
      boneMap: { A: 'tA' },
      sourceRest,
      targetRest
    });
    const values = retargeted.tracks[0].values as Float32Array;
    target.a.quaternion.fromArray(values, 4).normalize();
    target.root.updateMatrixWorld(true);

    // The target rest pointed +X; after the +90° source swing it must point +Y,
    // which is where the aligned source direction ends up.
    const direction = target.b
      .getWorldPosition(new THREE.Vector3())
      .sub(target.a.getWorldPosition(new THREE.Vector3()))
      .normalize();
    expect(direction.x).toBeCloseTo(0, 4);
    expect(direction.y).toBeCloseTo(1, 4);
    expect(direction.z).toBeCloseTo(0, 4);
  });

  it('is deterministic and drops bones missing from the map', () => {
    const source = twoBoneRig('A', 'B');
    const target = twoBoneRig('tA', 'tB');
    const sourceRest = captureRestPose(source.root, ['A', 'B']);
    const targetRest = captureMappedRest(target.root, { A: 'tA', B: 'tB' });
    const clip = new THREE.AnimationClip('clip', 1, [
      new THREE.QuaternionKeyframeTrack('A.quaternion', [0, 1], [0, 0, 0, 1, 0.1, 0.2, 0.3, 0.9]),
      new THREE.VectorKeyframeTrack('B.position', [0, 1], [0, 0, 0, 0, 1, 0])
    ]);

    const first = retargetClip(clip, { boneMap: { A: 'tA' }, sourceRest, targetRest });
    const second = retargetClip(clip, { boneMap: { A: 'tA' }, sourceRest, targetRest });
    expect(first.tracks.map((track) => track.name)).toEqual(['tA.quaternion']);
    expect(Array.from(first.tracks[0].values as Float32Array)).toEqual(
      Array.from(second.tracks[0].values as Float32Array)
    );
  });

  it('maps CesiumMan shoulders, elbows and hands — not elbows and wrists', () => {
    const map = getManifest('cesium').model.boneMap!;
    expect(map).toEqual(CESIUM_MAN_BONE_MAP);
    expect(new Set(Object.values(map)).size).toBe(Object.values(map).length);
    expect(map.armR_upper).toBe('Skeleton_arm_joint_R');
    expect(map.armR_fore).toBe('Skeleton_arm_joint_R__2_');
    expect(map.handR).toBe('Skeleton_arm_joint_R__3_');
    expect(map.armL_upper).toBe('Skeleton_arm_joint_L__4_');
    for (const joint of [
      'hips',
      'spine',
      'chest',
      'neck',
      'head',
      'handL',
      'handR',
      'legL_lower',
      'footR'
    ]) {
      expect(map[joint], `missing mapping for ${joint}`).toBeTruthy();
    }
  });

  it('exposes a canonical joint list shared by every procedural rig', () => {
    const pip = buildCharacter(getManifest('pip'));
    for (const joint of CANONICAL_JOINTS) {
      expect(pip.joints[joint], `missing joint ${joint}`).toBeTruthy();
    }
  });
});

describe('asset registry', () => {
  const manifest = JSON.parse(readFileSync('public/assets/manifest.json', 'utf8')) as {
    schemaVersion: 1;
    assets: { path: string; bytes: number; sha256: string }[];
  };

  it('lists every bundled asset with a matching size and digest', () => {
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.assets.length).toBeGreaterThanOrEqual(2);
    for (const asset of manifest.assets) {
      const bytes = readFileSync(`public/${asset.path}`);
      expect(bytes.length, asset.path).toBe(asset.bytes);
      expect(createHash('sha256').update(bytes).digest('hex'), asset.path).toBe(asset.sha256);
    }
  });

  it('pins the GLB characters in DNA to the manifest digest', () => {
    for (const id of ['fox', 'cesium']) {
      const dna = getManifest(id);
      expect(dna.model.kind).toBe('glb');
      const entry = manifest.assets.find((asset) => asset.path === dna.model.glbPath);
      expect(entry, `${id} GLB is not registered`).toBeTruthy();
      expect(dna.model.assetSha256).toBe(entry!.sha256);
    }
  });

  it('gives GLB characters stable identities that differ from procedural ones', () => {
    expect(buildManifest(getManifest('fox')).identityHash).toBe(
      buildManifest(getManifest('fox')).identityHash
    );
    expect(getManifest('fox').identityHash).not.toBe(getManifest('cesium').identityHash);
    expect(getManifest('fox').assetHash).toBe(getManifest('fox').model.assetSha256);
  });
});

describe('phase 2 projects', () => {
  it('validates the showcase project with per-character clip sets', () => {
    const showcase = project('phase2-showcase');
    const result = validateProject(showcase);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);

    const ids = showcase.scenes.flatMap((scene) => scene.characters.map((c) => c.characterId));
    expect(new Set(ids)).toEqual(new Set(['pip', 'cesium', 'fox']));
  });

  it('rejects a shared clip on a GLB character without a bone map', () => {
    const showcase = project('phase2-showcase');
    const foxScene = showcase.scenes.find((scene) => scene.characters[0].characterId === 'fox')!;
    foxScene.characters[0].animation.clipId = 'dance';
    const result = validateProject(showcase);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/dance.*not available on "fox"/);
  });

  it('keeps the identity triptych framed identically across environments', () => {
    const triptych = project('identity-triptych');
    expect(validateProject(triptych).ok).toBe(true);
    const frames = triptych.scenes.map((scene) => ({
      environment: scene.environment.id,
      camera: scene.camera,
      characters: scene.characters
    }));
    expect(frames.map((frame) => frame.environment)).toEqual(['garden', 'room', 'meadow']);
    expect(new Set(frames.map((frame) => JSON.stringify(frame.camera))).size).toBe(1);
    expect(new Set(frames.map((frame) => JSON.stringify(frame.characters))).size).toBe(1);
  });
});
