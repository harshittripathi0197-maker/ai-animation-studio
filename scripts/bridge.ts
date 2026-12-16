import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Local render bridge.
 *
 * The phone's browser cannot hold a GitHub token, so this small local server
 * (authenticated by the machine's `gh` CLI) is the trusted side: it commits the
 * edited project, dispatches the render workflow, and reports run status.
 *
 *   npm run bridge            → http://127.0.0.1:8787
 */

const PORT = Number(process.env.BRIDGE_PORT ?? 8787);
const WORKFLOW = process.env.RENDER_WORKFLOW ?? 'render.yml';
const REF = process.env.RENDER_REF ?? 'main';

function gh(args: string[]): string {
  return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }).trim();
}

function repo(): string {
  return gh(['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']);
}

function cors(response: import('node:http').ServerResponse): void {
  response.setHeader('access-control-allow-origin', '*');
  response.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
  response.setHeader('access-control-allow-headers', 'content-type');
}

function send(response: import('node:http').ServerResponse, status: number, payload: unknown): void {
  cors(response);
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(payload, null, 2));
}

function readBody(request: import('node:http').IncomingMessage): Promise<unknown> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (error) {
        rejectBody(error);
      }
    });
    request.on('error', rejectBody);
  });
}

interface RenderRequest {
  project?: { id?: string; fps?: number };
  preset?: 'preview' | 'standard' | 'high';
  fps?: number;
  chunkSize?: number;
  commit?: boolean;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${PORT}`);

  if (request.method === 'OPTIONS') {
    cors(response);
    response.writeHead(204).end();
    return;
  }

  try {
    if (url.pathname === '/api/health') {
      send(response, 200, { ok: true, repo: repo(), workflow: WORKFLOW, ref: REF });
      return;
    }

    if (url.pathname === '/api/status') {
      const runs = JSON.parse(
        gh([
          'run',
          'list',
          `--workflow=${WORKFLOW}`,
          '--limit',
          '1',
          '--json',
          'databaseId,status,conclusion,url,createdAt,displayTitle'
        ])
      ) as { databaseId: number; status: string; conclusion: string | null; url: string; createdAt: string }[];

      const run = runs[0];
      if (!run) {
        send(response, 200, { available: true, repo: repo(), message: 'No render runs yet', artifacts: [] });
        return;
      }

      const artifactsRaw = JSON.parse(
        gh(['api', `repos/${repo()}/actions/runs/${run.databaseId}/artifacts`, '--jq', '{artifacts: .artifacts}'])
      ) as { artifacts: { id: number; name: string; size_in_bytes: number }[] };

      send(response, 200, {
        available: true,
        repo: repo(),
        message: `Run #${run.databaseId} · ${run.status}${run.conclusion ? ` / ${run.conclusion}` : ''}`,
        run: {
          id: run.databaseId,
          status: run.status,
          conclusion: run.conclusion,
          htmlUrl: run.url,
          createdAt: run.createdAt
        },
        artifacts: artifactsRaw.artifacts.map((artifact) => ({
          id: artifact.id,
          name: artifact.name,
          sizeInBytes: artifact.size_in_bytes
        }))
      });
      return;
    }

    if (url.pathname === '/api/render' && request.method === 'POST') {
      const body = (await readBody(request)) as RenderRequest;
      const project = body.project;
      if (!project || typeof project.id !== 'string') {
        send(response, 400, { ok: false, message: 'Body must include a project object with an id' });
        return;
      }
      if (!/^[a-z0-9][a-z0-9-]{1,60}$/i.test(project.id)) {
        send(response, 400, { ok: false, message: 'Project id must be alphanumeric with dashes' });
        return;
      }

      const relativePath = `public/projects/${project.id}.json`;
      const absolutePath = join(process.cwd(), relativePath);
      mkdirSync(join(process.cwd(), 'public', 'projects'), { recursive: true });
      writeFileSync(absolutePath, JSON.stringify(project, null, 2));

      let committed = false;
      if (body.commit !== false) {
        const status = execFileSync('git', ['status', '--porcelain', relativePath], { encoding: 'utf8' }).trim();
        if (status) {
          execFileSync('git', ['add', relativePath], { stdio: 'inherit' });
          execFileSync('git', ['commit', '-m', `scene: add render project ${project.id}`], { stdio: 'inherit' });
          execFileSync('git', ['push', 'origin', REF], { stdio: 'inherit' });
          committed = true;
        }
      }

      const preset = body.preset ?? 'preview';
      const fps = String(body.fps ?? project.fps ?? 24);
      const chunkSize = String(body.chunkSize ?? 60);

      gh([
        'workflow',
        'run',
        WORKFLOW,
        '--ref',
        REF,
        '-f',
        `project=projects/${project.id}.json`,
        '-f',
        `preset=${preset}`,
        '-f',
        `fps=${fps}`,
        '-f',
        `chunkSize=${chunkSize}`
      ]);

      // Give Actions a moment to register the new run, then report its id.
      await new Promise((resolveWait) => setTimeout(resolveWait, 4000));
      const runs = JSON.parse(
        gh(['run', 'list', `--workflow=${WORKFLOW}`, '--limit', '1', '--json', 'databaseId,status,url'])
      ) as { databaseId: number; status: string; url: string }[];
      const run = runs[0];

      send(response, 200, {
        ok: true,
        message: committed ? 'Project committed, pushed and workflow dispatched' : 'Workflow dispatched (project already committed)',
        runId: run?.databaseId,
        runUrl: run?.url,
        status: run?.status,
        projectPath: relativePath,
        preset,
        fps: Number(fps),
        chunkSize: Number(chunkSize)
      });
      return;
    }

    const artifactMatch = /^\/api\/artifacts\/(\d+)$/.exec(url.pathname);
    if (artifactMatch) {
      const runId = artifactMatch[1];
      const target = join(process.cwd(), 'artifacts', runId);
      if (!existsSync(target)) mkdirSync(target, { recursive: true });
      gh(['run', 'download', runId, '-D', target]);
      send(response, 200, { ok: true, message: `Artifacts downloaded`, path: target });
      return;
    }

    send(response, 404, { ok: false, message: `Unknown route ${url.pathname}` });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[bridge] error:', message);
    send(response, 500, { ok: false, message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[bridge] listening on http://127.0.0.1:${PORT}`);
  try {
    console.log(`[bridge] repo: ${repo()}`);
  } catch (error) {
    console.warn(`[bridge] gh is not ready: ${String(error)}`);
  }
});
