import { expect, test, type Page } from '@playwright/test';
import { setE2eGraphArticles } from './helpers/e2e-graph';
import {
  dismissNextDevOverlay,
  gotoApp,
  typeDiscoverPeopleSearch,
} from './helpers';

test.describe.configure({ retries: 0 });

/**
 * Discover search keeps the article list, and the place-stack reader sits on
 * top of it. Back returns to that list, then to the search.
 */
test.describe('discover articles', () => {
  test('opens an essay over the search and the rest of the list', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');

    const results = page.getByRole('region', { name: 'Search results' });
    const night = results.getByRole('link', { name: 'Night drive' });
    await expect(night).toBeVisible();
    await expect(
      night.locator(
        '.portfolio-writing-cover-card, .portfolio-writing-cover-photo'
      )
    ).toBeVisible();
    await expect(
      night.locator('.drops-discovery-party .profile-avatar__initial')
    ).toHaveText('A');
    await expect(night.locator('.profile-avatar--lg')).toHaveCount(0);
    await expect(night.locator('.drops-discovery-lead')).toHaveText('by');
    await expect(night.locator('.drops-discovery-by')).toHaveText('Alice');
    await expect(night.locator('.drops-discovery-sub')).toHaveText(
      '@alice.testnet'
    );
    await expect(night.locator('time')).toBeVisible();
    await expect(night.locator('.discover-article-likes')).toHaveAttribute(
      'aria-label',
      '12 likes'
    );
    await expect(
      results
        .getByRole('link', { name: 'Quiet print' })
        .locator('.discover-article-likes')
    ).toHaveCount(0);
    await expect(
      results.getByRole('link', { name: 'Harbor light' })
    ).toHaveCount(0);

    await night.click();
    const essay = page.getByRole('dialog', { name: 'Night drive' });
    await expect(essay).toBeVisible();
    await expect(essay).toHaveCSS('opacity', '1');
    await expect(
      essay.getByRole('button', { name: 'View who liked — 12 likes' })
    ).toBeVisible();
    await expect(page).toHaveURL(/\/discover\/?(\?|$)/);

    await essay.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Open post' }).click();
    const post = page.locator('.post-thread-sheet-panel');
    await expect(post).toBeVisible({ timeout: 15_000 });
    await post.getByRole('button', { name: 'Read more' }).click();
    await expect(page.locator('.post-thread-sheet-panel')).toHaveCount(0);
    await expect(essay).toBeVisible();
    await expect(essay).toHaveClass(/is-wake-footer/);
    await expect(page).toHaveURL(/\/discover\/?(\?|$)/);

    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(page.getByRole('dialog', { name: 'Night drive' })).toHaveCount(
      0
    );
    await expect(night).toBeVisible();

    const discoverSearch = page.getByRole('textbox', {
      name: 'Search people, articles, books, music, and events',
    });
    const previewTitle = results.locator('.market-listing-title', {
      hasText: 'Night drive',
    });
    const discoverSearchBox = await discoverSearch.boundingBox();
    const previewTitleBox = await previewTitle.boundingBox();

    await page.getByRole('button', { name: 'More articles' }).click();
    const list = page.getByRole('dialog', { name: 'Articles' });
    await expect(list).toBeVisible();
    await expect(list.locator('.os-app-screen-subtitle')).toHaveCount(0);
    await expect(list.locator('h1')).toHaveText('Articles');
    const articlesSearch = list.getByRole('textbox', {
      name: 'Search articles',
    });
    await expect(articlesSearch).toHaveValue('night');
    const back = list.getByRole('button', { name: 'Back' });
    const backBox = await back.boundingBox();
    const articlesSearchBox = await articlesSearch.boundingBox();
    expect(backBox).not.toBeNull();
    expect(articlesSearchBox).not.toBeNull();
    expect(discoverSearchBox).not.toBeNull();
    const backMid = backBox!.y + backBox!.height / 2;
    const searchMid = articlesSearchBox!.y + articlesSearchBox!.height / 2;
    expect(Math.abs(backMid - searchMid)).toBeLessThan(2);
    const articlesRight = articlesSearchBox!.x + articlesSearchBox!.width;
    const discoverRight = discoverSearchBox!.x + discoverSearchBox!.width;
    expect(Math.abs(articlesRight - discoverRight)).toBeLessThan(2);

    const harbor = list.getByRole('link', { name: 'Harbor light' });
    await expect(harbor).toBeVisible();
    await expect(
      harbor.locator(
        '.portfolio-writing-cover-card, .portfolio-writing-cover-photo'
      )
    ).toBeVisible();
    await expect(
      harbor.locator('.drops-discovery-party .profile-avatar__initial')
    ).toHaveText('A');
    await expect(harbor.locator('.profile-avatar--lg')).toHaveCount(0);
    await expect(harbor.locator('.drops-discovery-lead')).toHaveText('by');
    await expect(harbor.locator('.drops-discovery-by')).toHaveText('Alice');
    await expect(harbor.locator('.drops-discovery-sub')).toHaveText(
      '@alice.testnet'
    );
    await expect(harbor.locator('time')).toBeVisible();
    await expect(
      list
        .getByRole('link', { name: 'Night drive' })
        .locator('.discover-article-likes')
    ).toHaveAttribute('aria-label', '12 likes');
    const listTitle = list.locator('.market-listing-title', {
      hasText: 'Night drive',
    });
    const listTitleBox = await listTitle.boundingBox();
    expect(previewTitleBox).not.toBeNull();
    expect(listTitleBox).not.toBeNull();
    expect(Math.abs(listTitleBox!.x - previewTitleBox!.x)).toBeLessThan(2);
    await expect(page).toHaveURL(/\/discover\/?(\?|$)/);

    await harbor.click();
    await expect(
      page.getByRole('dialog', { name: 'Harbor light' })
    ).toBeVisible();
    await expect(page).toHaveURL(/\/discover\/?(\?|$)/);
    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Harbor light' })
    ).toHaveCount(0);
    await expect(list).toBeVisible();
    await list.getByRole('button', { name: 'Back' }).click();
    await expect(list).toHaveCount(0);
    await expect(night).toBeVisible();
    await expect(page).toHaveURL(/\/discover\/?(\?|$)/);
  });

  test('browser back closes the reader onto Discover', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/home');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');

    const night = page
      .getByRole('region', { name: 'Search results' })
      .getByRole('link', { name: 'Night drive' });
    await expect(night).toBeVisible();
    await night.click();
    await expect(
      page.getByRole('dialog', { name: 'Night drive' })
    ).toBeVisible();
    await expect(page).toHaveURL(/\/discover\/?(\?|$)/);

    await page.goBack();
    await expect(page.getByRole('dialog', { name: 'Night drive' })).toHaveCount(
      0
    );
    await expect(night).toBeVisible();
    await expect(page).toHaveURL(/\/discover\/?(\?|$)/);

    await page.goBack();
    await expect(page).toHaveURL(/\/home\/?(\?|$)/);
  });

  test('a failed essay fetch closes the blank hold onto the list', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      if (raw.includes('IndexedPostsByRefs')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { postsCurrent: [] } }),
        });
        return;
      }
      if (raw.includes('PersonalPost')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { postsCurrent: [] } }),
        });
        return;
      }
      await route.continue();
    });
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');

    const night = page
      .getByRole('region', { name: 'Search results' })
      .getByRole('link', { name: 'Night drive' });
    await expect(night).toBeVisible();
    await night.click();
    await expect(page.getByRole('dialog', { name: 'Night drive' })).toHaveCount(
      0,
      { timeout: 8000 }
    );
    await expect(night).toBeVisible();
    await expect(page).toHaveURL(/\/discover\/?(\?|$)/);
  });

  test('escape and browser back close the reader over More articles', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');

    await page.getByRole('button', { name: 'More articles' }).click();
    const list = page.getByRole('dialog', { name: 'Articles' });
    await expect(list).toBeVisible();

    const harbor = list.getByRole('link', { name: 'Harbor light' });
    await expect(harbor).toBeVisible();
    await harbor.click();
    const essay = page.getByRole('dialog', { name: 'Harbor light' });
    await expect(essay).toBeVisible();
    await expect(
      page.locator('.os-slide-over.is-yielded .discover-articles-list')
    ).toHaveCount(1);

    await page.keyboard.press('Escape');
    await expect(essay).toHaveCount(0);
    await expect(list).toBeVisible();

    await harbor.click();
    await expect(
      page.getByRole('dialog', { name: 'Harbor light' })
    ).toBeVisible();
    await page.goBack();
    await expect(
      page.getByRole('dialog', { name: 'Harbor light' })
    ).toHaveCount(0);
    await expect(list).toBeVisible();
    await expect(page).toHaveURL(/\/discover\/?(\?|$)/);
  });

  test('header, escape, and browser back close the articles list', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/home');
    const before = await historyLength(page);
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');
    const onSearch = await historyLength(page);

    await page.getByRole('button', { name: 'More articles' }).click();
    const list = page.getByRole('dialog', { name: 'Articles' });
    await expect(list).toBeVisible();
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
    await expect.poll(() => placeDepth(page)).toBe(1);
    expect(await historyLength(page)).toBe(onSearch + 1);

    await list.getByRole('button', { name: 'Back' }).click();
    await expect(list).toHaveCount(0);
    await expect.poll(() => placeDepth(page)).toBe(0);
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);

    await page.getByRole('button', { name: 'More articles' }).click();
    await expect(list).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await expect.poll(() => placeDepth(page)).toBe(0);

    await page.getByRole('button', { name: 'More articles' }).click();
    await expect(list).toBeVisible();
    expect(await historyLength(page)).toBeGreaterThan(before);
    await page.goBack();
    await expect(list).toHaveCount(0);
    await expect.poll(() => placeDepth(page)).toBe(0);
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
    await expect(
      page.getByRole('region', { name: 'Search results' })
    ).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/home\/?(\?|$)/);
  });

  test('one back from the essay returns to the list at the same scroll', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 520 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');
    await page.getByRole('button', { name: 'More articles' }).click();
    const list = page.getByRole('dialog', { name: 'Articles' });
    await expect(list).toBeVisible();
    const scroller = list.locator('.os-app-screen-body');
    const marker = list.getByRole('link', { name: 'Quiet print' });
    const harbor = list.getByRole('link', { name: 'Harbor light' });
    await expect(marker).toBeVisible();
    await expect(harbor).toBeVisible();
    await scroller.evaluate((node) => {
      const max = Math.max(0, node.scrollHeight - node.clientHeight);
      node.scrollTop = Math.max(1, Math.floor(max / 2));
    });
    const beforeTop = await scroller.evaluate((node) => node.scrollTop);
    const before = await marker.boundingBox();
    expect(beforeTop).toBeGreaterThan(0);
    expect(before).not.toBeNull();
    expect(before!.y).toBeGreaterThan(0);
    await expect.poll(() => placeDepth(page)).toBe(1);

    await harbor.click();
    const essay = page.getByRole('dialog', { name: 'Harbor light' });
    await expect(essay).toBeVisible();
    await expect(page.locator('.discover-articles-list')).toHaveCount(1);
    await expect.poll(() => placeDepth(page)).toBe(2);
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);

    await page.goBack();
    await expect(essay).toHaveCount(0);
    await expect(list).toBeVisible();
    await expect.poll(() => placeDepth(page)).toBe(1);
    const afterTop = await scroller.evaluate((node) => node.scrollTop);
    const after = await marker.boundingBox();
    expect(after).not.toBeNull();
    expect(afterTop).toBe(beforeTop);
    expect(Math.abs(after!.y - before!.y)).toBeLessThan(8);
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);

    await page.goBack();
    await expect(list).toHaveCount(0);
    await expect.poll(() => placeDepth(page)).toBe(0);
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
  });

  test('the list search does not close the sheet or change the catalog query', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');
    await page.getByRole('button', { name: 'More articles' }).click();
    const list = page.getByRole('dialog', { name: 'Articles' });
    await expect(list).toBeVisible();
    const articlesSearch = list.getByRole('textbox', {
      name: 'Search articles',
    });
    await articlesSearch.fill('boats');
    await expect(articlesSearch).toHaveValue('boats');
    await expect(list).toBeVisible();
    await expect.poll(() => placeDepth(page)).toBe(1);
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
  });

  test('a catalog query change closes the list and leaves no history ghost', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/home');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');
    await page.getByRole('button', { name: 'More articles' }).click();
    const list = page.getByRole('dialog', { name: 'Articles' });
    await expect(list).toBeVisible();
    await expect.poll(() => placeDepth(page)).toBe(1);

    await setCoveredDiscoverQuery(page, 'harbor');
    await expect(list).toHaveCount(0);
    await expect.poll(() => placeDepth(page)).toBe(0);
    await expect(page).toHaveURL(/\/discover\/?\?q=harbor/);
    await expect(page.locator('.discover-articles-list')).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(/\/home\/?(\?|$)/);
  });

  test('a catalog query change removes a buried list and keeps the essay', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/home');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');
    await page.getByRole('button', { name: 'More articles' }).click();
    const list = page.getByRole('dialog', { name: 'Articles' });
    await expect(list).toBeVisible();
    await list.getByRole('link', { name: 'Harbor light' }).click();
    const essay = page.getByRole('dialog', { name: 'Harbor light' });
    await expect(essay).toBeVisible();
    await expect(page.locator('.discover-articles-list')).toHaveCount(1);
    await expect.poll(() => placeDepth(page)).toBe(2);

    await setCoveredDiscoverQuery(page, 'harbor');
    await expect(page.locator('.discover-articles-list')).toHaveCount(0);
    await expect(essay).toBeVisible();
    await expect.poll(() => placeDepth(page)).toBe(1);
    await expect(page).toHaveURL(/\/discover\/?\?q=harbor/);

    await page.goBack();
    await expect(essay).toHaveCount(0);
    await expect(page.locator('.discover-articles-list')).toHaveCount(0);
    await expect.poll(() => placeDepth(page)).toBe(0);
    await expect(page).toHaveURL(/\/discover\/?\?q=harbor/);
    await page.goBack();
    await expect(page).toHaveURL(/\/home\/?(\?|$)/);
  });

  test('reload with the list open steps over that discover entry', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/home');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');
    await page.getByRole('button', { name: 'More articles' }).click();
    await expect(page.getByRole('dialog', { name: 'Articles' })).toBeVisible();
    await expect.poll(() => placeDepth(page)).toBe(1);

    await page.reload();
    await dismissNextDevOverlay(page);
    await expect(page.getByRole('dialog', { name: 'Articles' })).toHaveCount(0);
    await expect.poll(() => placeDepth(page)).toBe(0);
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
    await page.goBack();
    await expect(page).toHaveURL(/\/home\/?(\?|$)/);
  });

  test('reload with the list and essay does not restore either screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/home');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');
    await page.getByRole('button', { name: 'More articles' }).click();
    const list = page.getByRole('dialog', { name: 'Articles' });
    await expect(list).toBeVisible();
    await list.getByRole('link', { name: 'Harbor light' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Harbor light' })
    ).toBeVisible();
    await expect.poll(() => placeDepth(page)).toBe(2);

    await page.reload();
    await dismissNextDevOverlay(page);
    await expect(page.getByRole('dialog', { name: 'Articles' })).toHaveCount(0);
    await expect(
      page.getByRole('dialog', { name: 'Harbor light' })
    ).toHaveCount(0);
    await expect(page.locator('.discover-articles-list')).toHaveCount(0);
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
    await expect.poll(() => placeDepth(page)).toBe(1);

    await page.goBack();
    await expect(page.getByRole('dialog', { name: 'Articles' })).toHaveCount(0);
    await expect(
      page.getByRole('dialog', { name: 'Harbor light' })
    ).toHaveCount(0);
    await expect.poll(() => placeDepth(page)).toBe(0);
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
    await page.goBack();
    await expect(page).toHaveURL(/\/home\/?(\?|$)/);
  });

  test('browser back from a profile hop returns to the essay and then the list', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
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
    await expect.poll(() => placeDepth(page)).toBe(2);

    await essay.getByRole('link', { name: "View Alice's profile" }).click();
    await expect(page).toHaveURL(/\/@alice\.testnet\/?(\?|$)/);
    await expect(essay).toBeHidden();

    await page.goBack();
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
    await expect(essay).toBeVisible();
    // Catalog remount starts a 200ms close. A stable query must not take the list.
    await page.waitForTimeout(600);
    await expect(essay).toBeVisible();

    await page.goBack();
    await expect(essay).toHaveCount(0);
    await expect(list).toBeVisible();
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
  });

  test('a modified click keeps the writing href', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphArticles(page, 'list');
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'night');
    await page.getByRole('button', { name: 'More articles' }).click();
    const list = page.getByRole('dialog', { name: 'Articles' });
    await expect(list).toBeVisible();
    const harbor = list.getByRole('link', { name: 'Harbor light' });
    await expect(harbor).toHaveAttribute(
      'href',
      /\/@alice\.testnet\/writing\/harbor$/
    );
    await harbor.click({ modifiers: ['Control'] });
    await expect(
      page.getByRole('dialog', { name: 'Harbor light' })
    ).toHaveCount(0);
    await expect(list).toBeVisible();
    await expect(harbor).toHaveAttribute(
      'href',
      /\/@alice\.testnet\/writing\/harbor$/
    );
    await expect(page).toHaveURL(/\/discover\/?\?q=night/);
    await expect.poll(() => placeDepth(page)).toBe(1);
  });
});

async function historyLength(page: Page): Promise<number> {
  return page.evaluate(() => window.history.length);
}

async function placeDepth(page: Page): Promise<number> {
  return page.evaluate(() => {
    const state = window.history.state as {
      onsocialPostLayer?: boolean;
      onsocialPostLayerDepth?: number;
    } | null;
    if (!state || state.onsocialPostLayer !== true) return 0;
    return typeof state.onsocialPostLayerDepth === 'number'
      ? state.onsocialPostLayerDepth
      : 1;
  });
}

async function setCoveredDiscoverQuery(page: Page, value: string) {
  const field = page.locator('.discover-omni-search input');
  await field.evaluate((el, next) => {
    const input = el as HTMLInputElement;
    const proto = Object.getPrototypeOf(input);
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    desc?.set?.call(input, next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}
