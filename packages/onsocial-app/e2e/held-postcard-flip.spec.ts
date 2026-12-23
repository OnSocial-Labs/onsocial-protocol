import { expect, test, type Page } from '@playwright/test';
import { COLLECTIBLES_VAULT_OWNER } from './helpers/collectibles-vault';
import { seedE2eWallet } from './helpers/collection-page';
import { gotoApp } from './helpers';

const COVER = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><rect width="1200" height="1200" fill="#1c4d6e"/><circle cx="600" cy="600" r="210" fill="#f4f4f4"/></svg>'
)}`;
const COVER_B = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><rect width="1200" height="1200" fill="#6e3b1c"/><circle cx="600" cy="600" r="210" fill="#f4e4c4"/></svg>'
)}`;

function collectionRow(opts: {
  collectionId: string;
  title: string;
  kind: string;
  coverMedia: string;
}) {
  return {
    collectionId: opts.collectionId,
    creatorId: 'alice.near',
    appId: null,
    price: '2000000000000000000000000',
    allowlistPrice: null,
    totalSupply: 10,
    mintedCount: 2,
    remaining: 8,
    startTime: null,
    endTime: null,
    createdAt: 1_700_000_000_000,
    mintMode: null,
    maxPerWallet: null,
    paused: false,
    cancelled: false,
    banned: false,
    transferable: true,
    renewable: false,
    maxRedeems: null,
    randomAssignment: false,
    appCommissionBps: null,
    title: opts.title,
    media: null,
    description: null,
    kind: opts.kind,
    mediumKind: opts.kind,
    sourcePostPath: null,
    metadataTemplate: JSON.stringify({
      title: opts.title,
      media: opts.coverMedia,
      extra: JSON.stringify({ kind: opts.kind }),
    }),
    metadata: null,
    extraJson: JSON.stringify({ kind: opts.kind }),
    royaltyJson: null,
    createdBlockHeight: 1,
    createdBlockTimestamp: 1,
    updatedBlockHeight: 1,
    updatedBlockTimestamp: 1,
  };
}

function ownedRow(opts: {
  tokenId: string;
  collectionId: string;
  updatedBlockTimestamp: number;
}) {
  return {
    tokenId: opts.tokenId,
    ownerId: COLLECTIBLES_VAULT_OWNER,
    burned: false,
    collectionId: opts.collectionId,
    appId: null,
    mintedBlockTimestamp: 1,
    updatedBlockTimestamp: opts.updatedBlockTimestamp,
  };
}

async function stubHeldPostcardVault(page: Page): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    let query = '';
    let variables: Record<string, unknown> = {};
    try {
      const body = JSON.parse(raw) as {
        query?: string;
        variables?: Record<string, unknown>;
      };
      query = String(body.query ?? '');
      variables = body.variables ?? {};
    } catch {
      query = raw;
    }
    const fulfill = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data }),
      });

    if (query.includes('ScarcesOwnedBy')) {
      return fulfill({
        scarcesTokenOwners: [
          ownedRow({
            tokenId: 'postcard-note:1',
            collectionId: 'postcard-note',
            updatedBlockTimestamp: 4,
          }),
          ownedRow({
            tokenId: 'harbor-card:1',
            collectionId: 'harbor-card',
            updatedBlockTimestamp: 3,
          }),
          ownedRow({
            tokenId: 'harbor-card:2',
            collectionId: 'harbor-card',
            updatedBlockTimestamp: 2,
          }),
          ownedRow({
            tokenId: 'night-drive:1',
            collectionId: 'night-drive',
            updatedBlockTimestamp: 1,
          }),
        ],
      });
    }
    if (query.includes('ScarcesCollectionsCurrentByIds')) {
      return fulfill({
        scarcesCollectionsCurrent: [
          collectionRow({
            collectionId: 'postcard-note',
            title: 'Postcard Note',
            kind: 'postcard',
            coverMedia: COVER,
          }),
          collectionRow({
            collectionId: 'harbor-card',
            title: 'Harbor Card',
            kind: 'postcard',
            coverMedia: COVER_B,
          }),
          collectionRow({
            collectionId: 'night-drive',
            title: 'Night Drive',
            kind: 'audio',
            coverMedia: COVER,
          }),
        ],
      });
    }
    if (query.includes('ScarcesActiveListings')) {
      return fulfill({ scarcesActiveListings: [] });
    }
    if (query.includes('TokenHistory')) {
      const tokenId = String(variables.tokenId ?? '');
      return fulfill({
        scarcesEvents: tokenId
          ? [
              {
                id: 'receipt-1-SCARCE_UPDATE-transfer',
                eventType: 'SCARCE_UPDATE',
                operation: 'transfer',
                author: 'maya.near',
                blockHeight: 12,
                blockTimestamp: 1_720_000_000_000,
                tokenId,
                memo: 'Wish you were here',
                extraData: JSON.stringify({
                  old_owner_id: 'maya.near',
                  sender_id: 'maya.near',
                  token_id: tokenId,
                  memo: 'Wish you were here',
                }),
              },
            ]
          : [],
      });
    }
    if (query.includes('ScarcesEvents')) {
      return fulfill({ scarcesEvents: [] });
    }
    return route.continue();
  });
}

async function openHeldPostcardVault(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
  await stubHeldPostcardVault(page);
  await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}/collectibles`);
  await expect(page.getByText('Postcard Note').first()).toBeVisible({
    timeout: 30_000,
  });
}

async function expectPostcardFlip(
  page: Page,
  root: ReturnType<Page['locator']>
) {
  const box = await root.boundingBox();
  expect(box).toBeTruthy();
  expect(Math.abs(box!.width - box!.height * 1.5)).toBeLessThan(2);
}

test.describe('held postcard flip', () => {
  test('shelf postcard flips to the transfer note', async ({ page }) => {
    await openHeldPostcardVault(page);

    const shelf = page.locator('.collectibles-holding-row').filter({
      hasText: 'Postcard Note',
    });
    const face = shelf.locator('.market-listing-thumb.is-postcard-flip');
    await expect(face).toBeVisible();
    await expectPostcardFlip(page, face);

    const audio = page.locator('.collectibles-holding-row').filter({
      hasText: 'Night Drive',
    });
    await expect(
      audio.getByRole('button', { name: 'Show postcard back' })
    ).toHaveCount(0);

    const flip = shelf.getByRole('button', { name: 'Show postcard back' });
    await expect(flip).toBeVisible();
    await flip.click();
    await expect(shelf.locator('.postcard-flip')).toHaveAttribute(
      'data-face',
      'back'
    );
    await expect(shelf.locator('.postcard-flip-note')).toHaveText(
      'Wish you were here'
    );
    await expect(shelf.locator('.postcard-flip-sender')).toHaveAttribute(
      'href',
      /@maya\.near/
    );
    await expect(shelf.locator('.postcard-flip-when')).toContainText('2024');
    await expect(
      shelf.getByRole('button', { name: 'Show postcard front' })
    ).toBeVisible();
  });

  test('held-editions sheet flips that copy to the transfer note', async ({
    page,
  }) => {
    await openHeldPostcardVault(page);
    await page.getByRole('button', { name: 'Open Harbor Card' }).click();
    const editions = page.getByRole('dialog', { name: 'Editions' });
    await expect(editions).toBeVisible();

    const copy = editions.locator('.held-edition-row').filter({
      hasText: '#1',
    });
    const face = copy.locator('.held-edition-postcard.is-postcard-flip');
    await expect(face).toBeVisible();
    await expectPostcardFlip(page, face);

    const flip = copy.getByRole('button', { name: 'Show postcard back' });
    await flip.click();
    await expect(copy.locator('.postcard-flip')).toHaveAttribute(
      'data-face',
      'back'
    );
    await expect(copy.locator('.postcard-flip-note')).toHaveText(
      'Wish you were here'
    );
    await expect(copy.locator('.postcard-flip-sender')).toHaveAttribute(
      'href',
      /@maya\.near/
    );
    await expect(copy.locator('.postcard-flip-when')).toContainText('2024');
    await expect(
      editions.getByRole('button', { name: 'Open drop for #1' })
    ).toBeVisible();
  });
});
