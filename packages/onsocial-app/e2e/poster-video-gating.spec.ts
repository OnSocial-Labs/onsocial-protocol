import { expect, test, type Page } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import { E2E_PROFILE_ACCOUNT } from '../src/lib/e2e-graph-stubs';

/**
 * Poster-video near/far gating (adoption audit g6). Quote thumbs and the
 * profile Media grid mounted preload="metadata" videos eagerly — an
 * unbounded grid held a fetch per cover ever loaded. The 'poster' mode of
 * usePostVideoPlayback now mounts videos only within three viewport
 * heights and preloads metadata within two, with no autoplay.
 *
 * The profile Media grid windows by row. 40 stubbed video covers prove
 * far cards leave the tree, a near cover still mounts a poster video,
 * the head collapses after a deep scroll, and the tail rematerializes.
 */

const MEDIA_HOST = 'https://media.example';

function videoPostRow(index: number) {
  return {
    accountId: E2E_PROFILE_ACCOUNT,
    postId: `clip-${index}`,
    value: JSON.stringify({
      v: 1,
      text: `Clip ${index}`,
      media: [{ cid: `${MEDIA_HOST}/clip-${index}.mp4`, mime: 'video/mp4' }],
    }),
    blockHeight: 1000 - index,
    blockTimestamp: 1_700_000_000_000 - index * 60_000,
    receiptId: `receipt-clip-${index}`,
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
    authorName: 'Banner',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

async function stubVideoAuthorFeed(page: Page): Promise<void> {
  const rows = Array.from({ length: 40 }, (_, index) => videoPostRow(index));
  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    let query = '';
    let variables: { author?: string } = {};
    try {
      const parsed = JSON.parse(raw) as {
        query?: string;
        variables?: { author?: string };
      };
      query = String(parsed.query ?? '');
      variables = parsed.variables ?? {};
    } catch {
      query = raw;
    }

    if (query.includes('postsFeed') && variables.author === E2E_PROFILE_ACCOUNT) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { postsFeed: rows } }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: {} }),
    });
  });
  // Poster fetches fail fast instead of hanging on DNS.
  await page.route(`${MEDIA_HOST}/*`, async (route) => {
    await route.fulfill({ status: 404, body: '' });
  });
}

test.describe('poster video gating (media grid)', () => {
  test('far covers unmount, tail materializes on scroll, head collapses', async ({
    page,
  }) => {
    await setE2eGraphProfile(page, 'banner');
    await stubVideoAuthorFeed(page);
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}?tab=posts`);
    await dismissNextDevOverlay(page);

    // Posts top-up fills the pool client-side, then the Media tab filters
    // it into cover cards.
    await expect(page.locator('.home-feed-block').first()).toBeVisible({
      timeout: 20_000,
    });
    await page.locator('#profile-feed-tab-media').click();

    const grid = page.locator('.page-drawer-media-grid');
    const covers = grid.locator('.page-drawer-media-card');
    const firstCover = grid.getByRole('link', { name: 'Clip 0, Video' });
    const lastCover = grid.getByRole('link', { name: 'Clip 39, Video' });
    await expect(firstCover).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => covers.count()).toBeGreaterThan(0);
    // Windowed rows keep the mounted card count under the full pool.
    const initialCards = await covers.count();
    expect(initialCards).toBeLessThan(40);
    await expect(
      grid.locator('[data-feed-window-spacer="bottom"]')
    ).toHaveCount(1);

    const videos = grid.locator('.page-drawer-media-cover video');
    await expect(videos.first()).toBeVisible({ timeout: 15_000 });
    const initialMounted = await videos.count();
    expect(initialMounted).toBeGreaterThan(0);
    expect(initialMounted).toBeLessThanOrEqual(initialCards);
    // Near covers fetch metadata for the first frame.
    await expect(videos.first()).toHaveAttribute('preload', 'metadata');

    // Mounted cards keep a cover box and badge. Far cards are not in the tree.
    await expect(
      grid.locator('.page-drawer-media-cover.has-media')
    ).toHaveCount(initialCards);
    await expect(grid.locator('.page-drawer-media-badge')).toHaveCount(
      initialCards
    );
    await expect(lastCover).toHaveCount(0);

    const scrollMedia = async (edge: 'top' | 'bottom') => {
      await page.evaluate((where) => {
        const host = document.querySelector('.page-drawer-media-grid');
        let node = host?.parentElement ?? null;
        while (node && node !== document.body) {
          const overflowY = getComputedStyle(node).overflowY;
          if (overflowY === 'auto' || overflowY === 'scroll') {
            node.scrollTop = where === 'bottom' ? node.scrollHeight : 0;
            node.dispatchEvent(new Event('scroll'));
            return;
          }
          node = node.parentElement;
        }
      }, edge);
    };

    // Deep scroll: the tail rematerializes, the head collapses.
    await expect
      .poll(async () => {
        await scrollMedia('bottom');
        return lastCover.count();
      })
      .toBe(1);
    await expect(lastCover.locator('video')).toHaveCount(1, {
      timeout: 15_000,
    });
    await expect(firstCover).toHaveCount(0);
    const deepMounted = await videos.count();
    expect(deepMounted).toBeGreaterThan(0);
    expect(deepMounted).toBeLessThan(40);
    await expect(grid.locator('[data-feed-window-spacer="top"]')).toHaveCount(
      1
    );

    // Scroll back: the head remounts, the tail collapses.
    await expect
      .poll(async () => {
        await scrollMedia('top');
        return firstCover.count();
      })
      .toBe(1);
    await expect(firstCover.locator('video')).toHaveCount(1, {
      timeout: 15_000,
    });
    await expect(lastCover).toHaveCount(0);
  });
});
