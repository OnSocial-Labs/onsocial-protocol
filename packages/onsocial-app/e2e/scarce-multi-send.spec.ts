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

test('multi-copy send accepts a second recipient and a note on every kind', async ({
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
  const sendNow = transfer.getByRole('button', {
    name: 'Transfer',
    exact: true,
  });
  await expect(sendNow).toBeEnabled();
  await sendNow.click();
  await expect(transfer.getByText('Required', { exact: true })).toBeVisible();
  await expect(transfer.locator('textarea')).toHaveCount(1);
  await expect(transfer.getByText('Anyone can see this note.')).toBeVisible();
  await expect(transfer.getByText('1 of 2 copies')).toBeVisible();
  await transfer.getByRole('button', { name: 'Add recipient' }).click();
  await expect(transfer.getByText('2 of 2 copies')).toBeVisible();
  await expect(
    transfer.getByRole('button', { name: 'Add recipient' })
  ).toHaveCount(0);
  await expect(transfer.getByLabel('Note for recipient 2')).toHaveCount(1);
  await expect(transfer.getByText('Anyone can see this note.')).toHaveCount(2);

  const fields = transfer.locator('input[id*="-to-"]');
  await fields.nth(0).fill('bob.near');
  await fields.nth(1).fill('bob.near');
  await expect(transfer.getByText('Each recipient once.')).toBeVisible();
});

test('postcard transfer keeps the note field', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    const fulfill = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data }),
      });
    if (raw.includes('ScarcesOwnedBy')) {
      return fulfill({
        scarcesTokenOwners: [
          {
            tokenId: 'postcard-note:2',
            ownerId: COLLECTIBLES_VAULT_OWNER,
            burned: false,
            collectionId: 'postcard-note',
            appId: null,
            mintedBlockTimestamp: 1,
            updatedBlockTimestamp: 3,
          },
          {
            tokenId: 'postcard-note:1',
            ownerId: COLLECTIBLES_VAULT_OWNER,
            burned: false,
            collectionId: 'postcard-note',
            appId: null,
            mintedBlockTimestamp: 1,
            updatedBlockTimestamp: 4,
          },
        ],
      });
    }
    if (raw.includes('ScarcesCollectionsCurrentByIds')) {
      return fulfill({
        scarcesCollectionsCurrent: [
          {
            collectionId: 'postcard-note',
            creatorId: 'alice.near',
            appId: null,
            price: '2000000000000000000000000',
            totalSupply: 10,
            mintedCount: 2,
            remaining: 9,
            transferable: true,
            title: 'Postcard Note',
            kind: 'postcard',
            mediumKind: 'postcard',
            metadataTemplate: JSON.stringify({
              title: 'Postcard Note',
              extra: JSON.stringify({ kind: 'postcard' }),
            }),
            extraJson: JSON.stringify({ kind: 'postcard' }),
            createdBlockHeight: 1,
            createdBlockTimestamp: 1,
            updatedBlockHeight: 1,
            updatedBlockTimestamp: 1,
          },
        ],
      });
    }
    if (raw.includes('ScarcesActiveListings')) {
      return fulfill({ scarcesActiveListings: [] });
    }
    if (raw.includes('ScarcesEvents') || raw.includes('TokenHistory')) {
      return fulfill({ scarcesEvents: [] });
    }
    return route.continue();
  });
  await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}/collectibles`);
  await expect(page.getByText('Postcard Note').first()).toBeVisible();
  await page.getByRole('button', { name: 'Manage Postcard Note' }).click();
  await page.getByRole('menuitem', { name: 'Transfer' }).click();
  const send = page.getByRole('dialog', { name: 'Send' });
  const transfer = page.getByRole('dialog', { name: 'Transfer' });
  await expect(send.or(transfer)).toBeVisible();
  if (await send.isVisible()) {
    await send.getByRole('button', { name: /^Send #1/ }).click();
  }

  const note = transfer.locator('textarea');
  await expect(note).toHaveCount(1);
  await expect(note).toBeVisible();
  await expect(transfer.getByText('Anyone can see this note.')).toBeVisible();
  await note.fill('Wish you were here');
  await expect(note).toHaveValue('Wish you were here');

  await transfer.getByRole('button', { name: 'Add recipient' }).click();
  const recipientNotes = transfer.locator('textarea');
  await expect(recipientNotes).toHaveCount(2);
  await expect(transfer.getByLabel('Note for recipient 1')).toHaveValue(
    'Wish you were here'
  );
  await expect(transfer.getByLabel('Note for recipient 2')).toHaveAttribute(
    'placeholder',
    'Optional'
  );
  await expect(
    transfer.getByText('Used unless a recipient has their own note.')
  ).toHaveCount(0);
  await transfer.getByLabel('Note for recipient 2').fill('See you soon');

  await transfer.getByRole('button', { name: 'Remove recipient 2' }).click();
  await expect(transfer.locator('textarea')).toHaveCount(1);
  await expect(transfer.locator('textarea')).toHaveValue('Wish you were here');
});
