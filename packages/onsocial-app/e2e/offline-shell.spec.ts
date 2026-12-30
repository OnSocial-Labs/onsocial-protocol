import { expect, test } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

test.describe('offline shell', () => {
  test.use({ serviceWorkers: 'allow' });

  test('production Home shows You’re offline and Try again', async ({
    page,
    context,
  }) => {
    test.skip(
      process.env.CI !== 'true' && process.env.E2E_NEXT_START !== '1',
      'Service worker registers on production next start only'
    );

    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.waitForFunction(
      async () => {
        if (!('serviceWorker' in navigator)) return false;
        const ready = await navigator.serviceWorker.ready;
        return Boolean(ready.active);
      },
      undefined,
      { timeout: 20_000 }
    );
    const controlled = await page.evaluate(() =>
      Boolean(navigator.serviceWorker.controller)
    );
    if (!controlled) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await dismissNextDevOverlay(page);
    }
    await page.waitForFunction(
      () => Boolean(navigator.serviceWorker.controller),
      undefined,
      { timeout: 20_000 }
    );

    await context.setOffline(true);
    // Playwright goto/reload crash WebKit while offline. A same-tab assign
    // still navigates, and the service worker answers it. waitForURL also
    // trips that WebKit error, so the offline copy is the settle signal.
    await page.evaluate(() => {
      window.location.href = '/home?offline=1';
    });
    await expect(page.getByText("You're offline.")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});
