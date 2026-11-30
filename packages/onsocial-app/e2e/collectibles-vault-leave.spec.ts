import { expect, test } from '@playwright/test';
import {
  COLLECTIBLES_VAULT_OWNER,
  stubCollectiblesVaultGraph,
} from './helpers/collectibles-vault';
import {
  seedE2eWallet,
  stubCollectionPageGraph,
} from './helpers/collection-page';
import {
  setE2eGraphDrop,
  setE2eGraphDrops,
  setE2eGraphVault,
} from './helpers/e2e-graph';
import {
  dismissNextDevOverlay,
  expectCollectiblesChrome,
  expectGlassSheetVisible,
  gotoApp,
  waitForPortfolioClientReady,
} from './helpers';

/**
 * Open Collectibles from a drop keeps that drop covered, then Back uncovers it.
 * A second Open Collectibles while already on the vault closes the sheet
 * opened there. A vault opened from the drawer still returns to that drawer.
 */
test.describe.configure({ retries: 0 });

const OWNER = COLLECTIBLES_VAULT_OWNER;
const VAULT = `/@${OWNER}/collectibles`;
const DRAWER = `/@${OWNER}?tab=collection`;

test.describe('collectibles vault leave', () => {
  test('Open Collectibles from a drop returns to that drop', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphDrops(page, 'covers');
    await setE2eGraphDrop(page, 'default');
    await setE2eGraphVault(page, 'default');
    await stubCollectiblesVaultGraph(page);
    await stubCollectionPageGraph(page);
    await seedE2eWallet(page, OWNER);

    await gotoApp(page, '/drops');
    await dismissNextDevOverlay(page);

    // Role label + corner hit — creator byline covers the link center.
    const openDrop = page.getByRole('link', { name: 'Open Night Drive' });
    await expect(openDrop).toBeVisible({ timeout: 30_000 });
    await openDrop.click({ position: { x: 16, y: 16 } });
    await expect(page.locator('[data-drop-layer-sheet]')).toHaveCount(1);

    const openCollectibles = page
      .locator('[data-drop-layer-sheet]')
      .getByRole('link', { name: 'Open Collectibles' });
    await expect(openCollectibles).toHaveAttribute('href', VAULT);
    await openCollectibles.click();
    await expect(page).toHaveURL(new RegExp(`${VAULT}/?$`));
    // The drop stays mounted and covered. It does not unmount onto Drops.
    await expect(page.locator('[data-drop-layer-sheet]')).toBeHidden();
    await expectCollectiblesChrome(page);

    await page.locator('.portfolio-summon-back').click();
    const sheet = page.locator('[data-drop-layer-sheet]');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText('Night Drive');
    await expect(page).not.toHaveURL(/tab=collection/);
    await expect(page).not.toHaveURL(new RegExp(`${VAULT}/?$`));
  });

  test('dock Back from a drawer-opened vault returns to that drawer', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphVault(page, 'default');
    await stubCollectiblesVaultGraph(page);
    await seedE2eWallet(page, OWNER);

    await gotoApp(page, DRAWER);
    await dismissNextDevOverlay(page);
    await waitForPortfolioClientReady(page);
    await expect(page).toHaveURL(new RegExp(`tab=collection`));
    await expectGlassSheetVisible(page);

    // Accessible name is "See all · N" / "Open vault · N", not the bare verb.
    const openVault = page.getByRole('link', { name: /See all|Open vault/ });
    await expect(openVault).toBeVisible({ timeout: 30_000 });
    await expect(openVault).toHaveAttribute('href', VAULT);
    await openVault.click();
    await expect(page).toHaveURL(new RegExp(`${VAULT}/?$`));
    await expectCollectiblesChrome(page);

    await page.locator('.portfolio-summon-back').click();
    await expect(page).toHaveURL(new RegExp(`/@${OWNER}/?\\?tab=collection`));
    await expectGlassSheetVisible(page);
  });
});
