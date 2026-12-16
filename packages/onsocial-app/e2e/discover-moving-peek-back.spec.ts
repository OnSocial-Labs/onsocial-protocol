import { expect, test, type Page } from '@playwright/test';
import {
  dismissNextDevOverlay,
  E2E_CHROME_TIMEOUT_MS,
  gotoApp,
} from './helpers';

/**
 * Moving Hot / Talked about peeks open a place Post sheet over Discover.
 * Back must restore `/discover` (Talked about used to leave the post URL
 * after stripping `?reply=` via a foreign replaceState).
 *
 * Guilds Latest reply land is unit-locked in `launcher-post-peek.test.ts`
 * (`resolveLauncherPostPeekOpen`) — Latest peeks need a connected wallet.
 */

async function waitMovingPeeks(page: Page): Promise<void> {
  await expect(page.getByRole('tabpanel', { name: 'Moving' })).toBeVisible({
    timeout: E2E_CHROME_TIMEOUT_MS,
  });
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const panel = document.querySelector(
            '[role="tabpanel"][id="discover-panel-trending"], [role="tabpanel"]'
          );
          const text = panel?.textContent ?? document.body.innerText ?? '';
          return (
            /Hot posts/i.test(text) ||
            /Talked about/i.test(text) ||
            /Quiet for now/i.test(text) ||
            /Nothing moving/i.test(text)
          );
        }),
      { timeout: E2E_CHROME_TIMEOUT_MS }
    )
    .toBe(true);
}

async function openPeekAndBack(
  page: Page,
  peek: { name: string; hrefIncludes: string; hrefExcludes?: string }
): Promise<{ opened: boolean; afterUrl: string }> {
  const link = page.locator(
    `a[href*="${peek.hrefIncludes}"]${
      peek.hrefExcludes ? `:not([href*="${peek.hrefExcludes}"])` : ''
    }`
  );
  const count = await link.count();
  if (count === 0) {
    return { opened: false, afterUrl: page.url() };
  }
  const target = link.first();
  await expect(target).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  await target.click();
  await expect(page.locator('.post-thread-sheet-panel, [role="dialog"]')).toBeVisible({
    timeout: E2E_CHROME_TIMEOUT_MS,
  });
  await expect(page).not.toHaveURL(/\/discover\/?(\?|$)/, {
    timeout: E2E_CHROME_TIMEOUT_MS,
  });

  const back = page
    .locator('.post-thread-sheet-panel, [role="dialog"]')
    .getByRole('button', { name: 'Back' })
    .first();
  await back.click();
  await expect(page.locator('.post-thread-sheet-panel')).toHaveCount(0, {
    timeout: E2E_CHROME_TIMEOUT_MS,
  });
  await expect
    .poll(() => new URL(page.url()).pathname, {
      timeout: E2E_CHROME_TIMEOUT_MS,
    })
    .toBe('/discover');
  return { opened: true, afterUrl: page.url() };
}

test.describe('discover moving peek back', () => {
  test('Hot posts peek Back restores /discover', async ({ page }) => {
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await waitMovingPeeks(page);

    const hotSection = page.locator(
      '[data-why="hot"], section[aria-label="Hot posts"]'
    );
    const hotLink = hotSection.locator('a[href*="/posts/"]').first();
    if ((await hotLink.count()) === 0) {
      test.skip(true, 'No Hot posts on this board');
    }

    await hotLink.click();
    await expect(
      page.locator('.post-thread-sheet-panel, [role="dialog"]')
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const back = page
      .locator('.post-thread-sheet-panel, [role="dialog"]')
      .getByRole('button', { name: 'Back' })
      .first();
    await back.click();
    await expect(page.locator('.post-thread-sheet-panel')).toHaveCount(0, {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect
      .poll(() => new URL(page.url()).pathname, {
        timeout: E2E_CHROME_TIMEOUT_MS,
      })
      .toBe('/discover');
  });

  test('Talked about peek Back restores /discover after ?reply= strip', async ({
    page,
  }) => {
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await waitMovingPeeks(page);

    const result = await openPeekAndBack(page, {
      name: 'Talked about',
      hrefIncludes: 'reply=',
    });
    if (!result.opened) {
      test.skip(true, 'No Talked about peeks on this board');
    }
    expect(new URL(result.afterUrl).pathname).toBe('/discover');
  });

  test('Talked about lands on focus reply with a solid OP', async ({ page }) => {
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await waitMovingPeeks(page);

    const link = page.locator('a[href*="reply="]').first();
    if ((await link.count()) === 0) {
      test.skip(true, 'No Talked about peeks on this board');
    }
    const href = (await link.getAttribute('href')) ?? '';
    const replyId = new URL(href, 'http://local').searchParams.get('reply');
    expect(replyId).toBeTruthy();

    await link.click();
    const sheet = page.locator('.post-thread-sheet-panel, [role="dialog"]');
    await expect(sheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });

    // Settle cover lifts only after a solid root soft-fill.
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const cover = document.querySelector(
              '.os-route-skeleton:not(.is-done)'
            );
            const detail = document.querySelector('.post-card--detail');
            const text = (detail?.textContent ?? '').replace(/\s+/g, ' ').trim();
            // Identity + time alone is the thin shell; body or media means solid.
            const hasBody = Boolean(
              detail?.querySelector(
                '.post-card-copy, .scarce-post-preview, .has-media, .post-card-body-block p, .post-card-body'
              )
            );
            return {
              cover: Boolean(cover),
              hasDetail: Boolean(detail),
              hasBody,
              textLen: text.length,
            };
          }),
        { timeout: E2E_CHROME_TIMEOUT_MS }
      )
      .toMatchObject({ cover: false, hasDetail: true });

    // Under-header seat — focus top near the sheet content origin (not
    // viewport-center / bottom from scrollIntoView that left scrollTop at 0).
    await expect
      .poll(
        async () =>
          page.evaluate((id) => {
            const node = document.querySelector(
              `[data-thread-focus-reply="${CSS.escape(id)}"]`
            );
            const scroll =
              document.querySelector('.post-thread-sheet-body') ||
              document.querySelector('[role="dialog"] .os-stable-scroll');
            if (!node || !(scroll instanceof HTMLElement)) {
              return { found: false, underHeader: false, scrollTop: -1 };
            }
            const r = node.getBoundingClientRect();
            const s = scroll.getBoundingClientRect();
            const inset = Math.max(0, r.top - s.top);
            // Shared under-header band: top of focus near content origin.
            const underHeader = inset >= -8 && inset <= 120;
            return {
              found: true,
              underHeader,
              scrollTop: Math.round(scroll.scrollTop),
              inset: Math.round(inset),
            };
          }, replyId!),
        { timeout: E2E_CHROME_TIMEOUT_MS }
      )
      .toMatchObject({ found: true, underHeader: true });
  });
});
