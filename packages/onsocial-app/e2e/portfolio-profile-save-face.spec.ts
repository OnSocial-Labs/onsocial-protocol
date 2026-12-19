import { expect, test, type Page } from '@playwright/test';
import {
  dismissNextDevOverlay,
  gotoApp,
  openAccountMenu,
  openWalletFromDock,
  waitForPortfolioClientReady,
  walletPanelLocator,
} from './helpers';
import { seedE2eWallet } from './helpers/collection-page';
import {
  seedE2eMockSigner,
  stubE2eComposePrepare,
  stubNearRpcTxFinal,
} from './helpers/e2e-mock-signer';
import { NOTIFICATIONS_E2E_ACCOUNT } from './helpers/notifications-auth';

async function stubNewOwnerProfileEditor(page: Page): Promise<void> {
  await page.route('**/api/profile/editor**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        accountId: NOTIFICATIONS_E2E_ACCOUNT,
        hasProfile: false,
        name: '',
        location: '',
        industry: '',
        kind: 'person',
        bio: '',
        about: '',
        lead: '',
        aboutAlign: 'left',
        avatarUrl: null,
        bannerUrl: null,
        bannerMedia: null,
        links: {},
        pageConfig: {},
        tags: [],
        photos: [],
      }),
    });
  });
}

test.describe('portfolio profile save face', () => {
  test('first save paints name on the owner face before indexer refresh', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eWallet(page, NOTIFICATIONS_E2E_ACCOUNT);
    await seedE2eMockSigner(page, NOTIFICATIONS_E2E_ACCOUNT, { succeed: true });
    await stubE2eComposePrepare(page);
    await stubNearRpcTxFinal(page);
    await stubNewOwnerProfileEditor(page);

    await gotoApp(page, `/@${NOTIFICATIONS_E2E_ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    await openWalletFromDock(page);
    await expect(
      page.getByText('Name your page so people recognize you.')
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Name page', exact: true })
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Dismiss', exact: true })
    ).toHaveCount(0);
    const accountMenu = await openAccountMenu(page);
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();

    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: 15_000 });
    await editor.locator('#profile-editor-name').fill('Ada Prime');
    await editor.locator('#profile-editor-bio').fill('Builder on testnet');
    await editor.getByRole('button', { name: 'Create', exact: true }).click();

    await expect(editor).toHaveCount(0, { timeout: 30_000 });
    await expect(accountMenu).toBeVisible({ timeout: 15_000 });
    await accountMenu.getByRole('button', { name: 'Close account' }).click();
    const walletPanel = walletPanelLocator(page);
    await expect(walletPanel).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText('Name your page so people recognize you.')
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Name page', exact: true })
    ).toHaveCount(0);
    await walletPanel.getByRole('button', { name: 'Close' }).first().click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ada Prime' })
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('Builder on testnet')).toBeVisible({
      timeout: 15_000,
    });
  });
});