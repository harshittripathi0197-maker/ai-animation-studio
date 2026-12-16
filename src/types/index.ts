/**
 * Core data types for the studio.
 *
 * Everything that influences a rendered frame lives in these structures:
 * a project owns scenes, a scene owns characters/props/environment/lighting/camera,
 * and the timeline resolves an absolute timestamp into an executable scene state.
 */

export type Vec3 = [number, number, number];

export type LightingPresetId =
  | 'nursery'
  | 'indoorSoft'
  | 'sunset'
  | 'daylight'
  | 'night'
  | 'cinematic'
  | 'fantasy';

export type EnvironmentId = 'garden' | 'meadow' | 'room' | 'forest' | 'beach' | 'city';

export type CameraShotName = 'establishing' | 'wide' | 'medium' | 'close';

export type CameraMoveKind =
  | 'static'
  | 'dolly'
  | 'pan'
  | 'tilt'
  | 'zoom'
  | 'orbit'
  | 'track'
  | 'whipPan';

export type EasingName = 'linear' | 'smooth' | 'easeIn' | 'easeOut';

export interface CameraShot {
  /** Camera world position. */
  position: Vec3;
  /** Point the camera looks at. */
  target: Vec3;
  fov?: number;
}

export interface CameraMove {
  kind: CameraMoveKind;
  start: number;
  duration: number;
  from: CameraShot;
  to?: CameraShot;
  /** Orbit / pan angle in radians, used when `to` is omitted. */
  angle?: number;
  easing?: EasingName;
}

export interface AnimationLayer {
  clipId: string;
  /** Peak weight of the layer in the blend (0–1). */
  weight: number;
  /** Fade-in start, seconds relative to the scene. Defaults to 0. */
  from?: number;
  /** Fade-out end, seconds relative to the scene. Defaults to the scene duration. */
  to?: number;
  /** Fade duration at each edge, seconds. Defaults to 0.35. */
  fade?: number;
  speed?: number;
  offset?: number;
}

export interface AnimationRequest {
  clipId: string;
  speed?: number;
  offset?: number;
  loop?: boolean;
  /** Deterministic crossfade to a second clip. */
  blendTo?: { clipId: string; at: number; duration: number };
  /** Weighted overlay layers (state machine) blended over the base clip. */
  layers?: AnimationLayer[];
}

export type Emotion = 'neutral' | 'happy' | 'surprised' | 'sad';

export interface CharacterPlacement {
  characterId: string;
  position: Vec3;
  rotationY?: number;
  scale?: number;
  animation: AnimationRequest;
  /** Optional look-at target for head + eyes (deterministic every frame). */
  lookAt?: Vec3;
  expression?: {
    emotion?: Emotion;
    /** Mouth movement window, seconds relative to the scene start (no visemes). */
    speaking?: { from: number; to: number };
    /** Scripted dialogue: builds a timestamped phoneme track inside the window. */
    dialogue?: { text: string; from?: number; to?: number };
  };
}

export interface PropPlacement {
  propId: string;
  position: Vec3;
  rotationY?: number;
  scale?: number;
  tint?: string;
}

export type AudioEventKind = 'music' | 'dialogue' | 'sfx' | 'ambience';

export interface AudioEvent {
  kind: AudioEventKind;
  /** Seconds relative to the scene start. */
  at: number;
  duration?: number;
  /** Path under public/audio, or an id resolved by the audio bus. */
  src?: string;
  volume?: number;
  label?: string;
}

export interface SceneSpec {
  id: string;
  title?: string;
  /** Seconds. Authoritative: frame count is derived from this + fps. */
  duration: number;
  environment: { id: EnvironmentId; seed?: number };
  lighting: { preset: LightingPresetId };
  characters: CharacterPlacement[];
  props: PropPlacement[];
  camera: CameraMove[];
  audio?: AudioEvent[];
  transitionIn?: { type: 'cut' | 'fade'; duration: number };
}

export interface ProjectSpec {
  schemaVersion: 1;
  id: string;
  title: string;
  description?: string;
  fps: number;
  scenes: SceneSpec[];
  /** Free-form provenance for the AI director / manual authoring. */
  meta?: {
    prompt?: string;
    generator?: string;
    seed?: number;
    createdAt?: string;
  };
}

export type ResolutionPresetId = 'preview' | 'standard' | 'high';

export interface RenderSettings {
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  preset: ResolutionPresetId;
  quality: {
    shadows: boolean;
    antialias: boolean;
    pixelRatio: number;
    shadowMapSize: number;
  };
}

/** Result of resolving a timestamp against the project timeline. */
export interface TimelineState {
  scene: SceneSpec;
  sceneIndex: number;
  /** Seconds since the start of the active scene. */
  localTime: number;
  /** Seconds since the start of the project. */
  absoluteTime: number;
}
