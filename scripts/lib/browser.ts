import { chromium, type Browser } from 'playwright';

/**
 * Chromium launch flags that make WebGL2 work on headless GitHub runners.
 *
 * GitHub's ubuntu-latest runners have no GPU. Chromium can still provide WebGL2
 * through ANGLE + SwiftShader, but only when explicitly enabled; since Chrome 120
 * software WebGL requires `--enable-unsafe-swiftshader`.
 */
export const SWIFTSHADER_ARGS = [
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-gpu-sandbox',
  '--hide-scrollbars',
  '--mute-audio',
  '--force-device-scale-factor=1'
];

export async function launchChromium(): Promise<Browser> {
  return chromium.launch({ headless: true, args: SWIFTSHADER_ARGS });
}
