import type { ProjectSpec, SceneSpec, TimelineState } from '../types';

export interface TimedScene {
  scene: SceneSpec;
  index: number;
  start: number;
  end: number;
}

/**
 * Deterministic scene timeline.
 *
 * The timeline is built once from the project and resolved purely from a
 * timestamp. Nothing here depends on wall-clock time or playback order.
 */
export class Timeline {
  readonly scenes: TimedScene[];
  readonly duration: number;

  constructor(project: ProjectSpec) {
    let cursor = 0;
    this.scenes = project.scenes.map((scene, index) => {
      const entry: TimedScene = { scene, index, start: cursor, end: cursor + scene.duration };
      cursor += scene.duration;
      return entry;
    });
    this.duration = cursor;
  }

  resolve(time: number): TimelineState {
    if (this.scenes.length === 0) {
      throw new Error('Timeline has no scenes');
    }
    const clamped = Math.min(Math.max(time, 0), Math.max(0, this.duration - 1e-6));
    const timed =
      this.scenes.find((entry) => clamped >= entry.start && clamped < entry.end) ?? this.scenes[this.scenes.length - 1];
    return {
      scene: timed.scene,
      sceneIndex: timed.index,
      localTime: Math.max(0, clamped - timed.start),
      absoluteTime: clamped
    };
  }

  /** Total frames for a project at a given fps. */
  frameCount(fps: number): number {
    return Math.max(1, Math.round(this.duration * fps));
  }
}
