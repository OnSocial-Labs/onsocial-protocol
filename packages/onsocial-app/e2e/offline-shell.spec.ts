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
    // Playwright WebKit aborts an offline navigation with an internal error
    // before the document commits. Ask the controlling worker for the Home
    // document and paint that response.
    const html = await page.evaluate(async () => {
      const response = await fetch('/home?offline=1', {
        headers: { Accept: 'text/html' },
        cache: 'no-store',
      });
      return response.text();
    });
    expect(html).toContain("You're offline.");
    expect(html).toContain('Try again');
    await page.evaluate((next) => {
      document.open();
      document.write(next);
      document.close();
    }, html);
    await expect(page.getByText("You're offline.")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});
