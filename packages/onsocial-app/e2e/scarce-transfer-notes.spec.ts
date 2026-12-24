import { expect, test } from '@playwright/test';
import {
  COLLECTIBLES_VAULT_OWNER,
  expectCollectiblesChrome,
} from './helpers/collectibles-vault';
import { seedE2eWallet } from './helpers/collection-page';
import { gotoApp } from './helpers';

const NOTE = 'Wish you were here';

async function stubNotedVault(
  page: import('@playwright/test').Page,
  opts: { visitor?: boolean } = {}
) {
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
            tokenId: 'night-note:1',
            ownerId: COLLECTIBLES_VAULT_OWNER,
            burned: false,
            collectionId: 'night-note',
            appId: null,
            mintedBlockTimestamp: 1,
            updatedBlockTimestamp: 4,
            noteMemo: NOTE,
            noteSenderId: 'maya.near',
            noteSentAt: '1720000000000000000',
          },
        ],
      });
    }
    if (raw.includes('ScarcesCollectionsCurrentByIds')) {
      return fulfill({
        scarcesCollectionsCurrent: [
          {
            collectionId: 'night-note',
            creatorId: 'alice.near',
            appId: null,
            price: '2000000000000000000000000',
            totalSupply: 10,
            mintedCount: 1,
            remaining: 9,
            transferable: true,
            title: 'Night Note',
            kind: 'audio',
            mediumKind: 'audio',
            metadataTemplate: JSON.stringify({
              title: 'Night Note',
              extra: JSON.stringify({ kind: 'audio' }),
            }),
            extraJson: JSON.stringify({ kind: 'audio' }),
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
    if (raw.includes('TokenHistory') || raw.includes('ScarcesEvents')) {
      return fulfill({
        scarcesEvents: [
          {
            eventType: 'SCARCE_UPDATE',
            operation: 'transfer',
            author: 'maya.near',
            blockHeight: 20,
            blockTimestamp: '1720000000000000000',
            tokenId: 'night-note:1',
            collectionId: 'night-note',
            ownerId: COLLECTIBLES_VAULT_OWNER,
            oldOwner: 'maya.near',
            senderId: 'maya.near',
            memo: NOTE,
            extraData: JSON.stringify({
              old_owner_id: 'maya.near',
              memo: NOTE,
            }),
            id: 'receipt-2-SCARCE_UPDATE-transfer',
          },
        ],
      });
    }
    return route.continue();
  });
  if (!opts.visitor) {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
  }
}

test('owner collectibles show the note envelope and open the note sheet', async ({
  page,
}) => {
  await stubNotedVault(page);
  await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}/collectibles`);
  await expectCollectiblesChrome(page);
  await expect(page.getByText('Night Note').first()).toBeVisible();
  const envelope = page.getByRole('button', { name: 'Note for Night Note' });
  await expect(envelope).toBeVisible();
  await envelope.click();
  const sheet = page.getByRole('dialog', { name: 'Note' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(NOTE)).toBeVisible();
  await sheet.getByRole('button', { name: 'History' }).click();
  const history = page.getByRole('dialog', { name: 'History' });
  await expect(history).toBeVisible();
  await expect(
    history.getByText('Notes are visible to everyone.')
  ).toBeVisible();
  await expect(history.getByRole('button', { name: NOTE })).toBeVisible();
});

test('visitor collectibles hide the note envelope', async ({ page }) => {
  await stubNotedVault(page, { visitor: true });
  await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}/collectibles`);
  await expect(page.getByText('Night Note').first()).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Note for Night Note' })
  ).toHaveCount(0);
});
