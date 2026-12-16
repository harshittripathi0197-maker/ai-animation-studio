import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { launchChromium } from './lib/browser';
import { serveDirectory } from './lib/static-server';

/**
 * Identity test.
 *
 * Renders every scene of a project at the same local time. The character-only
 * silhouette (layer 1, white override material on black) must be byte-identical
 * across scenes, while the full colour frames must differ. That proves two
 * separate properties at once:
 *
 *   1. identity is preserved — the same manifest, rig and pose produce the same
 *      pixels no matter which environment the character is standing in;
 *   2. the environments are genuinely different — the triptych is not the same
 *      image three times.
 *
 * It needs a WebGL2 implementation that actually rasterises, so it runs on the
 * GitHub Actions runner (SwiftShader), not on a phone.
 */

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
const project = args.project ?? 'projects/identity-triptych.json';
const width = Number(args.width ?? 640);
const height = Number(args.height ?? 360);
const sampleTime = Number(args.time ?? 0.5);
const reportPath = args.report ?? 'identity-report.json';

if (!existsSync('dist/index.html')) {
  console.error('dist/index.html is missing. Run `npm run build` before the identity check.');
  process.exit(1);
}

const sha256 = (buffer: Buffer): string => createHash('sha256').update(buffer).digest('hex');
const decode = (dataUrl: string): Buffer => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');

interface IdentityScene {
  id: string;
  start: number;
  duration: number;
}

interface SceneResult {
  sceneId: string;
  time: number;
  silhouetteSha256: string;
  silhouetteBytes: number;
  silhouetteCoverage: number;
  colorSha256: string;
  colorBytes: number;
}

const server = await serveDirectory('dist');
const browser = await launchChromium();
const pageErrors: string[] = [];
let results: SceneResult[] = [];
let failure: string | null = null;

try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(180_000);
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
    console.error(`[page error] ${error.message}`);
  });

  const query = new URLSearchParams({
    mode: 'render',
    project,
    preset: 'preview',
    width: String(width),
    height: String(height)
  });
  console.log(`[identity] opening ${server.url}/?${query.toString()}`);
  await page.goto(`${server.url}/?${query.toString()}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__studioReady === true || window.__studioError, undefined, {
    timeout: 180_000,
    polling: 250
  });

  const studioError = await page.evaluate(() => window.__studioError ?? null);
  if (studioError) throw new Error(`Renderer failed inside the page: ${studioError}`);

  const scenes = (await page.evaluate(() => {
    window.__studio!.seek(0);
    return window.__studio!.scenes;
  })) as IdentityScene[];

  if (scenes.length < 2) throw new Error(`Expected at least 2 scenes, got ${scenes.length}`);
  console.log(`[identity] project has ${scenes.length} scenes · sampling +${sampleTime}s into each`);

  for (const scene of scenes) {
    const time = scene.start + sampleTime;
    const silhouette = (await page.evaluate(
      (t) => window.__studio!.renderSilhouetteDataURL(t),
      time
    )) as string;
    const color = (await page.evaluate((t) => window.__studio!.renderFrameDataURL(t), time)) as string;

    // Coverage is measured in the page (a real 2D canvas decode) so a blank
    // silhouette cannot pass just because two blank images hash the same.
    const coverage = (await page.evaluate(async (dataUrl) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      if (!context) return 0;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let lit = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 128 && pixels[i + 1] > 128 && pixels[i + 2] > 128) lit++;
      }
      return lit / (canvas.width * canvas.height);
    }, silhouette)) as number;

    const silhouetteBytes = decode(silhouette);
    const colorBytes = decode(color);
    mkdirSync('identity-frames', { recursive: true });
    writeFileSync(`identity-frames/${scene.id}-silhouette.png`, silhouetteBytes);
    writeFileSync(`identity-frames/${scene.id}-color.png`, colorBytes);
    results.push({
      sceneId: scene.id,
      time,
      silhouetteSha256: sha256(silhouetteBytes),
      silhouetteBytes: silhouetteBytes.length,
      silhouetteCoverage: Number(coverage.toFixed(6)),
      colorSha256: sha256(colorBytes),
      colorBytes: colorBytes.length
    });
    console.log(
      `[identity] ${scene.id} @ ${time.toFixed(2)}s · silhouette ${sha256(silhouetteBytes).slice(0, 12)}… ` +
        `coverage ${(coverage * 100).toFixed(2)}% · colour ${sha256(colorBytes).slice(0, 12)}…`
    );
  }

  const reference = results[0];
  const mismatched = results.slice(1).filter((r) => r.silhouetteSha256 !== reference.silhouetteSha256);
  const blank = results.filter((r) => r.silhouetteCoverage < 0.01);
  const identicalColour = results.filter(
    (r, index) => results.findIndex((other) => other.colorSha256 === r.colorSha256) !== index
  );

  if (mismatched.length > 0) {
    failure =
      `Silhouette mismatch: ${mismatched.map((r) => r.sceneId).join(', ')} differ from ${reference.sceneId}. ` +
      'The character rig is not identical across scenes.';
  } else if (blank.length > 0) {
    failure =
      `Silhouette is blank in ${blank.map((r) => `${r.sceneId} (${(r.silhouetteCoverage * 100).toFixed(2)}%)`).join(', ')}. ` +
      'The character is not visible in the silhouette pass.';
  } else if (identicalColour.length > 0) {
    failure = `Colour frames are identical for ${identicalColour.map((r) => r.sceneId).join(', ')}. The scenes are not distinct.`;
  }

  console.log(
    failure ? `[identity] FAILED: ${failure}` : `[identity] OK: ${results.length} scenes share one silhouette, all colour frames differ`
  );
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
  console.error('[identity] FAILED:', failure);
} finally {
  await browser.close();
  await server.close();
}

const report = {
  ok: failure === null,
  project,
  width,
  height,
  sampleTime,
  scenes: results,
  pageErrors,
  failure,
  timestamp: new Date().toISOString()
};

writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
if (results.length > 0) {
  console.log(`[identity] report written to ${reportPath}`);
}

if (failure) process.exit(1);
