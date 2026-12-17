import { expect, test, type Route } from '@playwright/test';
import { E2E_WALLET_ACCOUNT_KEY } from '../src/lib/e2e-wallet-account';
import { dismissNextDevOverlay, gotoApp } from './helpers';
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

function graphField(query: string): 'postsFeed' | 'postsCurrent' | 'standingsOutgoing' | null {
  if (query.includes('standingsOutgoing')) return 'standingsOutgoing';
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
    const field = graphField(body.query ?? '');
    if (!field) {
      await route.continue();
      return;
    }
    if (field === 'standingsOutgoing') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { standingsOutgoing: [] } }),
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
    await page.addInitScript(
      ([walletKey, sessionKey, lensKey, sessionVersion, bob, snapshot]) => {
        window.localStorage.setItem(walletKey, bob);
        window.localStorage.setItem('onsocial.e2e.mockSigner', '1');
        window.sessionStorage.setItem(lensKey, 'pulse');
        window.sessionStorage.setItem(
          sessionKey,
          JSON.stringify({
            v: sessionVersion,
            snapshot: {
              sessionKey: `pulse|hot||${bob}`,
              viewerAccountId: 'alice.near',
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
        E2E_WALLET_ACCOUNT_KEY,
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
    const pulseEmpty = page.locator('.home-feed-empty');
    await expect(pulseEmpty).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(STALE_VIEWER_LEAK_MARKER)).toHaveCount(0);
    await expect(pulseEmpty).toContainText('Nothing in your pulse yet.');
    await expect(pulseEmpty).toContainText('threads they join');
    await expect(pulseEmpty.getByRole('link', { name: 'Discover' })).toBeVisible();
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

    await page.evaluate(
      ([walletKey, bob]) => {
        window.localStorage.setItem(walletKey, bob);
      },
      [E2E_WALLET_ACCOUNT_KEY, BOB] as const
    );
    await stubPulseFeed(page, []);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissNextDevOverlay(page);
    const pulseEmpty = page.locator('.home-feed-empty');
    await expect(pulseEmpty).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(ALICE_LIVE_PULSE_MARKER)).toHaveCount(0);
    await expect(pulseEmpty).toContainText('Nothing in your pulse yet.');
    await expect(pulseEmpty).toContainText('threads they join');
    await expect(pulseEmpty.getByRole('link', { name: 'Discover' })).toBeVisible();
  });
});