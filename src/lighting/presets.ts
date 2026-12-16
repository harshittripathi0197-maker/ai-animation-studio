import * as THREE from 'three';
import type { LightingPresetId, Vec3 } from '../types';

export interface LightConfig {
  color: number;
  intensity: number;
  position: Vec3;
  castShadow?: boolean;
}

export interface LightingPreset {
  id: LightingPresetId;
  label: string;
  background: number;
  fog?: { color: number; near: number; far: number };
  ambient: { color: number; intensity: number };
  hemisphere: { sky: number; ground: number; intensity: number };
  key: LightConfig;
  fill?: LightConfig;
  rim?: LightConfig;
  exposure: number;
  shadows: boolean;
}

export const LIGHTING_PRESETS: Record<LightingPresetId, LightingPreset> = {
  nursery: {
    id: 'nursery',
    label: 'Bright nursery',
    background: 0xbfe9ff,
    fog: { color: 0xd6f2ff, near: 26, far: 70 },
    ambient: { color: 0xffffff, intensity: 1.1 },
    hemisphere: { sky: 0xd9f2ff, ground: 0x9ddc8f, intensity: 1.5 },
    key: { color: 0xfff4d6, intensity: 3.4, position: [8, 14, 9], castShadow: true },
    fill: { color: 0xcfe6ff, intensity: 1.1, position: [-9, 7, -6] },
    exposure: 1.05,
    shadows: true
  },
  indoorSoft: {
    id: 'indoorSoft',
    label: 'Soft indoor',
    background: 0xf4e6d4,
    fog: { color: 0xf4e6d4, near: 14, far: 38 },
    ambient: { color: 0xfff2e0, intensity: 0.9 },
    hemisphere: { sky: 0xffe9cf, ground: 0xd8b795, intensity: 1.2 },
    key: { color: 0xffe0b8, intensity: 2.3, position: [5, 9, 7], castShadow: true },
    fill: { color: 0xffd6a5, intensity: 0.8, position: [-5, 4, -3] },
    exposure: 1.0,
    shadows: true
  },
  sunset: {
    id: 'sunset',
    label: 'Golden sunset',
    background: 0xffb88a,
    fog: { color: 0xffb88a, near: 22, far: 62 },
    ambient: { color: 0xffd9b8, intensity: 0.7 },
    hemisphere: { sky: 0xffb57a, ground: 0x6b4a5a, intensity: 1.0 },
    key: { color: 0xff9e5e, intensity: 3.0, position: [-11, 6, 12], castShadow: true },
    fill: { color: 0x8fa6ff, intensity: 0.9, position: [9, 5, -8] },
    exposure: 1.05,
    shadows: true
  },
  daylight: {
    id: 'daylight',
    label: 'Clear daylight',
    background: 0x9ed7ff,
    fog: { color: 0xcfe9ff, near: 30, far: 80 },
    ambient: { color: 0xffffff, intensity: 0.7 },
    hemisphere: { sky: 0xbcdcff, ground: 0x8a9b6a, intensity: 1.4 },
    key: { color: 0xfffaf0, intensity: 3.2, position: [10, 18, 6], castShadow: true },
    exposure: 1.0,
    shadows: true
  },
  night: {
    id: 'night',
    label: 'Moonlit night',
    background: 0x141c33,
    fog: { color: 0x141c33, near: 16, far: 46 },
    ambient: { color: 0x6d86c9, intensity: 0.5 },
    hemisphere: { sky: 0x2b3b6b, ground: 0x0d1020, intensity: 0.8 },
    key: { color: 0xa9c4ff, intensity: 1.6, position: [-7, 12, -9], castShadow: true },
    fill: { color: 0xffb066, intensity: 0.7, position: [6, 3, 8] },
    exposure: 1.15,
    shadows: true
  },
  cinematic: {
    id: 'cinematic',
    label: 'Cinematic key',
    background: 0x2a3242,
    fog: { color: 0x2a3242, near: 18, far: 52 },
    ambient: { color: 0x9fb2d0, intensity: 0.45 },
    hemisphere: { sky: 0x9fb2d0, ground: 0x1a1f2b, intensity: 0.7 },
    key: { color: 0xffd8a8, intensity: 4.0, position: [-6, 10, 10], castShadow: true },
    fill: { color: 0x6f8bd8, intensity: 1.2, position: [7, 6, -6] },
    rim: { color: 0xffffff, intensity: 1.6, position: [0, 8, -12] },
    exposure: 1.0,
    shadows: true
  },
  fantasy: {
    id: 'fantasy',
    label: 'Fantasy glow',
    background: 0x3b2a5c,
    fog: { color: 0x3b2a5c, near: 20, far: 58 },
    ambient: { color: 0xd7c4ff, intensity: 0.75 },
    hemisphere: { sky: 0x8f6fff, ground: 0x2a2140, intensity: 1.1 },
    key: { color: 0xffe6a8, intensity: 2.6, position: [7, 12, 8], castShadow: true },
    fill: { color: 0x9d7bff, intensity: 1.4, position: [-8, 5, -7] },
    rim: { color: 0x6ff2d0, intensity: 1.2, position: [0, 6, -10] },
    exposure: 1.05,
    shadows: true
  }
};

export interface AppliedLighting {
  group: THREE.Group;
  exposure: number;
  shadows: boolean;
}

/** Builds a lighting rig from a preset. Deterministic: no randomness involved. */
export function applyLighting(preset: LightingPreset, shadowMapSize: number): AppliedLighting {
  const group = new THREE.Group();
  group.name = `lighting:${preset.id}`;

  group.add(new THREE.AmbientLight(preset.ambient.color, preset.ambient.intensity));
  group.add(
    new THREE.HemisphereLight(preset.hemisphere.sky, preset.hemisphere.ground, preset.hemisphere.intensity)
  );

  const add = (config: LightConfig, isKey: boolean) => {
    const light = new THREE.DirectionalLight(config.color, config.intensity);
    light.position.set(...config.position);
    if (config.castShadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(shadowMapSize, shadowMapSize);
      const cam = light.shadow.camera;
      cam.left = -18;
      cam.right = 18;
      cam.top = 18;
      cam.bottom = -18;
      cam.near = 0.5;
      cam.far = 70;
      light.shadow.bias = -0.0008;
      light.shadow.normalBias = 0.02;
    }
    void isKey;
    group.add(light);
    group.add(light.target);
    return light;
  };

  add(preset.key, true);
  if (preset.fill) add(preset.fill, false);
  if (preset.rim) add(preset.rim, false);

  return { group, exposure: preset.exposure, shadows: preset.shadows };
}
