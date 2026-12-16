import * as THREE from 'three';
import { getClip } from './clips';
import type { CharacterInstance } from '../characters/rig';
import type { AnimationLayer, AnimationRequest } from '../types';

function wrap(value: number, length: number): number {
  if (length <= 0) return 0;
  const wrapped = value % length;
  return wrapped < 0 ? wrapped + length : wrapped;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value >= edge1 ? 1 : 0;
  const t = THREE.MathUtils.clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Window weight for one layer at a timestamp. Pure, no state. */
export function layerWeight(layer: AnimationLayer, time: number, sceneDuration: number): number {
  const from = layer.from ?? 0;
  const to = layer.to ?? sceneDuration;
  const fade = Math.max(0.001, layer.fade ?? 0.35);
  if (time < from || time > to) return 0;
  const fadeIn = smoothstep(from, Math.min(from + fade, to), time);
  const fadeOut = 1 - smoothstep(Math.max(to - fade, from), to, time);
  return THREE.MathUtils.clamp(layer.weight * Math.min(fadeIn, fadeOut), 0, 1);
}

/**
 * Drives one character's AnimationMixer from an explicit timestamp.
 *
 * Frame time is *set*, never accumulated: `action.time` is assigned from the
 * scene clock before every evaluation, so frame 500 of a render is identical to
 * frame 500 of a second render — no drift, no dependence on real elapsed time.
 *
 * Clips are resolved per character: GLB characters expose their embedded and
 * retargeted clips, procedural characters use the shared library.
 */
export class AnimationDirector {
  private readonly character: CharacterInstance;
  private readonly request: AnimationRequest;
  private readonly primary: THREE.AnimationAction;
  private readonly primaryDuration: number;
  private readonly sceneDuration: number;
  private readonly blend?: {
    action: THREE.AnimationAction;
    duration: number;
    at: number;
  };
  private readonly layers: {
    action: THREE.AnimationAction;
    layer: AnimationLayer;
  }[];
  private readonly lastWeights: Record<string, number> = {};

  constructor(character: CharacterInstance, request: AnimationRequest, sceneDuration = 0) {
    this.character = character;
    this.request = request;
    this.sceneDuration = sceneDuration;

    const resolve = (clipId: string): THREE.AnimationClip => {
      const embedded = character.embeddedClips?.[clipId];
      if (embedded) return embedded;
      if (character.kind === 'glb') {
        throw new Error(
          `Clip "${clipId}" is not available on GLB character "${character.manifest.id}". ` +
            `Available: ${Object.keys(character.embeddedClips ?? {}).join(', ') || '(none)'}`
        );
      }
      return getClip(clipId);
    };

    const clip = resolve(request.clipId);
    this.primaryDuration = clip.duration;
    this.primary = character.mixer.clipAction(clip);
    this.primary.enabled = true;
    this.primary.paused = true;
    this.primary.setLoop(THREE.LoopRepeat, Infinity);
    this.primary.clampWhenFinished = false;
    this.primary.play();

    if (request.blendTo) {
      const blendClip = resolve(request.blendTo.clipId);
      const action = character.mixer.clipAction(blendClip);
      action.enabled = true;
      action.paused = true;
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.setEffectiveWeight(0);
      action.play();
      this.blend = { action, duration: Math.max(0.001, request.blendTo.duration), at: request.blendTo.at };
    }

    this.layers = (request.layers ?? []).map((layer) => {
      const layerClip = resolve(layer.clipId);
      const action = character.mixer.clipAction(layerClip);
      action.enabled = true;
      action.paused = true;
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.setEffectiveWeight(0);
      action.play();
      return { action, layer };
    });
  }

  get activeClipId(): string {
    return this.request.clipId;
  }

  /** Current layer weights after the last seek — diagnostics only. */
  get weights(): Readonly<Record<string, number>> {
    return this.lastWeights;
  }

  seek(localTime: number): void {
    const speed = this.request.speed ?? 1;
    const offset = this.request.offset ?? 0;
    const loop = this.request.loop !== false;
    const time = localTime * speed + offset;

    const primaryTime = loop ? wrap(time, this.primaryDuration) : Math.min(time, this.primaryDuration);
    this.primary.time = primaryTime;

    // Overlay layers: each is a weighted state, resolved from the clock.
    let layerTotal = 0;
    for (const { action, layer } of this.layers) {
      const weight = layerWeight(layer, localTime, this.sceneDuration);
      const clip = action.getClip();
      const layerTime = localTime * (layer.speed ?? 1) + (layer.offset ?? 0);
      action.time = loop ? wrap(layerTime, clip.duration) : Math.min(layerTime, clip.duration);
      action.setEffectiveWeight(weight);
      layerTotal += weight;
      this.lastWeights[layer.clipId] = weight;
    }

    // Base weight yields to overlays, capped so the pose never collapses.
    const overlay = Math.min(0.85, layerTotal);
    if (this.blend) {
      const { action, duration, at } = this.blend;
      const clip = action.getClip();
      const blendTime = Math.max(0, time - at);
      action.time = loop ? wrap(blendTime, clip.duration) : Math.min(blendTime, clip.duration);
      const w = THREE.MathUtils.clamp((time - at) / duration, 0, 1);
      action.setEffectiveWeight(w * (1 - overlay));
      this.primary.setEffectiveWeight((1 - w) * (1 - overlay));
      this.lastWeights[this.request.clipId] = (1 - w) * (1 - overlay);
    } else {
      this.primary.setEffectiveWeight(1 - overlay);
      this.lastWeights[this.request.clipId] = 1 - overlay;
    }

    this.character.mixer.update(0);
  }

  dispose(): void {
    this.character.mixer.stopAllAction();
    this.character.mixer.uncacheRoot(this.character.root);
  }
}
