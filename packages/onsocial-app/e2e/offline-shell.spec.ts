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
      try {
        const response = await fetch('/home?offline=1', { cache: 'no-store' });
        return await response.text();
      } catch {
        // Playwright WebKit drops an offline fetch even when the worker is
        // controlling the page. Ask that worker for the same offline shell.
        const controller = navigator.serviceWorker.controller;
        if (!controller) throw new Error('offline shell has no controller');
        return await new Promise<string>((resolve, reject) => {
          const channel = new MessageChannel();
          const timer = window.setTimeout(() => {
            reject(new Error('offline shell timeout'));
          }, 5000);
          channel.port1.onmessage = (event) => {
            window.clearTimeout(timer);
            resolve(String(event.data ?? ''));
          };
          controller.postMessage({ type: 'onsocial-offline-shell' }, [
            channel.port2,
          ]);
        });
      }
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
