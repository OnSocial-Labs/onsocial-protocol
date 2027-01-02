import { expect, test, type Page } from '@playwright/test';
import { setE2eGraphArticles, setE2eGraphProfile } from './helpers/e2e-graph';
import {
  dismissNextDevOverlay,
  gotoApp,
  typeDiscoverPeopleSearch,
} from './helpers';

test.describe.configure({ retries: 0 });

type GraphBody = { query?: string };

function feedRow(accountId = 'alice.near', authorName = 'Alice') {
  return {
    accountId,
    postId: 'cover-back-post',
    value: JSON.stringify({
      v: 1,
      text: 'A feed row whose author opens at once.',
    }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: 'receipt-cover-back',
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
    authorName,
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

function graphField(query: string): 'postsFeed' | 'postsCurrent' | null {
  if (query.includes('postsFeed')) return 'postsFeed';
  if (query.includes('postsCurrent')) return 'postsCurrent';
  return null;
}

async function stubHomeFeed(
  page: Page,
  accountId = 'alice.near',
  authorName = 'Alice'
) {
  const row = feedRow(accountId, authorName);
  await page.route('**/api/onapi/graph/query', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const field = graphField(body.query ?? '');
    if (!field) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { [field]: [row] } }),
    });
  });
}

async function installBackCounter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as Window & { __e2eBacks?: number };
    w.__e2eBacks = 0;
    window.addEventListener('popstate', () => {
      w.__e2eBacks = (w.__e2eBacks ?? 0) + 1;
    });
  });
}

async function readBackCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as Window & { __e2eBacks?: number };
    return w.__e2eBacks ?? 0;
  });
}

async function openEssayHop(page: Page): Promise<void> {
  await setE2eGraphArticles(page, 'list');
  await gotoApp(page, '/discover');
  await dismissNextDevOverlay(page);
  await typeDiscoverPeopleSearch(page, 'night');
  await page.getByRole('button', { name: 'More articles' }).click();
  const list = page.getByRole('dialog', { name: 'Articles' });
  await expect(list).toBeVisible();
  await list.getByRole('link', { name: 'Harbor light' }).click();
  const essay = page.getByRole('dialog', { name: 'Harbor light' });
  await expect(essay).toBeVisible();
  await essay.getByRole('link', { name: "View Alice's profile" }).click();
  await expect(page).toHaveURL(/\/@alice\.testnet\/?(\?|$)/);
  await expect(essay).toBeHidden();
}

test.describe('profile cover back', () => {
  test('early back from an essay profile hop at 1280px restores the essay', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await installBackCounter(page);
    await openEssayHop(page);
    const essay = page.getByRole('dialog', { name: 'Harbor light' });
    const backsAtHop = await readBackCount(page);

    await page.goBack();
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
    await expect(essay).toBeVisible();
    await expect(
      essay.getByRole('heading', { name: 'Harbor light' }).first()
    ).toBeVisible();
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0);
    expect(await readBackCount(page)).toBe(backsAtHop + 1);
    // Catalog remount starts a 200ms close. A stable query must not take the list.
    await page.waitForTimeout(600);
    await expect(essay).toBeVisible();

    await page.goBack();
    await expect(essay).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Articles' })).toBeVisible();
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
    expect(await readBackCount(page)).toBe(backsAtHop + 2);
  });

  test('double-tap back from an essay profile hop lands on the list', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installBackCounter(page);
    await gotoApp(page, '/home');
    await openEssayHop(page);
    const essay = page.getByRole('dialog', { name: 'Harbor light' });
    const list = page.getByRole('dialog', { name: 'Articles' });
    const backsAtHop = await readBackCount(page);

    await page.goBack();
    await expect(essay).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0);
    await expect(essay).toHaveCount(0);
    await expect(list).toBeVisible();
    await expect(
      list.getByRole('heading', { name: 'Articles' }).first()
    ).toBeVisible();
    expect(await readBackCount(page)).toBe(backsAtHop + 2);
  });

  test('deep nesting walks feed to profile to post to profile and back', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installBackCounter(page);
    await setE2eGraphProfile(page, 'pin');
    await stubHomeFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.getByRole('tab', { name: 'Global' }).click();
    await expect(page.locator('.home-feed-block').first()).toBeVisible({
      timeout: 30_000,
    });

    const profileLink = page
      .locator('.home-feed-list a.post-card-identity[href="/@alice.near"]')
      .first();
    await expect(profileLink).toBeVisible({ timeout: 30_000 });

    await profileLink.click();
    await expect(page).toHaveURL(/\/@alice\.near\/?(\?|$)/);
    await expect(page.locator('.portfolio-name').first()).toHaveText('Alice', {
      timeout: 30_000,
    });
    await expect(
      page.getByRole('heading', { name: 'Alice', exact: true })
    ).toBeVisible();
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });

    await page.getByRole('button', { name: 'Open page', exact: true }).click();
    const drawer = page.locator('.glass-sheet-panel.page-drawer-panel');
    await expect(drawer).toBeVisible({ timeout: 20_000 });
    const postRow = drawer.locator('.home-feed-block').first();
    await expect(postRow).toBeVisible({ timeout: 20_000 });
    await postRow.getByRole('link', { name: 'Open post' }).click();
    const post = page.locator('.post-thread-sheet-panel');
    await expect(post).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Post' })).toBeVisible();
    const backsAtPost = await readBackCount(page);

    await page.goBack();
    await expect(post).toHaveCount(0);
    await expect(page).toHaveURL(/\/@alice\.near\/?(\?|$)/);
    await expect(page.locator('.portfolio-name').first()).toHaveText('Alice');
    await expect(
      page.getByRole('heading', { name: 'Alice', exact: true })
    ).toBeVisible();
    expect(await readBackCount(page)).toBe(backsAtPost + 1);

    await page.goBack();
    await expect(page).toHaveURL(/\/home\/?(\?|$)/);
    await expect(page.locator('.home-feed-block').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
    expect(await readBackCount(page)).toBe(backsAtPost + 2);

    await page
      .locator('.home-feed-block')
      .first()
      .getByRole('link', { name: 'Open post' })
      .click();
    await expect(post).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Post' })).toBeVisible();
    await post
      .locator('a.post-card-identity[href="/@alice.near"]')
      .first()
      .click();
    await expect(page).toHaveURL(/\/@alice\.near\/?(\?|$)/);
    await expect(post).toBeHidden();
    const backsAtHop = await readBackCount(page);

    await page.goBack();
    await expect(post).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Post' })).toBeVisible();
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0);
    await expect(page).toHaveURL(
      /\/(home\/?(\?|$)|@alice\.near\/posts\/cover-back-post)/
    );
    expect(await readBackCount(page)).toBe(backsAtHop + 1);

    await page.goBack();
    await expect(post).toHaveCount(0);
    await expect(page).toHaveURL(/\/home\/?(\?|$)/);
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
    expect(await readBackCount(page)).toBe(backsAtHop + 2);
  });
});
