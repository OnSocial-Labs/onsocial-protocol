import { expect, test, type Page } from '@playwright/test';
import {
  dismissNextDevOverlay,
  gotoApp,
  SIGNED_CHROME_VIEWER,
} from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';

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

function graphField(query: string): 'postsFeed' | 'postsCurrent' | null {
  if (query.includes('postsFeed')) return 'postsFeed';
  if (query.includes('postsCurrent')) return 'postsCurrent';
  return null;
}

async function stubHomeFeed(page: Page) {
  const row = feedRow();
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
      cover.locator(
        '.portfolio-avatar img, .portfolio-avatar-fallback'
      )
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
});
