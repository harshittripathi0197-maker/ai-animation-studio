import { expect, test } from '@playwright/test';

/**
 * Browser smoke test.
 *
 * Runs against the production build with software WebGL enabled, which is the
 * same environment the GitHub Actions renderer uses.
 */
test('studio renders a WebGL2 frame at a deterministic timestamp', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/?mode=render&project=projects/demo-garden.json&preset=preview&fps=24');
  await page.waitForFunction(() => window.__studioReady === true || window.__studioError, undefined, {
    timeout: 120_000
  });

  const state = await page.evaluate(() => ({
    error: window.__studioError ?? null,
    projectId: window.__studio?.projectId,
    frameCount: window.__studio?.frameCount,
    gl: window.__studio?.gl
  }));

  expect(state.error).toBeNull();
  expect(state.projectId).toBe('demo-garden');
  expect(state.frameCount).toBe(120);
  expect(state.gl?.version ?? '').toMatch(/WebGL 2/i);

  const first = await page.evaluate(() => window.__studio!.renderFramePNG(0));
  const firstAgain = await page.evaluate(() => window.__studio!.renderFramePNG(0));
  const later = await page.evaluate(() => window.__studio!.renderFramePNG(48));

  expect(first.startsWith('data:image/png;base64,')).toBe(true);
  expect(first.length).toBeGreaterThan(5000);
  expect(firstAgain).toBe(first);
  expect(later).not.toBe(first);
  expect(errors).toEqual([]);
});

test('studio shell loads on a phone-sized viewport', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#play')).toBeVisible();
  await expect(page.locator('.viewport canvas')).toBeVisible();
  await page.getByRole('button', { name: 'AI' }).click();
  await expect(page.locator('#prompt')).toBeVisible();
});
