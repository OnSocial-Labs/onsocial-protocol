import { expect, test, type Page } from '@playwright/test';
import {
  dismissNextDevOverlay,
  gotoApp,
  SIGNED_CHROME_VIEWER,
} from './helpers';
import { openCustomizeSheet } from './helpers/account-customize';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';

type GraphBody = { query?: string };

function feedRow(accountId = 'alice.near', authorName = 'Alice') {
  return {
    accountId,
    postId: 'instant-profile-post',
    value: JSON.stringify({
      v: 1,
      text: 'A feed row whose author opens at once.',
    }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: 'receipt-instant-profile',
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
    authorName,
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

function graphField(query: string): 'postsFeed' | 'postsCurrent' | null {
  if (query.includes('postsFeed')) return 'postsFeed';
  if (query.includes('postsCurrent')) return 'postsCurrent';
  return null;
}

async function stubHomeFeed(
  page: Page,
  accountId = 'alice.near',
  authorName = 'Alice'
) {
  const row = feedRow(accountId, authorName);
  await page.route('**/api/onapi/graph/query', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const field = graphField(body.query ?? '');
    if (!field) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { [field]: [row] } }),
    });
  });
}

test.describe('instant profile open', () => {
  test('tap paints the seeded face and action row before the RSC returns', async ({
    page,
  }) => {
    await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
    await setE2eGraphProfile(page, 'pin');
    await stubHomeFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const globalTab = page.getByRole('tab', { name: 'Global' });
    await expect(globalTab).toBeVisible({ timeout: 15_000 });
    await globalTab.click();
    await expect(page.locator('.home-feed-block').first()).toBeVisible({
      timeout: 30_000,
    });

    const profileLink = page
      .locator('.home-feed-list a.post-card-identity[href="/@alice.near"]')
      .first();
    await expect(profileLink).toBeVisible({ timeout: 30_000 });
    await expect(profileLink).toHaveAttribute(
      'aria-label',
      'View Alice, @alice.near'
    );
    const href = await profileLink.getAttribute('href');
    expect(href).toBeTruthy();
    const path = (href ?? '').split('?')[0] ?? '';

    let releaseRsc: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      releaseRsc = resolve;
    });
    await page.route(`**${path}**`, async (route) => {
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
    await expect(cover.locator('.portfolio-name')).toHaveText('Alice');
    await expect(cover.locator('.portfolio-identity-gestures')).toBeVisible();
    await expect(
      cover.locator('.portfolio-avatar img, .portfolio-avatar-fallback')
    ).toBeVisible();
    await expect(page.locator('[data-feed-session="covered"]')).toHaveCount(1);

    releaseRsc?.();
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(page).toHaveURL(new RegExp(`${path.replace('.', '\\.')}`));
    await expect(
      page.locator('.portfolio-identity-gestures').first()
    ).toBeVisible();
  });

  test('keeps Customize page working after an in-app cover-to-live swap onto your own profile', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER);
    await setE2eGraphProfile(page, 'banner');
    await stubHomeFeed(page, SIGNED_CHROME_VIEWER, 'Viewer');

    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.getByRole('tab', { name: 'Global' }).click();

    const path = `/@${SIGNED_CHROME_VIEWER}`;
    const profileLink = page
      .locator(`.home-feed-list a.post-card-identity[href="${path}"]`)
      .first();
    await expect(profileLink).toBeVisible({ timeout: 15_000 });

    await profileLink.click();
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(page).toHaveURL(new RegExp(`${path.replace('.', '\\.')}`));

    const customize = await openCustomizeSheet(page);
    await expect(customize.locator('.customize-mood-option')).toBeVisible();
  });

  test('dock Back while portfolio RSC is still in flight stays on Home after late RSC returns', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
    await setE2eGraphProfile(page, 'pin');
    await stubHomeFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.getByRole('tab', { name: 'Global' }).click();
    await expect(page.locator('.home-feed-block').first()).toBeVisible({
      timeout: 30_000,
    });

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
    await expect(cover.locator('.portfolio-name')).toHaveText('Alice', {
      timeout: 2_000,
    });
    await expect(page).toHaveURL(/\/@alice\.near/);

    await cover.getByRole('button', { name: 'Back' }).click();
    await expect(cover).toHaveCount(0, { timeout: 2_000 });
    await expect(page).toHaveURL(/\/home(?:\?|$)/);

    releaseRsc?.();
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(/\/home(?:\?|$)/);
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0);
    await expect(page.locator('.home-feed-block').first()).toBeVisible();
  });

  test('browser Back while portfolio RSC is still in flight stays on Home after late RSC returns', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
    await setE2eGraphProfile(page, 'pin');
    await stubHomeFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.getByRole('tab', { name: 'Global' }).click();
    await expect(page.locator('.home-feed-block').first()).toBeVisible({
      timeout: 30_000,
    });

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
    await expect(cover.locator('.portfolio-name')).toHaveText('Alice', {
      timeout: 2_000,
    });
    await expect(page).toHaveURL(/\/@alice\.near/);

    await page.goBack();
    await expect(cover).toHaveCount(0, { timeout: 2_000 });
    await expect(page).toHaveURL(/\/home(?:\?|$)/);

    releaseRsc?.();
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(/\/home(?:\?|$)/);
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0);
    await expect(page.locator('.home-feed-block').first()).toBeVisible();
  });

  test('keeps fixed dock pinned with zero transform on dock ancestors and honors reduced motion', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
    await setE2eGraphProfile(page, 'pin');
    await stubHomeFeed(page);
    await page.addInitScript(`(() => {
      window.__osFocusCls = 0;
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) window.__osFocusCls += entry.value || 0;
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch (error) {}
    })();`);

    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.getByRole('tab', { name: 'Global' }).click();
    const profileLink = page
      .locator('.home-feed-list a.post-card-identity[href="/@alice.near"]')
      .first();
    await expect(profileLink).toBeVisible({ timeout: 30_000 });

    await profileLink.click();
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(page).toHaveURL(/\/@alice\.near/);
    await page.waitForTimeout(350);

    const settled = await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>('.portfolio-frame');
      const inner = document.querySelector<HTMLElement>('.portfolio-page');
      const dock = document.querySelector<HTMLElement>(
        '.portfolio-summon-dock'
      );
      const dockRect = dock?.getBoundingClientRect() ?? null;
      return {
        frameTransform: frame ? getComputedStyle(frame).transform : null,
        innerTransform: inner ? getComputedStyle(inner).transform : null,
        dockBottomDelta: dockRect
          ? Math.abs(window.innerHeight - dockRect.bottom)
          : null,
        cls: (window as unknown as { __osFocusCls?: number }).__osFocusCls ?? 0,
      };
    });
    expect(settled.frameTransform).toBe('none');
    expect(settled.innerTransform).toBe('none');
    expect(settled.dockBottomDelta).not.toBeNull();
    expect(settled.dockBottomDelta!).toBeLessThan(80);
    expect(settled.cls).toBeLessThan(0.01);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goBack();
    await expect(page).toHaveURL(/\/home(?:\?|$)/);
    await expect(profileLink).toBeVisible({ timeout: 15_000 });
    await profileLink.click();
    const reducedAnim = await page.evaluate(() => {
      const inner = document.querySelector<HTMLElement>(
        '[data-profile-place="true"] .portfolio-page, .portfolio-page'
      );
      return inner ? getComputedStyle(inner).animationName : null;
    });
    expect(reducedAnim).toBe('none');
  });
});
