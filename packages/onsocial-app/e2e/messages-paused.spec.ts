import { expect, test } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

test.describe('messages paused until v3', () => {
  test('the route paints the coming-soon empty state', async ({ page }) => {
    const dmCalls: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (url.includes('/dm/') || url.includes('/developer/dm')) {
        dmCalls.push(url);
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);

    await expect(
      page.getByText('Messages are coming back soon.', { exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Back', exact: true })
    ).toBeVisible();
    expect(dmCalls).toEqual([]);
  });
});
