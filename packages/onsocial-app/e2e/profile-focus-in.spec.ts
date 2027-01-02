import { expect, test, type Page } from '@playwright/test';
import {
  dismissNextDevOverlay,
  gotoApp,
  SIGNED_CHROME_VIEWER,
} from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

type GraphBody = { query?: string };

function feedRow() {
  return {
    accountId: 'alice.near',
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
    authorName: 'Alice',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

async function stubHomeFeed(page: Page) {
  const row = feedRow();
  await page.route('**/api/onapi/graph/query', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';
    const field = query.includes('postsFeed')
      ? 'postsFeed'
      : query.includes('postsCurrent')
        ? 'postsCurrent'
        : null;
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

async function openPaintedFeed(page: Page) {
  await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
  await setE2eGraphProfile(page, 'pin');
  await stubHomeFeed(page);
  await gotoApp(page, '/home');
  await dismissNextDevOverlay(page);
  await page.getByRole('tab', { name: 'Global' }).click();
  const profileLink = page
    .locator('.home-feed-list a.post-card-identity[href="/@alice.near"]')
    .first();
  await expect(profileLink).toBeVisible({ timeout: 30_000 });
  return profileLink;
}

async function readFocusIn(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!(el instanceof HTMLElement)) return null;
    const style = getComputedStyle(el);
    return {
      animationName: style.animationName,
      duration: style.animationDuration,
      easing: style.animationTimingFunction,
      opacity: style.opacity,
      transform: style.transform,
    };
  }, selector);
}

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`profile focus-in ${viewport.width}`, () => {
    test.use({ viewport });

    test('open and Back play the 320ms focus-in and never drop below 0.85', async ({
      page,
    }) => {
      const profileLink = await openPaintedFeed(page);
      const openProbe = page.evaluate(async () => {
        const start = performance.now();
        while (performance.now() - start < 900) {
          const pageEl = document.querySelector(
            '[data-profile-place="true"] .portfolio-page, .portfolio-page'
          );
          if (pageEl instanceof HTMLElement) {
            const style = getComputedStyle(pageEl);
            if (style.animationName === 'os-content-focus-in') {
              return {
                duration: style.animationDuration,
                easing: style.animationTimingFunction,
              };
            }
          }
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        return null;
      });
      await profileLink.click();
      const opened = await openProbe;
      await expect(page).toHaveURL(/\/@alice\.near/);
      await expect(page.locator('.portfolio-page').first()).toBeVisible();
      expect(opened?.duration).toBe('0.32s');
      expect(opened?.easing).toContain('cubic-bezier(0.2, 0.9, 0.24, 1)');

      await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
        timeout: 30_000,
      });
      await page.waitForTimeout(360);

      const backProbe = page.evaluate(async () => {
        const start = performance.now();
        let minOpacity = 1;
        while (performance.now() - start < 900) {
          const header = document.querySelector('.os-app-screen-header');
          const body = document.querySelector('.os-app-screen-body');
          if (header instanceof HTMLElement && body instanceof HTMLElement) {
            minOpacity = Math.min(
              minOpacity,
              Number(getComputedStyle(header).opacity),
              Number(getComputedStyle(body).opacity)
            );
            if (
              getComputedStyle(header).animationName === 'os-content-focus-in'
            ) {
              return {
                duration: getComputedStyle(header).animationDuration,
                easing: getComputedStyle(header).animationTimingFunction,
                minOpacity,
              };
            }
          }
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        return { duration: null, easing: null, minOpacity };
      });
      await page.goBack();
      const back = await backProbe;
      await expect(page).toHaveURL(/\/home(?:\?|$)/);
      await expect(profileLink).toBeVisible({ timeout: 15_000 });
      expect(back.duration).toBe('0.32s');
      expect(back.easing).toContain('cubic-bezier(0.2, 0.9, 0.24, 1)');
      expect(back.minOpacity).toBeGreaterThanOrEqual(0.85);

      await expect
        .poll(async () => (await readFocusIn(page, '.os-app-screen-body'))?.opacity)
        .toBe('1');
      const settled = await readFocusIn(page, '.os-app-screen-body');
      expect(settled?.opacity).toBe('1');
      expect(
        settled?.transform === 'none' ||
          settled?.transform === 'matrix(1, 0, 0, 1, 0, 0)'
      ).toBe(true);

      const keyframes = await page.evaluate(() => {
        const sheet = [...document.styleSheets];
        for (const entry of sheet) {
          let rules: CSSRuleList;
          try {
            rules = entry.cssRules;
          } catch {
            continue;
          }
          for (const rule of rules) {
            if (
              rule instanceof CSSKeyframesRule &&
              rule.name === 'os-content-focus-in'
            ) {
              return [...rule.cssRules].map((frame) =>
                frame instanceof CSSKeyframeRule
                  ? {
                      opacity: frame.style.opacity,
                      transform: frame.style.transform,
                    }
                  : null
              );
            }
          }
        }
        return null;
      });
      expect(keyframes?.[0]).toEqual({
        opacity: '0.85',
        transform: 'scale(0.96)',
      });
      expect(keyframes?.[1]).toEqual({
        opacity: '1',
        transform: 'scale(1)',
      });
    });

    test('reduced motion shows profile and feed immediately', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const profileLink = await openPaintedFeed(page);
      await profileLink.click();
      await expect(page).toHaveURL(/\/@alice\.near/);
      const profileAnim = await page.evaluate(() => {
        const inner = document.querySelector(
          '[data-profile-place="true"] .portfolio-page, .portfolio-page'
        );
        return inner instanceof HTMLElement
          ? getComputedStyle(inner).animationName
          : null;
      });
      expect(profileAnim).toBe('none');
      await page.goBack();
      await expect(page).toHaveURL(/\/home(?:\?|$)/);
      const feedAnim = await page.evaluate(() => {
        const body = document.querySelector('.os-app-screen-body');
        return body instanceof HTMLElement
          ? {
              animation: getComputedStyle(body).animationName,
              opacity: getComputedStyle(body).opacity,
            }
          : null;
      });
      expect(feedAnim?.animation).toBe('none');
      expect(feedAnim?.opacity).toBe('1');
    });

    test('busy skeleton still fades opacity over 280ms without scaling', async ({
      page,
    }) => {
      await page.goto('/home', { waitUntil: 'domcontentloaded' });
      const sample = await page.evaluate(async () => {
        const start = performance.now();
        while (performance.now() - start < 4000) {
          const skeleton = document.querySelector('.os-route-skeleton.is-done');
          const busyBody = document.querySelector(
            ".os-app-screen-column:has(> .os-app-screen-body > [aria-busy='true']) > .os-app-screen-body"
          );
          const target =
            skeleton instanceof HTMLElement
              ? skeleton
              : busyBody instanceof HTMLElement
                ? busyBody
                : null;
          if (target) {
            const style = getComputedStyle(target);
            if (style.animationName.includes('glass-sheet-appear')) {
              return {
                name: style.animationName,
                duration: style.animationDuration,
                transform: style.transform,
              };
            }
          }
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        return null;
      });
      expect(sample).not.toBeNull();
      expect(sample?.name).toContain('glass-sheet-appear');
      expect(sample?.duration).toBe('0.28s');
      expect(
        sample?.transform === 'none' ||
          sample?.transform === 'matrix(1, 0, 0, 1, 0, 0)'
      ).toBe(true);
    });
  });
}
