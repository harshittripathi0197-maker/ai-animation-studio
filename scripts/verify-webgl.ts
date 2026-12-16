import { writeFileSync } from 'node:fs';
import { launchChromium } from './lib/browser';

interface WebGlReport {
  supported: boolean;
  version?: string;
  shadingLanguage?: string;
  vendor?: string;
  renderer?: string;
  maxTextureSize?: number;
  maxRenderbufferSize?: number;
  maxSamples?: number;
  extensions?: string[];
  rasterized?: { r: number; g: number; b: number; a: number };
  ok: boolean;
  errors: string[];
  checkedAt: string;
}

/**
 * Verifies that the actual browser on this machine can create a WebGL2 context
 * AND rasterize into it. Context creation alone is not proof, so we clear to a
 * known colour and read the pixel back.
 */
const browser = await launchChromium();
const errors: string[] = [];
let report: WebGlReport;

try {
  const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent('<canvas id="c" width="320" height="240"></canvas>', { waitUntil: 'load' });

  const info = await page.evaluate(() => {
    const canvas = document.getElementById('c') as HTMLCanvasElement;
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
    if (!gl) return { supported: false as const };

    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    gl.clearColor(0.2, 0.4, 0.6, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

    return {
      supported: true as const,
      version: String(gl.getParameter(gl.VERSION)),
      shadingLanguage: String(gl.getParameter(gl.SHADING_LANGUAGE_VERSION)),
      vendor: String(debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)),
      renderer: String(debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
      maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
      maxRenderbufferSize: Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)),
      maxSamples: Number(gl.getParameter(gl.MAX_SAMPLES)),
      extensions: (gl.getSupportedExtensions() ?? []).slice(0, 40),
      rasterized: { r: pixel[0], g: pixel[1], b: pixel[2], a: pixel[3] }
    };
  });

  if (!info.supported) {
    errors.push('WebGL2 context could not be created');
    report = { supported: false, ok: false, errors, checkedAt: new Date().toISOString() };
  } else {
    const pixel = info.rasterized!;
    // 0.2/0.4/0.6 → ~51/102/153 with sRGB-unaware readback.
    const rasterOk =
      Math.abs(pixel.r - 51) <= 3 && Math.abs(pixel.g - 102) <= 3 && Math.abs(pixel.b - 153) <= 3;
    if (!rasterOk) errors.push(`Readback mismatch: got ${JSON.stringify(pixel)}`);
    if (!/webgl 2/i.test(info.version ?? '')) errors.push(`Unexpected GL version: ${info.version}`);

    report = {
      ...info,
      supported: true,
      ok: rasterOk && errors.length === 0,
      errors,
      checkedAt: new Date().toISOString()
    };
  }
} catch (error) {
  errors.push(error instanceof Error ? error.message : String(error));
  report = { supported: false, ok: false, errors, checkedAt: new Date().toISOString() };
} finally {
  await browser.close();
}

writeFileSync('webgl-report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

if (!report.ok) {
  console.error('WebGL2 verification FAILED');
  process.exit(1);
}
console.log('WebGL2 verification passed');
