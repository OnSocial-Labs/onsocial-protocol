import {
  expect,
  test,
  type Page,
  type Route,
  type TestInfo,
} from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

/**
 * A jacket-known drop below the fold must be priced before it scrolls in.
 * The page batch (`ScarcesCollectionsCurrentByIds`) returns no row, so the
 * card mounts the pending seat. The per-card catalog read paints Mint.
 * That read is rooted on the feed scroller with a 900px band, so a card
 * ~500px below the fold is priced before it scrolls in. A viewport
 * rootMargin stops at the scroller clip and never starts that read.
 */

const ONE_NEAR_YOCTO = '1000000000000000000000000';
const DROP_COLLECTION_ID = 'held-essay';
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

function feedRows() {
  return [
    ...Array.from({ length: PLAIN_BEFORE }, (_, index) => plainRow(index)),
    dropAnnounceRow(),
    plainRow(PLAIN_BEFORE + 1),
  ];
}

async function installGraph(page: Page, testInfo: TestInfo) {
  const calls: CatalogCall[] = [];
  const held: Route[] = [];
  let acceptCardFetch = false;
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
      const includesDrop = ids.includes(DROP_COLLECTION_ID);
      console.log(
        `[scarce-cta] catalog #${index} ids=${JSON.stringify(ids)} drop=${includesDrop}`
      );
      testInfo.annotations.push({
        type: 'catalog-call',
        description: `#${index} ids=${ids.join(',') || '(none)'}`,
      });
      // Page hydrate is the first drop catalog read. It returns nothing so
      // the jacket stays on the pending seat. Later reads are the per-card
      // price fetch — confirmed against this log before the priced fulfill.
      if (!includesDrop || index === 1) {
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
      if (!acceptCardFetch) {
        held.push(route);
        return;
      }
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
    held,
    cardFetchCount: () => cardFetches,
    releasePriced() {
      acceptCardFetch = true;
      const pending = held.splice(0);
      return Promise.all(
        pending.map((route) =>
          route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              data: { scarcesCollectionsCurrent: [pricedCollectionRow()] },
            }),
          })
        )
      );
    },
  };
}

test('a below-fold drop CTA is priced before it scrolls into view', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const graph = await installGraph(page, testInfo);
  await gotoApp(page, '/home');
  await dismissNextDevOverlay(page);

  const card = page.locator('.home-feed-list article').filter({
    hasText: DROP_TEXT,
  });
  const pending = card.locator('.post-card-scarce-cta--pending');
  const mint = card.locator('.post-card-scarce-buy-main');
  await expect(card).toBeAttached({ timeout: 20_000 });
  await expect(pending).toBeAttached({ timeout: 15_000 });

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
  console.log(`[scarce-cta] place ${JSON.stringify(place)}`);
  testInfo.annotations.push({
    type: 'below-fold-px',
    description: String(Math.round(place.belowViewport)),
  });
  expect(place.scrollTop).toBe(0);
  // Outside the old 160px gate, inside the 900px prefetch band.
  expect(place.belowViewport).toBeGreaterThan(450);
  expect(place.belowViewport).toBeLessThan(560);

  await expect.poll(() => graph.held.length, { timeout: 8_000 }).toBe(1);

  const beforeHeight = await pending.evaluate(
    (el) => el.getBoundingClientRect().height
  );
  await page.evaluate(() => {
    (
      window as unknown as { __scarceFetchRelease: number }
    ).__scarceFetchRelease = performance.now();
  });
  await graph.releasePriced();
  await expect(mint).toHaveText('Mint · 1 NEAR');
  await expect(card.locator('.post-card-scarce-cta--pending')).toHaveCount(0);
  await expect(card.locator('.post-card-scarce-cta')).toContainText(
    '7/10 left'
  );
  await expect(card.getByRole('link', { name: 'Drop' })).toBeAttached();
  await expect(card.getByRole('link', { name: 'Hub' })).toBeAttached();

  const latencyMs = await page.evaluate(
    () =>
      performance.now() -
      (window as unknown as { __scarceFetchRelease: number })
        .__scarceFetchRelease
  );
  const afterHeight = await card
    .locator('.post-card-scarce-cta')
    .evaluate((el) => el.getBoundingClientRect().height);

  const motion = await page.evaluate(async () => {
    const scroller = document
      .querySelector('.home-feed')
      ?.closest('.os-app-screen-body');
    if (!(scroller instanceof HTMLElement)) return null;
    const startTop = scroller.scrollTop;
    const start = performance.now();
    const distance = 180;
    const duration = 1_500;
    await new Promise<void>((resolve) => {
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        scroller.scrollTop = startTop + distance * t;
        if (t < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    const elapsed = performance.now() - start;
    const dy = scroller.scrollTop - startTop;
    scroller.scrollTop = startTop;
    return { dy, elapsed, pxPerSec: dy / (elapsed / 1000) };
  });
  const pxPerSec = motion?.pxPerSec ?? 0;
  const coveredPx = (latencyMs / 1000) * pxPerSec;
  const measurement = {
    latencyMs: Math.round(latencyMs),
    slowScrollPxPerSec: Math.round(pxPerSec),
    coveredPx: Math.round(coveredPx),
    belowViewport: Math.round(place.belowViewport),
    beforeHeight,
    afterHeight,
    cardFetches: graph.cardFetchCount(),
    catalogCalls: graph.calls,
  };
  console.log(`[scarce-cta] measure ${JSON.stringify(measurement)}`);
  testInfo.annotations.push({
    type: 'fetch-to-priced-ms',
    description: String(measurement.latencyMs),
  });
  testInfo.annotations.push({
    type: 'slow-scroll-covered-px',
    description: String(measurement.coveredPx),
  });

  expect(
    Math.round(afterHeight),
    `CTA height changed ${beforeHeight}px → ${afterHeight}px`
  ).toBe(Math.round(beforeHeight));

  expect(graph.cardFetchCount()).toBeLessThanOrEqual(1);

  await card.scrollIntoViewIfNeeded();
  await expect(mint).toBeVisible();
  await expect(mint).toHaveText('Mint · 1 NEAR');
  await expect(card.locator('.post-card-scarce-cta--pending')).toHaveCount(0);

  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
  await page.screenshot({
    path: '/opt/cursor/artifacts/feed-scarce-cta-390.png',
    animations: 'disabled',
  });

  await page.setViewportSize({ width: 1280, height: 844 });
  await card.scrollIntoViewIfNeeded();
  await expect(mint).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
  await page.screenshot({
    path: '/opt/cursor/artifacts/feed-scarce-cta-1280.png',
    animations: 'disabled',
  });
});
