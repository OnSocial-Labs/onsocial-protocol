import { expect, test, type Page } from '@playwright/test';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  gotoApp,
  waitForPortfolioClientReady,
} from './helpers';
import {
  setE2eGraphDiscover,
  setE2eGraphGuild,
  setE2eGraphHub,
  setE2eGraphProfile,
} from './helpers/e2e-graph';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import { SIGNED_CHROME_VIEWER } from './helpers';
import {
  E2E_GUILD_ID,
  E2E_HUB_ID,
  E2E_PROFILE_ACCOUNT,
  type E2eGraphProfile,
} from '../src/lib/e2e-graph-stubs';
import { GOVERNANCE_DAO_ACCOUNT } from '../src/lib/app-config';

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

async function openPhone(page: Page) {
  await page.setViewportSize(PHONE);
}

test.describe('composed profile open', () => {
  test.beforeEach(async ({ page }) => {
    await openPhone(page);
  });

  const layouts: Array<{
    name: string;
    profile?: E2eGraphProfile;
    path: string;
    mood?: string;
  }> = [
    { name: 'standard', path: '/@alice.testnet' },
    { name: 'no banner', path: '/@alice.testnet' },
    {
      name: 'banner image',
      profile: 'banner',
      path: `/@${E2E_PROFILE_ACCOUNT}`,
    },
    {
      name: 'banner video',
      profile: 'video',
      path: `/@${E2E_PROFILE_ACCOUNT}`,
    },
    {
      name: 'avatar-as-banner',
      profile: 'cover',
      path: `/@${E2E_PROFILE_ACCOUNT}`,
    },
    {
      name: 'cover avatar mode',
      profile: 'cover',
      path: `/@${E2E_PROFILE_ACCOUNT}`,
    },
    {
      name: 'custom mood',
      profile: 'signature',
      path: `/@${E2E_PROFILE_ACCOUNT}`,
      mood: 'signature',
    },
    {
      name: 'Minimal',
      profile: 'minimal',
      path: `/@${E2E_PROFILE_ACCOUNT}`,
    },
    {
      name: 'Card with banner',
      profile: 'banner',
      path: `/@${E2E_PROFILE_ACCOUNT}`,
    },
    {
      name: 'links with images lines notes',
      profile: 'links',
      path: '/@alice.testnet',
    },
    {
      name: 'org industry line',
      profile: 'org',
      path: `/@${E2E_PROFILE_ACCOUNT}`,
    },
    {
      name: 'DAO face',
      profile: 'dao-standing',
      path: `/@${GOVERNANCE_DAO_ACCOUNT}`,
    },
  ];

  for (const layout of layouts) {
    test(`hard load keeps the ${layout.name} face top still`, async ({
      page,
    }) => {
      if (layout.profile) await setE2eGraphProfile(page, layout.profile);
      await gotoApp(page, layout.path);
      const face = page.locator('.portfolio-identity').first();
      await expect(face).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      const firstPaint = await readFaceBox(page);
      await waitForPortfolioClientReady(page);
      await dismissNextDevOverlay(page);
      await expect
        .poll(async () => (await readFaceBox(page)).blankHero, {
          timeout: E2E_CHROME_TIMEOUT_MS,
        })
        .toBe(false);
      if (layout.mood) {
        await expect(page.locator('.portfolio-frame').first()).toHaveAttribute(
          'data-mood',
          layout.mood
        );
      }
      expect(firstPaint.avatars).toBeLessThanOrEqual(1);
      await page.waitForTimeout(400);
      await expectStableFace(page, firstPaint);
    });
  }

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
    await page.getByRole('button', { name: 'Home', exact: true }).click();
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

  test('refresh keeps the face top still', async ({ page }) => {
    await setE2eGraphProfile(page, 'banner');
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    const first = await readFaceBox(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForPortfolioClientReady(page);
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expectStableFace(page, first);
  });

  test('Back into a profile restores the same face top', async ({ page }) => {
    await setE2eGraphProfile(page, 'links');
    await gotoApp(page, '/@alice.testnet');
    await waitForPortfolioClientReady(page);
    const first = await readFaceBox(page);
    await gotoApp(page, '/home');
    await page.goBack();
    await waitForPortfolioClientReady(page);
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expectStableFace(page, first);
  });

  test('held RSC keeps the cover face top still until swap', async ({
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
    const first = await readFaceBox(page, '[data-profile-place="true"]');
    expect(first.banner?.w ?? 0).toBeGreaterThan(300);
    await page.waitForTimeout(300);
    const heldBox = await readFaceBox(page, '[data-profile-place="true"]');
    expectSameBox(first.banner, heldBox.banner, 'held banner');
    expectSameBox(first.avatar, heldBox.avatar, 'held avatar');
    expectSameBox(first.name, heldBox.name, 'held name');
    releaseRsc?.();
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expectStableFace(page, first);
  });

  test('failed shell keeps the reserved face', async ({ page }) => {
    await page.route('**/api/profile/shell**', async (route) => {
      await route.fulfill({ status: 502, body: '{}' });
    });
    await gotoApp(page, '/@alice.testnet');
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    const first = await readFaceBox(page);
    await page.waitForTimeout(300);
    await expectStableFace(page, first);
  });

  test('reduced motion does not animate banner height', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await setE2eGraphProfile(page, 'banner');
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    const transition = await page
      .locator('.portfolio-banner-region')
      .first()
      .evaluate((node) => getComputedStyle(node).transitionProperty);
    expect(transition === 'none' || !transition.includes('height')).toBe(true);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`hard load stays still in ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await setE2eGraphProfile(page, 'banner');
      await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
      await waitForPortfolioClientReady(page);
      const first = await readFaceBox(page);
      await page.waitForTimeout(300);
      await expectStableFace(page, first);
    });
  }

  test('own profile signed in keeps the action row seat', async ({ page }) => {
    await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
    await gotoApp(page, `/@${SIGNED_CHROME_VIEWER}`);
    await waitForPortfolioClientReady(page);
    const first = await readFaceBox(page);
    await page.waitForTimeout(400);
    await expectStableFace(page, first);
  });

  test('other profile signed out keeps the face top still', async ({
    page,
  }) => {
    await gotoApp(page, '/@alice.testnet');
    await waitForPortfolioClientReady(page);
    const first = await readFaceBox(page);
    await page.waitForTimeout(300);
    await expectStableFace(page, first);
  });

  test('Discover person open keeps the face top still', async ({ page }) => {
    await setE2eGraphDiscover(page, 'lists');
    await page.route('**/api/discover?*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          query: '',
          face: 'all',
          industry: '',
          craft: '',
          limit: 24,
          offset: 0,
          hasMore: false,
          profiles: [
            {
              accountId: 'alice.testnet',
              name: 'Alice',
              bio: 'Discover person.',
              avatarUrl: null,
              kind: 'person',
              industry: null,
              offerCount: 0,
              openJobsCount: 0,
              faceLine: null,
              standingCount: 3,
              standingWithCount: 1,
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
    await gotoApp(page, '/discover?tab=profiles');
    await expect(
      page.getByRole('tab', { name: 'Profiles', exact: true })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const row = page.locator('a.standing-row-hit[href^="/@"]').first();
    await expect(row).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await row.click();
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: 5_000,
    });
    const first = await readFaceBox(
      page,
      (await page.locator('[data-profile-place="true"]').count()) > 0
        ? '[data-profile-place="true"]'
        : ''
    );
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expectStableFace(page, first);
  });

  test('guild member open keeps the face top still', async ({ page }) => {
    await setE2eGraphGuild(page, 'empty');
    await gotoApp(page, `/groups/${E2E_GUILD_ID}`);
    const member = page.locator(`a[href^="/@"]`).first();
    if ((await member.count()) === 0) {
      test.skip(true, 'guild fixture has no member profile link');
    }
    await member.click();
    await expect(
      page.locator('[data-profile-place="true"] .portfolio-identity')
    ).toBeVisible({ timeout: 5_000 });
    const first = await readFaceBox(page, '[data-profile-place="true"]');
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expectStableFace(page, first);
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
  });

  test('hub roster open keeps the face top still', async ({ page }) => {
    await setE2eGraphHub(page, 'catalog');
    await gotoApp(page, `/apps/${E2E_HUB_ID}`);
    const member = page.locator(`a[href^="/@"]`).first();
    if ((await member.count()) === 0) {
      test.skip(true, 'hub fixture has no roster profile link');
    }
    await member.click();
    await expect(
      page.locator('[data-profile-place="true"] .portfolio-identity')
    ).toBeVisible({ timeout: 5_000 });
    const first = await readFaceBox(page, '[data-profile-place="true"]');
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expectStableFace(page, first);
  });
});
