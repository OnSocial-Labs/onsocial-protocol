import { expect, test, type Route } from '@playwright/test';
import { E2E_WALLET_ACCOUNT_KEY } from '../src/lib/e2e-wallet-account';
import {
  dismissNextDevOverlay,
  E2E_CHROME_TIMEOUT_MS,
  gotoApp,
} from './helpers';
import {
  ACCOUNT_MENU_BUTTON,
  openWalletFromDock,
} from './helpers/account-customize';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';

const HOME_FEED_SESSION_STORAGE_KEY = 'onsocial.home-feed-session';
const HOME_FEED_SESSION_STORAGE_VERSION = 2;
const FEED_LENS_STORAGE_KEY = 'onsocial.home.feed-lens';

const STALE_VIEWER_LEAK_MARKER = 'STALE_VIEWER_LEAK_MARKER';
const ALICE_LIVE_PULSE_MARKER = 'ALICE_LIVE_PULSE_MARKER';

const ALICE = 'alice.near';
const BOB = 'bob.near';

function feedRow(opts: { accountId: string; postId: string; text: string }) {
  return {
    accountId: opts.accountId,
    postId: opts.postId,
    value: JSON.stringify({ v: 1, text: opts.text }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: `receipt-${opts.postId}`,
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: 'Alice',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

function graphField(
  query: string
): 'feedPulse' | 'postsFeed' | 'postsCurrent' | 'standingsCurrent' | null {
  // Pulse loads `feed.pulse` (`feedPulse`) after `standings.outgoing`
  // (`standingsCurrent`). Matching the old `postsFeed` name let those
  // requests hit the live indexer, so the list and empty line never painted.
  if (query.includes('feedPulse')) return 'feedPulse';
  if (query.includes('standingsCurrent')) return 'standingsCurrent';
  if (query.includes('postsFeed')) return 'postsFeed';
  if (query.includes('postsCurrent')) return 'postsCurrent';
  return null;
}

async function stubPulseFeed(
  page: import('@playwright/test').Page,
  rows: ReturnType<typeof feedRow>[]
) {
  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as {
      query?: string;
    };
    const query = body.query ?? '';
    // Pulse rows are enriched with ProfileStatsBatch before paint. A live
    // 401 there fails the whole load ("Authentication required").
    if (
      query.includes('ProfileStatsBatch') ||
      query.includes('profileSearch')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: [],
            profileKinds: [],
            reputationScores: [],
          },
        }),
      });
      return;
    }
    const field = graphField(query);
    if (!field) {
      await route.continue();
      return;
    }
    if (field === 'standingsCurrent') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { standingsCurrent: [] } }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { [field]: rows } }),
    });
  });
}

test.describe('home feed viewer', () => {
  test('does not restore another wallet Pulse rows from tab storage', async ({
    page,
  }) => {
    const stalePosts = [
      feedRow({
        accountId: ALICE,
        postId: 'stale-1',
        text: STALE_VIEWER_LEAK_MARKER,
      }),
    ];
    await seedE2eMockSigner(page, BOB);
    await page.addInitScript(
      ([sessionKey, lensKey, sessionVersion, bob, snapshot]) => {
        window.sessionStorage.setItem(lensKey, 'pulse');
        window.sessionStorage.setItem(
          sessionKey,
          JSON.stringify({
            v: sessionVersion,
            snapshot: {
              sessionKey: `pulse|hot||${bob}`,
              viewerAccountId: ALICE,
              posts: snapshot,
              nextOffset: undefined,
              standingNetworkIds: null,
              offsetShiftApplied: 0,
              scrollTop: 0,
              savedAt: Date.now(),
            },
          })
        );
      },
      [
        HOME_FEED_SESSION_STORAGE_KEY,
        FEED_LENS_STORAGE_KEY,
        HOME_FEED_SESSION_STORAGE_VERSION,
        BOB,
        stalePosts,
      ] as const
    );
    await stubPulseFeed(page, []);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await expect(page.getByRole('tab', { name: 'Pulse' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect
      .poll(async () => page.getByText(STALE_VIEWER_LEAK_MARKER).count())
      .toBe(0);
    await expect(page.getByText('Nothing in your pulse yet.')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Discover' })
    ).toBeVisible();
  });

  test('a remembered wallet skips the public feed and loads Pulse once', async ({
    page,
    baseURL,
  }) => {
    await page
      .context()
      .addCookies([{ name: 'os-wallet-account', value: ALICE, url: baseURL! }]);
    await seedE2eMockSigner(page, ALICE);
    await stubPulseFeed(page, [
      feedRow({
        accountId: ALICE,
        postId: 'live-1',
        text: ALICE_LIVE_PULSE_MARKER,
      }),
    ]);
    const fields: string[] = [];
    page.on('request', (request) => {
      if (!request.url().includes('/api/onapi/graph/query')) return;
      const field = graphField(request.postData() ?? '');
      if (field) fields.push(field);
    });

    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await expect(page.locator('.home-feed-list')).toContainText(
      ALICE_LIVE_PULSE_MARKER
    );
    await expect(page.getByRole('tab', { name: 'Pulse' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(fields.filter((field) => field === 'feedPulse')).toHaveLength(1);
    expect(fields).not.toContain('postsFeed');

    const wallet = await openWalletFromDock(page);
    await expect(
      wallet.getByRole('button', { name: ACCOUNT_MENU_BUTTON })
    ).toBeVisible();
  });

  test('keeps the signed-in feed place across a reload', async ({ page }) => {
    await seedE2eMockSigner(page, ALICE);
    await stubPulseFeed(
      page,
      Array.from({ length: 24 }, (_, i) => ({
        ...feedRow({
          accountId: ALICE,
          postId: `place-${i}`,
          text: `Place row ${i} `.repeat(12),
        }),
        blockHeight: 400 - i,
      }))
    );
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const body = page.locator('.os-app-screen-body').first();
    await expect(page.locator('.home-feed-list')).toContainText('Place row 0');
    await body.evaluate((el) => {
      el.scrollTop = 900;
    });
    await expect
      .poll(() => body.evaluate((el) => Math.round(el.scrollTop)))
      .toBeGreaterThan(800);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissNextDevOverlay(page);
    await expect(page.locator('[data-feed-key]').first()).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect
      .poll(() => body.evaluate((el) => Math.round(el.scrollTop)))
      .toBeGreaterThan(800);
  });

  test('reloads Pulse for the new wallet without the previous account posts', async ({
    page,
  }) => {
    await seedE2eMockSigner(page, ALICE);
    await stubPulseFeed(page, [
      feedRow({
        accountId: ALICE,
        postId: 'live-1',
        text: ALICE_LIVE_PULSE_MARKER,
      }),
    ]);
    await page.addInitScript((lensKey) => {
      window.sessionStorage.setItem(lensKey, 'pulse');
    }, FEED_LENS_STORAGE_KEY);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await expect(page.locator('.home-feed-list')).toContainText(
      ALICE_LIVE_PULSE_MARKER
    );

    // Runs after the first seed, which would otherwise put Alice back.
    await page.addInitScript(
      ([walletKey, bob]) => {
        window.localStorage.setItem(walletKey, bob);
      },
      [E2E_WALLET_ACCOUNT_KEY, BOB] as const
    );
    await stubPulseFeed(page, []);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissNextDevOverlay(page);
    await expect(page.getByText(ALICE_LIVE_PULSE_MARKER)).toHaveCount(0, {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(page.getByText('Nothing in your pulse yet.')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Discover' })
    ).toBeVisible();
  });
});
