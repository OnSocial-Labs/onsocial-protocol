import { expect, test, type Page, type Route } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import {
  GUILD_E2E_FEED_ROWS,
  GUILD_E2E_FEED_TEXT,
  GUILD_E2E_ID,
  GUILD_E2E_PATH,
  stubGuildPage,
} from './helpers/guild-page';

/*
 * Perceived-performance contract for guild feed → thread:
 * 1. The tapped post paints at once with the counts the feed card showed.
 * 2. A post that already has replies keeps reply skeletons until the
 *    first page. An empty post (reply count 0) keeps one More from seat
 *    through that wait. The card lands in that seat.
 * 3. Re-opening a thread this session paints replies from the session cache
 *    (stale-while-revalidate) even when the network is slow.
 */

const ROOT_AUTHOR = 'alice.testnet';
const ROOT_POST_ID = 'guild-loading';
const ROOT_PATH = `${ROOT_AUTHOR}/groups/${GUILD_E2E_ID}/content/post/${ROOT_POST_ID}`;

const REPLY = {
  accountId: 'bob.testnet',
  postId: 'guild-reply-one',
  text: 'First guild reply from Bob',
};

const PEEK = {
  accountId: ROOT_AUTHOR,
  postId: 'guild-peek-post',
  text: 'Another Alice guild-era post used by the discover peek',
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type ControlSeat = { row: number; root: number; dock: number };

async function controlSeat(page: Page): Promise<ControlSeat> {
  return page.evaluate(() => {
    const row = document.querySelector(
      '.post-thread-sheet-panel .guild-thread-column .thread-controls-row'
    );
    const root = document.querySelector(
      '.post-thread-sheet-panel .guild-thread-root'
    );
    const dock = document.querySelector('.portfolio-summon-dock');
    if (!(root instanceof HTMLElement) || !(dock instanceof HTMLElement)) {
      throw new Error('controls seat is missing');
    }
    return {
      row: row instanceof HTMLElement ? row.getBoundingClientRect().height : 0,
      root: root.getBoundingClientRect().top,
      dock: dock.getBoundingClientRect().top,
    };
  });
}

function expectSeatStable(before: ControlSeat, after: ControlSeat) {
  const delta = {
    row: Math.abs(after.row - before.row),
    root: Math.abs(after.root - before.root),
    dock: Math.abs(after.dock - before.dock),
  };
  const detail = JSON.stringify(delta);
  expect.soft(delta.row, detail).toBeLessThan(1);
  expect.soft(delta.root, detail).toBeLessThan(1);
  expect.soft(delta.dock, detail).toBeLessThan(1);
}

async function labelMotion(page: Page) {
  return page.evaluate(() => {
    const button = document.querySelector(
      '.post-thread-sheet-panel .thread-replies-sort'
    );
    const seat = button?.parentElement;
    if (!(seat instanceof HTMLElement)) return { name: 'none', opacity: '0' };
    const style = getComputedStyle(seat);
    return { name: style.animationName, opacity: style.opacity };
  });
}

function json(data: unknown) {
  return {
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(data),
  };
}

/** `query GroupPost` selection — POST_ROW_FIELDS for the thread root. */
function guildRootRow(replyCount: number) {
  return {
    accountId: ROOT_AUTHOR,
    postId: ROOT_POST_ID,
    value: JSON.stringify({ v: 1, text: GUILD_E2E_FEED_TEXT }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: 'receipt-guild-root',
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: GUILD_E2E_ID,
    isGroupContent: true,
    replyCount,
  };
}

/** Reply row shape returned by the `RepliesByPath` threadReplies query. */
function replyRow() {
  return {
    replyAuthor: REPLY.accountId,
    replyId: REPLY.postId,
    value: JSON.stringify({ v: 1, text: REPLY.text }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_001,
    groupId: GUILD_E2E_ID,
    parentAuthor: ROOT_AUTHOR,
    parentPath: ROOT_PATH,
    parentType: 'post',
  };
}

/** Personal-feed row (`query Posts`) the discover peek offers. */
function peekRow() {
  return {
    accountId: PEEK.accountId,
    postId: PEEK.postId,
    value: JSON.stringify({ v: 1, text: PEEK.text }),
    blockHeight: 201,
    blockTimestamp: 1_700_000_002,
    receiptId: `receipt-${PEEK.postId}`,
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

/**
 * Layered over `stubGuildPage`: answers the thread queries the helper does
 * not know (root post, reply tree, quotes, counts, discover-peek feed) and
 * falls back to the helper for everything else.
 */
async function stubGuildThreadGraph(
  page: Page,
  opts: {
    replies?: boolean;
    treeDelayMs: () => number;
    /** Nested reply queries. Defaults to the root delay. */
    childDelayMs?: () => number;
    countsDelayMs?: number;
    peekDelayMs?: number;
  }
): Promise<void> {
  const withReplies = opts.replies ?? true;
  const childDelayMs = opts.childDelayMs ?? opts.treeDelayMs;
  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as {
      query?: string;
      variables?: { parentPath?: string; author?: string };
    };
    const query = body.query ?? '';
    const vars = body.variables ?? {};

    // Background refresh keeps the painted thread only when the root
    // re-resolves — without this the reply tree never applies.
    if (query.includes('query GroupPost(')) {
      await route.fulfill(
        json({
          data: {
            postsCurrent: [guildRootRow(withReplies ? 1 : 0)],
          },
        })
      );
      return;
    }

    if (query.includes('threadVisibleReplies')) {
      await route.fulfill(
        json({
          data: {
            threadVisibleReplies: [
              {
                replyAuthor: ROOT_AUTHOR,
                replyId: 'guild-line-one',
                value: JSON.stringify({
                  v: 1,
                  text: 'Alice answered on the guild line',
                }),
                blockHeight: 201,
                blockTimestamp: 1_700_000_002,
                groupId: GUILD_E2E_ID,
                parentAuthor: REPLY.accountId,
                parentPath: `${REPLY.accountId}/groups/${GUILD_E2E_ID}/content/post/${REPLY.postId}`,
                parentType: 'post',
              },
            ],
          },
        })
      );
      return;
    }

    if (query.includes('RepliesByPath')) {
      const nested = vars.parentPath && vars.parentPath !== ROOT_PATH;
      await sleep(nested ? childDelayMs() : opts.treeDelayMs());
      const replies =
        withReplies && vars.parentPath === ROOT_PATH ? [replyRow()] : [];
      await route.fulfill(json({ data: { threadReplies: replies } }));
      return;
    }

    if (query.includes('QuotesByPath')) {
      await route.fulfill(json({ data: { quotes: [] } }));
      return;
    }

    if (query.includes('threadReplyCounts')) {
      if (opts.countsDelayMs) await sleep(opts.countsDelayMs);
      await route.fulfill(
        json({
          data: {
            threadReplyCounts: [{ parentPath: ROOT_PATH, replyCount: 1 }],
            quoteCounts: [],
            repostCounts: [],
          },
        })
      );
      return;
    }

    // Discover peek — feed.recent({ author }) offers a different post.
    if (query.includes('query Posts(') && vars.author === ROOT_AUTHOR) {
      await sleep(opts.peekDelayMs ?? 250);
      await route.fulfill(json({ data: { postsFeed: [peekRow()] } }));
      return;
    }

    await route.fallback();
  });
}

async function gotoGuildFeedWithRoot(page: Page) {
  await gotoApp(page, GUILD_E2E_PATH);
  await dismissNextDevOverlay(page);
  const feed = page.locator('.home-feed-list');
  await expect(feed).toContainText(GUILD_E2E_FEED_TEXT, { timeout: 20_000 });
}

async function openThreadFromFeed(page: Page) {
  const feed = page.locator('.home-feed-list');
  await feed.getByRole('link', { name: 'Open post' }).first().click();
  const layer = page.locator('.post-thread-sheet-panel');
  await expect(layer).toBeVisible({ timeout: 15_000 });
  return layer;
}

test('direct replies paint while nested reply queries are still in flight', async ({
  page,
}) => {
  await stubGuildPage(page, { feedRows: GUILD_E2E_FEED_ROWS });
  await stubGuildThreadGraph(page, {
    treeDelayMs: () => 200,
    childDelayMs: () => 8_000,
  });
  await gotoGuildFeedWithRoot(page);
  const layer = await openThreadFromFeed(page);
  await expect(layer.getByText(REPLY.text)).toBeVisible({ timeout: 3_000 });
});

test('the reply under a direct reply paints before nested queries finish', async ({
  page,
}) => {
  await stubGuildPage(page, { feedRows: GUILD_E2E_FEED_ROWS });
  await stubGuildThreadGraph(page, {
    treeDelayMs: () => 200,
    childDelayMs: () => 8_000,
  });
  await gotoGuildFeedWithRoot(page);
  const layer = await openThreadFromFeed(page);
  await expect(layer.getByText('Alice answered on the guild line')).toBeVisible(
    { timeout: 3_000 }
  );
});

test('guild replies and the lines under them read their counts together', async ({
  page,
}) => {
  await stubGuildPage(page, { feedRows: GUILD_E2E_FEED_ROWS });
  await stubGuildThreadGraph(page, {
    treeDelayMs: () => 200,
    childDelayMs: () => 8_000,
  });
  const countReads: string[] = [];
  page.on('request', (request) => {
    const body = request.postData() ?? '';
    if (body.includes('ThreadCountsByPaths')) countReads.push(body);
  });
  await gotoGuildFeedWithRoot(page);
  const layer = await openThreadFromFeed(page);
  await expect(layer.getByText('Alice answered on the guild line')).toBeVisible(
    { timeout: 5_000 }
  );
  await expect
    .poll(() => countReads.find((read) => read.includes(REPLY.postId)))
    .toContain('guild-line-one');
});

test('a guild post that fails to load shows a plain message', async ({
  page,
}) => {
  await stubGuildPage(page, { feedRows: GUILD_E2E_FEED_ROWS });
  await gotoApp(page, `${GUILD_E2E_PATH}/posts/${ROOT_AUTHOR}/missing-post`);
  await dismissNextDevOverlay(page);
  const card = page.locator('.guild-state-card');
  const retry = card.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible({ timeout: 20_000 });

  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    const body = route.request().postData() ?? '';
    if (!body.includes('query GroupPost(')) return route.fallback();
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ errors: [{ message: 'internal failure 0x1' }] }),
    });
  });
  await retry.click();
  await expect(card).toContainText(/Couldn.t load this post/, {
    timeout: 15_000,
  });
  await expect(card).not.toContainText('internal failure');
});

test('a seeded guild post stays visible while replies load', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await stubGuildPage(page, { feedRows: GUILD_E2E_FEED_ROWS });
  await stubGuildThreadGraph(page, { treeDelayMs: () => 2_500 });
  await gotoGuildFeedWithRoot(page);
  const layer = await openThreadFromFeed(page);
  const root = layer.locator('.guild-thread-root');

  await expect(root.getByText(GUILD_E2E_FEED_TEXT)).toBeVisible({
    timeout: 3_000,
  });
  await expect(layer.getByText(REPLY.text)).toHaveCount(0);
  await expect(layer.locator('.os-page-body-appear.is-ready')).toBeVisible();
  await expect(
    layer.locator('.post-card--skeleton.post-card--detail')
  ).toHaveCount(0);
  await expect(
    layer.locator('.guild-connected-stack .post-row-skeleton-list')
  ).toBeVisible();
  await expect(layer.locator('.thread-discover-peek')).toHaveCount(0);
  const labelWhileLoading = await layer
    .getByRole('button', { name: 'Sort replies' })
    .count();
  const quotesWhileLoading = await layer
    .getByRole('link', { name: /View quotes|View reposts/ })
    .count();
  const seatWhileLoading = await controlSeat(page);

  const skeletonTop = await layer
    .locator('.guild-connected-stack .post-card--skeleton')
    .first()
    .evaluate((node) => node.getBoundingClientRect().top);
  const rootTop = await layer
    .locator('.guild-thread-root .post-identity-name')
    .evaluate((node) => node.getBoundingClientRect().top);

  await root.evaluate((node) => {
    node.setAttribute('data-open-node', 'root');
  });

  await expect(layer.getByText(REPLY.text)).toBeVisible({ timeout: 15_000 });
  const replyTop = await layer
    .locator('.guild-connected-stack article.post-card')
    .first()
    .evaluate((node) => node.getBoundingClientRect().top);
  const rootTopAfter = await layer
    .locator('.guild-thread-root .post-identity-name')
    .evaluate((node) => node.getBoundingClientRect().top);
  expect(Math.abs(replyTop - skeletonTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(rootTopAfter - rootTop)).toBeLessThan(1);
  expect.soft(labelWhileLoading).toBe(0);
  expect.soft(quotesWhileLoading).toBe(0);
  expect(seatWhileLoading.row).toBeGreaterThan(0);
  expectSeatStable(seatWhileLoading, await controlSeat(page));
  await expect(
    layer.getByRole('button', { name: 'Sort replies' })
  ).toBeVisible();
  expect.soft((await labelMotion(page)).name).toBe('glass-sheet-appear');
  await expect(root).toHaveAttribute('data-open-node', 'root');
  await expect(root).toHaveJSProperty('tagName', 'DIV');
  await expect(
    layer.locator('.guild-connected-stack .post-row-skeleton-list')
  ).toHaveCount(0);
  await expect(layer.locator('.thread-discover-peek')).toHaveCount(0);
});

test('the opened post keeps the counts the feed card showed — no zero flash', async ({
  page,
}) => {
  await stubGuildPage(page, { feedRows: GUILD_E2E_FEED_ROWS });
  await stubGuildThreadGraph(page, {
    treeDelayMs: () => 800,
    countsDelayMs: 1_500,
  });
  await gotoGuildFeedWithRoot(page);
  const feedCard = page
    .locator('.home-feed-list article')
    .filter({ hasText: GUILD_E2E_FEED_TEXT })
    .first();
  // The card only hands over what it shows — wait for its own count first.
  // A disconnected guild feed card has no reply button, but the stat slot
  // still renders the count.
  await expect(feedCard.locator('.post-card-stat--reply')).toContainText('1', {
    timeout: 15_000,
  });

  const layer = await openThreadFromFeed(page);
  // Counts are still 1.5s out over the network; the seeded row already shows 1.
  const rootReplyStat = layer
    .locator('.guild-thread-root')
    .getByRole('button', { name: /^Reply(, \d+ repl(y|ies))?$/ });
  await expect(rootReplyStat).toContainText('1');
  await page.waitForTimeout(400);
  await expect(rootReplyStat).toContainText('1');
});

test('re-opening a thread paints replies instantly from the session cache', async ({
  page,
}) => {
  let treeDelay = 150;
  await stubGuildPage(page, { feedRows: GUILD_E2E_FEED_ROWS });
  await stubGuildThreadGraph(page, { treeDelayMs: () => treeDelay });
  await gotoGuildFeedWithRoot(page);
  let layer = await openThreadFromFeed(page);
  await expect(layer.getByText(REPLY.text)).toBeVisible({ timeout: 15_000 });

  // Network degrades; the cached tree must still paint immediately.
  treeDelay = 8_000;
  await layer.getByRole('button', { name: 'Back' }).first().click();
  await expect(layer).toHaveCount(0, { timeout: 8_000 });

  layer = await openThreadFromFeed(page);
  await expect(layer.getByText(REPLY.text)).toBeVisible({ timeout: 2_000 });
});

test('an empty guild thread shows the root while replies load, then the discover peek', async ({
  page,
}) => {
  await stubGuildPage(page, {
    feedRows: GUILD_E2E_FEED_ROWS.map((row) => ({ ...row, replyCount: 0 })),
  });
  await stubGuildThreadGraph(page, {
    replies: false,
    treeDelayMs: () => 2_500,
  });
  await gotoGuildFeedWithRoot(page);
  const layer = await openThreadFromFeed(page);

  await expect(layer.getByText(GUILD_E2E_FEED_TEXT)).toBeVisible({
    timeout: 3_000,
  });
  await expect(layer.locator('.os-page-body-appear.is-ready')).toBeVisible();
  await expect(layer.locator('.thread-discover-peek.is-pending')).toHaveCount(
    1
  );
  await expect(
    layer.locator('.guild-connected-stack .post-card--skeleton')
  ).toHaveCount(1);
  await expect(
    layer.locator('.guild-connected-stack .post-row-skeleton-divider')
  ).toHaveCount(0);
  const labelWhileLoading = await layer
    .getByRole('button', { name: 'Sort replies' })
    .count();
  const quotesWhileLoading = await layer
    .getByRole('link', { name: /View quotes|View reposts/ })
    .count();
  const seatWhileLoading = await controlSeat(page);

  await expect(layer.locator('.thread-discover-peek-title')).toBeVisible({
    timeout: 15_000,
  });
  await expect(layer.locator('.os-page-body-appear.is-ready')).toBeVisible();
  await expect(
    layer.locator('.guild-connected-stack .post-row-skeleton-list')
  ).toHaveCount(0);
  expect.soft(labelWhileLoading).toBe(0);
  expect.soft(quotesWhileLoading).toBe(0);
  expect(seatWhileLoading.row).toBe(0);
  expectSeatStable(seatWhileLoading, await controlSeat(page));
  expect
    .soft(await layer.getByRole('button', { name: 'Sort replies' }).count())
    .toBe(0);
  expect
    .soft(
      await layer
        .getByRole('link', { name: /View quotes|View reposts/ })
        .count()
    )
    .toBe(0);
});

test('a guild replies label does not animate when motion is reduced', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await stubGuildPage(page, { feedRows: GUILD_E2E_FEED_ROWS });
  await stubGuildThreadGraph(page, { treeDelayMs: () => 2_500 });
  await gotoGuildFeedWithRoot(page);
  const layer = await openThreadFromFeed(page);

  await expect(layer.getByText(GUILD_E2E_FEED_TEXT)).toBeVisible({
    timeout: 3_000,
  });
  const labelWhileLoading = await layer
    .getByRole('button', { name: 'Sort replies' })
    .count();
  await expect(layer.getByText(REPLY.text)).toBeVisible({ timeout: 15_000 });
  await expect(
    layer.getByRole('button', { name: 'Sort replies' })
  ).toBeVisible();
  expect.soft(labelWhileLoading).toBe(0);
  const motion = await labelMotion(page);
  expect(motion.name).toBe('none');
  expect(Number(motion.opacity)).toBe(1);
});
