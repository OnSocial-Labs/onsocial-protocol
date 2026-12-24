import { expect, test, type Page } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

/**
 * A jacket-known drop below the fold is priced by its per-card catalog
 * read. That read asks for this drop alone. A page hydrate asks for every
 * collection on the page and returns no row. Mint, the edition, and the
 * hub link must be on the card while it is still below the viewport.
 */

const ONE_NEAR_YOCTO = '1000000000000000000000000';
const DROP_COLLECTION_ID = 'held-essay';
const OTHER_COLLECTION_ID = 'other-essay';
const DROP_TEXT = 'A drop announce.';
/**
 * Plain rows above the drop. Tuned on 390×844 so the article top lands
 * about 500px below the viewport fold (outside 160px, inside 900px).
 */
const PLAIN_BEFORE = 14;

type GraphBody = {
  query?: string;
  variables?: { ids?: string[] };
};

type CatalogCall = {
  index: number;
  at: number;
  ids: string[];
};

function plainRow(index: number) {
  return {
    accountId: 'alice.near',
    postId: `plain-${index}`,
    value: JSON.stringify({
      v: 1,
      text: `Plain note ${index}.`,
    }),
    blockHeight: 800 - index,
    blockTimestamp: 1_700_000_000,
    receiptId: `receipt-plain-${index}`,
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: '',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: 'Alice',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

/** Same jacket as `dropAnnounceRow` in feed-read-place.spec.ts. */
function dropAnnounceRow() {
  return {
    accountId: 'alice.near',
    postId: 'held-drop',
    value: JSON.stringify({
      v: 1,
      text: DROP_TEXT,
      embeds: [
        {
          kind: 'collection',
          chain: 'near',
          contract: 'scarces.near',
          collectionId: DROP_COLLECTION_ID,
        },
      ],
      x: {
        onsocial: {
          drop: {
            collectionId: DROP_COLLECTION_ID,
            title: 'Held essay',
            mediumKind: 'writing',
            priceNear: '1',
          },
        },
      },
    }),
    blockHeight: 800 - PLAIN_BEFORE,
    blockTimestamp: 1_700_000_000,
    receiptId: 'receipt-held-drop',
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: '',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: 'Alice',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

/** Priced catalog row: 7 left of 10, 1 NEAR, hub link. */
function pricedCollectionRow() {
  const extra = JSON.stringify({ kind: 'art' });
  return {
    collectionId: DROP_COLLECTION_ID,
    creatorId: 'alice.near',
    appId: 'drop-hub',
    price: ONE_NEAR_YOCTO,
    allowlistPrice: null,
    totalSupply: 10,
    mintedCount: 3,
    remaining: 7,
    startTime: null,
    endTime: null,
    createdAt: 1_700_000_000_000_000_000,
    mintMode: null,
    maxPerWallet: null,
    paused: false,
    cancelled: false,
    banned: false,
    transferable: true,
    renewable: false,
    maxRedeems: null,
    randomAssignment: false,
    uncancellable: false,
    appCommissionBps: null,
    title: 'Held essay',
    media: null,
    description: null,
    kind: 'art',
    mediumKind: 'art',
    sourcePostPath: null,
    metadataTemplate: JSON.stringify({ title: 'Held essay', extra }),
    metadata: null,
    extraJson: extra,
    royaltyJson: null,
  };
}

/**
 * Second collection, below the measured drop, so a page hydrate's id list
 * is not the single-id per-card read. It does not move the drop.
 */
function otherCollectionRow() {
  return {
    ...plainRow(PLAIN_BEFORE + 1),
    postId: 'other-drop',
    value: JSON.stringify({
      v: 1,
      text: 'Another drop.',
      embeds: [
        {
          kind: 'collection',
          chain: 'near',
          contract: 'scarces.near',
          collectionId: OTHER_COLLECTION_ID,
        },
      ],
      x: {
        onsocial: {
          drop: {
            collectionId: OTHER_COLLECTION_ID,
            title: 'Other essay',
            mediumKind: 'writing',
            priceNear: '1',
          },
        },
      },
    }),
  };
}

function feedRows() {
  return [
    ...Array.from({ length: PLAIN_BEFORE }, (_, index) => plainRow(index)),
    dropAnnounceRow(),
    otherCollectionRow(),
  ];
}

async function installGraph(page: Page) {
  const calls: CatalogCall[] = [];
  let cardFetches = 0;

  await page.route('**/api/onapi/data/get-one**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        requested_key: url.searchParams.get('key') ?? '',
        full_key: '',
        value: null,
        deleted: false,
        corrupted: false,
      }),
    });
  });

  await page.route('**/api/onapi/graph/query', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';
    if (query.includes('ScarcesCollectionsCurrentByIds')) {
      const ids = Array.isArray(body.variables?.ids) ? body.variables.ids : [];
      const index = calls.length + 1;
      const call = { index, at: Date.now(), ids };
      calls.push(call);
      // The per-card prefetch asks for this drop alone. A page hydrate
      // lists every collection on the page, so an empty batch cannot
      // satisfy the single-id gate.
      const perCard =
        ids.length === 1 && ids[0] === DROP_COLLECTION_ID;
      if (!perCard) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: { scarcesCollectionsCurrent: [] },
          }),
        });
        return;
      }
      cardFetches += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { scarcesCollectionsCurrent: [pricedCollectionRow()] },
        }),
      });
      return;
    }
    if (query.includes('postsFeed') || query.includes('postsCurrent')) {
      const field = query.includes('postsFeed') ? 'postsFeed' : 'postsCurrent';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { [field]: feedRows() } }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: {} }),
    });
  });

  return {
    calls,
    cardFetchCount: () => cardFetches,
  };
}

test('a below-fold drop CTA is priced before it scrolls into view', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const graph = await installGraph(page);
  await gotoApp(page, '/home');
  await dismissNextDevOverlay(page);

  const card = page.locator('.home-feed-list article').filter({
    hasText: DROP_TEXT,
  });
  const mint = card.locator('.post-card-scarce-buy-main');
  await expect(card).toBeAttached({ timeout: 20_000 });

  await expect.poll(() => graph.cardFetchCount()).toBe(1);
  await expect(mint).toHaveText('Mint · 1 NEAR');
  await expect(card.locator('.post-card-scarce-cta')).toContainText(
    '7/10 left'
  );
  await expect(card.getByRole('link', { name: 'Drop' })).toBeAttached();
  await expect(card.getByRole('link', { name: 'Hub' })).toBeAttached();

  const place = await card.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const scroller = el.closest('.os-app-screen-body');
    const scrollerRect =
      scroller instanceof HTMLElement ? scroller.getBoundingClientRect() : null;
    return {
      top: rect.top,
      belowViewport: rect.top - window.innerHeight,
      belowScroller: scrollerRect ? rect.top - scrollerRect.bottom : null,
      scrollTop: scroller instanceof HTMLElement ? scroller.scrollTop : 0,
    };
  });
  expect(place.scrollTop).toBe(0);
  // Still below the fold: outside 160px, inside the 900px prefetch band.
  expect(place.belowViewport).toBeGreaterThan(450);
  expect(place.belowViewport).toBeLessThan(560);

  await card.scrollIntoViewIfNeeded();
  await expect(mint).toBeVisible();
  await expect(mint).toHaveText('Mint · 1 NEAR');
  await expect(card.locator('.post-card-scarce-cta--pending')).toHaveCount(0);
  expect(graph.cardFetchCount()).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 1280, height: 844 });
  await card.scrollIntoViewIfNeeded();
  await expect(mint).toBeVisible();
});
