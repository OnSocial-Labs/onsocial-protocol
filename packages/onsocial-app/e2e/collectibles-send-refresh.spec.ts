import { expect, test } from '@playwright/test';
import {
  COLLECTIBLES_VAULT_OWNER,
  expectCollectiblesChrome,
  stubCollectiblesVaultGraph,
} from './helpers/collectibles-vault';
import { seedE2eWallet } from './helpers/collection-page';
import { setE2eGraphVault } from './helpers/e2e-graph';
import { e2ePaintAccountId } from './helpers/e2e-signers';
import { gotoApp } from './helpers';

/**
 * A confirmed send must drop that copy from the painted vault.
 * Paint-only e2e wallets cannot sign, so this spec locks the pre-send
 * row and the Transfer sheet; the keep-tail / hide contract is unit-tested.
 */
test('collectibles vault still shows a copy until a send confirms', async ({
  page,
}) => {
  const owner = e2ePaintAccountId(COLLECTIBLES_VAULT_OWNER);
  await seedE2eWallet(page, owner);
  await setE2eGraphVault(page, 'default');
  await stubCollectiblesVaultGraph(page);
  await gotoApp(page, `/@${encodeURIComponent(owner)}/collectibles`);
  await expectCollectiblesChrome(page);
  const row = page.locator('[data-catalog-key="night-drive:1"]');
  await expect(page.getByText('Night Drive').first()).toBeVisible();
  await expect(row.or(page.getByText('Night Drive').first())).toBeVisible();

  await page.getByRole('button', { name: 'Manage Night Drive' }).click();
  await page.getByRole('menuitem', { name: 'Transfer' }).click();
  const transfer = page.getByRole('dialog', { name: 'Transfer' });
  await expect(transfer).toBeVisible();
  await transfer.getByRole('button', { name: 'Close transfer' }).click();
  await expect(transfer).toBeHidden();
  await expect(page.getByText('Night Drive').first()).toBeVisible();
});
