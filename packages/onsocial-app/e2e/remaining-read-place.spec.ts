import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { E2E_PROFILE_ACCOUNT } from '../src/lib/e2e-graph-stubs';
import {
  dismissNextDevOverlay,
  E2E_CHROME_TIMEOUT_MS,
  gotoApp,
  settledNode,
} from './helpers';
import { setE2eGraphDrop, setE2eGraphProfile } from './helpers/e2e-graph';
import {
  collectionPageRoot,
  expectCollectionPageSettled,
  stubCollectionPageGraph,
} from './helpers/collection-page';

/**
 * One Back closes only that Read onto the place that opened it.
 * A second Back leaves. Header chevron, Esc, and browser Back agree.
 */

test.describe.configure({ retries: 0 });

type GraphBody = { query?: string };

function articleRow() {
  return {
    accountId: 'alice.near',
    postId: 'night-piece',
    value: JSON.stringify({
      v: 1,
      contentType: 'md',
      kind: 'longform',
      text: 'A short piece from the feed.',
      x: { onsocial: { article: { title: 'Night piece' } } },
    }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: 'receipt-night-piece',
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'longform',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: 'Alice',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

async function stubFeedGraph(page: Page) {
  const row = articleRow();
  await page.route('**/api/onapi/graph/query', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';
    if (query.includes('postsFeed') || query.includes('postsCurrent')) {
      const field = query.includes('postsFeed') ? 'postsFeed' : 'postsCurrent';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { [field]: [row] } }),
      });
      return;
    }
    if (
      query.includes('threadReplies') ||
      query.includes('threadVisibleReplies')
    ) {
      const field = query.includes('threadVisibleReplies')
        ? 'threadVisibleReplies'
        : 'threadReplies';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { [field]: [] } }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: {} }),
    });
  });
}

async function dockBackHit(dock: Locator): Promise<'back' | 'other'> {
  return dock.evaluate((el) => {
    const back = el.querySelector('.portfolio-summon-back');
    if (!(back instanceof HTMLElement)) return 'other';
    const rect = back.getBoundingClientRect();
    const top = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2
    );
    if (!top) return 'other';
    return top === back || back.contains(top) ? 'back' : 'other';
  });
}

async function expectDockTucked(page: Page) {
  const dock = settledNode(page, '.portfolio-summon-dock');
  await expect
    .poll(async () =>
      dock.evaluate((el) => {
        const style = getComputedStyle(el);
        return style.opacity === '0' && style.pointerEvents === 'none';
      })
    )
    .toBe(true);
  expect(await dockBackHit(dock)).not.toBe('back');
}

async function expectDockShown(page: Page) {
  const dock = settledNode(page, '.portfolio-summon-dock');
  await expect
    .poll(async () => dock.evaluate((el) => getComputedStyle(el).opacity))
    .toBe('1');
}

async function still(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
  await page.screenshot({
    path: testInfo.outputPath(`${name}.png`),
    animations: 'disabled',
  });
}

async function expectOnlyThisRead(page: Page) {
  await expect(
    page.getByRole('button', { name: 'Back from article' })
  ).toHaveCount(1);
}

test.describe('remaining reads on the place stack', () => {
  test('portfolio book Read stays on the profile', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphProfile(page, 'book');
    await gotoApp(page, '/discover');
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    await dismissNextDevOverlay(page);

    const openBook = async () => {
      await page
        .getByRole('button', { name: 'Open Chapter One' })
        .click({ timeout: E2E_CHROME_TIMEOUT_MS });
      await page.getByRole('button', { name: 'Read', exact: true }).click();
      await expect(
        page.getByRole('button', { name: 'Back from article' })
      ).toBeVisible();
      await expectOnlyThisRead(page);
      await expect(page).toHaveURL(
        new RegExp(`/@${E2E_PROFILE_ACCOUNT}/?(?:\\?|$)`)
      );
      await expectDockTucked(page);
    };

    await openBook();
    await still(page, testInfo, 'portfolio-read-390');
    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(
      page.getByRole('button', { name: 'Back from article' })
    ).toHaveCount(0);
    await expect(page).toHaveURL(
      new RegExp(`/@${E2E_PROFILE_ACCOUNT}/?(?:\\?|$)`)
    );
    await expect(
      page.getByRole('button', { name: 'Open Chapter One' })
    ).toBeVisible();
    await expectDockShown(page);
    await still(page, testInfo, 'portfolio-place-390');

    await openBook();
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('button', { name: 'Back from article' })
    ).toHaveCount(0);
    await expect(page).toHaveURL(
      new RegExp(`/@${E2E_PROFILE_ACCOUNT}/?(?:\\?|$)`)
    );

    await openBook();
    await page.goBack();
    await expect(
      page.getByRole('button', { name: 'Back from article' })
    ).toHaveCount(0);
    await expect(page).toHaveURL(
      new RegExp(`/@${E2E_PROFILE_ACCOUNT}/?(?:\\?|$)`)
    );
    await page.goBack();
    await expect(page).toHaveURL(/\/discover\/?$/);

    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    await dismissNextDevOverlay(page);
    await openBook();
    await still(page, testInfo, 'portfolio-read-1280');
  });

  test('collection Read and ?read=1 stay on the drop', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/discover');
    await gotoApp(page, '/collection/chapter-one?read=1');
    await dismissNextDevOverlay(page);
    await expectCollectionPageSettled(page);

    const readerBack = page.getByRole('button', { name: 'Back from article' });
    await expect(readerBack).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expectOnlyThisRead(page);
    await expect(page).toHaveURL(/\/collection\/chapter-one\/?$/);
    await expect(page).not.toHaveURL(/read=1/);
    await expectDockTucked(page);
    await still(page, testInfo, 'collection-read-390');

    await readerBack.click();
    await expect(readerBack).toHaveCount(0);
    await expect(page).toHaveURL(/\/collection\/chapter-one\/?$/);
    await expect(page.locator('h1.collection-title')).toHaveText('Chapter One');
    await expectDockShown(page);
    await still(page, testInfo, 'collection-place-390');

    const read = collectionPageRoot(page)
      .locator('.collection-use-actions')
      .getByRole('button', { name: 'Read', exact: true });
    await read.click();
    await expect(readerBack).toBeVisible();
    await expectOnlyThisRead(page);
    await expectDockTucked(page);
    await page.keyboard.press('Escape');
    await expect(readerBack).toHaveCount(0);
    await expect(page).toHaveURL(/\/collection\/chapter-one\/?$/);

    await read.click();
    await expect(readerBack).toBeVisible();
    await page.goBack();
    await expect(readerBack).toHaveCount(0);
    await expect(page).toHaveURL(/\/collection\/chapter-one\/?$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/discover\/?$/);

    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoApp(page, '/collection/chapter-one');
    await dismissNextDevOverlay(page);
    await expectCollectionPageSettled(page);
    await read.click();
    await expect(readerBack).toBeVisible();
    await expectDockTucked(page);
    await still(page, testInfo, 'collection-read-1280');
  });

  test('feed Read stays on /home', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubFeedGraph(page);
    await gotoApp(page, '/discover');
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const globalTab = page.getByRole('tab', { name: 'Global' });
    if ((await globalTab.count()) > 0) await globalTab.click();

    const readArticle = page
      .locator('.home-feed-list')
      .getByRole('button', { name: 'Read article' });
    const readerBack = page.getByRole('button', { name: 'Back from article' });

    const openArticle = async () => {
      await expect(readArticle).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await readArticle.click();
      await expect(readerBack).toBeVisible();
      await expectOnlyThisRead(page);
      await expect(page).toHaveURL(/\/home\/?$/);
      await expectDockTucked(page);
    };

    await openArticle();
    await still(page, testInfo, 'feed-read-390');
    await readerBack.click();
    await expect(readerBack).toHaveCount(0);
    await expect(page).toHaveURL(/\/home\/?$/);
    await expect(page.locator('.home-feed-list')).toBeVisible();
    await expectDockShown(page);
    await still(page, testInfo, 'feed-place-390');

    await openArticle();
    await page.keyboard.press('Escape');
    await expect(readerBack).toHaveCount(0);
    await expect(page).toHaveURL(/\/home\/?$/);

    await openArticle();
    await page.goBack();
    await expect(readerBack).toHaveCount(0);
    await expect(page).toHaveURL(/\/home\/?$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/discover\/?$/);

    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    if ((await globalTab.count()) > 0) await globalTab.click();
    await openArticle();
    await still(page, testInfo, 'feed-read-1280');
  });
});
