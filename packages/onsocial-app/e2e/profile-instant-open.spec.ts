import { expect, test, type Page } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';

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
    if (query.includes('postsFeed') || query.includes('postsCurrent')) {
      const field = query.includes('postsFeed') ? 'postsFeed' : 'postsCurrent';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { [field]: [row] } }),
      });
      return;
    }
    await route.fallback();
  });
}

test.describe('instant profile open', () => {
  test('tap paints the seeded face and action row before the RSC returns', async ({
    page,
  }) => {
    await setE2eGraphProfile(page, 'pin');
    await stubHomeFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const globalTab = page.getByRole('tab', { name: 'Global' });
    if ((await globalTab.count()) > 0) await globalTab.click();

    const profileLink = page
      .locator('.home-feed-list')
      .getByRole('link', { name: "View Alice's profile" })
      .first();
    await expect(profileLink).toBeVisible({ timeout: 30_000 });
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
    const face = page.locator(
      '[data-profile-place="true"] .portfolio-identity'
    );
    await expect(face).toBeVisible({ timeout: 2_000 });
    await expect(
      page.locator('[data-profile-place="true"] .portfolio-name')
    ).toHaveText('Alice');
    await expect(
      page.locator('[data-profile-place="true"] .portfolio-identity')
    ).toBeVisible();
    await expect(
      page.locator(
        '[data-profile-place="true"] .portfolio-avatar img, [data-profile-place="true"] .portfolio-avatar-fallback'
      )
    ).toBeVisible();

    releaseRsc?.();
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(page).toHaveURL(new RegExp(`${path.replace('.', '\\.')}`));
  });
});
