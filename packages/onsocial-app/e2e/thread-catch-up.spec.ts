import { expect, test, type Page, type Route } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

type GraphBody = {
  query?: string;
  variables?: { parentPath?: string; afterBlockHeight?: number };
};

const AUTHOR = 'alice.near';
const POST_ID = 'catch-up-root';
const ROOT_PATH = `${AUTHOR}/post/${POST_ID}`;
const LONG_AUTHOR = `${'a'.repeat(48)}.near`;

function feedRow(opts: {
  accountId: string;
  postId: string;
  text: string;
  authorName?: string;
}) {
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
    authorName: opts.authorName ?? 'Alice',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

function replyRow(opts: { accountId: string; postId: string; text: string }) {
  return {
    replyAuthor: opts.accountId,
    replyId: opts.postId,
    value: JSON.stringify({ v: 1, text: opts.text }),
    blockHeight: 210,
    blockTimestamp: 1_700_000_100,
    groupId: '',
    parentAuthor: AUTHOR,
    parentPath: ROOT_PATH,
    parentType: 'post',
  };
}

async function stubThread(
  page: Page,
  replies: boolean,
  lateReply = false
): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';

    if (query.includes('postsCurrent') || query.includes('postsFeed')) {
      const field = query.includes('postsFeed') ? 'postsFeed' : 'postsCurrent';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            [field]: [
              feedRow({
                accountId: AUTHOR,
                postId: POST_ID,
                text: 'Should we ship the summary on Friday?',
              }),
            ],
          },
        }),
      });
      return;
    }

    if (query.includes('profileSearch')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: [
              { accountId: AUTHOR, name: 'Alice', avatar: null },
              { accountId: 'bob.near', name: 'Robert', avatar: null },
              { accountId: 'cara.near', name: 'Cara', avatar: null },
            ],
            profileKinds: [],
            reputationScores: [],
          },
        }),
      });
      return;
    }

    if (query.includes('threadReplies')) {
      const parentPath = body.variables?.parentPath ?? '';
      const onRoot = replies && parentPath === ROOT_PATH;
      const rows = !onRoot
        ? []
        : lateReply && body.variables?.afterBlockHeight != null
          ? [
              replyRow({
                accountId: 'bob.near',
                postId: 'reply-late',
                text: 'The later page settles it.',
              }),
            ]
          : [
              replyRow({
                accountId: 'bob.near',
                postId: 'reply-one',
                text: 'Yes, ship it Friday.',
              }),
              replyRow({
                accountId: 'cara.near',
                postId: 'reply-two',
                text: 'Friday is too soon.',
              }),
            ];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { threadReplies: rows } }),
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

test('Catch me up opens under the header and cites a reply', async ({
  page,
}) => {
  await stubThread(page, true);
  await page.route('**/api/onapi/summaries/thread', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        replyCount: 2,
        bullets: [
          {
            text: 'Bob wants to ship Friday.',
            replyId: 'reply-one',
            author: 'bob.near',
          },
          {
            text: 'A later note stays on the card.',
            replyId: 'reply-two',
            author: LONG_AUTHOR,
          },
        ],
      }),
    });
  });

  await gotoApp(page, `/@${AUTHOR}/posts/${POST_ID}`);
  await dismissNextDevOverlay(page);

  const chip = page.getByRole('button', { name: 'Catch me up' });
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await expect(chip).toHaveAttribute('aria-expanded', 'false');
  await chip.click();

  const panel = page.getByRole('region', { name: 'Catch me up' });
  await expect(panel).toBeVisible();
  await expect(chip).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByRole('heading', { name: 'Catch up' })).toBeVisible();
  await expect(panel.getByText('Bob wants to ship Friday.')).toBeVisible();
  await expect(panel.getByText('Robert')).toBeVisible();
  await expect(panel.getByText('from 2 replies')).toBeVisible();
  await expect(panel.getByText('AI-written')).toBeVisible();
  await expect(
    panel.locator('.thread-catch-up-item .profile-avatar')
  ).toHaveCount(2);
  const cite = panel.getByRole('button', { name: '@bob.near' });
  const longCite = panel.getByRole('button', { name: `@${LONG_AUTHOR}` });
  const citeBox = await cite.boundingBox();
  const longBox = await longCite.boundingBox();
  const panelBox = await panel.boundingBox();
  expect(citeBox?.height ?? 0).toBeGreaterThanOrEqual(24);
  expect(longBox?.height ?? 0).toBeGreaterThanOrEqual(24);
  expect((longBox?.x ?? 0) + (longBox?.width ?? 0)).toBeLessThanOrEqual(
    (panelBox?.x ?? 0) + (panelBox?.width ?? 0) + 1
  );

  await cite.click();
  await expect(
    page.locator('[data-thread-focus-reply="reply-one"]')
  ).toHaveClass(/post-thread-item--focus-reply/, { timeout: 5_000 });

  await chip.click();
  await expect(panel).toBeHidden();
  await expect(chip).toHaveAttribute('aria-expanded', 'false');
});

test('Catch me up jumps to a reply that was not on the first page', async ({
  page,
}) => {
  await stubThread(page, true, true);
  await page.route('**/api/onapi/summaries/thread', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        bullets: [
          {
            text: 'The later page settles it.',
            replyId: 'reply-late',
            author: 'bob.near',
          },
        ],
      }),
    });
  });

  await gotoApp(page, `/@${AUTHOR}/posts/${POST_ID}`);
  await dismissNextDevOverlay(page);
  const chip = page.getByRole('button', { name: 'Catch me up' });
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await chip.click();
  await page.getByRole('button', { name: '@bob.near' }).click();
  await expect(
    page.locator('[data-thread-focus-reply="reply-late"]')
  ).toHaveClass(/post-thread-item--focus-reply/, { timeout: 10_000 });
});

test('Catch me up focuses the opened post without calling it missing', async ({
  page,
}) => {
  await stubThread(page, true);
  await page.route('**/api/onapi/summaries/thread', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        bullets: [
          {
            text: 'The original post asked about Friday.',
            replyId: POST_ID,
            author: AUTHOR,
          },
        ],
      }),
    });
  });

  await gotoApp(page, `/@${AUTHOR}/posts/${POST_ID}`);
  await dismissNextDevOverlay(page);
  const chip = page.getByRole('button', { name: 'Catch me up' });
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await chip.click();
  const panel = page.getByRole('region', { name: 'Catch me up' });
  await panel.getByRole('button', { name: `@${AUTHOR}` }).click();
  await expect(
    page.locator(`[data-thread-focus-reply="${POST_ID}"]`)
  ).toHaveClass(/post-thread-item--focus-reply/, { timeout: 5_000 });
  await expect(page.getByText('Reply no longer available')).toHaveCount(0);
});

test('Catch me up opens from the in-app post sheet', async ({ page }) => {
  await stubThread(page, true);
  await page.route('**/api/onapi/summaries/thread', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        replyCount: 2,
        bullets: [
          {
            text: 'Bob wants to ship Friday.',
            replyId: 'reply-one',
            author: 'bob.near',
          },
        ],
      }),
    });
  });

  await gotoApp(page, '/home');
  await dismissNextDevOverlay(page);
  const card = page
    .locator('.home-feed-list article')
    .filter({ hasText: 'Should we ship the summary on Friday?' })
    .first();
  await card.waitFor({ state: 'visible', timeout: 30_000 });
  await card
    .getByRole('link', { name: 'Open post' })
    .first()
    .dispatchEvent('click');

  const sheet = page.locator('.post-thread-sheet-panel');
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  await expect(sheet.getByRole('button', { name: 'Back' })).toBeVisible();
  const chip = sheet.getByRole('button', { name: 'Catch me up' });
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await expect(chip).toHaveClass(/os-sheet-action--primary/);
  await expect(chip).toHaveClass(/is-ready/);
  await chip.click();
  const panel = sheet.getByRole('region', { name: 'Catch me up' });
  await expect(panel).toBeVisible();
  await expect(panel.getByText('Bob wants to ship Friday.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Back' })).toBeVisible();
});

test('Catch me up shows Catching up and holds the post while loading', async ({
  page,
}) => {
  await stubThread(page, true);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  await page.route('**/api/onapi/summaries/thread', async (route) => {
    await gate;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        replyCount: 2,
        bullets: [
          {
            text: 'Bob wants to ship Friday.',
            replyId: 'reply-one',
            author: 'bob.near',
          },
        ],
      }),
    });
  });

  await gotoApp(page, `/@${AUTHOR}/posts/${POST_ID}`);
  await dismissNextDevOverlay(page);
  const chip = page.getByRole('button', { name: 'Catch me up' });
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await chip.click();

  const panel = page.getByRole('region', { name: 'Catch me up' });
  const status = panel.getByRole('status');
  await expect(status).toBeVisible();
  await expect(status).toHaveText('Catching up\u2026');
  await expect(panel.getByRole('heading', { name: 'Catch up' })).toBeVisible();
  await expect(page.locator('.thread-catch-up-chip button')).toHaveAttribute(
    'aria-busy',
    'true'
  );

  const post = page.locator(`[data-thread-focus-reply="${POST_ID}"]`);
  await page.evaluate(() => document.fonts.ready);
  const before = await post.evaluate(
    (el) => el.getBoundingClientRect().top + window.scrollY
  );
  try {
    release();
    await expect(panel.getByText('Bob wants to ship Friday.')).toBeVisible();
    await expect(status).toBeHidden();
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolve(undefined))
          );
        })
    );
    const after = await post.evaluate(
      (el) => el.getBoundingClientRect().top + window.scrollY
    );
    expect(Math.abs(before - after)).toBeLessThan(1);
  } finally {
    release();
  }
});

test('Catch me up stays hidden when the post has no replies', async ({
  page,
}) => {
  await stubThread(page, false);
  await gotoApp(page, `/@${AUTHOR}/posts/${POST_ID}`);
  await dismissNextDevOverlay(page);
  await expect(
    page.getByText('Should we ship the summary on Friday?')
  ).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole('button', { name: 'Catch me up' })).toHaveCount(
    0
  );
});
