import { expect, test } from '@playwright/test';
import { seedE2eWallet } from './helpers/collection-page';
import { COLLECTIBLES_VAULT_OWNER } from './helpers/collectibles-vault';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  expectPortfolioIdentityOrSkip,
  gotoApp,
  openCustomizeSheet,
  openMoodSheetFromCustomize,
  walletPanelLocator,
} from './helpers';

const BUILT_IN_ROWS = [
  'Protocol',
  'Lead',
  'Business',
  'Noir',
  'Creative',
  'Celebration',
  'Build',
  'Journal',
] as const;

test.describe('mood picker', () => {
  test.beforeEach(async ({ page }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);
  });

  test('lists every built-in mood and the premium store sections', async ({
    page,
  }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);

    for (const label of BUILT_IN_ROWS) {
      await expect(
        moodSheet.getByRole('button', { name: new RegExp(`^${label}`) })
      ).toBeVisible();
    }
    for (const title of [
      'Presence',
      'Expression',
      'Voice',
      'Finishes',
      'Voices',
    ]) {
      await expect(moodSheet.getByText(title, { exact: true })).toBeVisible();
    }
    await expect(
      moodSheet.getByRole('button', { name: /^Terminal/ })
    ).toBeVisible();

    // Expired seasonal moods stay hidden.
    await expect(
      moodSheet.getByRole('button', { name: /^Summer/ })
    ).toHaveCount(0);
  });

  test('each row renders in its own mood with a readable accent', async ({
    page,
  }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    const noirRow = moodSheet.getByRole('button', { name: /^Noir/ });
    const accent = await noirRow.evaluate((el) =>
      getComputedStyle(el).getPropertyValue('--mood-preset-accent').trim()
    );
    expect(accent).toBeTruthy();

    await page.emulateMedia({ colorScheme: 'light' });
    const accentLight = await noirRow.evaluate((el) =>
      getComputedStyle(el).getPropertyValue('--mood-preset-accent-light').trim()
    );
    expect(accentLight).toBeTruthy();
    expect(accentLight).not.toBe(accent);
  });

  test('tapping a mood opens live preview with cancel returning to the sheet', async ({
    page,
  }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    await moodSheet.getByRole('button', { name: /^Noir/ }).click();

    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(bar.getByRole('button', { name: /Cancel/i })).toBeVisible();
    await expect(bar.getByRole('button', { name: /Save/i })).toBeVisible();
    await expect(walletPanelLocator(page)).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /Customize/i })).toHaveCount(
      0,
    );

    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(page.getByRole('dialog', { name: /Customize/i })).toBeVisible();
  });

  test('layout choice opens the face preview bar', async ({ page }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const card = customizeSheet.getByRole('button', { name: 'Card', exact: true });
    const cover = customizeSheet.getByRole('button', { name: 'Cover', exact: true });
    await expect(card).toBeVisible();
    await expect(cover).toBeVisible();

    const cardPressed = await card.getAttribute('aria-pressed');
    if (cardPressed === 'true') {
      await cover.click();
    } else {
      await card.click();
    }

    const layoutBar = page.locator(
      '.portfolio-face-preview-bar:not(.portfolio-mood-preview-bar)',
    );
    await layoutBar.waitFor({
      state: 'visible',
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(layoutBar.getByRole('button', { name: /Cancel/i })).toBeVisible();
    await expect(layoutBar.getByRole('button', { name: /Save/i })).toBeVisible();
    await expect(walletPanelLocator(page)).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /Customize/i })).toHaveCount(
      0,
    );
  });
});