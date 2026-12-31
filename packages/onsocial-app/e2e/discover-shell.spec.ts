import { expect, test, type Page, type Route } from '@playwright/test';
import {
  clickTab,
  dismissNextDevOverlay,
  expectSearchVisible,
  expectTabSelected,
  expectTabVisible,
  gotoApp,
  searchField,
  typeDiscoverPeopleSearch,
} from './helpers';
import { setE2eGraphDiscover } from './helpers/e2e-graph';

/**
 * Smoke for Discover shell — omni search + purpose-shaped tabs.
 * Tickers asserts stubbed rows, or the human load error if the graph fails.
 */
test.describe('discover shell', () => {
  test('loads search and Discover tabs', async ({ page }) => {
    await gotoApp(page, '/discover');

    await expectSearchVisible(
      page,
      'Search people, articles, books, music, and events'
    );

    await expectTabVisible(page, 'Discover', 'Moving');
    await expectTabVisible(page, 'Discover', 'Profiles');
    await expectTabVisible(page, 'Discover', 'DAOs');
    await expectTabVisible(page, 'Discover', 'Guilds');
    await expectTabVisible(page, 'Discover', 'Hubs');
    await expectTabVisible(page, 'Discover', 'Topics');
    await expectTabVisible(page, 'Discover', 'Tickers');
    await expectTabSelected(page, 'Discover', 'Moving');
  });

  test('deep-links Profiles from ?tab=profiles', async ({ page }) => {
    await gotoApp(page, '/discover?tab=profiles');
    await expectTabSelected(page, 'Discover', 'Profiles');
    await expectTabVisible(page, 'Filter profiles', 'All');
    await expectTabVisible(page, 'Filter profiles', 'People');
    await expectTabVisible(page, 'Filter profiles', 'Orgs');
    await expectTabVisible(page, 'Filter profiles', 'Offers');
    await expectTabVisible(page, 'Filter profiles', 'Hiring');
    await expect(page.getByText('Connect to stand with profiles.')).toHaveCount(
      0
    );
  });

  test('deep-links Topics from ?tab=topics', async ({ page }) => {
    await gotoApp(page, '/discover?tab=topics');
    await expectTabSelected(page, 'Discover', 'Topics');
  });

  test('Tickers lists stubbed rows or the human load error', async ({
    page,
  }) => {
    await setE2eGraphDiscover(page, 'lists');
    await gotoApp(page, '/discover?tab=tickers');
    await expectTabSelected(page, 'Discover', 'Tickers');
    const row = page.locator('.discover-focus-row--ticker').filter({
      hasText: '$SOCIAL',
    });
    const error = page.getByText('Could not load tickers.', { exact: true });
    await expect(row.or(error)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/GraphQL query failed/)).toHaveCount(0);
  });

  test('Tickers load failure speaks Could not load tickers.', async ({
    page,
  }) => {
    await page.route('**/api/onapi/graph/query', async (route) => {
      let query = '';
      try {
        query =
          (JSON.parse(route.request().postData() ?? '{}') as { query?: string })
            .query ?? '';
      } catch {
        query = '';
      }
      if (query.includes('tickerCounts')) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            errors: [{ message: 'GraphQL query failed: tickerCounts' }],
          }),
        });
        return;
      }
      await route.continue();
    });
    await gotoApp(page, '/discover?tab=tickers');
    await expectTabSelected(page, 'Discover', 'Tickers');
    await expect(
      page.getByText('Could not load tickers.', { exact: true })
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/GraphQL query failed/)).toHaveCount(0);
  });

  test('Hubs is the hub directory', async ({ page }) => {
    await stubHubDirectory(page);
    await gotoApp(page, '/discover?tab=hubs');
    await expectTabSelected(page, 'Discover', 'Hubs');
    await expect(
      page.locator('#discover-panel-hubs .dao-discover-status').first()
    ).toHaveText('Creator hubs');
    await expect(
      page.getByRole('heading', { name: 'Most traded' })
    ).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Most loved' })).toHaveCount(
      0
    );
    await expect(page.locator('#discover-panel-hubs')).toBeVisible();
  });

  test('browse lists hubs that moved, and search still finds a quiet hub', async ({
    page,
  }) => {
    await stubHubDirectory(page);
    await gotoApp(page, '/discover?tab=hubs');
    await expectTabSelected(page, 'Discover', 'Hubs');

    const list = page.locator('#discover-panel-hubs .apps-directory-list a');
    await expect(list).toHaveCount(3);
    await expect(list.nth(0)).toHaveAttribute('aria-label', 'New Market');
    await expect(list.nth(1)).toHaveAttribute('aria-label', 'Old Market');
    await expect(list.nth(2)).toHaveAttribute('aria-label', 'Quiet Market');

    await dismissNextDevOverlay(page);
    const field = searchField(page, 'Search Hubs');
    await field.click();
    await field.fill('quiet');
    await expect(
      page.getByRole('link', { name: 'Quiet Market' })
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'New Market' })).toHaveCount(0);
  });

  test('lists every hub when nothing has moved', async ({ page }) => {
    await stubHubDirectory(page, 'still');
    await gotoApp(page, '/discover?tab=hubs');
    await expectTabSelected(page, 'Discover', 'Hubs');

    const list = page.locator('#discover-panel-hubs .apps-directory-list a');
    await expect(list).toHaveCount(2);
    await expect(
      page.getByRole('link', { name: 'Quiet Market' })
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'New Market' })).toBeVisible();
  });

  test('keeps a plain search on Moving and shows grouped results', async ({
    page,
  }) => {
    await gotoApp(page, '/discover');
    await expectTabSelected(page, 'Discover', 'Moving');
    await typeDiscoverPeopleSearch(page, 'alice');
    await expect(page).not.toHaveURL(/tab=profiles/);
    await expectTabSelected(page, 'Discover', 'Moving');
    await expect(
      page.getByRole('region', { name: 'Search results' })
    ).toBeVisible();
  });

  test('keeps face chips off the Moving landing', async ({ page }) => {
    await gotoApp(page, '/discover');
    await expectTabSelected(page, 'Discover', 'Moving');
    await expect(
      page.getByRole('tablist', { name: 'Filter profiles' })
    ).toHaveCount(0);
    await clickTab(page, 'Discover', 'Profiles');
    await expectTabSelected(page, 'Discover', 'Profiles');
    await expectTabVisible(page, 'Filter profiles', 'Offers');
    await expectTabVisible(page, 'Filter profiles', 'Hiring');
  });
});

test.describe('discover leave and return', () => {
  test('Active person stays on the profile and Back restores Moving scroll', async ({
    page,
  }) => {
    await setE2eGraphDiscover(page, 'lists');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await expectTabSelected(page, 'Discover', 'Moving');
    const person = page
      .getByRole('region', { name: 'Active' })
      .locator('a[href^="/@"]')
      .first();
    await expect(person).toBeVisible({ timeout: 20_000 });
    const body = page.locator('.os-app-screen-body').first();
    await body.evaluate((el) => {
      el.scrollTop = 420;
    });
    await person.click();
    await expect(page).toHaveURL(/\/@[^/?#]+\/?$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/discover\/?$/);
    await expectTabSelected(page, 'Discover', 'Moving');
    await expect
      .poll(() => body.evaluate((el) => Math.round(el.scrollTop)))
      .toBeGreaterThan(50);
  });

  test('Hot hubs See all stays in Discover and Back returns to Moving', async ({
    page,
  }) => {
    await setE2eGraphDiscover(page, 'lists');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    const hotHubs = page.getByRole('region', { name: 'Hot hubs' });
    await expect(hotHubs).toBeVisible({ timeout: 20_000 });
    await hotHubs.getByRole('button', { name: 'See all' }).click();
    await expect(page).toHaveURL(/\/discover\?tab=hubs/);
    await expectTabSelected(page, 'Discover', 'Hubs');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/discover\/?$/);
    await expectTabSelected(page, 'Discover', 'Moving');
  });

  test('a hub opened from Discover returns to Discover', async ({ page }) => {
    await setE2eGraphDiscover(page, 'lists');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    const hub = page.locator('a[href^="/apps/"]').first();
    await expect(hub).toBeVisible({ timeout: 20_000 });
    await hub.click();
    await expect(page).toHaveURL(/\/apps\/[^/?#]+/);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/discover/);
  });

  test('clearing a ticker opened from Discover returns to Tickers', async ({
    page,
  }) => {
    await setE2eGraphDiscover(page, 'lists');
    await gotoApp(page, '/discover?tab=tickers');
    await dismissNextDevOverlay(page);
    const row = page
      .locator('#discover-panel-tickers .discover-focus-row--ticker')
      .filter({ hasText: '$SOCIAL' })
      .first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.click();
    await expect(page).toHaveURL(/\/home\?ticker=social/);
    await page.getByRole('button', { name: 'Clear feed focus' }).click();
    await expect(page).toHaveURL(/\/discover\?tab=tickers/);
  });

  test('clearing a ticker opened on Home stays on Home', async ({ page }) => {
    await gotoApp(page, '/home?ticker=social');
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: 'Clear feed focus' }).click();
    await expect(page).toHaveURL(/\/home\/?$/);
  });
});

function hubDirectoryRow(appId: string, name: string) {
  return {
    appId,
    ownerId: 'alice.near',
    primarySaleBps: 200,
    creatorAccess: 'open',
    metadata: JSON.stringify({ name, categories: ['music'] }),
    createdBlockTimestamp: 1_700_000_000_000_000_000,
    updatedBlockTimestamp: 1_700_000_000_000_000_000,
  };
}

const NEW_HUB = hubDirectoryRow('new-hub', 'New Market');
const OLD_HUB = hubDirectoryRow('old-hub', 'Old Market');
const QUIET_HUB = hubDirectoryRow('quiet-hub', 'Quiet Market');

/** Activity browse is stubbed; other graph reads stay on the live indexer. */
async function stubHubDirectory(
  page: Page,
  mode: 'moved' | 'still' = 'moved'
): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    let body: {
      query?: string;
      variables?: { queryLike?: string; ids?: string[] };
    } = {};
    try {
      body = JSON.parse(route.request().postData() ?? '{}') as typeof body;
    } catch {
      body = {};
    }
    const query = body.query ?? '';
    if (query.includes('ActiveHubStats')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            scarcesAppStats:
              mode === 'still'
                ? []
                : [
                    { appId: 'new-hub', lastActivityTimestamp: 90 },
                    { appId: 'old-hub', lastActivityTimestamp: 10 },
                    { appId: 'idle-hub', lastActivityTimestamp: 0 },
                  ],
          },
        }),
      });
      return;
    }
    if (query.includes('ActiveHubApps')) {
      const ids = body.variables?.ids ?? [];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            scarcesApps: [NEW_HUB, OLD_HUB].filter((row) =>
              ids.includes(row.appId)
            ),
          },
        }),
      });
      return;
    }
    if (query.includes('ScarcesAppsDirectory')) {
      const like = (body.variables?.queryLike ?? '').toLowerCase();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            scarcesApps: like.includes('quiet')
              ? [QUIET_HUB]
              : mode === 'still'
                ? [QUIET_HUB, NEW_HUB]
                : [NEW_HUB, OLD_HUB, QUIET_HUB],
          },
        }),
      });
      return;
    }
    await route.continue();
  });
}
