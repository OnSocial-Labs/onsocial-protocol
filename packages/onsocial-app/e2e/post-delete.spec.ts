import { expect, test, type Page, type Route } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import {
  expectE2eSignerWrite,
  extractPreparedAction,
  seedE2eMockSigner,
  stubE2eComposePrepare,
  stubNearRpcTxFinal,
} from './helpers/e2e-mock-signer';

const AUTHOR = 'alice.near';
const VISITOR = 'bob.near';
const ROOT_ID = 'own-root';
const ROOT_TEXT = 'Author personal post for delete';
const REPLY_ID = 'surviving-reply';
const REPLY_TEXT = 'Surviving reply under a deleted parent';
const QUOTE_ID = 'quote-row';
const QUOTE_TEXT = 'Quote whose original is gone';
const MISSING_PARENT = 'alice.near/post/missing-parent';
const MISSING_QUOTE = 'cara.near/post/missing-quote';

type GraphBody = {
  query?: string;
  variables?: Record<string, unknown>;
};

function feedRow(opts: {
  accountId: string;
  postId: string;
  text: string;
  parentPath?: string;
  parentAuthor?: string;
  refPath?: string;
  refType?: string;
  value?: string;
}) {
  return {
    accountId: opts.accountId,
    postId: opts.postId,
    value: opts.value ?? JSON.stringify({ v: 1, text: opts.text }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: `receipt-${opts.postId}`,
    parentPath: opts.parentPath ?? '',
    parentAuthor: opts.parentAuthor ?? '',
    parentType: opts.parentPath ? 'post' : '',
    refPath: opts.refPath ?? '',
    refAuthor: opts.refPath?.split('/')[0] ?? '',
    refType: opts.refType ?? '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: 'Alice',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
    replyCount: 0,
  };
}

async function stubGraph(
  page: Page,
  opts: {
    rows?: ReturnType<typeof feedRow>[];
    scarceDelayMs?: number;
    scarceFail?: boolean;
    scarceEvents?: unknown[];
    missingQuote?: boolean;
    missingParent?: boolean;
    replies?: boolean;
    /** Cold permalink: `postsCurrent` miss for the opened root. */
    missingRoot?: boolean;
    /** Latest `dataUpdates.operation` for the opened root path. */
    tombstone?: 'remove' | 'set' | 'none' | 'error';
    /** `postsCurrent` for the opened root returns HTTP 500. */
    rootError?: boolean;
  } = {}
) {
  const rows = opts.rows ?? [
    feedRow({ accountId: AUTHOR, postId: ROOT_ID, text: ROOT_TEXT }),
  ];
  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';
    const vars = body.variables ?? {};

    if (
      query.includes('dataUpdates') ||
      query.includes('DeleteGuardPostEarliestSet')
    ) {
      if (opts.tombstone === 'error') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            errors: [{ message: 'tombstone lookup failed' }],
          }),
        });
        return;
      }
      const path = typeof vars.path === 'string' ? vars.path : '';
      const rootPath = `${AUTHOR}/post/${ROOT_ID}`;
      if (opts.tombstone === 'none') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { dataUpdates: [] } }),
        });
        return;
      }
      if (
        (opts.tombstone === 'remove' || opts.tombstone === 'set') &&
        (!path || path === rootPath)
      ) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              dataUpdates: [
                {
                  blockHeight: 220,
                  operation: opts.tombstone,
                },
              ],
            },
          }),
        });
        return;
      }
      const matchedRow = rows.find(
        (row) => path === `${row.accountId}/post/${row.postId}`
      );
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            dataUpdates: matchedRow
              ? [{ blockHeight: matchedRow.blockHeight, operation: 'set' }]
              : [],
          },
        }),
      });
      return;
    }
    if (query.includes('scarcesEvents') || query.includes('ScarcesEvents')) {
      if (opts.scarceDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, opts.scarceDelayMs));
      }
      if (opts.scarceFail) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            errors: [{ message: 'scarce lookup failed' }],
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { scarcesEvents: opts.scarceEvents ?? [] },
        }),
      });
      return;
    }
    if (
      query.includes('scarcesTokensCurrent') ||
      query.includes('ScarcesTokensCurrent')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { scarcesTokensCurrent: [] } }),
      });
      return;
    }
    if (
      query.includes('scarcesCollectionsCurrent') ||
      query.includes('ScarcesCollections')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { scarcesCollectionsCurrent: [] } }),
      });
      return;
    }
    if (
      query.includes('scarcesActiveListings') ||
      query.includes('ScarcesActiveListings')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { scarcesActiveListings: [] } }),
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
      const parentPath =
        typeof vars.parentPath === 'string' ? vars.parentPath : '';
      const replies =
        (opts.missingParent || opts.replies) &&
        field === 'threadReplies' &&
        (!parentPath || parentPath === `${AUTHOR}/post/${ROOT_ID}`)
          ? [
              {
                replyAuthor: VISITOR,
                replyId: REPLY_ID,
                value: JSON.stringify({ v: 1, text: REPLY_TEXT }),
                blockHeight: 201,
                blockTimestamp: 1_700_000_100,
                groupId: '',
                parentAuthor: AUTHOR,
                parentPath: `${AUTHOR}/post/${ROOT_ID}`,
                parentType: 'post',
              },
            ]
          : [];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { [field]: replies } }),
      });
      return;
    }
    if (query.includes('postsFeed') || query.includes('postsCurrent')) {
      const field = query.includes('postsFeed') ? 'postsFeed' : 'postsCurrent';
      const postId = typeof vars.postId === 'string' ? vars.postId : '';
      const author =
        typeof vars.author === 'string'
          ? vars.author
          : typeof vars.accountId === 'string'
            ? vars.accountId
            : '';
      if (opts.rootError && (!postId || postId === ROOT_ID)) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            errors: [{ message: 'postsCurrent failed' }],
          }),
        });
        return;
      }
      if (opts.missingRoot && (!postId || postId === ROOT_ID)) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { [field]: [] } }),
        });
        return;
      }
      if (opts.missingParent && postId === 'missing-parent') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { [field]: [] } }),
        });
        return;
      }
      if (opts.missingQuote && postId === 'missing-quote') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { [field]: [] } }),
        });
        return;
      }
      const matched = rows.filter((row) => {
        if (postId && row.postId !== postId) return false;
        if (author && row.accountId !== author) return false;
        return true;
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { [field]: postId || author ? matched : rows },
        }),
      });
      return;
    }
    if (query.includes('ThreadPage') || query.includes('threadPage')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { threadPage: [] } }),
      });
      return;
    }
    await route.continue();
  });
}

async function openHomeGlobal(page: Page) {
  await gotoApp(page, '/home');
  await dismissNextDevOverlay(page);
  const globalTab = page.getByRole('tab', { name: 'Global' });
  if ((await globalTab.count()) > 0) {
    await globalTab.click();
  }
}

async function openOwnMenu(page: Page) {
  await expect(page.getByText(ROOT_TEXT)).toBeVisible({ timeout: 20_000 });
  await page.locator('.post-card-menu-trigger').first().click();
}

test.describe('post delete', () => {
  test('shows Delete only for the author after scarce settles clean', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, AUTHOR, { succeed: true });
    await stubGraph(page);
    await openHomeGlobal(page);
    await openOwnMenu(page);
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible({
      timeout: 15_000,
    });
  });

  test('hides Delete for a visitor', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, VISITOR, { succeed: true });
    await stubGraph(page);
    await openHomeGlobal(page);
    await expect(page.getByText(ROOT_TEXT)).toBeVisible({ timeout: 20_000 });
    await page.locator('.post-card-menu-trigger').first().click();
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
  });

  test('hides Delete while scarce lookup is loading, on error, and for collection or token embeds', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, AUTHOR, { succeed: true });
    await stubGraph(page, { scarceDelayMs: 8_000 });
    await openHomeGlobal(page);
    await openOwnMenu(page);
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);

    await stubGraph(page, { scarceFail: true });
    await openHomeGlobal(page);
    await openOwnMenu(page);
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);

    await stubGraph(page, {
      rows: [
        feedRow({
          accountId: AUTHOR,
          postId: ROOT_ID,
          text: ROOT_TEXT,
          value: JSON.stringify({
            v: 1,
            text: ROOT_TEXT,
            embeds: [
              {
                kind: 'collection',
                chain: 'near',
                contract: 'scarces.near',
                collectionId: 'night',
              },
            ],
          }),
        }),
      ],
    });
    await openHomeGlobal(page);
    await openOwnMenu(page);
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);

    await stubGraph(page, {
      rows: [
        feedRow({
          accountId: AUTHOR,
          postId: ROOT_ID,
          text: ROOT_TEXT,
          value: JSON.stringify({
            v: 1,
            text: ROOT_TEXT,
            embeds: [
              {
                kind: 'token',
                chain: 'near',
                contract: 'scarces.near',
                tokenId: 's:1',
              },
            ],
          }),
        }),
      ],
    });
    await openHomeGlobal(page);
    await openOwnMenu(page);
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
  });

  test('confirm writes post/{id} null and removes the row from Home', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, AUTHOR, { succeed: true });
    await stubE2eComposePrepare(page);
    await stubNearRpcTxFinal(page);
    await stubGraph(page);
    await openHomeGlobal(page);
    await openOwnMenu(page);
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByText(/frees storage allowance/)).toBeVisible();
    await expect(page.getByText(/does not send NEAR/)).toBeVisible();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();

    await expectE2eSignerWrite(page, (recorded) => {
      const prepared = recorded.map(extractPreparedAction);
      expect(prepared.some((action) => action?.e2eVerb === 'set')).toBe(true);
      const blob = JSON.stringify(recorded);
      expect(blob).toContain(`post/${ROOT_ID}`);
      expect(blob).toContain('null');
    });
    await expect(page.getByText(ROOT_TEXT)).toHaveCount(0);
  });

  test('rolls the Home row back and announces the error when the write fails', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, AUTHOR);
    await stubE2eComposePrepare(page);
    await stubGraph(page);
    await openHomeGlobal(page);
    await openOwnMenu(page);
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText(ROOT_TEXT)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.post-card-delete-error')).toHaveText(
      'Could not delete this post.'
    );
  });

  test('removes a deleted post from the profile Posts tab', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, AUTHOR, { succeed: true });
    await setE2eGraphProfile(page, 'pin');
    await stubE2eComposePrepare(page);
    await stubNearRpcTxFinal(page);
    await stubGraph(page, {
      rows: [
        feedRow({ accountId: AUTHOR, postId: 'newer', text: 'Post newer' }),
        feedRow({ accountId: AUTHOR, postId: 'older', text: 'Post older' }),
      ],
    });
    await gotoApp(page, `/@${AUTHOR}?tab=posts`);
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Post newer')).toBeVisible({ timeout: 20_000 });
    await page
      .locator('.home-feed-block')
      .filter({ hasText: 'Post newer' })
      .locator('.post-card-menu-trigger')
      .click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('Post newer')).toHaveCount(0);
  });

  test('deletes from the permalink and keeps other people replies', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, AUTHOR, { succeed: true });
    await stubE2eComposePrepare(page);
    await stubNearRpcTxFinal(page);
    await stubGraph(page, { replies: true });
    await gotoApp(page, `/@${AUTHOR}/posts/${ROOT_ID}`);
    await dismissNextDevOverlay(page);
    await expect(page.getByText(ROOT_TEXT)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(REPLY_TEXT).first()).toBeVisible();
    await page.locator('.guild-thread-root .post-card-menu-trigger').click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('This post was deleted')).toBeVisible();
    await expect(page.getByText(REPLY_TEXT).first()).toBeVisible();
  });

  test('shows a quiet deleted placeholder for a missing thread ancestor', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGraph(page, {
      missingParent: true,
      rows: [
        feedRow({
          accountId: AUTHOR,
          postId: ROOT_ID,
          text: ROOT_TEXT,
          parentPath: MISSING_PARENT,
          parentAuthor: AUTHOR,
        }),
      ],
    });
    await gotoApp(page, `/@${AUTHOR}/posts/${ROOT_ID}`);
    await dismissNextDevOverlay(page);
    await expect(page.getByText(ROOT_TEXT)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('This post was deleted')).toBeVisible();
    await expect(page.getByText(REPLY_TEXT).first()).toBeVisible();
  });

  test('cold deleted root permalink shows the deleted seat and surviving replies', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGraph(page, {
      missingRoot: true,
      tombstone: 'remove',
      replies: true,
      rows: [],
    });
    await gotoApp(page, `/@${AUTHOR}/posts/${ROOT_ID}`);
    await dismissNextDevOverlay(page);
    await expect(page.getByText('This post was deleted')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.locator('.post-thread-deleted')).toBeVisible();
    await expect(page.getByText(REPLY_TEXT).first()).toBeVisible();
    await expect(page.getByText('Post not found yet.')).toHaveCount(0);
    await expect(page.locator('.os-write-dock')).toHaveCount(0);
  });

  test('cold missing post with no tombstone stays Post not found yet', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGraph(page, {
      missingRoot: true,
      tombstone: 'none',
      rows: [],
    });
    await gotoApp(page, `/@${AUTHOR}/posts/${ROOT_ID}`);
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Post not found yet.')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('This post was deleted')).toHaveCount(0);
  });

  test('cold missing post whose latest update is set stays Post not found yet', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGraph(page, {
      missingRoot: true,
      tombstone: 'set',
      rows: [],
    });
    await gotoApp(page, `/@${AUTHOR}/posts/${ROOT_ID}`);
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Post not found yet.')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('This post was deleted')).toHaveCount(0);
  });

  test('cold missing post whose tombstone query errors stays Post not found yet', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGraph(page, {
      missingRoot: true,
      tombstone: 'error',
      rows: [],
    });
    await gotoApp(page, `/@${AUTHOR}/posts/${ROOT_ID}`);
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Post not found yet.')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('This post was deleted')).toHaveCount(0);
    await expect(page.locator('.guild-state-card.is-error')).toHaveCount(0);
  });

  test('cold root 500 stays the error state', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGraph(page, {
      rootError: true,
      tombstone: 'remove',
      rows: [],
    });
    await gotoApp(page, `/@${AUTHOR}/posts/${ROOT_ID}`);
    await dismissNextDevOverlay(page);
    await expect(page.locator('.guild-state-card.is-error')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText("Couldn't load this post.")).toBeVisible();
    await expect(page.getByText('This post was deleted')).toHaveCount(0);
    await expect(page.getByText('Post not found yet.')).toHaveCount(0);
  });

  test('surviving reply keeps the deleted ancestor below the sticky header on first land', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGraph(page, {
      missingParent: true,
      rows: [
        feedRow({
          accountId: AUTHOR,
          postId: ROOT_ID,
          text: ROOT_TEXT,
          parentPath: MISSING_PARENT,
          parentAuthor: AUTHOR,
        }),
      ],
    });
    await gotoApp(page, `/@${AUTHOR}/posts/${ROOT_ID}`);
    await dismissNextDevOverlay(page);
    await expect(page.getByText(ROOT_TEXT)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-thread-deleted-ancestor]')).toBeVisible();
    await page.waitForTimeout(1_400);
    const header = page.locator('.os-app-screen-header');
    const ancestor = page.locator('[data-thread-deleted-ancestor]');
    const headerBox = await header.boundingBox();
    const ancestorBox = await ancestor.boundingBox();
    expect(headerBox).toBeTruthy();
    expect(ancestorBox).toBeTruthy();
    expect(ancestorBox!.y).toBeGreaterThanOrEqual(
      headerBox!.y + headerBox!.height - 1
    );
    const opened = page.locator('[data-thread-opened-post]');
    const openedBox = await opened.boundingBox();
    expect(openedBox).toBeTruthy();
    expect(ancestorBox!.y).toBeLessThan(openedBox!.y);
  });

  test('shows a quiet deleted inset when a quoted post settles missing', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGraph(page, {
      missingQuote: true,
      rows: [
        feedRow({
          accountId: AUTHOR,
          postId: QUOTE_ID,
          text: QUOTE_TEXT,
          refPath: MISSING_QUOTE,
          refType: 'quote',
        }),
      ],
    });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await expect(page.getByText(QUOTE_TEXT)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('This post was deleted')).toBeVisible();
  });
});
