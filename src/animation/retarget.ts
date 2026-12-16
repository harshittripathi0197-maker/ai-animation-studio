import * as THREE from 'three';

/**
 * Bone-map animation retargeting.
 *
 * Takes a clip authored for a source skeleton (the procedural rig's canonical
 * joint names) and rewrites its rotation tracks onto a target skeleton, using a
 * name map plus rest-pose compensation in world space:
 *
 *   deltaLocal  = inverse(qSourceRestLocal) * qSourceKey
 *   deltaWorld  = qSourceRestWorld * deltaLocal * inverse(qSourceRestWorld)
 *   qTargetLocal = qTargetRestLocal * inverse(qTargetRestWorld) * deltaWorld * qTargetRestWorld
 *
 * This preserves the *world-space* rotation of each joint, which is what makes
 * a humanoid wave look like a wave on a differently oriented skeleton.
 *
 * Honest limits: rotation tracks only. Translation/scale (root motion, foot
 * placement) and IK correction are not retargeted, so feet may slide.
 */

export interface RestPose {
  /** Canonical joint name → local rest quaternion. */
  local: Map<string, THREE.Quaternion>;
  /** Canonical joint name → world rest quaternion. */
  world: Map<string, THREE.Quaternion>;
}

export type BoneMap = Record<string, string>;

/** Capture both local and world rest rotations for the bones under `root`. */
export function captureRestPose(root: THREE.Object3D, jointNames: string[]): RestPose {
  root.updateMatrixWorld(true);
  const local = new Map<string, THREE.Quaternion>();
  const world = new Map<string, THREE.Quaternion>();
  for (const name of jointNames) {
    const bone = root.getObjectByName(name);
    if (!bone) {
      throw new Error(`captureRestPose: bone "${name}" not found under ${root.name || root.uuid}`);
    }
    local.set(name, bone.quaternion.clone());
    world.set(name, bone.getWorldQuaternion(new THREE.Quaternion()));
  }
  return { local, world };
}

/** Read `name.quaternion` tracks out of a clip and produce a retargeted clip. */
export function retargetClip(
  clip: THREE.AnimationClip,
  options: {
    boneMap: BoneMap;
    sourceRest: RestPose;
    targetRest: RestPose;
    name?: string;
  }
): THREE.AnimationClip {
  const { boneMap, sourceRest, targetRest } = options;
  const tracks: THREE.KeyframeTrack[] = [];

  for (const track of clip.tracks) {
    const match = /^([^.]+)\.quaternion$/.exec(track.name);
    if (!match) continue;
    const sourceBone = match[1];
    const targetBone = boneMap[sourceBone];
    if (!targetBone) continue;

    const sourceRestLocal = sourceRest.local.get(sourceBone);
    const sourceRestWorld = sourceRest.world.get(sourceBone);
    // The target rest pose is keyed by canonical name (captureMappedRest), not by
    // the target bone name, so both sides of the map agree on the joint.
    const targetRestLocal = targetRest.local.get(sourceBone);
    const targetRestWorld = targetRest.world.get(sourceBone);
    if (!sourceRestLocal || !sourceRestWorld || !targetRestLocal || !targetRestWorld) continue;

    const times = Array.from(track.times);
    const values = new Float32Array(times.length * 4);
    const sourceKey = new THREE.Quaternion();
    const targetKey = new THREE.Quaternion();
    const inverse = new THREE.Quaternion();

    const sourceRestLocalInverse = sourceRestLocal.clone().invert();
    const sourceRestWorldInverse = sourceRestWorld.clone().invert();
    const targetRestWorldInverse = targetRestWorld.clone().invert();

    for (let i = 0; i < times.length; i++) {
      sourceKey.fromArray(track.values as ArrayLike<number>, i * 4).normalize();
      // deltaLocal = inv(srcRestLocal) * key
      inverse.copy(sourceRestLocalInverse).multiply(sourceKey);
      // deltaWorld = srcRestWorld * deltaLocal * inv(srcRestWorld)
      targetKey.copy(sourceRestWorld).multiply(inverse).multiply(sourceRestWorldInverse);
      // qTarget = targetRestLocal * (inv(tgtRestWorld) * deltaWorld * tgtRestWorld)
      inverse.copy(targetRestWorldInverse).multiply(targetKey).multiply(targetRestWorld);
      targetKey.copy(targetRestLocal).multiply(inverse).normalize();
      targetKey.toArray(values, i * 4);
    }

    tracks.push(
      new THREE.QuaternionKeyframeTrack(`${targetBone}.quaternion`, times, values)
    );
  }

  const retargeted = new THREE.AnimationClip(
    options.name ?? `${clip.name}@retargeted`,
    clip.duration,
    tracks
  );
  retargeted.blendMode = clip.blendMode;
  return retargeted;
}

/** Standard humanoid map used by the bundled CesiumMan demo character. */
export const CESIUM_MAN_BONE_MAP: BoneMap = {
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
};

export const CANONICAL_JOINTS = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'armL_upper',
  'armL_fore',
  'handL',
  'armR_upper',
  'armR_fore',
  'handR',
  'legL_upper',
  'legL_lower',
  'footL',
  'legR_upper',
  'legR_lower',
  'footR'
] as const;
