import { expect, test, type Page } from '@playwright/test';
import {
  COLLECTIBLES_VAULT_OWNER,
  stubCollectiblesVaultGraph,
} from './helpers/collectibles-vault';
import { seedE2eWallet } from './helpers/collection-page';
import {
  setE2eGraphDrop,
  setE2eGraphVault,
  setE2eGraphWriting,
} from './helpers/e2e-graph';
import { dismissNextDevOverlay, gotoApp } from './helpers';

/**
 * Market and vault dock Back pop one history step.
 * A drop or article reader opened underneath stays mounted, so Back
 * shows that screen. Cold vault leave still uses the drawer fallback.
 */
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
] as const;

const WRITING = 'alice.testnet';
const SHELF = `/@${WRITING}/writing`;

async function pressDockBack(page: Page): Promise<void> {
  const back = page.locator('button.portfolio-summon-back:visible').first();
  await expect(back).toBeVisible({ timeout: 15_000 });
  await back.click();
}

/** Drop sheets use header ‹ — no summon-dock Back while the drop is open. */
async function pressDropHeaderBack(page: Page): Promise<void> {
  const drop = page.locator('[data-drop-layer-sheet]');
  await drop
    .getByRole('button', { name: 'Back', exact: true })
    .click();
}

async function openUncachedDrop(
  page: Page,
  collectionId: string
): Promise<void> {
  await page.waitForFunction(
    () =>
      typeof (window as { __osOpenUncachedDrop?: (id: string) => void })
        .__osOpenUncachedDrop === 'function',
    undefined,
    { timeout: 15_000 }
  );
  await page.evaluate((id) => {
    (
      window as { __osOpenUncachedDrop?: (next: string) => void }
    ).__osOpenUncachedDrop?.(id);
  }, collectionId);
}

/** Sold essay, no Drop catalog — the reader footer links to creator Market. */
async function stubArticleMarketLink(page: Page): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    let query = '';
    try {
      query = String((JSON.parse(raw) as { query?: string }).query ?? '');
    } catch {
      query = raw;
    }
    if (
      query.includes('ScarcesCollectionsCurrent') &&
      !query.includes('ScarcesCollectionsCurrentByIds')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { scarcesCollectionsCurrent: [] } }),
      });
      return;
    }
    if (query.includes('ScarcesEvents')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            scarcesEvents: [
              {
                eventType: 'SCARCE_UPDATE',
                operation: 'purchased',
                author: WRITING,
                blockHeight: 10,
                blockTimestamp: 100,
                tokenId: 's:1',
                collectionId: null,
                listingId: null,
                ownerId: WRITING,
                creatorId: null,
                buyerId: null,
                sellerId: null,
                bidder: null,
                accountId: null,
                appId: null,
                scarceContractId: null,
                amount: null,
                price: null,
                oldPrice: null,
                newPrice: null,
                bidAmount: null,
                marketplaceFee: null,
                appPoolAmount: null,
                creatorPayment: null,
                quantity: null,
                totalSupply: null,
                redeemCount: null,
                maxRedeems: null,
                reservePrice: null,
                buyNowPrice: null,
                expiresAt: null,
                reason: null,
                memo: null,
                extraData: JSON.stringify({
                  sourcePost: {
                    path: `${WRITING}/post/night`,
                    author: WRITING,
                    postId: 'night',
                  },
                }),
              },
            ],
          },
        }),
      });
      return;
    }
    await route.continue();
  });
}

for (const viewport of VIEWPORTS) {
  test.describe(`market leave back ${viewport.width}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(viewport);
    });

    test('Back from a drop keeps the Market kind and sort', async ({
      page,
    }) => {
      await setE2eGraphDrop(page, 'default');
      await gotoApp(page, '/market?kind=audio&sort=price-asc');
      await dismissNextDevOverlay(page);
      await expect(page.locator('[data-market-ready]')).toBeVisible({
        timeout: 15_000,
      });
      await openUncachedDrop(page, 'night-drive');
      const drop = page.locator('[data-drop-layer-sheet]');
      await expect(drop).toBeVisible({ timeout: 15_000 });
      await pressDropHeaderBack(page);
      await expect(page).toHaveURL(/\/market\?/);
      const params = new URL(page.url()).searchParams;
      expect(params.get('kind')).toBe('audio');
      expect(params.get('sort')).toBe('price-asc');
      await expect(drop).toHaveCount(0);
    });

    test('Shop this creator from Market applies that creator filter', async ({
      page,
    }) => {
      await setE2eGraphDrop(page, 'default');
      await gotoApp(page, '/market');
      await dismissNextDevOverlay(page);
      await expect(page.locator('[data-market-ready]')).toBeVisible({
        timeout: 15_000,
      });
      await openUncachedDrop(page, 'night-drive');

      const drop = page.locator('[data-drop-layer-sheet]');
      await expect(drop).toBeVisible({ timeout: 15_000 });
      await page.getByRole('link', { name: 'Shop this creator' }).click();

      await page.waitForURL(/\/market\?creator=alice\.near/);
      const shop = page.locator('[data-market-creator-shop]');
      await expect(shop).toBeVisible({ timeout: 15_000 });
      await expect(
        page.locator('.market-creator-shop .standing-row-handle')
      ).toHaveText('@alice.near');
      await expect(
        page.getByRole('button', { name: 'Clear creator filter' })
      ).toBeVisible();
      await expect(drop).toHaveCount(1);
      await expect(drop).not.toBeVisible();

      await page.getByRole('button', { name: 'Clear creator filter' }).click();
      await page.waitForURL(/\/market\/?$/);
      await expect(drop).toHaveCount(1);
      await expect(drop).not.toBeVisible();
      expect(page.url()).not.toContain('/collection/');

      await pressDockBack(page);
      await expect(page).toHaveURL(/\/collection\/night-drive/);
      await expect(drop).toBeVisible();
    });

    test('dock Back from shop returns to the drop, then home, then the prior screen', async ({
      page,
    }) => {
      await setE2eGraphDrop(page, 'default');
      await gotoApp(page, '/discover');
      await dismissNextDevOverlay(page);
      await page.getByRole('button', { name: 'Open launcher' }).click();
      await page
        .getByRole('dialog', { name: 'OnSocial launcher' })
        .getByRole('button', { name: 'Home', exact: true })
        .click();
      await page.waitForURL(/\/home\/?$/);
      await expect(
        page.getByRole('dialog', { name: 'OnSocial launcher' })
      ).toHaveCount(0);
      // Home's Discover mark stays in the toolbar when the feed is empty,
      // stubbed, or an auth alert. Discover itself does not render it.
      const homeDiscover = page.locator('.home-feed-discover-link');
      const homeTitle = page.getByRole('heading', { name: 'Home', level: 1 });
      await expect(homeDiscover).toBeVisible();
      await expect(homeTitle).toBeVisible();
      await openUncachedDrop(page, 'night-drive');

      const drop = page.locator('[data-drop-layer-sheet]');
      await expect(drop).toBeVisible({ timeout: 15_000 });
      await page.getByRole('link', { name: 'Shop this creator' }).click();
      await page.waitForURL(/\/market\?creator=/);

      await pressDockBack(page);
      await expect(page).toHaveURL(/\/collection\/night-drive/);
      await expect(drop).toBeVisible();

      await pressDropHeaderBack(page);
      await expect(page).toHaveURL(/\/home\/?$/);
      await expect(homeDiscover).toBeVisible();
      await expect(homeTitle).toBeVisible();
      await expect(drop).toHaveCount(0);

      await page.goBack();
      await expect(page).toHaveURL(/\/discover\/?$/);
      await expect(page.getByRole('tab', { name: 'Moving' })).toBeVisible();
      await expect(homeDiscover).toHaveCount(0);
      await expect(homeTitle).toHaveCount(0);
    });

    test('dock Back from shop on a stacked drop returns to the drop, then the reader', async ({
      page,
    }) => {
      await setE2eGraphWriting(page, 'shelf');
      await gotoApp(page, SHELF);
      await dismissNextDevOverlay(page);
      await page.getByRole('link', { name: 'Night drive' }).click();
      const slide = page.locator('.feed-article-slide');
      const reader = slide.locator('.feed-article-read');
      await expect(reader).toBeVisible({ timeout: 15_000 });

      await slide.getByRole('link', { name: 'Drop', exact: true }).click();
      const drop = page.locator('[data-drop-layer-sheet]');
      await expect(drop).toBeVisible({ timeout: 15_000 });
      await page.getByRole('link', { name: 'Shop this creator' }).click();
      await page.waitForURL(/\/market\?creator=/);

      await pressDockBack(page);
      await expect(page).toHaveURL(/\/collection\/night-essay/);
      await expect(drop).toBeVisible();
      await expect(reader).not.toBeVisible();

      await pressDropHeaderBack(page);
      await expect(reader).toBeVisible();
      await expect(drop).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`${SHELF}/?`));
    });

    test('dock Back from an article Market link restores the reader', async ({
      page,
    }) => {
      await setE2eGraphWriting(page, 'shelf');
      await stubArticleMarketLink(page);
      await gotoApp(page, SHELF);
      await dismissNextDevOverlay(page);
      await page.getByRole('link', { name: 'Night drive' }).click();
      const slide = page.locator('.feed-article-slide');
      const reader = slide.locator('.feed-article-read');
      await expect(reader).toBeVisible({ timeout: 15_000 });
      const market = slide.locator('a[href*="/market"]');
      await expect(market).toBeVisible({ timeout: 15_000 });
      await market.click();
      await page.waitForURL(/\/market/);

      await pressDockBack(page);
      await expect(reader).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${SHELF}/?`));
    });

    test('browser Back from an article Market link restores the reader', async ({
      page,
    }) => {
      await setE2eGraphWriting(page, 'shelf');
      await stubArticleMarketLink(page);
      await gotoApp(page, SHELF);
      await dismissNextDevOverlay(page);
      await page.getByRole('link', { name: 'Night drive' }).click();
      const slide = page.locator('.feed-article-slide');
      const reader = slide.locator('.feed-article-read');
      await expect(reader).toBeVisible({ timeout: 15_000 });
      const market = slide.locator('a[href*="/market"]');
      await expect(market).toBeVisible({ timeout: 15_000 });
      await market.click();
      await page.waitForURL(/\/market/);

      await page.goBack();
      await expect(reader).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${SHELF}/?`));
    });

    test('escape on market keeps the parked drop', async ({ page }) => {
      await setE2eGraphDrop(page, 'default');
      await gotoApp(page, '/home');
      await dismissNextDevOverlay(page);
      await openUncachedDrop(page, 'night-drive');
      const drop = page.locator('[data-drop-layer-sheet]');
      await expect(drop).toBeVisible({ timeout: 15_000 });
      await page.getByRole('link', { name: 'Shop this creator' }).click();
      await page.waitForURL(/\/market\?creator=/);
      await expect(drop).toHaveCount(1);
      await expect(drop).not.toBeVisible();

      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/\/market\?creator=/);
      await expect(drop).toHaveCount(1);

      await pressDockBack(page);
      await expect(page).toHaveURL(/\/collection\/night-drive/);
      await expect(drop).toBeVisible();
    });

    test('Read over a Market-backed drop keeps the Drop painted as cover', async ({
      page,
    }) => {
      await setE2eGraphDrop(page, 'default');
      await setE2eGraphWriting(page, 'shelf');
      await gotoApp(page, '/market');
      await dismissNextDevOverlay(page);
      await expect(page.locator('[data-market-ready]')).toBeVisible({
        timeout: 15_000,
      });

      await openUncachedDrop(page, 'night-essay');
      const drop = page.locator('[data-drop-layer-sheet]');
      await expect(drop).toBeVisible({ timeout: 15_000 });

      await drop.getByRole('button', { name: 'Read', exact: true }).click();
      const reader = page.locator(
        '[data-os-slide-over="true"].feed-article-slide'
      );
      await expect(reader).toBeVisible({ timeout: 15_000 });

      const dropRoot = page.locator(
        '.glass-sheet-root.post-thread-sheet-parked:not(.post-thread-sheet-yielded)'
      );
      await expect(dropRoot).toHaveCount(1);
      await expect
        .poll(() => dropRoot.evaluate((el) => getComputedStyle(el).visibility))
        .toBe('visible');
      // Drop may own the URL (no Market history pin). Cover paint is the lock.
      await expect(page).toHaveURL(/\/collection\/night-essay/);
    });

    test('escape on the vault keeps the parked drop', async ({ page }) => {
      await setE2eGraphDrop(page, 'default');
      await setE2eGraphVault(page, 'default');
      await stubCollectiblesVaultGraph(page);
      await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
      await gotoApp(page, '/home');
      await dismissNextDevOverlay(page);
      await page.getByRole('button', { name: 'Open launcher' }).click();
      await page
        .getByRole('dialog', { name: 'OnSocial launcher' })
        .getByRole('button', { name: 'Market', exact: true })
        .click();
      await page.waitForURL(/\/market\/?$/);
      await openUncachedDrop(page, 'night-drive');
      const drop = page.locator('[data-drop-layer-sheet]');
      await expect(drop).toBeVisible({ timeout: 15_000 });
      await drop.getByRole('link', { name: 'Open Collectibles' }).click();
      await page.waitForURL(
        new RegExp(`/@${COLLECTIBLES_VAULT_OWNER}/collectibles/?$`)
      );
      await expect(drop).toHaveCount(1);
      await expect(drop).not.toBeVisible();

      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/\/collectibles\/?$/);
      await expect(drop).toHaveCount(1);
      expect(page.url()).not.toContain('tab=collection');

      await pressDockBack(page);
      await expect(page).toHaveURL(/\/collection\/night-drive/);
      await expect(drop).toBeVisible();
      expect(page.url()).not.toContain('tab=collection');
    });

    test('dock Back walks collectibles, the drop, market, then home', async ({
      page,
    }) => {
      await setE2eGraphDrop(page, 'default');
      await setE2eGraphVault(page, 'default');
      await stubCollectiblesVaultGraph(page);
      await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
      await gotoApp(page, '/home');
      await dismissNextDevOverlay(page);

      await page.getByRole('button', { name: 'Open launcher' }).click();
      await page
        .getByRole('dialog', { name: 'OnSocial launcher' })
        .getByRole('button', { name: 'Market', exact: true })
        .click();
      await page.waitForURL(/\/market\/?$/);

      await openUncachedDrop(page, 'night-drive');
      const drop = page.locator('[data-drop-layer-sheet]');
      await expect(drop).toBeVisible({ timeout: 15_000 });
      await drop.getByRole('link', { name: 'Open Collectibles' }).click();
      await page.waitForURL(
        new RegExp(`/@${COLLECTIBLES_VAULT_OWNER}/collectibles/?$`)
      );
      await expect(drop).not.toBeVisible();

      await pressDockBack(page);
      await expect(page).toHaveURL(/\/collection\/night-drive/);
      await expect(drop).toBeVisible();
      expect(page.url()).not.toContain('tab=collection');

      await pressDropHeaderBack(page);
      await expect(page).toHaveURL(/\/market\/?$/);
      await expect(drop).toHaveCount(0);
      expect(page.url()).not.toContain('tab=collection');

      await pressDockBack(page);
      await expect(page).toHaveURL(/\/home\/?$/);
      expect(page.url()).not.toContain('tab=collection');
    });
  });
}
