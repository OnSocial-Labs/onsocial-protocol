import { expect, test } from '@playwright/test';
import { seedE2eWallet } from './helpers/collection-page';
import { COLLECTIBLES_VAULT_OWNER } from './helpers/collectibles-vault';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  expectPortfolioIdentityOrSkip,
  gotoApp,
  openAccountMenu,
  openCustomizeSheet,
  openMoodSheetFromCustomize,
  waitForPortfolioClientReady,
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
    await expect(
      moodSheet.getByRole('button', { name: /Close moods/i })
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
      0
    );

    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
    await expect(walletPanelLocator(page)).toBeVisible();
  });

  test('layout choice opens the face preview bar', async ({ page }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const card = customizeSheet.getByRole('button', {
      name: 'Card',
      exact: true,
    });
    const cover = customizeSheet.getByRole('button', {
      name: 'Cover',
      exact: true,
    });
    await expect(card).toBeVisible();
    await expect(cover).toBeVisible();
    await expect(
      customizeSheet.getByText('Save from the bar when it looks right.')
    ).toHaveCount(0);

    const cardPressed = await card.getAttribute('aria-pressed');
    if (cardPressed === 'true') {
      await cover.click();
    } else {
      await card.click();
    }

    const layoutBar = page.locator(
      '.portfolio-face-preview-bar:not(.portfolio-mood-preview-bar)'
    );
    await layoutBar.waitFor({
      state: 'visible',
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(
      layoutBar.getByRole('button', { name: /Cancel/i })
    ).toBeVisible();
    await expect(
      layoutBar.getByRole('button', { name: /Save/i })
    ).toBeVisible();
    await expect(walletPanelLocator(page)).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /Customize/i })).toHaveCount(
      0
    );

    await layoutBar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
    await expect(walletPanelLocator(page)).toBeVisible();
  });

  test('Customize names a saved pin and keeps the Account row unlabeled', async ({
    page,
  }) => {
    const customizeSheet = await openCustomizeSheet(page);
    await expect(
      customizeSheet.getByText('Saved', { exact: true })
    ).toHaveCount(0);
    await expect(
      customizeSheet.getByText('Change', { exact: true })
    ).toHaveCount(0);
    await expect(
      customizeSheet.getByText('Save from the bar when it looks right.')
    ).toHaveCount(0);

    const songRow = customizeSheet
      .locator('button.customize-pin-summary')
      .first();
    await expect(songRow).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(songRow).not.toHaveText(/Saved/);
    await expect(songRow).toHaveText(/No song/);

    await songRow.click();
    const songSheet = page.getByRole('dialog', { name: 'Song' });
    await expect(songSheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      songSheet.getByRole('button', { name: 'No song' })
    ).toBeVisible();
    await expect(songSheet.getByRole('button', { name: 'Save' })).toBeEnabled();
    await songSheet.getByRole('button', { name: /Close song/i }).click();
    await expect(songSheet).toBeHidden({ timeout: E2E_CHROME_TIMEOUT_MS });

    const bookLabel = customizeSheet.locator('.customize-sheet-label', {
      hasText: /^Book$/,
    });
    if ((await bookLabel.count()) > 0) {
      const bookRow = customizeSheet
        .locator('.customize-sheet-section')
        .filter({ has: bookLabel })
        .locator('button.customize-pin-summary');
      await expect(bookRow).toBeVisible();
      await expect(bookRow).not.toHaveText(/Saved/);
      await expect(bookRow).not.toHaveText(/^\s*$/);
    }

    await customizeSheet
      .getByRole('button', { name: /Close customize/i })
      .click();
    await expect(walletPanelLocator(page)).toBeVisible();
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await expect(
      accountMenu.getByRole('button', { name: /Customize page/i })
    ).toBeVisible();
    await expect(accountMenu.getByText('Mood, layout, song')).toHaveCount(0);
  });

  test('Berry locked Gold shows the price and Unlock on the preview bar', async ({
    page,
  }) => {
    await seedE2eWallet(page, 'berrysamba.testnet');
    await gotoApp(page, '/@berrysamba.testnet');
    await expectPortfolioIdentityOrSkip(page, 'berrysamba.testnet');
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    const goldRow = moodSheet.getByRole('button', { name: /^Gold/ });
    await expect(goldRow).toBeVisible();
    await expect(goldRow.getByText('250 SOCIAL')).toBeVisible();

    await goldRow.click();
    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      bar.getByRole('button', { name: 'Unlock · 250' })
    ).toBeVisible();
    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
  });

  test('Berry locked Holographic shows the price and Unlock on the preview bar', async ({
    page,
  }) => {
    await seedE2eWallet(page, 'berrysamba.testnet');
    await gotoApp(page, '/@berrysamba.testnet');
    await expectPortfolioIdentityOrSkip(page, 'berrysamba.testnet');
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    const holoRow = moodSheet.getByRole('button', { name: /^Holographic/ });
    await expect(holoRow).toBeVisible();
    await expect(holoRow.getByText('350 SOCIAL')).toBeVisible();

    await holoRow.click();
    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      bar.getByRole('button', { name: 'Unlock · 350' })
    ).toBeVisible();
    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
  });

  test('Holographic name stays foil letters in light theme and reduced motion', async ({
    page,
  }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    await moodSheet.getByRole('button', { name: /^Holographic/ }).click();

    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(bar.getByText('Holographic')).toBeVisible();

    const name = page.locator('.portfolio-name');
    await expect(name).toBeVisible();
    await expect
      .poll(async () =>
        name.evaluate((el) => getComputedStyle(el).backgroundClip)
      )
      .toBe('text');
    await expect
      .poll(async () =>
        name.evaluate((el) => {
          const cs = getComputedStyle(el);
          return `${cs.animationName}|${cs.backgroundSize}`;
        })
      )
      .toBe('mood-finish-holo-name-glow|200% 100%');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect
      .poll(async () =>
        name.evaluate((el) => {
          const cs = getComputedStyle(el);
          return `${cs.backgroundClip}|${cs.animationName}`;
        })
      )
      .toBe('text|none');

    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'light');
    });
    await expect
      .poll(async () =>
        name.evaluate((el) =>
          getComputedStyle(el).getPropertyValue('--holo-name-cyan').trim()
        )
      )
      .toBe('rgb(0 92 128)');
    await expect
      .poll(async () =>
        name.evaluate((el) => getComputedStyle(el).backgroundClip)
      )
      .toBe('text');

    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
  });

  test('DAO council Propose mood names treasury spend and Gold treasury gate', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, '/@governance.onsocial.testnet');
    await expectPortfolioIdentityOrSkip(page, 'governance.onsocial.testnet');
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    const tools = page.getByRole('navigation', { name: 'DAO tools' });
    await tools.getByRole('button', { name: 'Manage' }).click();
    const manageDialog = page.getByRole('dialog', { name: 'Manage' });
    await expect(manageDialog).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await manageDialog.getByRole('menuitem', { name: /Propose mood/i }).click();

    const moodSheet = page.getByRole('dialog', { name: 'Propose mood' });
    await expect(moodSheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      moodSheet.getByText('Paid moods spend treasury SOCIAL.')
    ).toBeVisible();
    await expect(
      moodSheet.getByRole('button', { name: /Close propose mood/i })
    ).toBeVisible();

    const goldRow = moodSheet.getByRole('button', { name: /^Gold/ });
    await expect(goldRow).toBeVisible();
    await goldRow.click();
    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      bar.getByRole('button', {
        name: /Need 250 SOCIAL|Propose unlock · 250/,
      })
    ).toBeVisible();
    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(moodSheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });

    const holoRow = moodSheet.getByRole('button', { name: /^Holographic/ });
    await expect(holoRow).toBeVisible();
    await expect(holoRow.getByText('350 SOCIAL')).toBeVisible();
    await holoRow.click();
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      bar.getByRole('button', {
        name: /Need 350 SOCIAL|Propose unlock · 350/,
      })
    ).toBeVisible();
  });

  test('Berry song picker names the album', async ({ page }) => {
    await seedE2eWallet(page, 'berrysamba.testnet');
    await gotoApp(page, '/@berrysamba.testnet');
    await expectPortfolioIdentityOrSkip(page, 'berrysamba.testnet');
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const songRow = customizeSheet
      .locator('button.customize-pin-summary')
      .first();
    await expect(songRow).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(songRow).not.toHaveText(/Saved/);
    await songRow.click();

    const songSheet = page.getByRole('dialog', { name: 'Song' });
    await expect(songSheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      songSheet.getByRole('button', { name: /Onsocial music album #1/i })
    ).toBeVisible();
  });
});
