import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { launchChromium } from './lib/browser';
import { serveDirectory } from './lib/static-server';

interface RenderApi {
  projectId: string;
  fps: number;
  frameCount: number;
  duration: number;
  width: number;
  height: number;
  gl: { renderer: string; version: string };
}

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i++;
    } else {
      args[key] = 'true';
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const project = args.project ?? 'projects/demo-garden.json';
const outDir = args.out ?? 'frames';
const preset = args.preset ?? 'preview';
const qualityPreset = preset === 'high' ? 'high' : preset === 'standard' ? 'standard' : 'preview';
const fpsOverride = args.fps ? Number(args.fps) : 0;
const chunkLabel = args.chunk ?? '0';

if (!existsSync('dist/index.html')) {
  console.error('dist/index.html is missing. Run `npm run build` before rendering.');
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });

const server = await serveDirectory('dist');
const browser = await launchChromium();
const pageErrors: string[] = [];
let failed = false;

try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1
  });
  page.setDefaultTimeout(180_000);
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
    console.error(`[page error] ${error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      console.log(`[page ${message.type()}] ${message.text()}`);
    }
  });

  const query = new URLSearchParams({ mode: 'render', project, preset: qualityPreset });
  if (fpsOverride > 0) query.set('fps', String(fpsOverride));
  if (args.width) query.set('width', args.width);
  if (args.height) query.set('height', args.height);

  console.log(`[render] opening ${server.url}/?${query.toString()}`);
  await page.goto(`${server.url}/?${query.toString()}`, { waitUntil: 'load' });

  await page.waitForFunction(() => window.__studioReady === true || window.__studioError, undefined, {
    timeout: 180_000,
    polling: 250
  });

  const studioError = await page.evaluate(() => window.__studioError ?? null);
  if (studioError) {
    throw new Error(`Renderer failed inside the page: ${studioError}`);
  }

  const info = (await page.evaluate(() => {
    const api = window.__studio!;
    return {
      projectId: api.projectId,
      fps: api.fps,
      frameCount: api.frameCount,
      duration: api.duration,
      width: api.width,
      height: api.height,
      gl: api.gl
    };
  })) as RenderApi;

  console.log(
    `[render] project=${info.projectId} ${info.width}x${info.height} fps=${info.fps} ` +
      `frames=${info.frameCount} gl="${info.gl.renderer}"`
  );

  const frameCount = info.frameCount;
  const start = Math.max(0, Number(args.start ?? 0));
  const end = Math.min(frameCount - 1, args.end !== undefined ? Number(args.end) : frameCount - 1);
  if (end < start) throw new Error(`Invalid frame range ${start}..${end}`);

  const startedAt = Date.now();
  let rendered = 0;

  for (let frame = start; frame <= end; frame++) {
    const dataUrl = await page.evaluate((index) => window.__studio!.renderFramePNG(index), frame);
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const file = join(outDir, `frame_${String(frame).padStart(5, '0')}.png`);
    writeFileSync(file, Buffer.from(base64, 'base64'));
    rendered++;

    if (rendered % 10 === 0 || frame === end) {
      const elapsed = (Date.now() - startedAt) / 1000;
      const perFrame = elapsed / rendered;
      const remaining = (end - frame) * perFrame;
      console.log(
        `[render] ${rendered}/${end - start + 1} frames · ${perFrame.toFixed(2)}s/frame · ` +
          `rss ${(process.memoryUsage().rss / 1024 / 1024).toFixed(0)}MB · eta ${remaining.toFixed(0)}s`
      );
    }
  }

  const durationSeconds = (Date.now() - startedAt) / 1000;
  const summary = {
    ok: true,
    chunk: chunkLabel,
    project: info.projectId,
    preset: qualityPreset,
    width: info.width,
    height: info.height,
    fps: info.fps,
    range: { start, end, count: end - start + 1 },
    projectFrames: frameCount,
    renderedFrames: rendered,
    seconds: Number(durationSeconds.toFixed(2)),
    secondsPerFrame: Number((durationSeconds / Math.max(1, rendered)).toFixed(3)),
    gl: info.gl,
    pageErrors,
    timestamp: new Date().toISOString()
  };
  writeFileSync(join(outDir, 'chunk-report.json'), JSON.stringify(summary, null, 2));
  console.log(`[render] done: ${JSON.stringify(summary)}`);
} catch (error) {
  failed = true;
  console.error('[render] FAILED:', error instanceof Error ? error.message : error);
  if (pageErrors.length) console.error('[render] page errors:', pageErrors);
} finally {
  await browser.close();
  await server.close();
}

if (failed) process.exit(1);
