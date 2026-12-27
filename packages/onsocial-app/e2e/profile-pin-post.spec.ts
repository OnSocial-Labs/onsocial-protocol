import { expect, test } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import { E2E_WALLET_ACCOUNT_KEY } from '../src/lib/e2e-wallet-account';
import { E2E_PIN_ACCOUNT } from '../src/lib/e2e-graph-stubs';

test.describe('profile pin to profile', () => {
  test('pins a personal root to the top of the Posts tab', async ({ page }) => {
    await page.addInitScript(
      ([key, accountId]) => {
        window.localStorage.setItem(key, accountId);
      },
      [E2E_WALLET_ACCOUNT_KEY, E2E_PIN_ACCOUNT] as const
    );
    await setE2eGraphProfile(page, 'pin');
    await gotoApp(page, `/@${E2E_PIN_ACCOUNT}?tab=posts`);
    await dismissNextDevOverlay(page);

    const drawer = page.locator('.glass-sheet-panel.page-drawer-panel');
    await expect(drawer).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.profile-feed-pinned-label')).toHaveText(
      'Pinned'
    );
    await expect(page.locator('.home-feed-block').first()).toContainText(
      'Post older'
    );

    await page.locator('.post-card-menu-trigger').first().click();
    await expect(
      page.getByRole('menuitem', { name: 'Unpin from profile' })
    ).toBeVisible();
  });
});
