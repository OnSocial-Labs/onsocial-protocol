import { expect, test, type Page } from '@playwright/test';
import {
  clickTab,
  dismissNextDevOverlay,
  expectSearchVisible,
  expectTabSelected,
  gotoApp,
  searchField,
} from './helpers';
import { setE2eGraphDiscover } from './helpers/e2e-graph';

const DISCOVER_SEARCH = 'Search people, articles, books, music, and events';

type GraphBody = {
  query?: string;
};

function feedRow(index: number) {
  return {
    accountId: 'alice.near',
    postId: `native-${index}`,
    value: JSON.stringify({ v: 1, text: `Native row ${index}` }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: `receipt-native-${index}`,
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

async function stubDiscoverPeople(page: Page): Promise<void> {
  await page.route('**/api/discover?*', async (route) => {
    const url = new URL(route.request().url());
    const offset = Number(url.searchParams.get('offset') ?? '0');
    const profiles = Array.from({ length: 24 }, (_, index) => {
      const n = offset + index;
      return {
        accountId: `dir-${String(n).padStart(3, '0')}.testnet`,
        name: `Directory ${n}`,
        bio: `Row ${n} in the native-feel directory stub.`,
        avatarUrl: null,
        kind: 'person',
        industry: null,
        offerCount: 0,
        openJobsCount: 0,
        faceLine: null,
        standingCount: 3,
        standingWithCount: 1,
        mutualStandingCount: 0,
        endorsementsReceivedCount: 0,
        endorsementsGivenCount: 0,
        moodId: 'protocol',
        viewerStanding: false,
        theyStandWithViewer: false,
        targetEndorsedViewer: false,
        viewerEndorsed: false,
      };
    });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        query: '',
        face: 'all',
        industry: '',
        craft: '',
        limit: 24,
        offset,
        hasMore: false,
        profiles,
      }),
    });
  });
}

async function stubHomeFeed(page: Page): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';
    const field = query.includes('postsFeed')
      ? 'postsFeed'
      : query.includes('postsCurrent')
        ? 'postsCurrent'
        : null;
    if (!field) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          [field]: Array.from({ length: 24 }, (_, index) => feedRow(index)),
        },
      }),
    });
  });
}

async function phonePortrait(page: Page): Promise<void> {
  const current = page.viewportSize();
  if (current && current.width <= 430 && current.height >= 640) return;
  await page.setViewportSize({ width: 390, height: 844 });
}

async function phoneLandscape(page: Page): Promise<void> {
  const current = page.viewportSize() ?? { width: 390, height: 844 };
  await page.setViewportSize({
    width: Math.max(current.width, current.height),
    height: Math.min(current.width, current.height),
  });
}

async function fieldFontPx(page: Page, selector: string): Promise<number> {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => {
      return Number.parseFloat(getComputedStyle(el).fontSize);
    });
}

async function expectPhoneFieldSize(page: Page): Promise<void> {
  const size = await fieldFontPx(
    page,
    '.search-field.os-app-screen-search .search-field-input'
  );
  const coarse = await page.evaluate(
    () => window.matchMedia('(pointer: coarse)').matches
  );
  const width = page.viewportSize()?.width ?? 0;
  if (coarse || width <= 767) {
    expect(size).toBeGreaterThanOrEqual(16);
  }
}

test.describe('native feel', () => {
  test('keeps pinch zoom available', async ({ page }) => {
    await phonePortrait(page);
    await gotoApp(page, '/discover');
    const viewport = await page
      .locator('meta[name="viewport"]')
      .getAttribute('content');
    expect(viewport ?? '').not.toMatch(/user-scalable\s*=\s*no/i);
    expect(viewport ?? '').not.toMatch(/maximum-scale\s*=\s*1(?:\.0)?/i);
  });

  test('Discover search stays 16px in portrait and landscape', async ({
    page,
  }) => {
    await phonePortrait(page);
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await expectSearchVisible(page, DISCOVER_SEARCH);
    await expectPhoneFieldSize(page);

    await phoneLandscape(page);
    await expectSearchVisible(page, DISCOVER_SEARCH);
    await expectPhoneFieldSize(page);
  });

  test('focusing Discover search keeps scale 1', async ({ page }) => {
    await phonePortrait(page);
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await expectSearchVisible(page, DISCOVER_SEARCH);
    await searchField(page, DISCOVER_SEARCH).click();
    const scale = await page.evaluate(() => window.visualViewport?.scale ?? 1);
    expect(scale).toBe(1);
  });

  test('Home dock tucks on scroll and returns at the top', async ({ page }) => {
    await phonePortrait(page);
    await stubHomeFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await expect(page.locator('.home-feed-block').first()).toBeVisible();

    const body = page.locator('.os-app-screen-body').first();
    await body.evaluate((el) => {
      el.scrollTop = 480;
    });
    await expect
      .poll(() => body.evaluate((el) => Math.round(el.scrollTop)))
      .toBeGreaterThan(200);
    await expect(page.locator('.portfolio-summon-dock')).toHaveClass(
      /is-scroll-hidden/
    );

    await body.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(page.locator('.portfolio-summon-dock')).not.toHaveClass(
      /is-scroll-hidden/
    );
  });

  test('Discover search tucks on scroll and returns at the top', async ({
    page,
  }) => {
    await phonePortrait(page);
    await setE2eGraphDiscover(page, 'lists');
    await gotoApp(page, '/discover?tab=topics');
    await dismissNextDevOverlay(page);
    await expectTabSelected(page, 'Discover', 'Topics');
    await expect(page.locator('.discover-focus-row').first()).toBeVisible();

    const body = page.locator('.os-app-screen-body').first();
    await body.evaluate((el) => {
      el.scrollTop = 240;
    });
    await expect(page.locator('.os-app-screen-header')).toHaveClass(
      /is-search-tucked/
    );

    await body.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(page.locator('.os-app-screen-header')).not.toHaveClass(
      /is-search-tucked/
    );
  });

  test('Discover dock Back leaves to Home', async ({ page }) => {
    await phonePortrait(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/home\/?$/);
  });

  test('Discover Topics starts at the top after Moving was scrolled', async ({
    page,
  }) => {
    await phonePortrait(page);
    await setE2eGraphDiscover(page, 'lists');
    await stubDiscoverPeople(page);
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await expectTabSelected(page, 'Discover', 'Moving');

    const body = page.locator('.os-app-screen-body').first();
    await body.evaluate((el) => {
      el.scrollTop = 93;
    });
    await clickTab(page, 'Discover', 'Topics');
    await expectTabSelected(page, 'Discover', 'Topics');
    await expect(page.locator('.discover-focus-row').first()).toBeVisible();
    await expect
      .poll(() => body.evaluate((el) => Math.round(el.scrollTop)))
      .toBeLessThanOrEqual(2);

    await clickTab(page, 'Discover', 'Moving');
    await expectTabSelected(page, 'Discover', 'Moving');
    await expect
      .poll(() => body.evaluate((el) => Math.round(el.scrollTop)))
      .toBeGreaterThan(50);
  });

  test('standalone display still keeps Discover search at 16px @webkit', async ({
    page,
  }) => {
    await page.addInitScript(`(() => {
      var real = window.matchMedia.bind(window);
      window.matchMedia = function (query) {
        if (String(query).indexOf('display-mode: standalone') !== -1) {
          return {
            matches: true,
            media: String(query),
            addListener: function () {},
            removeListener: function () {},
            addEventListener: function () {},
            removeEventListener: function () {},
            dispatchEvent: function () { return false; },
            onchange: null
          };
        }
        return real(query);
      };
    })();`);
    await phonePortrait(page);
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await expectSearchVisible(page, DISCOVER_SEARCH);
    await expectPhoneFieldSize(page);
  });
});
