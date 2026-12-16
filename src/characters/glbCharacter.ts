import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CharacterInstance } from './rig';
import { buildCharacter } from './rig';
import { getManifest, type CharacterManifest } from './dna';
import { requireLoadedGlb } from '../assets/glb';
import { CLIP_DEFINITIONS, getClip } from '../animation/clips';
import {
  CANONICAL_JOINTS,
  captureRestPose,
  retargetClip,
  type RestPose
} from '../animation/retarget';

/**
 * Builds an instance of a hash-verified GLB character.
 *
 * The asset is normalised into the studio's coordinate system:
 *   - Z-up sources are rotated upright
 *   - the character is scaled to `targetHeight` and grounded at y = 0
 *   - the root is centred on x/z so `position` means "feet on the floor"
 *
 * Embedded clips are exposed under project clip ids. When the DNA declares a
 * `boneMap`, every shared procedural clip is retargeted onto this skeleton as
 * well, so `wave`/`dance`/`idle` work on an external asset.
 */

interface SourceRestCache {
  rest: RestPose;
}

let sourceRestCache: SourceRestCache | null = null;

function canonicalSourceRest(): RestPose {
  if (!sourceRestCache) {
    // Build the canonical rig once, only to read its bind pose.
    const rig = buildCharacter(getManifest('pip'));
    rig.root.updateMatrixWorld(true);
    const names = CANONICAL_JOINTS.filter((name) => Boolean(rig.root.getObjectByName(name)));
    sourceRestCache = { rest: captureRestPose(rig.root, names) };
  }
  return sourceRestCache.rest;
}

function captureMappedRest(root: THREE.Object3D, boneMap: Record<string, string>): RestPose {
  root.updateMatrixWorld(true);
  const local = new Map<string, THREE.Quaternion>();
  const world = new Map<string, THREE.Quaternion>();
  for (const [canonical, boneName] of Object.entries(boneMap)) {
    const bone = root.getObjectByName(boneName);
    if (!bone) continue;
    local.set(canonical, bone.quaternion.clone());
    world.set(canonical, bone.getWorldQuaternion(new THREE.Quaternion()));
  }
  return { local, world };
}

function findClip(
  animations: THREE.AnimationClip[],
  name: string,
  characterId: string,
  projectClipId: string
): THREE.AnimationClip {
  const clip =
    animations.find((candidate) => candidate.name === name) ??
    animations.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
  if (!clip) {
    throw new Error(
      `Character "${characterId}" maps "${projectClipId}" to GLB clip "${name}", but the asset only has: ` +
        (animations.map((candidate) => `"${candidate.name}"`).join(', ') || '(none)')
    );
  }
  return clip;
}

const retargetCache = new Map<string, Record<string, THREE.AnimationClip>>();

function retargetedClips(
  targetRoot: THREE.Object3D,
  manifest: CharacterManifest,
  boneMap: Record<string, string>
): Record<string, THREE.AnimationClip> {
  const cached = retargetCache.get(manifest.model.glbPath ?? manifest.id);
  if (cached) return cached;

  const targetRest = captureMappedRest(targetRoot, boneMap);
  const sourceRest = canonicalSourceRest();
  const out: Record<string, THREE.AnimationClip> = {};
  for (const definition of CLIP_DEFINITIONS) {
    const hasMappedBones = definition.channels.some((channel) =>
      /^(hips|spine|chest|head|arm|leg)/.test(channel)
    );
    if (!hasMappedBones) continue;
    out[definition.id] = retargetClip(getClip(definition.id), {
      boneMap,
      sourceRest,
      targetRest,
      name: `${definition.id}@${manifest.id}`
    });
  }
  retargetCache.set(manifest.model.glbPath ?? manifest.id, out);
  return out;
}

export function buildGlbCharacter(manifest: CharacterManifest): CharacterInstance {
  const model = manifest.model;
  if (!model.glbPath) throw new Error(`Character "${manifest.id}" is a GLB model but has no glbPath`);
  const asset = requireLoadedGlb(model.glbPath);

  const inner = cloneSkeleton(asset.scene);
  // glTF is Y-up by spec; files authored Z-up already carry that conversion in
  // their root node (CesiumMan's Z_UP node), so only the optional facing yaw is
  // applied here.
  inner.rotation.order = 'YXZ';
  inner.rotation.y = model.yawOffset ?? 0;
  inner.updateMatrixWorld(true);

  const preScale = new THREE.Box3().setFromObject(inner);
  const sourceHeight = Math.max(0.0001, preScale.max.y - preScale.min.y);
  const targetHeight = model.targetHeight ?? 1.4;
  const scale = targetHeight / sourceHeight;
  inner.scale.setScalar(scale);
  inner.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(inner);
  inner.position.x -= (box.min.x + box.max.x) / 2;
  inner.position.z -= (box.min.z + box.max.z) / 2;
  inner.position.y -= box.min.y;

  const root = new THREE.Group();
  root.name = `character:${manifest.id}`;
  root.add(inner);

  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const bones = new Map<string, THREE.Object3D>();

  inner.traverse((child) => {
    if ((child as THREE.Bone).isBone) bones.set(child.name, child);
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      child.frustumCulled = false;
      if (child.geometry) geometries.push(child.geometry);
      const material = child.material;
      if (Array.isArray(material)) materials.push(...material);
      else if (material) materials.push(material);
    }
  });

  const joints: Record<string, THREE.Object3D> = {};
  for (const [canonical, boneName] of Object.entries(model.boneMap ?? {})) {
    const bone = bones.get(boneName) ?? inner.getObjectByName(boneName);
    if (bone) joints[canonical] = bone;
  }
  // Expose every bone too, so diagnostics can inspect the skeleton.
  bones.forEach((bone, name) => {
    if (!joints[name]) joints[name] = bone;
  });

  const embeddedClips: Record<string, THREE.AnimationClip> = {};
  for (const [projectClipId, glbName] of Object.entries(model.embeddedClips ?? {})) {
    embeddedClips[projectClipId] = findClip(asset.animations, glbName, manifest.id, projectClipId);
  }
  if (model.boneMap) {
    Object.assign(embeddedClips, retargetedClips(inner, manifest, model.boneMap));
  }

  const mixer = new THREE.AnimationMixer(root);

  return {
    manifest,
    kind: 'glb',
    root,
    mixer,
    joints,
    embeddedClips,
    materials,
    geometries,
    height: targetHeight,
    asset: { path: asset.path, sha256: asset.sha256, bytes: asset.bytes }
  };
}
