import { expect, test, type Page } from '@playwright/test';
import { E2E_PROFILE_ACCOUNT } from '../src/lib/e2e-graph-stubs';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import { setE2eGraphDiscover, setE2eGraphProfile } from './helpers/e2e-graph';

type GraphBody = { query?: string };

async function phonePortrait(page: Page): Promise<void> {
  const current = page.viewportSize();
  if (current && current.width <= 430 && current.height >= 640) return;
  await page.setViewportSize({ width: 390, height: 844 });
}

function makeFeedRows(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    accountId: E2E_PROFILE_ACCOUNT,
    postId: `dock-back-post-${i + 1}`,
    value: JSON.stringify({
      v: 1,
      text: `Dock back scroll verification post #${i + 1}. `.repeat(6),
    }),
    blockHeight: 2000 - i,
    blockTimestamp: 1_700_000_000 - i * 60,
    receiptId: `receipt-dock-back-${i + 1}`,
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
    authorName: 'Banner E2E',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: count - i,
  }));
}

async function stubScrollableHomeFeed(page: Page): Promise<void> {
  const rows = makeFeedRows(24);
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
      body: JSON.stringify({ data: { [field]: rows } }),
    });
  });
}

test.describe('unified dock Back navigation', () => {
  test('Launcher Discover from a profile opens /discover and dock Back walks back step by step', async ({
    page,
  }) => {
    await phonePortrait(page);
    await setE2eGraphProfile(page, 'banner');
    await setE2eGraphDiscover(page, 'lists');
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    await dismissNextDevOverlay(page);

    await page.getByRole('button', { name: 'Open launcher' }).click();
    const launcher = page.getByRole('dialog', { name: 'OnSocial launcher' });
    await expect(launcher).toBeVisible();
    await launcher.getByRole('button', { name: 'Discover' }).click();

    await expect(page).toHaveURL(/\/discover(?:\?|$)/);
    const activePerson = page
      .getByRole('region', { name: 'Active' })
      .locator('a[href^="/@"]')
      .first();
    await expect(activePerson).toBeVisible({ timeout: 20_000 });

    // Open an Active profile from Discover Moving and return to Discover via dock Back.
    await activePerson.click();
    await expect(page).toHaveURL(/\/@[^/?#]+\/?$/);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/discover(?:\?|$)/);

    // Open Guilds from Launcher while on Discover, then dock Back returns to Discover.
    await page.getByRole('button', { name: 'Open launcher' }).click();
    await expect(launcher).toBeVisible();
    await launcher.getByRole('button', { name: 'Guilds' }).click();
    await expect(page).toHaveURL(/\/groups(?:\?|$)/);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/discover(?:\?|$)/);

    // Next dock Back pops back to the profile that opened Discover.
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(
      new RegExp(`/@${E2E_PROFILE_ACCOUNT.replace(/\./g, '\\.')}(?:\\?|$)`)
    );
  });

  test('SummonLauncher moves focus into the dialog on open and restores it on Escape', async ({
    page,
  }) => {
    await phonePortrait(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const trigger = page.getByRole('button', { name: 'Open launcher' });
    await expect(trigger).toBeVisible();
    await trigger.focus();
    await trigger.click();

    const launcher = page.getByRole('dialog', { name: 'OnSocial launcher' });
    await expect(launcher).toBeVisible();
    const focusInside = await page.evaluate(() => {
      const dialog = document.querySelector('[aria-label="OnSocial launcher"]');
      return Boolean(
        dialog &&
          document.activeElement &&
          dialog.contains(document.activeElement)
      );
    });
    expect(focusInside).toBe(true);

    await page.keyboard.press('Escape');
    await expect(launcher).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('Home scroll position is restored after scrolling back up, opening a profile, and tapping dock Back', async ({
    page,
  }) => {
    await phonePortrait(page);
    await setE2eGraphProfile(page, 'banner');
    await stubScrollableHomeFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const scroller = page.locator('.os-app-screen-body').first();
    await expect(page.locator('.home-feed-block').nth(4)).toBeVisible({
      timeout: 15_000,
    });

    const targetScroll = await scroller.evaluate((el) => {
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      const down = Math.min(1400, max);
      el.scrollTop = down;
      el.dispatchEvent(new Event('scroll'));
      const backUp = Math.max(0, down - 200);
      el.scrollTop = backUp;
      el.dispatchEvent(new Event('scroll'));
      return Math.round(el.scrollTop);
    });
    expect(targetScroll).toBeGreaterThanOrEqual(200);

    // Pick a post author link already inside the visible viewport at
    // targetScroll so Playwright does not scroll back to the top before click.
    const visibleBlockIndex = await scroller.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const blocks = Array.from(el.querySelectorAll('.home-feed-block'));
      return blocks.findIndex((b) => {
        const r = b.getBoundingClientRect();
        return r.top >= box.top && r.top < box.bottom - 80;
      });
    });
    expect(visibleBlockIndex).toBeGreaterThanOrEqual(0);
    const profileLink = page
      .locator('.home-feed-block')
      .nth(visibleBlockIndex)
      .locator(`a[href="/@${E2E_PROFILE_ACCOUNT}"]`)
      .first();
    await profileLink.click();
    await expect(page).toHaveURL(
      new RegExp(`/@${E2E_PROFILE_ACCOUNT.replace(/\./g, '\\.')}(?:\\?|$)`)
    );

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/home(?:\?|$)/);

    await expect
      .poll(() => scroller.evaluate((el) => Math.round(el.scrollTop)), {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(targetScroll - 40);
    const restored = await scroller.evaluate((el) => Math.round(el.scrollTop));
    expect(Math.abs(restored - targetScroll)).toBeLessThanOrEqual(40);
  });
});
