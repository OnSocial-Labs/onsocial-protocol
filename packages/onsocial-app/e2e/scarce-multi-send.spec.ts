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

test('multi-copy send accepts a shared note and a second recipient', async ({
  page,
}) => {
  const owner = e2ePaintAccountId(COLLECTIBLES_VAULT_OWNER);
  await seedE2eWallet(page, owner);
  await setE2eGraphVault(page, 'default');
  await stubCollectiblesVaultGraph(page);
  await gotoApp(page, `/@${encodeURIComponent(owner)}/collectibles`);
  await expectCollectiblesChrome(page);
  await expect(page.getByText('Night Drive').first()).toBeVisible();

  await page.getByRole('button', { name: 'Manage Night Drive' }).click();
  await page.getByRole('menuitem', { name: 'Transfer' }).click();
  const send = page.getByRole('dialog', { name: 'Send' });
  await send.getByRole('button', { name: /^Send #1/ }).click();

  const transfer = page.getByRole('dialog', { name: 'Transfer' });
  const note = transfer.locator('textarea');
  await expect(note).toBeVisible();
  await expect(transfer.getByText('1 of 2')).toBeVisible();
  await transfer.getByRole('button', { name: 'Add recipient' }).click();
  await expect(transfer.getByText('2 of 2')).toBeVisible();
  await expect(
    transfer.getByRole('button', { name: 'Add recipient' })
  ).toHaveCount(0);
  await expect(transfer.getByLabel('Note for recipient 2')).toBeVisible();

  const fields = transfer.locator('input[id*="-to-"]');
  await fields.nth(0).fill('bob.near');
  await fields.nth(1).fill('bob.near');
  await expect(transfer.getByText('Each recipient once.')).toBeVisible();
  await note.fill('Wish you were here');
  await expect(note).toHaveValue('Wish you were here');
});
