import { expect, test, type Page } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

const CDN = 'https://cdn.testnet.onsocial.id';
const CID_AVATAR =
  'bafkreibxdtzgz3bkffs25wnci6ftdvdmtpt5b42o4kxft6rvyod5il34ii';
const AVATAR = `${CDN}/ipfs/${CID_AVATAR}`;
const LIST_AVATAR = `${CDN}/img/128/ipfs/${CID_AVATAR}`;
const FACE_AVATAR = `${CDN}/img/384/ipfs/${CID_AVATAR}`;

const PREVIEW_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8">` +
  `<rect width="8" height="8" fill="#36c"/></svg>`;

type GraphBody = { query?: string };

function feedRow() {
  return {
    accountId: 'alice.near',
    postId: 'shared-avatar-post',
    value: JSON.stringify({
      v: 1,
      text: 'A feed row whose avatar uses the shared face.',
    }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: 'receipt-shared-avatar',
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
    authorAvatar: AVATAR,
    groupName: null,
    amplifyHeat: 1,
  };
}

async function stubFeed(page: Page) {
  const row = feedRow();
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
    await route.continue();
  });
}

async function stubCdn(page: Page, hold?: Promise<void>) {
  await page.route(`${CDN}/img/**`, async (route) => {
    if (hold) await hold;
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: PREVIEW_SVG,
    });
  });
  await page.route(`${CDN}/ipfs/**`, async (route) => {
    if (hold) await hold;
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: PREVIEW_SVG,
    });
  });
}

async function openFeed(page: Page) {
  await gotoApp(page, '/home');
  await dismissNextDevOverlay(page);
  const globalTab = page.getByRole('tab', { name: 'Global' });
  if ((await globalTab.count()) > 0) await globalTab.click();
  const feed = page.locator('.home-feed-list');
  await expect(feed).toContainText('shared face', { timeout: 30_000 });
  return feed;
}

test.describe('shared avatar', () => {
  test('shimmers, then fades the list avatar in without shifting the seat', async ({
    page,
  }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await stubFeed(page);
    await stubCdn(page, held);
    const feed = await openFeed(page);
    const avatar = feed.locator('.post-card-avatar').first();
    await expect(avatar).toBeVisible();
    const before = await avatar.boundingBox();
    expect(before?.width).toBeGreaterThan(0);
    await expect(avatar.locator('.profile-avatar__shimmer')).toBeVisible();
    await expect(avatar.locator('.profile-avatar__img')).toHaveAttribute(
      'src',
      LIST_AVATAR
    );
    await expect
      .poll(() =>
        avatar
          .locator('.profile-avatar__img')
          .evaluate((el) => getComputedStyle(el).opacity)
      )
      .toBe('0');

    release();
    await expect(avatar).toHaveClass(/is-loaded/, { timeout: 15_000 });
    await expect
      .poll(() =>
        avatar
          .locator('.profile-avatar__img')
          .evaluate((el) => getComputedStyle(el).opacity)
      )
      .toBe('1');
    const after = await avatar.boundingBox();
    expect(after?.width).toBe(before?.width);
    expect(after?.height).toBe(before?.height);
  });

  test('a cached list avatar paints on the profile with no shimmer', async ({
    page,
  }) => {
    let releaseFace = () => {};
    const heldFace = new Promise<void>((resolve) => {
      releaseFace = resolve;
    });
    await stubFeed(page);
    await stubCdn(page);
    await page.route(`${CDN}/img/384/**`, async (route) => {
      await heldFace;
      await route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: PREVIEW_SVG,
      });
    });
    const feed = await openFeed(page);
    const listAvatar = feed.locator('.post-card-avatar').first();
    await expect(listAvatar).toHaveClass(/is-loaded/, { timeout: 15_000 });
    await expect(listAvatar.locator('.profile-avatar__img')).toHaveAttribute(
      'src',
      LIST_AVATAR
    );
    await expect(listAvatar.locator('.profile-avatar__img')).toHaveAttribute(
      'fetchpriority',
      'high'
    );

    await feed
      .locator('a.post-card-identity[href="/@alice.near"]')
      .first()
      .click();
    const face = page.locator('.portfolio-identity .profile-avatar').first();
    await expect(face).toBeVisible({ timeout: 15_000 });
    await expect(face).toHaveClass(/is-cached/);
    await expect(face.locator('.profile-avatar__shimmer')).toHaveCount(0);
    await expect(face).toHaveAttribute('data-avatar-rung', 'face');
    await expect(face.locator('.profile-avatar__img')).toHaveCount(1);
    await expect(face.locator('.profile-avatar__img')).toHaveAttribute(
      'src',
      LIST_AVATAR
    );

    releaseFace();
    await expect(face.locator('.profile-avatar__img')).toHaveAttribute(
      'src',
      FACE_AVATAR,
      { timeout: 15_000 }
    );
    await expect(face.locator('.profile-avatar__img')).toHaveCount(1);
    await expect
      .poll(() =>
        face
          .locator('.profile-avatar__img')
          .evaluate((el) => getComputedStyle(el).opacity)
      )
      .toBe('1');
  });
});
