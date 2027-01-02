import { expect, test, type Page } from '@playwright/test';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  gotoApp,
  waitForPortfolioClientReady,
} from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import { SIGNED_CHROME_VIEWER } from './helpers';
import {
  E2E_PROFILE_ACCOUNT,
  type E2eGraphProfile,
} from '../src/lib/e2e-graph-stubs';

const PHONE = { width: 412, height: 915 };

type FaceBox = {
  banner: { x: number; y: number; w: number; h: number } | null;
  avatar: { x: number; y: number; w: number; h: number } | null;
  name: { x: number; y: number; w: number; h: number } | null;
  handle: { x: number; y: number; w: number; h: number } | null;
  counts: { x: number; y: number; w: number; h: number } | null;
  actions: { x: number; y: number; w: number; h: number } | null;
  buttons: Array<{ x: number; y: number; w: number; h: number }>;
  avatars: number;
  blankHero: boolean;
};

async function readFaceBox(page: Page, root = ''): Promise<FaceBox> {
  return page.evaluate((scope) => {
    const host = scope
      ? document.querySelector(scope)
      : document.querySelector('.portfolio-frame');
    const box = (selector: string) => {
      const node = host?.querySelector(selector);
      if (!(node instanceof HTMLElement)) return null;
      const rect = node.getBoundingClientRect();
      if (rect.width < 1 && rect.height < 1) return null;
      return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
    };
    const hero = host?.querySelector(
      '.portfolio-profile-banner, .portfolio-avatar-cover, .portfolio-hero-video'
    );
    const blankHero =
      hero instanceof HTMLImageElement
        ? !(hero.complete && hero.naturalWidth > 0)
        : hero instanceof HTMLVideoElement
          ? !hero.poster && hero.readyState < 1
          : false;
    return {
      banner: box('.portfolio-banner-region'),
      avatar: box('.portfolio-avatar'),
      name: box('.portfolio-name'),
      handle: box('.portfolio-handle'),
      counts: box('.portfolio-signals'),
      actions: box('.portfolio-identity-gestures'),
      buttons: [
        ...(host?.querySelectorAll('.portfolio-identity-gesture') ?? []),
      ]
        .filter((node): node is HTMLElement => node instanceof HTMLElement)
        .map((node) => {
          const rect = node.getBoundingClientRect();
          return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
        }),
      avatars: host?.querySelectorAll('.portfolio-avatar img').length ?? 0,
      blankHero,
    };
  }, root);
}

function expectSameBox(
  first: FaceBox[keyof FaceBox],
  next: FaceBox[keyof FaceBox],
  label: string
) {
  if (first == null && next == null) return;
  expect(first, label).toBeTruthy();
  expect(next, label).toBeTruthy();
  const a = first as NonNullable<FaceBox['banner']>;
  const b = next as NonNullable<FaceBox['banner']>;
  expect(Math.abs(a.x - b.x), `${label} x`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(a.y - b.y), `${label} y`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(a.w - b.w), `${label} w`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(a.h - b.h), `${label} h`).toBeLessThanOrEqual(0.5);
}

async function waitForFaceEnterSettled(page: Page) {
  // `os-content-focus-in` scales `.portfolio-page` from 0.96 to 1.
  // getBoundingClientRect includes that transform, so sample after it ends.
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const inner = document.querySelector(
          '[data-profile-place="true"] .portfolio-page, .portfolio-frame .portfolio-page'
        );
        if (!(inner instanceof HTMLElement)) return false;
        const transform = getComputedStyle(inner).transform;
        return transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)';
      })
    )
    .toBe(true);
}

async function expectStableFace(page: Page, first: FaceBox) {
  const next = await readFaceBox(page);
  expectSameBox(first.banner, next.banner, 'banner');
  expectSameBox(first.avatar, next.avatar, 'avatar');
  expectSameBox(first.name, next.name, 'name');
  expectSameBox(first.handle, next.handle, 'handle');
  expectSameBox(first.counts, next.counts, 'counts');
  expectSameBox(first.actions, next.actions, 'actions');
  expect(next.buttons).toHaveLength(first.buttons.length);
  first.buttons.forEach((button, index) => {
    expectSameBox(button, next.buttons[index] ?? null, `button ${index}`);
  });
  expect(next.avatars).toBeLessThanOrEqual(1);
  expect(next.blankHero).toBe(false);
}

async function settleHardLoad(page: Page, first: FaceBox, mood?: string) {
  await waitForPortfolioClientReady(page);
  await dismissNextDevOverlay(page);
  await expect
    .poll(async () => (await readFaceBox(page)).blankHero, {
      timeout: E2E_CHROME_TIMEOUT_MS,
    })
    .toBe(false);
  if (mood) {
    await expect(page.locator('.portfolio-frame').first()).toHaveAttribute(
      'data-mood',
      mood
    );
  }
  expect(first.avatars).toBeLessThanOrEqual(1);
  await page.waitForTimeout(400);
  await expectStableFace(page, first);
}

async function openHardLoad(
  page: Page,
  path: string,
  profile?: E2eGraphProfile
) {
  if (profile) await setE2eGraphProfile(page, profile);
  await gotoApp(page, path);
  await expect(page.locator('.portfolio-identity').first()).toBeVisible({
    timeout: E2E_CHROME_TIMEOUT_MS,
  });
  await expect(page.locator('.portfolio-handle').first()).toHaveText(/[@~]/);
  return readFaceBox(page);
}

test.describe('composed profile open', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.emulateMedia({ colorScheme: 'dark' });
  });

  test('hard load keeps the default mood face top still', async ({ page }) => {
    const first = await openHardLoad(page, '/@alice.testnet');
    await settleHardLoad(page, first);
  });

  test('resize snaps the face with the window', async ({ page }) => {
    await openHardLoad(page, '/@alice.testnet');
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);
    await page.setViewportSize({ width: 412, height: 640 });
    const snapped = await readFaceBox(page);
    await page.waitForTimeout(500);
    await expectStableFace(page, snapped);
  });

  test('hard load keeps the custom mood face top still', async ({ page }) => {
    const first = await openHardLoad(
      page,
      `/@${E2E_PROFILE_ACCOUNT}`,
      'signature'
    );
    await settleHardLoad(page, first, 'signature');
  });

  test('hard load keeps the cover face top still', async ({ page }) => {
    const first = await openHardLoad(page, `/@${E2E_PROFILE_ACCOUNT}`, 'cover');
    await settleHardLoad(page, first);
  });

  test('hard load paints the book mark on the first frame', async ({
    page,
  }) => {
    await setE2eGraphProfile(page, 'book');
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    const first = page.locator('.portfolio-book-mark');
    await expect(first).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await waitForPortfolioClientReady(page);
    await expect(page.locator('.portfolio-book-mark')).toHaveCount(1);
    await expect(page.locator('.portfolio-dock-mark-seat')).toHaveCount(0);
  });

  test('hard load paints Play on the first frame', async ({ page }) => {
    await setE2eGraphProfile(page, 'song');
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    const first = page.locator('.portfolio-song-mark');
    await expect(first).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await waitForPortfolioClientReady(page);
    await expect(page.locator('.portfolio-song-mark')).toHaveCount(1);
    await expect(page.locator('.portfolio-dock-mark-seat')).toHaveCount(0);
  });

  test('hard load keeps the Card banner face top still', async ({ page }) => {
    const first = await openHardLoad(
      page,
      `/@${E2E_PROFILE_ACCOUNT}`,
      'banner'
    );
    await settleHardLoad(page, first);
    // No empty reserved rows when About, Writing, location, and offers are absent.
    await expect(page.locator('.portfolio-depth-links')).toHaveCount(0);
    await expect(page.locator('[data-offers-seat="reserved"]')).toHaveCount(0);
    const cachedAvatar = await page.evaluate(() => {
      const av = document.querySelector('.portfolio-avatar');
      const img = av?.querySelector('img');
      if (!av || !(img instanceof HTMLImageElement)) return null;
      const cs = getComputedStyle(img);
      return {
        isCached: av.classList.contains('is-cached'),
        opacity: Number(cs.opacity),
        transitionDuration: cs.transitionDuration,
      };
    });
    if (cachedAvatar?.isCached) {
      expect(cachedAvatar.opacity).toBe(1);
      expect(cachedAvatar.transitionDuration).toBe('0s');
    }
  });

  test('a cold profile keeps the face top still', async ({ page }) => {
    await page.context().clearCookies();
    await page.addInitScript(() => {
      sessionStorage.clear();
      localStorage.clear();
    });
    const first = await openHardLoad(page, '/@alice.testnet');
    await settleHardLoad(page, first);
    await expect(page.getByRole('button', { name: 'Connect' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Compose a post' })
    ).toHaveCount(0);
  });

  test('a second open paints a cached banner decoded on the first frame', async ({
    page,
  }) => {
    await setE2eGraphProfile(page, 'banner');
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    await expect
      .poll(async () =>
        page
          .locator('.portfolio-profile-banner, .portfolio-avatar-cover')
          .first()
          .evaluate((node) => node.classList.contains('is-decoded'))
      )
      .toBe(true);
    await page.route('**/api/onapi/graph/query', async (route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as {
        query?: string;
      };
      const query = body.query ?? '';
      if (!query.includes('postsFeed') && !query.includes('postsCurrent')) {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            [query.includes('postsFeed') ? 'postsFeed' : 'postsCurrent']: [
              {
                accountId: E2E_PROFILE_ACCOUNT,
                postId: 'cached-banner-post',
                value: JSON.stringify({
                  v: 1,
                  text: 'Open this author again.',
                }),
                blockHeight: 200,
                blockTimestamp: 1_700_000_000,
                receiptId: 'receipt-cached-banner',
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
              },
            ],
          },
        }),
      });
    });
    await page.getByRole('button', { name: 'Open launcher' }).click();
    await page
      .getByRole('dialog', { name: 'OnSocial launcher' })
      .getByRole('button', { name: 'Home', exact: true })
      .click();
    await expect(page).toHaveURL(/\/home\/?$/);
    const profileLink = page
      .locator(
        `.home-feed-list a.post-card-identity[href="/@${E2E_PROFILE_ACCOUNT}"]`
      )
      .first();
    await expect(profileLink).toBeVisible({ timeout: 30_000 });
    await profileLink.click();
    const banner = page
      .locator(
        '.portfolio-frame .portfolio-profile-banner, .portfolio-frame .portfolio-avatar-cover'
      )
      .first();
    await expect(banner).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const first = await banner.evaluate((node) => ({
      decoded: node.classList.contains('is-decoded'),
      cached: node.getAttribute('data-banner-cached') === 'true',
      wash: Boolean(node.parentElement?.querySelector('.ipfs-blur-preview')),
    }));
    expect(first.cached).toBe(true);
    expect(first.decoded).toBe(true);
    expect(first.wash).toBe(false);
  });

  test('feed author open keeps the face top still', async ({ page }) => {
    await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
    await setE2eGraphProfile(page, 'pin');
    await page.route('**/api/onapi/graph/query', async (route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as {
        query?: string;
      };
      const query = body.query ?? '';
      if (!query.includes('postsFeed') && !query.includes('postsCurrent')) {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            [query.includes('postsFeed') ? 'postsFeed' : 'postsCurrent']: [
              {
                accountId: 'alice.near',
                postId: 'composed-profile-post',
                value: JSON.stringify({ v: 1, text: 'Open this author.' }),
                blockHeight: 200,
                blockTimestamp: 1_700_000_000,
                receiptId: 'receipt-composed-profile',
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
              },
            ],
          },
        }),
      });
    });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const globalTab = page.getByRole('tab', { name: 'Global' });
    await expect(globalTab).toBeVisible({ timeout: 15_000 });
    await globalTab.click();
    const profileLink = page
      .locator('.home-feed-list a.post-card-identity[href="/@alice.near"]')
      .first();
    await expect(profileLink).toBeVisible({ timeout: 30_000 });
    await profileLink.click();
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: 5_000,
    });
    await waitForFaceEnterSettled(page);
    const coverOpen =
      (await page.locator('[data-profile-place="true"]').count()) > 0;
    const first = await readFaceBox(
      page,
      coverOpen ? '[data-profile-place="true"]' : ''
    );
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expectStableFace(page, first);
  });

  test('Standing open keeps the face top still', async ({ page }) => {
    await setE2eGraphProfile(page, 'banner');
    await page.route('**/api/profile/social/standings**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          accountId: E2E_PROFILE_ACCOUNT,
          direction: 'incoming',
          limit: 24,
          offset: 0,
          hasMore: false,
          total: 1,
          counts: { incoming: 1, outgoing: 0, mutual: 0 },
          accounts: [
            {
              accountId: 'alice.testnet',
              name: 'Banner E2E',
              bio: null,
              avatarUrl: null,
              kind: 'person',
              standingCount: 6,
              standingWithCount: 0,
              mutualStandingCount: 0,
              endorsementsReceivedCount: 0,
              endorsementsGivenCount: 0,
              moodId: 'protocol',
              viewerStanding: false,
              theyStandWithViewer: false,
              targetEndorsedViewer: false,
              viewerEndorsed: false,
            },
          ],
        }),
      });
    });
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    const standingLink = page
      .locator(`a[href="/@${E2E_PROFILE_ACCOUNT}/standing/incoming"]`)
      .first();
    await expect(standingLink).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await standingLink.click();
    const row = page
      .locator('a.standing-row-hit[href="/@alice.testnet"]')
      .first();
    await expect(row).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await row.click();
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: 5_000,
    });
    await waitForFaceEnterSettled(page);
    const coverOpen =
      (await page.locator('[data-profile-place="true"]').count()) > 0;
    const first = await readFaceBox(
      page,
      coverOpen ? '[data-profile-place="true"]' : ''
    );
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expectStableFace(page, first);
  });

  test('reduced motion does not animate banner height', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await setE2eGraphProfile(page, 'banner');
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    const transition = await page
      .locator('.portfolio-banner-region')
      .first()
      .evaluate((node) => getComputedStyle(node).transitionProperty);
    expect(transition === 'none' || !transition.includes('height')).toBe(true);
  });

  test('cover swap stays in place and the face avatar seat is shared', async ({
    page,
  }) => {
    await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
    await setE2eGraphProfile(page, 'pin');
    await page.route('**/api/onapi/graph/query', async (route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as {
        query?: string;
      };
      const query = body.query ?? '';
      if (!query.includes('postsFeed') && !query.includes('postsCurrent')) {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            [query.includes('postsFeed') ? 'postsFeed' : 'postsCurrent']: [
              {
                accountId: 'alice.near',
                postId: 'composed-profile-cover-seat',
                value: JSON.stringify({ v: 1, text: 'Open this author.' }),
                blockHeight: 200,
                blockTimestamp: 1_700_000_000,
                receiptId: 'receipt-composed-profile-cover-seat',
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
              },
            ],
          },
        }),
      });
    });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const globalTab = page.getByRole('tab', { name: 'Global' });
    await expect(globalTab).toBeVisible({ timeout: 15_000 });
    await globalTab.click();
    const profileLink = page
      .locator('.home-feed-list a.post-card-identity[href="/@alice.near"]')
      .first();
    await expect(profileLink).toBeVisible({ timeout: 30_000 });

    let releaseRsc: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      releaseRsc = resolve;
    });
    await page.route('**/@alice.near**', async (route) => {
      if (route.request().resourceType() === 'document') {
        await route.continue();
        return;
      }
      await held;
      await route.continue();
    });

    await profileLink.click();
    const cover = page.locator('[data-profile-place="true"]');
    await expect(cover.locator('.portfolio-identity')).toBeVisible({
      timeout: 2_000,
    });
    const coverMotion = await cover.evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        animation: style.animationName,
        transition: style.transitionProperty,
        duration: style.transitionDuration,
      };
    });
    expect(
      coverMotion.animation === 'none' || coverMotion.animation === ''
    ).toBe(true);
    expect(
      coverMotion.transition === 'none' ||
        coverMotion.transition === 'all' ||
        coverMotion.duration === '0s'
    ).toBe(true);
    await expect(
      cover.locator(
        '.portfolio-identity .portfolio-avatar.profile-avatar--face'
      )
    ).toHaveCount(1);
    const coverRoot = await cover.elementHandle();
    releaseRsc?.();
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    expect(await coverRoot?.evaluate((node) => node.isConnected)).toBe(false);
    await expect(
      page.locator(
        '.portfolio-frame .portfolio-identity .portfolio-avatar.profile-avatar--face'
      )
    ).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: 'Compose a post' })
    ).toBeVisible();
  });
});
