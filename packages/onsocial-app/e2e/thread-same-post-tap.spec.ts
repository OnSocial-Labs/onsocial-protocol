import {
  expect,
  test,
  type Locator,
  type Page,
  type Request,
  type Route,
} from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

/**
 * An open post is already on screen. Tapping that post's own card must not
 * load the thread route again (sheet replaced, skeleton, scroll reset, RSC).
 * Modified clicks stay on the anchor. Graph stub matches thread-open-perceived:
 * one root and one reply. The reply body is long so the sheet can scroll.
 */

type GraphBody = {
  query?: string;
  variables?: { parentPath?: string; author?: string; postId?: string };
};

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
] as const;

const POST_PATH = '/@alice.near/posts/root-post';
const SHEET_SCROLL = 80;
const QUIET_MS = 2_000;

const ROOT = {
  accountId: 'alice.near',
  postId: 'root-post',
  text: 'Root post for perceived performance',
};
const PEEK = {
  accountId: 'alice.near',
  postId: 'peek-post',
  text: 'Another Alice post used by the discover peek',
};
const REPLY_LEAD = 'First reply from Bob';
const REPLY = {
  accountId: 'bob.near',
  postId: 'reply-one',
  text: [
    REPLY_LEAD,
    ...Array.from({ length: 36 }, (_, index) => `Padding reply line ${index}.`),
  ].join('\n'),
  parentAuthor: 'alice.near',
  parentPath: 'alice.near/post/root-post',
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

function replyRow(opts: {
  accountId: string;
  postId: string;
  text: string;
  parentAuthor: string;
  parentPath: string;
}) {
  return {
    replyAuthor: opts.accountId,
    replyId: opts.postId,
    value: JSON.stringify({ v: 1, text: opts.text }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    groupId: '',
    parentAuthor: opts.parentAuthor,
    parentPath: opts.parentPath,
    parentType: 'post',
  };
}

function isPostRsc(request: Request): boolean {
  if (request.method() !== 'GET' && request.method() !== 'POST') return false;
  let url: URL;
  try {
    url = new URL(request.url());
  } catch {
    return false;
  }
  const pathname = url.pathname.replace(/\/$/, '');
  if (pathname !== POST_PATH) return false;
  const headers = request.headers();
  return headers.rsc === '1' || url.searchParams.has('_rsc');
}

async function stubGraph(page: Page): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';
    const vars = body.variables ?? {};

    if (query.includes('threadVisibleReplies')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            threadVisibleReplies: [
              replyRow({
                accountId: 'alice.near',
                postId: 'line-one',
                text: 'Alice answered on the line',
                parentAuthor: 'bob.near',
                parentPath: 'bob.near/post/reply-one',
              }),
            ],
          },
        }),
      });
      return;
    }

    if (query.includes('threadReplies')) {
      const nested = Boolean(
        vars.parentPath && vars.parentPath !== REPLY.parentPath
      );
      const replies =
        !nested && vars.parentPath === REPLY.parentPath
          ? [replyRow(REPLY)]
          : [];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { threadReplies: replies } }),
      });
      return;
    }

    if (query.includes('threadReplyCounts')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            threadReplyCounts: [
              { parentPath: REPLY.parentPath, replyCount: 1 },
            ],
            quoteCounts: [],
            repostCounts: [],
          },
        }),
      });
      return;
    }

    if (query.includes('postsFeed') || query.includes('postsCurrent')) {
      const field = query.includes('postsFeed') ? 'postsFeed' : 'postsCurrent';
      if (vars.postId === ROOT.postId) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { [field]: [feedRow(ROOT)] } }),
        });
        return;
      }
      if (vars.author === ROOT.accountId) {
        await sleep(250);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { [field]: [feedRow(PEEK)] } }),
        });
        return;
      }
      if (vars.postId) {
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
        body: JSON.stringify({ data: { [field]: [feedRow(ROOT)] } }),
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

function sheetScroller(page: Page): Locator {
  return page.locator('.post-thread-sheet-panel .os-app-screen-body');
}

function rootArticle(scope: Locator | Page): Locator {
  return scope.locator('.guild-thread-root article.post-card').first();
}

/** Evidence only. Same opt-in as the other walkthrough stills. */
async function still(page: Page, name: string) {
  const dir = process.env.E2E_WALKTHROUGH_DIR;
  if (!dir) return;
  await dismissNextDevOverlay(page);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
  await page.screenshot({
    path: `${dir}/${name}.png`,
    animations: 'disabled',
  });
}

/** Route cover and reply bones are gone. The tap is measured after that. */
async function waitForSettledPost(page: Page) {
  await expect(page.locator('.os-route-skeleton')).toHaveCount(0);
  await expect(page.locator('.post-card--skeleton')).toHaveCount(0);
}

async function openThreadFromFeed(page: Page): Promise<Locator> {
  const card = page
    .locator('.home-feed-list article')
    .filter({ hasText: ROOT.text })
    .first();
  await card.getByRole('link', { name: 'Open post' }).click();
  const layer = page.locator('.post-thread-sheet-panel');
  await expect(layer).toBeVisible({ timeout: 15_000 });
  await expect(layer.getByText(REPLY_LEAD).first()).toBeVisible({
    timeout: 15_000,
  });
  return layer;
}

async function expandReply(layer: Locator) {
  const reply = layer.locator('.guild-connected-stack article').first();
  await reply.getByRole('button', { name: 'Show more' }).click();
  await expect(reply.getByRole('button', { name: 'Show less' })).toBeVisible();
}

async function scrollSheet(page: Page, top: number): Promise<number> {
  await page
    .waitForFunction(
      () => {
        const node = document.querySelector(
          '.post-thread-sheet-panel .os-app-screen-body'
        );
        return node instanceof HTMLElement && node.classList.contains('lenis');
      },
      undefined,
      { timeout: 2_000 }
    )
    .catch(() => undefined);
  const scroller = sheetScroller(page);
  await expect
    .poll(() =>
      scroller.evaluate((node) => node.scrollHeight - node.clientHeight)
    )
    .toBeGreaterThan(top);
  // The land guard re-pins the opened post until a wheel or touch.
  await scroller.evaluate((node, target) => {
    node.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, bubbles: true }));
    node.scrollTop = target;
    node.dispatchEvent(new CustomEvent('os-thumb-scroll', { detail: target }));
  }, top);
  await page.waitForTimeout(400);
  const held = await readSheetScroll(page);
  expect(held).toBeGreaterThan(top - 8);
  return held;
}

async function readSheetScroll(page: Page): Promise<number> {
  return page.evaluate(() => {
    const node = document.querySelector(
      '.post-thread-sheet-panel .os-app-screen-body'
    );
    return node instanceof HTMLElement ? node.scrollTop : -1;
  });
}

async function replyIntersectsSheet(page: Page): Promise<boolean> {
  return page.evaluate((lead) => {
    const reply = [
      ...document.querySelectorAll('.guild-connected-stack article'),
    ].find((node) => node.textContent?.includes(lead));
    const scroller = document.querySelector(
      '.post-thread-sheet-panel .os-app-screen-body'
    );
    if (!(reply instanceof HTMLElement) || !(scroller instanceof HTMLElement)) {
      return false;
    }
    const card = reply.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    return card.bottom > view.top + 1 && card.top < view.bottom - 1;
  }, REPLY_LEAD);
}

/** Real primary click on the stretched hit, on a point that is still showing. */
async function clickOwnCardBody(article: Locator) {
  const point = await article.evaluate((node) => {
    const screen = node.closest('.os-app-screen');
    const scroller =
      node.closest('.os-app-screen-body') ??
      screen?.querySelector('.os-app-screen-body');
    const header = screen?.querySelector('.os-app-screen-header');
    const card = node.getBoundingClientRect();
    const view =
      scroller instanceof HTMLElement
        ? scroller.getBoundingClientRect()
        : {
            top: 0,
            bottom: window.innerHeight,
            left: 0,
            right: window.innerWidth,
          };
    const headerBottom =
      header instanceof HTMLElement
        ? header.getBoundingClientRect().bottom
        : view.top;
    const left = Math.max(card.left, view.left) + 24;
    const right = Math.min(card.right, view.right) - 24;
    const top = Math.max(card.top, view.top, headerBottom) + 2;
    const bottom = Math.min(card.bottom, view.bottom) - 2;
    const x = (left + right) / 2;
    const hasStretchedHit = Boolean(node.querySelector('a.post-card-hit'));
    for (let y = top; y <= bottom; y += 4) {
      const el = document.elementFromPoint(x, y);
      if (!el || el.closest('article') !== node) continue;
      if (hasStretchedHit) {
        const hit = el.closest('a.post-card-hit');
        if (hit instanceof HTMLAnchorElement) {
          return { x, y, onHit: true as const };
        }
        continue;
      }
      if (el.closest('a.post-card-hit')) continue;
      return { x, y, onHit: true as const };
    }
    return { x: 0, y: 0, onHit: false as const };
  });
  expect(point.onHit).toBe(true);
  await article.page().mouse.click(point.x, point.y);
}

type QuietSample = {
  skeleton: number;
  panels: number;
  scroll: number;
  rsc: string[];
};

async function watchAfterTap(
  page: Page,
  tap: () => Promise<void>,
  readScroll: () => Promise<number>
): Promise<QuietSample> {
  const rsc: string[] = [];
  const onRequest = (request: Request) => {
    if (!isPostRsc(request)) return;
    rsc.push(new URL(request.url()).pathname);
  };
  page.on('request', onRequest);
  await tap();
  let skeleton = 0;
  let panels = 0;
  let scroll = await readScroll();
  const started = Date.now();
  while (Date.now() - started < QUIET_MS) {
    const snap = await page.evaluate(() => {
      let visibleSkeleton = 0;
      for (const node of document.querySelectorAll('.post-card--skeleton')) {
        if (!(node instanceof HTMLElement)) continue;
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        if (Number(style.opacity) === 0) continue;
        const box = node.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) visibleSkeleton += 1;
      }
      return {
        skeleton: visibleSkeleton,
        panels: document.querySelectorAll('.post-thread-sheet-panel').length,
      };
    });
    skeleton = Math.max(skeleton, snap.skeleton);
    panels = snap.panels;
    scroll = await readScroll();
    await page.waitForTimeout(100);
  }
  page.off('request', onRequest);
  return { skeleton, panels, scroll, rsc };
}

test.describe('tapping the open post does nothing', () => {
  test.describe.configure({ timeout: 90_000 });

  for (const viewport of VIEWPORTS) {
    test(`sheet tap stays on the open post at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await stubGraph(page);
      await gotoApp(page, '/home');
      await dismissNextDevOverlay(page);
      await expect(
        page.locator('.home-feed-list').getByText(ROOT.text).first()
      ).toBeVisible({
        timeout: 20_000,
      });

      const layer = await openThreadFromFeed(page);
      await waitForSettledPost(page);
      await expandReply(layer);
      const article = rootArticle(layer);
      await article.evaluate((node) => {
        node.setAttribute('data-e2e-same-node', 'root');
      });
      const handle = await article.elementHandle();
      expect(handle).toBeTruthy();

      const scrolled = await scrollSheet(page, SHEET_SCROLL);
      expect(scrolled).toBeGreaterThan(SHEET_SCROLL - 8);
      expect(await replyIntersectsSheet(page)).toBe(true);
      const urlBefore = page.url();
      const historyBefore = await page.evaluate(() => history.length);
      await still(page, `sheet-scrolled-${viewport.width}`);

      const quiet = await watchAfterTap(
        page,
        () => clickOwnCardBody(article),
        () => readSheetScroll(page)
      );
      await still(page, `sheet-after-tap-${viewport.width}`);

      expect(page.url()).toBe(urlBefore);
      expect(quiet.skeleton).toBe(0);
      expect(quiet.panels).toBe(1);
      expect(await handle!.evaluate((node) => node.isConnected)).toBe(true);
      await expect(article).toHaveAttribute('data-e2e-same-node', 'root');
      await expect(article).toBeVisible();
      expect(await replyIntersectsSheet(page)).toBe(true);
      expect(Math.abs(quiet.scroll - scrolled)).toBeLessThan(8);
      expect(quiet.rsc, `post RSC during tap: ${quiet.rsc.join(', ')}`).toEqual(
        []
      );
      expect(await page.evaluate(() => history.length)).toBe(historyBefore);

      await page.goBack({ waitUntil: 'commit' });
      await expect(page).toHaveURL(/\/home\/?$/);
      await expect(page.locator('.post-thread-sheet-panel')).toHaveCount(0);
    });

    test(`direct post tap stays on the post at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await stubGraph(page);
      await gotoApp(page, '/home');
      await gotoApp(page, POST_PATH);
      await dismissNextDevOverlay(page);
      const article = rootArticle(page);
      await expect(article.getByText(ROOT.text)).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByText(REPLY_LEAD).first()).toBeVisible({
        timeout: 15_000,
      });
      await waitForSettledPost(page);
      await article.evaluate((node) => {
        node.setAttribute('data-e2e-same-node', 'root');
      });
      const handle = await article.elementHandle();
      expect(handle).toBeTruthy();
      const urlBefore = page.url();
      expect(new URL(urlBefore).pathname.replace(/\/$/, '')).toBe(POST_PATH);

      const quiet = await watchAfterTap(
        page,
        () => clickOwnCardBody(article),
        async () => 0
      );

      expect(page.url()).toBe(urlBefore);
      expect(quiet.skeleton).toBe(0);
      expect(quiet.rsc, `post RSC during tap: ${quiet.rsc.join(', ')}`).toEqual(
        []
      );
      expect(await handle!.evaluate((node) => node.isConnected)).toBe(true);
      await expect(article).toHaveAttribute('data-e2e-same-node', 'root');

      await page.goBack({ waitUntil: 'commit' });
      await expect(page).toHaveURL(/\/home\/?$/);
      await expect(page.locator('.guild-thread-root')).toHaveCount(0);
    });
  }
});
