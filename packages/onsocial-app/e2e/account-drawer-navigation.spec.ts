import { expect, test } from '@playwright/test';
import { seedE2eWallet } from './helpers/collection-page';
import { COLLECTIBLES_VAULT_OWNER } from './helpers/collectibles-vault';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  expectPortfolioIdentityOrSkip,
  gotoApp,
  openAccountMenu,
  openCustomizeFromMenu,
  openMoodSheetFromCustomize,
  openWalletFromDock,
  walletPanelLocator,
} from './helpers';

test.describe('account drawer navigation', () => {
  test.beforeEach(async ({ page }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);
  });

  test('Customize opens over the wallet without dismissing the drawer first', async ({
    page,
  }) => {
    const walletPanel = await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await openCustomizeFromMenu(page);

    await expect(page.getByRole('dialog', { name: /Customize/i })).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(walletPanel).toBeVisible();
    await expect(accountMenu).toBeHidden({ timeout: E2E_CHROME_TIMEOUT_MS });
  });

  test('closing Customize returns to the open wallet sheet', async ({
    page,
  }) => {
    const walletPanel = await openWalletFromDock(page);
    await openAccountMenu(page);
    const customize = await openCustomizeFromMenu(page);
    await customize.getByRole('button', { name: /Close customize/i }).click();
    await expect(customize).toBeHidden({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(walletPanel).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Account' })).toBeHidden();
  });

  test('mood preview closes the wallet so the page bar is visible', async ({
    page,
  }) => {
    await openWalletFromDock(page);
    await openAccountMenu(page);
    const customize = await openCustomizeFromMenu(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customize);

    await moodSheet.getByRole('button', { name: /^Noir/ }).click();
    await expect(page.locator('.portfolio-mood-preview-bar')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(walletPanelLocator(page)).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /Moods/i })).toBeHidden();
  });

  test('Mood sheet stacks over Customize then returns to Customize and wallet', async ({
    page,
  }) => {
    const walletPanel = await openWalletFromDock(page);
    await openAccountMenu(page);
    const customize = await openCustomizeFromMenu(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customize);

    await moodSheet.getByRole('button', { name: /Close moods/i }).click();
    await expect(moodSheet).toBeHidden({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(customize).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });

    await customize.getByRole('button', { name: /Close customize/i }).click();
    await expect(customize).toBeHidden({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(walletPanel).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Account' })).toBeHidden();
  });

  test('back from Edit profile returns to the Account menu with the wallet open', async ({
    page,
  }) => {
    await page.route('**/api/profile/editor**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          accountId: COLLECTIBLES_VAULT_OWNER,
          hasProfile: true,
          name: 'Vault',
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

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();

    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor.locator('#profile-editor-name')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });

    await editor.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(accountMenu).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(editor).toBeHidden();
    await expect(accountMenu).not.toHaveAttribute('data-stack-covered', 'true');
    await expect(walletPanelLocator(page)).toBeVisible();
  });

  test('wallet avatar opens the owner page', async ({ page }) => {
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await openWalletFromDock(page);
    await page.locator('a.account-drawer-face').click();
    await expect(page).toHaveURL(
      new RegExp(`/@${COLLECTIBLES_VAULT_OWNER}(?:/)?$`),
      { timeout: E2E_CHROME_TIMEOUT_MS }
    );
    await expect(walletPanelLocator(page)).toHaveCount(0);
    await expect(
      page.locator('.portfolio-identity .portfolio-name').first()
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await openWalletFromDock(page);
    await page.locator('a.account-drawer-avatar-link').click();
    await expect(page).toHaveURL(
      new RegExp(`/@${COLLECTIBLES_VAULT_OWNER}(?:/)?$`),
      { timeout: E2E_CHROME_TIMEOUT_MS }
    );
    await expect(walletPanelLocator(page)).toHaveCount(0);
  });

  test('App access opens from Account and close returns to the menu', async ({
    page,
  }) => {
    await openWalletFromDock(page);
    const accountMenu = await openAccountMenu(page);
    await accountMenu.getByRole('button', { name: /App access/ }).click();

    const access = page.getByRole('dialog', { name: 'App access' });
    await expect(access).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(access.getByText('Session key')).toBeVisible();
    await expect(
      access.getByRole('button', { name: 'Close app access' })
    ).toBeVisible();

    await access.getByRole('button', { name: 'Close app access' }).click();
    await expect(access).toBeHidden({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(accountMenu).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(walletPanelLocator(page)).toBeVisible();
  });
});
