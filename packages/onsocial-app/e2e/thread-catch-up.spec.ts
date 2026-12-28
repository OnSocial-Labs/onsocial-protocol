import { expect, test, type Page, type Route } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

type GraphBody = {
  query?: string;
  variables?: { parentPath?: string; replyId?: string };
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
      const findLate = lateReply && body.variables?.replyId === 'reply-late';
      const rows = findLate
        ? [
            replyRow({
              accountId: 'bob.near',
              postId: 'reply-late',
              text: 'The later page settles it.',
            }),
          ]
        : !onRoot
          ? []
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
            text: 'Wants to ship Friday.',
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
  const seat = page.locator('.thread-catch-up-chip button');
  await expect(seat).toHaveAttribute('aria-expanded', 'true');
  await expect(seat).toBeHidden();
  await expect(
    panel.getByRole('heading', { name: 'Catch me up' })
  ).toBeVisible();
  await expect(panel.getByText('Wants to ship Friday.')).toBeVisible();
  await expect(panel.getByText('Robert')).toBeVisible();
  await expect(panel.getByText('from 2 replies')).toBeVisible();
  await expect(panel.getByText('AI-written')).toBeVisible();
  await expect(
    panel.locator('.thread-catch-up-item .profile-avatar')
  ).toHaveCount(2);
  const cite = panel.getByRole('button', {
    name: 'Open reply from Robert: Wants to ship Friday.',
  });
  const longCite = panel.getByRole('button', {
    name: /A later note stays on the card\./,
  });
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

  await panel.getByRole('button', { name: 'Close Catch me up' }).click();
  await expect(panel).toBeHidden();
  await expect(chip).toHaveAttribute('aria-expanded', 'false');
  await expect(chip).toBeFocused();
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
  await page
    .getByRole('region', { name: 'Catch me up' })
    .getByRole('button', { name: /The later page settles it\./ })
    .click();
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
  await panel
    .getByRole('button', { name: /The original post asked about Friday\./ })
    .click();
  await expect(
    page.locator(`[data-thread-focus-reply="${POST_ID}"]`)
  ).toHaveClass(/post-thread-item--focus-reply/, { timeout: 5_000 });
  await expect(page.getByText("Couldn't load more replies.")).toHaveCount(0);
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
            text: 'Wants to ship Friday.',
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
  await expect(panel.getByText('Wants to ship Friday.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Back' })).toBeVisible();
});

const TWO_POINT_BULLETS = [
  {
    text: 'Wants to ship Friday.',
    replyId: 'reply-one',
    author: 'bob.near',
  },
  {
    text: 'A later note stays on the card.',
    replyId: 'reply-two',
    author: 'cara.near',
  },
];

async function gateSummary(page: Page): Promise<() => void> {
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
        replyCount: TWO_POINT_BULLETS.length,
        bullets: TWO_POINT_BULLETS,
      }),
    });
  });
  return () => release();
}

function documentTop(page: Page): Promise<number> {
  return page
    .locator(`[data-thread-focus-reply="${POST_ID}"]`)
    .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
}

/** Settled when the measured open height is on screen and the copy fits. */
async function waitForCatchUpHeight(page: Page): Promise<number> {
  await page.waitForFunction(() => {
    const clip = document.querySelector(
      '.thread-catch-up-main .os-reveal-clip'
    );
    const host = clip?.parentElement;
    const inner = clip?.querySelector('.os-reveal-inner');
    if (
      !(clip instanceof HTMLElement) ||
      !(host instanceof HTMLElement) ||
      !(inner instanceof HTMLElement)
    ) {
      return false;
    }
    if (!host.classList.contains('is-open')) return false;
    const target = Number.parseFloat(
      host.style.getPropertyValue('--os-reveal-open')
    );
    if (!Number.isFinite(target) || target <= 0) return false;
    return (
      Math.abs(clip.getBoundingClientRect().height - target) < 1 &&
      inner.scrollHeight <= clip.clientHeight + 1
    );
  });
  return page
    .locator('.thread-catch-up-main .os-reveal-clip')
    .evaluate((el) => el.getBoundingClientRect().height);
}

async function clipMotion(
  page: Page
): Promise<{ durationMs: number; timing: string }> {
  return page.evaluate(() => {
    const clip = document.querySelector(
      '.thread-catch-up-main .os-reveal-clip'
    );
    if (!(clip instanceof HTMLElement)) return { durationMs: -1, timing: '' };
    const style = getComputedStyle(clip);
    const raw = style.transitionDuration.split(',')[0]?.trim() ?? '0s';
    const durationMs = raw.endsWith('ms')
      ? Number.parseFloat(raw)
      : Number.parseFloat(raw) * 1000;
    return { durationMs, timing: style.transitionTimingFunction };
  });
}

async function expectSettledPost(page: Page, beforeY: number): Promise<void> {
  await waitForCatchUpHeight(page);
  const first = await documentTop(page);
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => resolve(undefined));
      })
  );
  const second = await documentTop(page);
  expect(Math.abs(first - second)).toBeLessThan(1);
  expect(second).toBeGreaterThan(beforeY);
}

test('Catch me up shows shimmer while summarizing and settles after growth', async ({
  page,
}) => {
  await stubThread(page, true);
  const release = await gateSummary(page);

  await gotoApp(page, `/@${AUTHOR}/posts/${POST_ID}`);
  await dismissNextDevOverlay(page);
  const chip = page.getByRole('button', { name: 'Catch me up' });
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await chip.click();

  const panel = page.getByRole('region', { name: 'Catch me up' });
  const status = panel.getByRole('status');
  await expect(status).toHaveText('Catching up\u2026');
  await expect(status).toHaveClass(/sr-only/);
  await expect(panel.locator('.thread-catch-up-shimmer')).toBeVisible();
  await expect(
    panel.getByRole('heading', { name: 'Catch me up' })
  ).toBeVisible();
  await expect(panel).toHaveAttribute('aria-busy', 'true');

  await page.evaluate(() => document.fonts.ready);
  const beforeY = await documentTop(page);
  const loadingHeight = await page
    .locator('.thread-catch-up-main .os-reveal-clip')
    .evaluate((el) => el.getBoundingClientRect().height);
  try {
    release();
    await expect(panel.getByText('Wants to ship Friday.')).toBeVisible();
    await expect(
      panel.getByText('A later note stays on the card.')
    ).toBeVisible();
    await expect(status).toBeHidden();
    const motion = await clipMotion(page);
    expect(motion.durationMs).toBeCloseTo(320, 0);
    expect(motion.timing).toBe('cubic-bezier(0.22, 1, 0.36, 1)');
    const settledHeight = await waitForCatchUpHeight(page);
    expect(settledHeight).toBeGreaterThan(loadingHeight);
    await expectSettledPost(page, beforeY);
  } finally {
    release();
  }
});

test('Catch me up snaps the summary height under reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await stubThread(page, true);
  const release = await gateSummary(page);

  await gotoApp(page, `/@${AUTHOR}/posts/${POST_ID}`);
  await dismissNextDevOverlay(page);
  const chip = page.getByRole('button', { name: 'Catch me up' });
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await chip.click();

  const panel = page.getByRole('region', { name: 'Catch me up' });
  await expect(panel.locator('.thread-catch-up-shimmer')).toBeVisible();
  await expect(panel.getByRole('status')).toHaveClass(/sr-only/);
  await page.evaluate(() => document.fonts.ready);
  const beforeY = await documentTop(page);
  try {
    release();
    await expect(panel.getByText('Wants to ship Friday.')).toBeVisible();
    const motion = await clipMotion(page);
    expect(motion.durationMs).toBe(0);
    await expectSettledPost(page, beforeY);
  } finally {
    release();
  }
});

test('a logged-out visitor gets the public Catch me up', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem('onsocial.app.wallet.accountId');
    localStorage.removeItem('onsocial.e2e.accountId');
    sessionStorage.clear();
  });
  await stubThread(page, true);
  const seen: { authorization?: string; viewer?: string } = {};
  await page.route('**/api/onapi/summaries/thread', async (route) => {
    const headers = route.request().headers();
    seen.authorization = headers.authorization;
    seen.viewer = headers['x-onsocial-viewer'];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        replyCount: 2,
        bullets: [
          {
            text: 'The public thread ships Friday.',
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
  await expect(
    panel.getByText('The public thread ships Friday.')
  ).toBeVisible();
  expect(seen.viewer).toBeUndefined();
  expect(seen.authorization).toBeUndefined();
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
