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
 * Vault leave + Open Collectibles from a drop already on the vault.
 * Part 1: second Open Collectibles unmounts the drop on the live vault.
 * Part 2: dock Back leaves to the in-tab previous screen, not always the drawer.
 */
test.describe.configure({ retries: 0 });

const OWNER = COLLECTIBLES_VAULT_OWNER;
const VAULT = `/@${OWNER}/collectibles`;
const DRAWER = `/@${OWNER}?tab=collection`;

test.describe('collectibles vault leave', () => {
  test('Open Collectibles parks a drop from Drops, and Back returns to Drops', async ({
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
    // The drop stays mounted under the vault so one Back can restore it.
    const parkedDrop = page.locator('[data-drop-layer-sheet]');
    await expect(parkedDrop).toHaveCount(1);
    await expect(parkedDrop).not.toBeVisible();
    await expectCollectiblesChrome(page);

    // Second Open Collectibles from a drop already seated on this vault.
    const gateRow = page
      .locator('.collectibles-holding-row')
      .filter({ hasText: 'Gate Pass' });
    await expect(gateRow).toBeVisible({ timeout: 30_000 });
    await expect(
      gateRow.getByRole('button', { name: 'Show pass Gate Pass' })
    ).toBeVisible();
    await expect(
      gateRow.getByRole('link', { name: 'Open drop for Gate Pass' })
    ).toBeVisible();
    await gateRow
      .getByRole('link', { name: 'Open drop for Gate Pass' })
      .click({ position: { x: 16, y: 16 } });
    await expect(page.locator('[data-drop-layer-sheet]')).toHaveCount(1);

    const openAgain = page
      .locator('[data-drop-layer-sheet]')
      .getByRole('link', { name: 'Open Collectibles' });
    await expect(openAgain).toHaveAttribute('href', VAULT);
    await openAgain.click();

    await expect(page).toHaveURL(new RegExp(`${VAULT}/?$`));
    await expect(page.locator('[data-drop-layer-sheet]')).toHaveCount(0);
    await expectCollectiblesChrome(page);
    await expect(
      gateRow.getByRole('button', { name: 'Show pass Gate Pass' })
    ).toBeVisible();
    await expect(
      gateRow.getByRole('link', { name: 'Open drop for Gate Pass' })
    ).toBeVisible();
    await expect(
      page
        .locator('.collectibles-holding-row')
        .filter({ hasText: 'Night Drive' })
        .getByRole('button', { name: 'Play Night Drive' })
    ).toBeVisible();

    await page.locator('.portfolio-summon-back').click();
    await expect(page).toHaveURL(/\/drops\/?$/);
    await expect(page.locator('.glass-sheet-root.is-visible')).toHaveCount(0);
    await expect(page.locator('[data-drop-layer-sheet]')).toHaveCount(0);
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
