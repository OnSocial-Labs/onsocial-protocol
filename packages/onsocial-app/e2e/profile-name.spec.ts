import { expect, test } from '@playwright/test';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  gotoApp,
  waitForPortfolioClientReady,
} from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';

test.describe('profile name', () => {
  test('a named stub face paints the stored name, not the spoken fallback', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphProfile(page, 'links');
    await gotoApp(page, '/@alice.testnet');
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    const name = page.locator('.portfolio-identity .portfolio-name').first();
    await expect(name).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(name).toHaveText('Link Face');
    await expect(name).not.toHaveText('Alice');
  });
});
