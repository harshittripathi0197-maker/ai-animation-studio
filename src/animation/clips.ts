import * as THREE from 'three';
import type { Vec3 } from '../types';

/**
 * Reusable animation library.
 *
 * Clips are authored once, against the shared joint naming convention used by
 * every character rig, so the same clip can be retargeted to any compatible
 * character. Times are in seconds; every loop starts and ends on the same pose.
 */

const EULER_ORDER = 'XYZ';

function quatTrack(path: string, times: number[], eulerKeys: Vec3[]): THREE.QuaternionKeyframeTrack {
  if (times.length !== eulerKeys.length) {
    throw new Error(`quatTrack(${path}): ${times.length} times vs ${eulerKeys.length} poses`);
  }
  const values = new Float32Array(times.length * 4);
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  eulerKeys.forEach((key, index) => {
    euler.set(key[0], key[1], key[2], EULER_ORDER);
    quat.setFromEuler(euler);
    quat.toArray(values, index * 4);
  });
  return new THREE.QuaternionKeyframeTrack(path, times, values);
}

function posTrack(path: string, times: number[], keys: Vec3[]): THREE.VectorKeyframeTrack {
  const values = new Float32Array(times.length * 3);
  keys.forEach((key, index) => {
    values[index * 3] = key[0];
    values[index * 3 + 1] = key[1];
    values[index * 3 + 2] = key[2];
  });
  return new THREE.VectorKeyframeTrack(path, times, values);
}

export interface ClipDefinition {
  id: string;
  label: string;
  duration: number;
  loop: boolean;
  /** Advisory: which body channels this clip drives (UI + future blending weights). */
  channels: string[];
  build: () => THREE.AnimationClip;
}

export const CLIP_DEFINITIONS: ClipDefinition[] = [
  {
    id: 'idle',
    label: 'Idle breathing',
    duration: 4,
    loop: true,
    channels: ['hips', 'spine', 'chest', 'head', 'arms'],
    build: () =>
      new THREE.AnimationClip('idle', 4, [
        posTrack('hips.position', [0, 1, 2, 3, 4], [
          [0, 0, 0],
          [0, 0.014, 0],
          [0, 0, 0],
          [0, 0.012, 0],
          [0, 0, 0]
        ]),
        quatTrack('spine.quaternion', [0, 1, 2, 3, 4], [
          [0.02, 0, 0],
          [0.035, 0.03, 0],
          [0.02, 0, 0],
          [0.035, -0.03, 0],
          [0.02, 0, 0]
        ]),
        quatTrack('chest.quaternion', [0, 1, 2, 3, 4], [
          [0, 0, 0],
          [-0.02, 0.05, 0],
          [0, 0, 0],
          [-0.02, -0.05, 0],
          [0, 0, 0]
        ]),
        quatTrack('head.quaternion', [0, 1, 2, 3, 4], [
          [0.02, 0, 0.02],
          [-0.02, 0.1, -0.02],
          [0.02, 0, 0.02],
          [-0.02, -0.1, -0.02],
          [0.02, 0, 0.02]
        ]),
        quatTrack('armL_upper.quaternion', [0, 2, 4], [
          [0, 0, 0.14],
          [0, 0, 0.2],
          [0, 0, 0.14]
        ]),
        quatTrack('armR_upper.quaternion', [0, 2, 4], [
          [0, 0, -0.14],
          [0, 0, -0.2],
          [0, 0, -0.14]
        ])
      ])
  },
  {
    id: 'wave',
    label: 'Wave hello',
    duration: 3,
    loop: true,
    channels: ['armR', 'head', 'spine'],
    build: () =>
      new THREE.AnimationClip('wave', 3, [
        quatTrack('armR_upper.quaternion', [0, 0.55, 0.9, 1.5, 2.1, 2.6, 3], [
          [0, 0, -0.14],
          [0, 0, -2.35],
          [0, 0, -2.3],
          [0, 0, -2.45],
          [0, 0, -2.3],
          [0, 0, -2.45],
          [0, 0, -0.14]
        ]),
        quatTrack('armR_fore.quaternion', [0, 0.6, 1.2, 1.8, 2.4, 3], [
          [0, 0, 0.1],
          [0, 0, 0.55],
          [0, 0, 0.1],
          [0, 0, 0.55],
          [0, 0, 0.1],
          [0, 0, 0.1]
        ]),
        quatTrack('head.quaternion', [0, 1.5, 3], [
          [0, 0, 0.06],
          [-0.05, -0.16, -0.04],
          [0, 0, 0.06]
        ]),
        quatTrack('spine.quaternion', [0, 1.5, 3], [
          [0, 0, 0],
          [0, 0.05, -0.05],
          [0, 0, 0]
        ])
      ])
  },
  {
    id: 'dance',
    label: 'Happy dance',
    duration: 4,
    loop: true,
    channels: ['hips', 'spine', 'arms', 'legs', 'head'],
    build: () =>
      new THREE.AnimationClip('dance', 4, [
        posTrack('hips.position', [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], [
          [0, 0, 0],
          [0.03, 0.06, 0],
          [0, 0, 0],
          [-0.03, 0.06, 0],
          [0, 0, 0],
          [0.03, 0.06, 0],
          [0, 0, 0],
          [-0.03, 0.06, 0],
          [0, 0, 0]
        ]),
        quatTrack('hips.quaternion', [0, 1, 2, 3, 4], [
          [0, 0, 0],
          [0, 0.22, 0.06],
          [0, 0, 0],
          [0, -0.22, -0.06],
          [0, 0, 0]
        ]),
        quatTrack('spine.quaternion', [0, 1, 2, 3, 4], [
          [0.04, 0, 0],
          [0.02, -0.1, 0.08],
          [0.04, 0, 0],
          [0.02, 0.1, -0.08],
          [0.04, 0, 0]
        ]),
        quatTrack('head.quaternion', [0, 1, 2, 3, 4], [
          [0, 0, 0.08],
          [-0.08, -0.18, -0.1],
          [0.04, 0, 0.08],
          [-0.08, 0.18, -0.1],
          [0, 0, 0.08]
        ]),
        quatTrack('armL_upper.quaternion', [0, 1, 2, 3, 4], [
          [0, 0, 1.5],
          [-0.3, 0, 0.35],
          [0, 0, 1.5],
          [-0.2, 0, 0.5],
          [0, 0, 1.5]
        ]),
        quatTrack('armR_upper.quaternion', [0, 1, 2, 3, 4], [
          [0, 0, -0.4],
          [-0.2, 0, -1.5],
          [0, 0, -0.4],
          [-0.3, 0, -1.5],
          [0, 0, -0.4]
        ]),
        quatTrack('armL_fore.quaternion', [0, 1, 2, 3, 4], [
          [0, 0, -0.5],
          [0, 0, -0.15],
          [0, 0, -0.5],
          [0, 0, -0.2],
          [0, 0, -0.5]
        ]),
        quatTrack('armR_fore.quaternion', [0, 1, 2, 3, 4], [
          [0, 0, 0.2],
          [0, 0, 0.5],
          [0, 0, 0.2],
          [0, 0, 0.5],
          [0, 0, 0.2]
        ]),
        quatTrack('legL_lower.quaternion', [0, 1, 2, 3, 4], [
          [0, 0, 0],
          [-0.45, 0, 0],
          [0, 0, 0],
          [-0.15, 0, 0],
          [0, 0, 0]
        ]),
        quatTrack('legR_lower.quaternion', [0, 1, 2, 3, 4], [
          [0, 0, 0],
          [-0.15, 0, 0],
          [0, 0, 0],
          [-0.45, 0, 0],
          [0, 0, 0]
        ])
      ])
  },
  {
    id: 'walk',
    label: 'Walk cycle',
    duration: 2,
    loop: true,
    channels: ['hips', 'legs', 'arms', 'spine'],
    build: () =>
      new THREE.AnimationClip('walk', 2, [
        posTrack('hips.position', [0, 0.5, 1, 1.5, 2], [
          [0, 0, 0],
          [0, 0.04, 0],
          [0, 0, 0],
          [0, 0.04, 0],
          [0, 0, 0]
        ]),
        quatTrack('legL_upper.quaternion', [0, 0.5, 1, 1.5, 2], [
          [0.5, 0, 0],
          [0.05, 0, 0],
          [-0.45, 0, 0],
          [0.05, 0, 0],
          [0.5, 0, 0]
        ]),
        quatTrack('legR_upper.quaternion', [0, 0.5, 1, 1.5, 2], [
          [-0.45, 0, 0],
          [0.05, 0, 0],
          [0.5, 0, 0],
          [0.05, 0, 0],
          [-0.45, 0, 0]
        ]),
        quatTrack('legL_lower.quaternion', [0, 0.5, 1, 1.5, 2], [
          [0.1, 0, 0],
          [-0.5, 0, 0],
          [0.05, 0, 0],
          [-0.25, 0, 0],
          [0.1, 0, 0]
        ]),
        quatTrack('legR_lower.quaternion', [0, 0.5, 1, 1.5, 2], [
          [0.05, 0, 0],
          [-0.25, 0, 0],
          [0.1, 0, 0],
          [-0.5, 0, 0],
          [0.05, 0, 0]
        ]),
        quatTrack('armL_upper.quaternion', [0, 0.5, 1, 1.5, 2], [
          [-0.45, 0, 0.14],
          [0, 0, 0.14],
          [0.45, 0, 0.14],
          [0, 0, 0.14],
          [-0.45, 0, 0.14]
        ]),
        quatTrack('armR_upper.quaternion', [0, 0.5, 1, 1.5, 2], [
          [0.45, 0, -0.14],
          [0, 0, -0.14],
          [-0.45, 0, -0.14],
          [0, 0, -0.14],
          [0.45, 0, -0.14]
        ]),
        quatTrack('spine.quaternion', [0, 0.5, 1, 1.5, 2], [
          [0.03, 0.06, 0],
          [0.03, 0, 0],
          [0.03, -0.06, 0],
          [0.03, 0, 0],
          [0.03, 0.06, 0]
        ])
      ])
  },
  {
    id: 'jump',
    label: 'Jump',
    duration: 1.6,
    loop: true,
    channels: ['hips', 'legs', 'arms'],
    build: () =>
      new THREE.AnimationClip('jump', 1.6, [
        posTrack('hips.position', [0, 0.25, 0.55, 0.9, 1.2, 1.6], [
          [0, 0, 0],
          [0, -0.1, 0],
          [0, 0.32, 0],
          [0, 0.52, 0],
          [0, -0.06, 0],
          [0, 0, 0]
        ]),
        quatTrack('legL_upper.quaternion', [0, 0.25, 0.55, 0.9, 1.2, 1.6], [
          [0, 0, 0],
          [-0.5, 0, 0],
          [0.35, 0, 0],
          [-0.25, 0, 0],
          [-0.55, 0, 0],
          [0, 0, 0]
        ]),
        quatTrack('legR_upper.quaternion', [0, 0.25, 0.55, 0.9, 1.2, 1.6], [
          [0, 0, 0],
          [-0.5, 0, 0],
          [0.35, 0, 0],
          [-0.25, 0, 0],
          [-0.55, 0, 0],
          [0, 0, 0]
        ]),
        quatTrack('legL_lower.quaternion', [0, 0.25, 0.55, 0.9, 1.2, 1.6], [
          [0, 0, 0],
          [-0.7, 0, 0],
          [-0.2, 0, 0],
          [-0.9, 0, 0],
          [-0.7, 0, 0],
          [0, 0, 0]
        ]),
        quatTrack('legR_lower.quaternion', [0, 0.25, 0.55, 0.9, 1.2, 1.6], [
          [0, 0, 0],
          [-0.7, 0, 0],
          [-0.2, 0, 0],
          [-0.9, 0, 0],
          [-0.7, 0, 0],
          [0, 0, 0]
        ]),
        quatTrack('armL_upper.quaternion', [0, 0.25, 0.55, 0.9, 1.2, 1.6], [
          [0, 0, 0.14],
          [0.4, 0, 0.2],
          [-2.2, 0, 0.4],
          [-2.5, 0, 0.6],
          [-0.2, 0, 0.2],
          [0, 0, 0.14]
        ]),
        quatTrack('armR_upper.quaternion', [0, 0.25, 0.55, 0.9, 1.2, 1.6], [
          [0, 0, -0.14],
          [0.4, 0, -0.2],
          [-2.2, 0, -0.4],
          [-2.5, 0, -0.6],
          [-0.2, 0, -0.2],
          [0, 0, -0.14]
        ])
      ])
  },
  {
    id: 'clap',
    label: 'Clap along',
    duration: 2.4,
    loop: true,
    channels: ['arms', 'chest', 'head'],
    build: () =>
      new THREE.AnimationClip('clap', 2.4, [
        quatTrack('armL_upper.quaternion', [0, 0.4, 0.8, 1.2, 1.6, 2, 2.4], [
          [-1.1, 0, 0.55],
          [-1.15, 0, 0.2],
          [-1.1, 0, 0.55],
          [-1.15, 0, 0.2],
          [-1.1, 0, 0.55],
          [-1.15, 0, 0.2],
          [-1.1, 0, 0.55]
        ]),
        quatTrack('armR_upper.quaternion', [0, 0.4, 0.8, 1.2, 1.6, 2, 2.4], [
          [-1.1, 0, -0.55],
          [-1.15, 0, -0.2],
          [-1.1, 0, -0.55],
          [-1.15, 0, -0.2],
          [-1.1, 0, -0.55],
          [-1.15, 0, -0.2],
          [-1.1, 0, -0.55]
        ]),
        quatTrack('chest.quaternion', [0, 0.8, 1.6, 2.4], [
          [0, 0, 0],
          [0.05, 0.06, 0],
          [0, 0, 0],
          [0.05, -0.06, 0]
        ]),
        quatTrack('head.quaternion', [0, 0.8, 1.6, 2.4], [
          [0, 0, 0],
          [0.06, 0.1, 0.03],
          [0, 0, 0],
          [0.06, -0.1, -0.03]
        ])
      ])
  },
  {
    id: 'point',
    label: 'Point ahead',
    duration: 2,
    loop: true,
    channels: ['armR', 'chest', 'head'],
    build: () =>
      new THREE.AnimationClip('point', 2, [
        quatTrack('armR_upper.quaternion', [0, 0.6, 1.4, 2], [
          [0, 0, -0.14],
          [-1.6, 0, -0.5],
          [-1.62, 0, -0.5],
          [0, 0, -0.14]
        ]),
        quatTrack('armR_fore.quaternion', [0, 0.6, 1.4, 2], [
          [0, 0, 0.1],
          [0, 0, 0.05],
          [0, 0, 0.05],
          [0, 0, 0.1]
        ]),
        quatTrack('chest.quaternion', [0, 0.6, 1.4, 2], [
          [0, 0, 0],
          [0.03, -0.1, 0],
          [0.03, -0.1, 0],
          [0, 0, 0]
        ]),
        quatTrack('head.quaternion', [0, 0.6, 1.4, 2], [
          [0, 0, 0],
          [-0.06, -0.14, 0],
          [-0.06, -0.14, 0],
          [0, 0, 0]
        ])
      ])
  }
];

const clipCache = new Map<string, THREE.AnimationClip>();

export function getClip(clipId: string): THREE.AnimationClip {
  const definition = CLIP_DEFINITIONS.find((clip) => clip.id === clipId);
  if (!definition) {
    throw new Error(
      `Unknown animation clip "${clipId}". Available: ${CLIP_DEFINITIONS.map((c) => c.id).join(', ')}`
    );
  }
  const cached = clipCache.get(clipId);
  if (cached) return cached;
  const clip = definition.build();
  clipCache.set(clipId, clip);
  return clip;
}

export function clipDuration(clipId: string): number {
  const definition = CLIP_DEFINITIONS.find((clip) => clip.id === clipId);
  if (!definition) throw new Error(`Unknown animation clip "${clipId}"`);
  return definition.duration;
}

export function listClips(): { id: string; label: string; duration: number; loop: boolean }[] {
  return CLIP_DEFINITIONS.map(({ id, label, duration, loop }) => ({ id, label, duration, loop }));
}
