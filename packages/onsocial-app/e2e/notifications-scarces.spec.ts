import { expect, test, type Page } from '@playwright/test';
import {
  NOTIFICATIONS_E2E_ACCOUNT,
  seedAuthenticatedNotifications,
} from './helpers/notifications-auth';

function scarce(partial: {
  id: string;
  actor: string;
  createdAt: string;
  gift: boolean;
  count: number;
  tokenId: string;
}) {
  return {
    id: partial.id,
    recipient: NOTIFICATIONS_E2E_ACCOUNT,
    actor: partial.actor,
    type: 'scarces_received',
    dedupeKey: partial.id,
    read: false,
    source: {
      contract: 'scarces',
      receiptId: null,
      blockHeight: null,
    },
    context: {
      gift: partial.gift,
      count: partial.count,
      tokenId: partial.tokenId,
      collectionId: 'night-drive',
    },
    createdAt: partial.createdAt,
  };
}

async function stubScarceNotifications(page: Page): Promise<void> {
  await page.route('**/api/onapi/developer/notifications**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/count')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          recipient: NOTIFICATIONS_E2E_ACCOUNT,
          unread: 2,
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/read')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ updated: 1 }),
      });
      return;
    }
    if (url.pathname.endsWith('/push/status')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          configured: false,
          enabled: false,
          subscriptionCount: 0,
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        notifications: [
          scarce({
            id: 'gift-2',
            actor: 'bob.testnet',
            createdAt: '2026-09-10T15:00:00.000Z',
            gift: true,
            count: 1,
            tokenId: 'night-drive:2',
          }),
          scarce({
            id: 'sent',
            actor: 'carol.testnet',
            createdAt: '2026-09-10T12:00:00.000Z',
            gift: false,
            count: 1,
            tokenId: 'night-drive:9',
          }),
          scarce({
            id: 'gift-1',
            actor: 'bob.testnet',
            createdAt: '2026-09-10T09:00:00.000Z',
            gift: true,
            count: 1,
            tokenId: 'night-drive:1',
          }),
        ],
        nextCursor: null,
      }),
    });
  });
}

test.describe('activity scarce received', () => {
  test.beforeEach(async ({ page }) => {
    await seedAuthenticatedNotifications(page);
  });

  test('groups a sender’s gifts and opens the token', async ({ page }) => {
    await stubScarceNotifications(page);
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });

    const gift = page.getByRole('button', { name: /gifted you 2 scarces/ });
    const sent = page.getByRole('button', { name: /sent you a scarce/ });
    await expect(gift).toBeVisible({ timeout: 30_000 });
    await expect(sent).toBeVisible();
    await expect(page.locator('.notifications-activity-row')).toHaveCount(2);
    const giftRow = page
      .locator('.notifications-activity-row')
      .filter({ hasText: 'gifted you 2 scarces' });
    await expect(giftRow.locator('[data-activity-badge="sale"]')).toBeVisible();

    await sent.click();
    await expect(
      page.locator('.collection-edition-trail').filter({ hasText: '#9' })
    ).toBeVisible();
  });

  test('shows a royalty, a grouped amplify, and a signal', async ({ page }) => {
    await page.route(
      '**/api/onapi/developer/notifications**',
      async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/count')) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              recipient: NOTIFICATIONS_E2E_ACCOUNT,
              unread: 3,
            }),
          });
          return;
        }
        if (url.pathname.endsWith('/read')) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ updated: 1 }),
          });
          return;
        }
        if (url.pathname.endsWith('/push/status')) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              configured: false,
              enabled: false,
              subscriptionCount: 0,
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            notifications: [
              {
                id: 'royalty',
                recipient: NOTIFICATIONS_E2E_ACCOUNT,
                actor: 'buyer.testnet',
                type: 'royalty_paid',
                dedupeKey: 'royalty',
                read: false,
                source: {
                  contract: 'scarces',
                  receiptId: 'rcpt-royalty',
                  blockHeight: 10,
                },
                context: {
                  tokenId: 'night-drive:4',
                  collectionId: 'night-drive',
                  amount: '98000000000000000000000',
                },
                createdAt: '2026-09-10T16:00:00.000Z',
              },
              {
                id: 'boost-2',
                recipient: NOTIFICATIONS_E2E_ACCOUNT,
                actor: 'carol.testnet',
                type: 'boost_post',
                dedupeKey: 'boost-2',
                read: false,
                source: {
                  contract: 'social-spend',
                  receiptId: null,
                  blockHeight: null,
                },
                context: {
                  path: `${NOTIFICATIONS_E2E_ACCOUNT}/post/9`,
                  amount: '12000000000000000000',
                },
                createdAt: '2026-09-10T15:00:00.000Z',
              },
              {
                id: 'boost-1',
                recipient: NOTIFICATIONS_E2E_ACCOUNT,
                actor: 'erin.testnet',
                type: 'boost_post',
                dedupeKey: 'boost-1',
                read: false,
                source: {
                  contract: 'social-spend',
                  receiptId: null,
                  blockHeight: null,
                },
                context: {
                  targetId: `${NOTIFICATIONS_E2E_ACCOUNT}/post/9`,
                  amount: '12000000000000000000',
                },
                createdAt: '2026-09-10T14:00:00.000Z',
              },
              {
                id: 'signal',
                recipient: NOTIFICATIONS_E2E_ACCOUNT,
                actor: 'dave.testnet',
                type: 'signal_profile',
                dedupeKey: 'signal',
                read: false,
                source: {
                  contract: 'social-spend',
                  receiptId: null,
                  blockHeight: null,
                },
                context: { amount: '12000000000000000000' },
                createdAt: '2026-09-10T13:00:00.000Z',
              },
            ],
            nextCursor: null,
          }),
        });
      }
    );

    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });

    const royalty = page.getByRole('button', { name: /paid you a royalty/ });
    const amplify = page.getByRole('button', {
      name: /and 1 other amplified your post/,
    });
    const signal = page.getByRole('button', { name: /signaled you/ });
    await expect(royalty).toBeVisible({ timeout: 30_000 });
    await expect(amplify).toBeVisible();
    await expect(signal).toBeVisible();
    const rows = page.locator('.notifications-activity-row');
    await expect(rows).toHaveCount(3);
    const royaltyRow = rows.filter({ hasText: 'paid you a royalty' });
    const amplifyRow = rows.filter({
      hasText: 'and 1 other amplified your post',
    });
    const signalRow = rows.filter({ hasText: 'signaled you' });
    await expect(
      royaltyRow.locator('[data-activity-badge="sale"]')
    ).toBeVisible();
    await expect(
      amplifyRow.locator('[data-activity-badge="boost"]')
    ).toBeVisible();
    await expect(
      signalRow.locator('[data-activity-badge="support"]')
    ).toBeVisible();
    await expect(royaltyRow).toContainText('0.098 NEAR');
    await expect(amplifyRow).toContainText('12.00 SOCIAL');
    await expect(signalRow).toContainText('12.00 SOCIAL');

    await royalty.click();
    await expect(
      page.locator('.collection-edition-trail').filter({ hasText: '#4' })
    ).toBeVisible();
  });
});
