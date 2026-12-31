import { expect, test, type Route } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import {
  expectLinkChipUsesLinkInk,
  expectSiteNameUsesLinkInk,
} from './helpers/link-ink';

type GraphBody = {
  query?: string;
};

const LONG_LINK_POST =
  'Twice a week, the room opens for 29 minutes — Tuesdays and Thursdays at 8:01 PM GMT. First one is tomorrow, then back every Tuesday and Thursday from Jan 5. No slides, no agenda. Calendar link is in the profile links, or jump straight in at 8:01: https://meet.google.com/yke-hftp-yci';

function feedRow(text: string) {
  return {
    accountId: 'alice.near',
    postId: 'link-fold',
    value: JSON.stringify({ v: 1, text }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: 'receipt-link-fold',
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

function graphField(
  query: string
): 'feedPulse' | 'postsFeed' | 'postsCurrent' | null {
  if (query.includes('feedPulse')) return 'feedPulse';
  if (query.includes('postsFeed')) return 'postsFeed';
  if (query.includes('postsCurrent')) return 'postsCurrent';
  return null;
}

test.describe('Feed link seat', () => {
  test('keeps a folded post link tappable without Show more', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/onapi/graph/query', async (route: Route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
      const query = body.query ?? '';
      if (
        query.includes('ProfileStatsBatch') ||
        query.includes('profileSearch')
      ) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: {} }),
        });
        return;
      }
      const field = graphField(query);
      if (!field) {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { [field]: [feedRow(LONG_LINK_POST)] },
        }),
      });
    });
    await page.route('**/api/link-preview?**', async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          url: 'https://meet.google.com/yke-hftp-yci',
          host: 'meet.google.com',
          title: 'Community room',
          description: 'Tuesdays and Thursdays',
          image: null,
        }),
      });
    });

    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const card = page.locator('.post-card').filter({ hasText: 'Twice a week' });
    await expect(card.getByRole('button', { name: 'Show more' })).toBeVisible();
    const seat = card.locator('.post-card-link-card');
    await expect(seat).toBeVisible();
    await expect(seat).toHaveAttribute(
      'href',
      'https://meet.google.com/yke-hftp-yci'
    );
    await expect(seat).toContainText('meet.google.com');
    await expect(seat).toContainText('Community room');
    await expectSiteNameUsesLinkInk(seat);

    await expect(card.locator('.post-card-body .os-link')).toHaveCount(0);
    await expect(card.locator('.post-card-body')).not.toContainText(
      'meet.google.com'
    );

    await seat.click({ trial: true });
    await expect(page).toHaveURL(/\/home/);
  });

  test('keeps the host in the body after the preview is dismissed', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/onapi/graph/query', async (route: Route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
      const query = body.query ?? '';
      if (
        query.includes('ProfileStatsBatch') ||
        query.includes('profileSearch')
      ) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: {} }),
        });
        return;
      }
      const field = graphField(query);
      if (!field) {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            [field]: [
              {
                ...feedRow('Office hours https://example.com/page'),
                value: JSON.stringify({
                  v: 1,
                  text: 'Office hours https://example.com/page',
                  x: { onsocial: { linkPreview: false } },
                }),
              },
            ],
          },
        }),
      });
    });

    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const card = page.locator('.post-card').filter({ hasText: 'Office hours' });
    await expect(card.locator('.post-card-body .os-link')).toContainText(
      'example.com'
    );
    await expect(card.locator('.post-card-link-card')).toHaveCount(0);
    await expect(card.locator('.post-card-link-seat--chip')).toContainText(
      'example.com'
    );
    await expectLinkChipUsesLinkInk(
      card.locator('.post-card-link-seat--chip .os-link')
    );
  });
});
