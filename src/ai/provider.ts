import type { ProjectSpec } from '../types';
import { assertValidProject } from '../scenes/validate';

export interface ScenePlanRequest {
  prompt: string;
  durationSeconds?: number;
  seed?: number;
  fps?: number;
}

export interface ScenePlanner {
  readonly id: string;
  readonly label: string;
  readonly available: boolean;
  /** Must resolve to a schema-valid ProjectSpec; it may not bypass the studio engine. */
  plan(request: ScenePlanRequest): Promise<ProjectSpec>;
}

export class PlannerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlannerError';
  }
}

/**
 * Remote LLM provider.
 *
 * The browser never holds an API key: it calls a small server-side endpoint
 * (the local bridge or a deployed function) which adds the credential. The
 * response is validated against the same scene schema as manual authoring.
 */
export class HttpPlanner implements ScenePlanner {
  readonly id = 'http';
  readonly label = 'Remote LLM planner';
  readonly available = true;

  constructor(private readonly endpoint: string) {}

  async plan(request: ScenePlanRequest): Promise<ProjectSpec> {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request)
    });
    if (!response.ok) {
      throw new PlannerError(`Planner endpoint failed: ${response.status} ${await response.text()}`);
    }
    const payload = (await response.json()) as { project?: unknown };
    const project = assertValidProject(payload.project ?? payload);
    return { ...project, fps: project.fps || request.fps || 24 };
  }
}
