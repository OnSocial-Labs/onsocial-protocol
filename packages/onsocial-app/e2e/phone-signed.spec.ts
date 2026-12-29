import { expect, test } from '@playwright/test';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  expectSignedEndorseCompose,
  gotoApp,
  openSignedEndorseCompose,
  waitForPortfolioClientReady,
} from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';

test.describe('signed-in phone chrome', () => {
  test('signed-in Messages leaves the Connect line', async ({ page }) => {
    await seedE2eMockSigner(page, 'alice.testnet', { succeed: true });
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expect(
      page.getByText('Connect to read your messages.', { exact: true })
    ).toHaveCount(0);
    await expect(
      page.getByText('Messages', { exact: true }).first()
    ).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
  });

  test('owner profile paints You, not visitor Stand', async ({ page }) => {
    await seedE2eMockSigner(page, 'alice.testnet', { succeed: true });
    await setE2eGraphProfile(page, 'links');
    await gotoApp(page, '/@alice.testnet');
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);
    await expect(
      page.locator('.portfolio-identity .portfolio-name').first()
    ).toHaveText('Link Face');
    await expect(
      page.getByRole('button', { name: /^Stand with / })
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^You, @/ })).toBeVisible();
  });

  test('visitor Endorse sheet is the mock write path', async ({ page }) => {
    await openSignedEndorseCompose(page);
    await expectSignedEndorseCompose(page);
  });
});
