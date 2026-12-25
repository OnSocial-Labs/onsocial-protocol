import {
  expect,
  test,
  type CDPSession,
  type Page,
  type Route,
} from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

/**
 * Opening and closing a surface again and again does not grow memory
 * (`app-ux-contract.mdc`, Memory). The thread sheet is the surface a busy
 * feed opens most. After warm-up rounds fill the capped caches, more rounds
 * must leave the collected heap where it was and no sheet in the DOM.
 */

const ROUNDS = 12;
const WARM_ROUNDS = 3;
/** Collected-heap noise across rounds; a leak of one sheet per round is far over. */
const HEAP_GROWTH_LIMIT_BYTES = 4 * 1024 * 1024;

const ROOT_TEXT = 'Root post for memory rounds';
const REPLY_TEXT = 'Reply that every round renders';

function feedRow() {
  return {
    accountId: 'alice.near',
    postId: 'root-post',
    value: JSON.stringify({ v: 1, text: ROOT_TEXT }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: 'receipt-root-post',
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

function replyRow() {
  return {
    replyAuthor: 'bob.near',
    replyId: 'reply-one',
    value: JSON.stringify({ v: 1, text: REPLY_TEXT }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    groupId: '',
    parentAuthor: 'alice.near',
    parentPath: 'alice.near/post/root-post',
    parentType: 'post',
  };
}

async function stubGraph(page: Page): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as {
      query?: string;
      variables?: { parentPath?: string };
    };
    const query = body.query ?? '';
    let data: Record<string, unknown> = {};
    if (query.includes('threadReplies')) {
      data = {
        threadReplies:
          body.variables?.parentPath === 'alice.near/post/root-post'
            ? [replyRow()]
            : [],
      };
    } else if (query.includes('postsFeed')) {
      data = { postsFeed: [feedRow()] };
    } else if (query.includes('postsCurrent')) {
      data = { postsCurrent: [feedRow()] };
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    });
  });
}

async function collectedHeap(client: CDPSession): Promise<number> {
  await client.send('HeapProfiler.collectGarbage');
  const { metrics } = await client.send('Performance.getMetrics');
  return metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value ?? 0;
}

async function openAndCloseThread(page: Page): Promise<void> {
  await page
    .locator('.home-feed-list article')
    .filter({ hasText: ROOT_TEXT })
    .first()
    .getByRole('link', { name: 'Open post' })
    .click();
  const layer = page.locator('.post-thread-sheet-panel');
  await expect(layer.getByText(REPLY_TEXT).first()).toBeVisible({
    timeout: 15_000,
  });
  await page.goBack({ waitUntil: 'commit' });
  await expect(page).toHaveURL(/\/home\/?$/);
  await expect(layer).toHaveCount(0);
}

test.describe('thread sheet memory', () => {
  test.describe.configure({ timeout: 120_000 });

  test('repeat open and close settles the heap', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'CDP heap metrics are Chromium only');
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGraph(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await expect(
      page.locator('.home-feed-list').getByText(ROOT_TEXT).first()
    ).toBeVisible({ timeout: 20_000 });

    const client = await page.context().newCDPSession(page);
    await client.send('Performance.enable');

    for (let round = 0; round < WARM_ROUNDS; round += 1) {
      await openAndCloseThread(page);
    }
    const warm = await collectedHeap(client);

    for (let round = WARM_ROUNDS; round < ROUNDS; round += 1) {
      await openAndCloseThread(page);
    }
    const settled = await collectedHeap(client);

    expect(
      settled - warm,
      `heap grew ${Math.round((settled - warm) / 1024)} KB over ${ROUNDS - WARM_ROUNDS} rounds`
    ).toBeLessThan(HEAP_GROWTH_LIMIT_BYTES);
    await expect(page.locator('.post-thread-sheet-panel')).toHaveCount(0);
  });
});
