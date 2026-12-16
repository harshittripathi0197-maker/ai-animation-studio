import type {
  AnimationRequest,
  CameraMove,
  CharacterPlacement,
  EnvironmentId,
  LightingPresetId,
  ProjectSpec,
  SceneSpec
} from '../types';
import { SHOT_LIBRARY } from '../camera/CinematicCamera';

/**
 * Offline scene planner.
 *
 * This is the "AI production director without an API key" path: a deterministic
 * natural-language parser that maps a prompt onto existing characters, clips,
 * environments, lighting presets and camera shots. It never invents a new
 * character identity — it can only select from the character registry.
 *
 * A hosted LLM provider can be plugged in through `src/ai/provider.ts`; the output
 * must satisfy the same schema and pass the same validator.
 */

const ENVIRONMENT_KEYWORDS: [RegExp, EnvironmentId][] = [
  [/\b(kamar|bedroom|room|indoor|rumah)\b/i, 'room'],
  [/\b(padang|meadow|field|hill)\b/i, 'meadow'],
  [/\b(garden|taman|park|kebun|outdoor|nature)\b/i, 'garden']
];

const LIGHTING_KEYWORDS: [RegExp, LightingPresetId][] = [
  [/\b(sunset|senja|golden hour|dusk)\b/i, 'sunset'],
  [/\b(night|malam|moon)\b/i, 'night'],
  [/\b(fantasy|magic|magical|sihir)\b/i, 'fantasy'],
  [/\b(cinematic|dramatic|film)\b/i, 'cinematic'],
  [/\b(indoor|kamar|bedroom|room)\b/i, 'indoorSoft'],
  [/\b(daylight|siang|morning|pagi)\b/i, 'daylight']
];

const CLIP_KEYWORDS: [RegExp, string][] = [
  [/\b(danc\w*|dansa|menari|party)\b/i, 'dance'],
  [/\b(wav\w*|hello|hi|salam|lambai)\b/i, 'wave'],
  [/\b(jump\w*|hop\w*|lompat)\b/i, 'jump'],
  [/\b(walk\w*|jalan|berjalan)\b/i, 'walk'],
  [/\b(clapp?\w*|applause|tepuk)\b/i, 'clap'],
  [/\b(point\w*|menunjuk)\b/i, 'point'],
  [/\b(idle|stand\w*|breath\w*|diam)\b/i, 'idle']
];

function pickClip(prompt: string): string {
  for (const [pattern, clipId] of CLIP_KEYWORDS) {
    if (pattern.test(prompt)) return clipId;
  }
  return 'idle';
}

function pickAll<T extends string>(prompt: string, table: [RegExp, T][]): T[] {
  const found = new Set<T>();
  for (const [pattern, value] of table) {
    if (pattern.test(prompt)) found.add(value);
  }
  return [...found];
}

function shot(name: keyof typeof SHOT_LIBRARY | string, position?: [number, number, number], target?: [number, number, number]) {
  const base = SHOT_LIBRARY[name] ?? SHOT_LIBRARY.wide;
  return {
    position: position ?? base.position,
    target: target ?? base.target,
    fov: base.fov
  };
}

export function planFromPrompt(prompt: string, options?: { duration?: number; seed?: number }): ProjectSpec {
  const duration = Math.max(2, Math.min(30, options?.duration ?? 5));
  const lower = prompt.toLowerCase();
  const clipId = pickClip(prompt);

  const environment = pickAll(prompt, ENVIRONMENT_KEYWORDS)[0] ?? 'garden';
  const lighting = pickAll(prompt, LIGHTING_KEYWORDS)[0] ?? (environment === 'room' ? 'indoorSoft' : 'nursery');

  const wantsTwo = /\b(two|2|dua|both|berdua|pair|friends|together)\b/i.test(prompt) || /lumi/i.test(prompt);
  const wantsPip = /\bpip\b/i.test(prompt);
  const characterIds = wantsTwo ? ['pip', 'lumi'] : wantsPip ? ['pip'] : ['pip'];

  const characters: CharacterPlacement[] = characterIds.map((characterId, index) => {
    const facing = characterIds.length > 1 ? (index === 0 ? 0.32 : -0.32) : 0;
    const animation: AnimationRequest = { clipId, speed: clipId === 'walk' ? 0.9 : 1, loop: true };
    if (duration > 6) {
      animation.blendTo = { clipId: clipId === 'dance' ? 'clap' : 'dance', at: duration * 0.6, duration: 1.2 };
    }
    return {
      characterId,
      position: characterIds.length > 1 ? [index === 0 ? -0.62 : 0.62, 0, 0.3] : [0, 0, 0.3],
      rotationY: facing,
      animation,
      lookAt: characterIds.length > 1 ? [index === 0 ? 0.62 : -0.62, 1.05, 0.3] : undefined,
      expression: {
        emotion: clipId === 'dance' || clipId === 'clap' ? 'happy' : 'neutral',
        speaking: duration > 4 ? { from: 1.2, to: Math.max(2, duration * 0.55) } : undefined
      }
    };
  });

  const closeShot = shot(characterIds.length > 1 ? 'two-shot' : 'medium');
  const wide = shot('wide');
  const closer: CameraMove = {
    kind: 'dolly',
    start: 0,
    duration,
    from: wide,
    to: { position: [closeShot.position[0], closeShot.position[1], closeShot.position[2] * 0.82], target: closeShot.target, fov: closeShot.fov },
    easing: 'smooth'
  };

  const camera: CameraMove[] = [closer];
  if (duration >= 8) {
    camera.push({
      kind: 'orbit',
      start: duration * 0.7,
      duration: duration * 0.3,
      from: closer.to ?? wide,
      angle: 0.35,
      easing: 'smooth'
    });
  }

  const scene: SceneSpec = {
    id: 'scene-1',
    title: prompt.slice(0, 60) || 'Untitled scene',
    duration,
    environment: { id: environment, seed: options?.seed ?? 7 },
    lighting: { preset: lighting },
    characters,
    props: [
      { propId: 'toyBall', position: [1.35, 0, 1.1] },
      { propId: 'flowerPot', position: [-1.6, 0, 1.3] }
    ],
    camera,
    audio: []
  };

  if (/dance|party|menari/i.test(lower)) {
    scene.props.push({ propId: 'kite', position: [2.2, 0.6, -0.5] });
  }

  return {
    schemaVersion: 1,
    id: `ai-${Date.now().toString(36)}`,
    title: prompt.slice(0, 70) || 'AI scene',
    description: `Generated from prompt: "${prompt}"`,
    fps: 24,
    scenes: [scene],
    meta: {
      prompt,
      generator: 'offline-planner@1',
      seed: options?.seed ?? 7,
      createdAt: new Date().toISOString()
    }
  };
}
