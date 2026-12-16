import { appendFileSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[token.slice(2)] = next;
      i++;
    } else {
      args[token.slice(2)] = 'true';
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const projectPath = args.project ?? 'public/projects/demo-garden.json';
const chunkSize = Math.max(1, Number(args['chunk-size'] ?? 60));
const fpsOverride = args.fps ? Number(args.fps) : 0;

const project = JSON.parse(readFileSync(projectPath, 'utf8')) as {
  fps: number;
  scenes: { duration: number }[];
};

const fps = fpsOverride > 0 ? fpsOverride : project.fps;
const duration = project.scenes.reduce((sum, scene) => sum + scene.duration, 0);
const frameCount = Math.max(1, Math.round(duration * fps));
const chunkCount = Math.ceil(frameCount / chunkSize);

const include = Array.from({ length: chunkCount }, (_, chunk) => ({
  chunk,
  start: chunk * chunkSize,
  end: Math.min(frameCount - 1, chunk * chunkSize + chunkSize - 1)
}));

const matrix = JSON.stringify({ include });
console.log(`[plan] ${basename(projectPath)} · ${duration}s · ${fps} fps · ${frameCount} frames · ${chunkCount} chunk(s)`);
console.log(JSON.stringify({ include }, null, 2));

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${matrix}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `frames=${frameCount}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `duration=${duration}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `fps=${fps}\n`);
}
