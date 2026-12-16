import * as THREE from 'three';
import { getClip } from './clips';
import type { CharacterInstance } from '../characters/rig';
import type { AnimationRequest } from '../types';

function wrap(value: number, length: number): number {
  if (length <= 0) return 0;
  const wrapped = value % length;
  return wrapped < 0 ? wrapped + length : wrapped;
}

/**
 * Drives one character's AnimationMixer from an explicit timestamp.
 *
 * Frame time is *set*, never accumulated: `action.time` is assigned from the
 * scene clock before every evaluation, so frame 500 of a render is identical to
 * frame 500 of a second render — no drift, no dependence on real elapsed time.
 */
export class AnimationDirector {
  private readonly character: CharacterInstance;
  private readonly request: AnimationRequest;
  private readonly primary: THREE.AnimationAction;
  private readonly primaryDuration: number;
  private readonly blend?: {
    action: THREE.AnimationAction;
    duration: number;
    at: number;
  };

  constructor(character: CharacterInstance, request: AnimationRequest) {
    this.character = character;
    this.request = request;

    const clip = getClip(request.clipId);
    this.primaryDuration = clip.duration;
    this.primary = character.mixer.clipAction(clip);
    this.primary.enabled = true;
    this.primary.paused = true;
    this.primary.setLoop(THREE.LoopRepeat, Infinity);
    this.primary.clampWhenFinished = false;
    this.primary.play();

    if (request.blendTo) {
      const blendClip = getClip(request.blendTo.clipId);
      const action = character.mixer.clipAction(blendClip);
      action.enabled = true;
      action.paused = true;
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.setEffectiveWeight(0);
      action.play();
      this.blend = { action, duration: Math.max(0.001, request.blendTo.duration), at: request.blendTo.at };
    }
  }

  get activeClipId(): string {
    return this.request.clipId;
  }

  seek(localTime: number): void {
    const speed = this.request.speed ?? 1;
    const offset = this.request.offset ?? 0;
    const loop = this.request.loop !== false;
    const time = localTime * speed + offset;

    const primaryTime = loop ? wrap(time, this.primaryDuration) : Math.min(time, this.primaryDuration);
    this.primary.time = primaryTime;

    if (this.blend) {
      const { action, duration, at } = this.blend;
      const clip = action.getClip();
      const blendTime = Math.max(0, time - at);
      action.time = loop ? wrap(blendTime, clip.duration) : Math.min(blendTime, clip.duration);
      const w = THREE.MathUtils.clamp((time - at) / duration, 0, 1);
      action.setEffectiveWeight(w);
      this.primary.setEffectiveWeight(1 - w);
    } else {
      this.primary.setEffectiveWeight(1);
    }

    this.character.mixer.update(0);
  }

  dispose(): void {
    this.character.mixer.stopAllAction();
    this.character.mixer.uncacheRoot(this.character.root);
  }
}
