import type { ProjectSpec } from '../types';
import { planFromPrompt } from './offlinePlanner';
import { HttpPlanner, PlannerError, type ScenePlanRequest, type ScenePlanner } from './provider';
import { assertValidProject } from '../scenes/validate';

/**
 * Deterministic, key-free planner. Used by default and in tests.
 */
export class OfflinePlanner implements ScenePlanner {
  readonly id = 'offline';
  readonly label = 'Offline director (no API key)';
  readonly available = true;

  async plan(request: ScenePlanRequest): Promise<ProjectSpec> {
    const project = planFromPrompt(request.prompt, {
      duration: request.durationSeconds,
      seed: request.seed
    });
    return assertValidProject({ ...project, fps: request.fps ?? project.fps });
  }
}

export type PlannerMode = 'offline' | 'remote';

export function createPlanner(mode: PlannerMode = 'offline'): ScenePlanner {
  if (mode === 'remote') {
    const endpoint = import.meta.env.VITE_PLANNER_ENDPOINT as string | undefined;
    if (!endpoint) {
      throw new PlannerError('Remote planner selected but VITE_PLANNER_ENDPOINT is not configured');
    }
    return new HttpPlanner(endpoint);
  }
  return new OfflinePlanner();
}

export { PlannerError };
export type { ScenePlanner, ScenePlanRequest };
