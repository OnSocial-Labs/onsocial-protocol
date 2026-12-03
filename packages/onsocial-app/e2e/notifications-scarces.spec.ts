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
              unread: 7,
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
                id: 'sold',
                recipient: NOTIFICATIONS_E2E_ACCOUNT,
                actor: 'buyer.testnet',
                type: 'scarces_sold',
                dedupeKey: 'sold',
                read: false,
                source: {
                  contract: 'scarces',
                  receiptId: 'rcpt-sold',
                  blockHeight: 12,
                },
                context: {
                  tokenId: 'night-drive:2',
                  collectionId: 'night-drive',
                  price: '1000000000000000000000000',
                },
                createdAt: '2026-09-10T17:00:00.000Z',
              },
              {
                id: 'post-scarce',
                recipient: NOTIFICATIONS_E2E_ACCOUNT,
                actor: 'buyer.testnet',
                type: 'royalty_paid',
                dedupeKey: 'post-scarce',
                read: false,
                source: {
                  contract: 'scarces',
                  receiptId: 'rcpt-post',
                  blockHeight: 11,
                },
                context: {
                  tokenId: 's:325',
                  collectionId: 'night-drive',
                  sourcePostPath: `${NOTIFICATIONS_E2E_ACCOUNT}/post/9`,
                  amount: '1000000000000000000000000',
                },
                createdAt: '2026-09-10T16:30:00.000Z',
              },
              {
                id: 'buyback',
                recipient: NOTIFICATIONS_E2E_ACCOUNT,
                actor: NOTIFICATIONS_E2E_ACCOUNT,
                type: 'royalty_paid',
                dedupeKey: 'buyback',
                read: false,
                source: {
                  contract: 'scarces',
                  receiptId: 'rcpt-buyback',
                  blockHeight: 10,
                },
                context: {
                  buyback: true,
                  tokenId: 'night-drive:3',
                  collectionId: 'night-drive',
                  amount: '98000000000000000000000',
                },
                createdAt: '2026-09-10T16:15:00.000Z',
              },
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
                  targetAmount: '10800000000000000000',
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
                  targetAmount: '10800000000000000000',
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
              {
                id: 'dust',
                recipient: NOTIFICATIONS_E2E_ACCOUNT,
                actor: 'dust.testnet',
                type: 'royalty_paid',
                dedupeKey: 'dust',
                read: false,
                source: {
                  contract: 'scarces',
                  receiptId: 'rcpt-dust',
                  blockHeight: 9,
                },
                context: {
                  tokenId: 'night-drive:8',
                  collectionId: 'night-drive',
                  amount: '1',
                },
                createdAt: '2026-09-10T12:00:00.000Z',
              },
            ],
            nextCursor: null,
          }),
        });
      }
    );

    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });

    const sold = page.getByRole('button', { name: /bought this/ });
    const buyback = page.getByRole('button', {
      name: /Royalty on your purchase/,
    });
    const amplify = page.getByRole('button', {
      name: /and 1 other amplified your post/,
    });
    const signal = page.getByRole('button', { name: /signaled you/ });
    await expect(sold).toBeVisible({ timeout: 30_000 });
    await expect(buyback).toBeVisible();
    await expect(amplify).toBeVisible();
    await expect(signal).toBeVisible();
    const rows = page.locator('.notifications-activity-row');
    await expect(rows).toHaveCount(7);
    const royaltyRow = rows
      .filter({ hasText: 'paid you a royalty' })
      .filter({ hasText: '0.098 NEAR' });
    const postScarceRow = rows
      .filter({ hasText: 'paid you a royalty' })
      .filter({ hasText: '1 NEAR' });
    const soldRow = rows.filter({ hasText: 'bought this' });
    const buybackRow = rows.filter({ hasText: 'Royalty on your purchase' });
    const amplifyRow = rows.filter({
      hasText: 'and 1 other amplified your post',
    });
    const signalRow = rows.filter({ hasText: 'signaled you' });
    await expect(royaltyRow).toHaveCount(1);
    await expect(postScarceRow).toHaveCount(1);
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
    await expect(soldRow).toContainText('1 NEAR');
    await expect(soldRow).not.toContainText('SOCIAL');
    await expect(buybackRow).toContainText('0.098 NEAR');
    await expect(amplifyRow).toContainText('10.80 SOCIAL');
    await expect(signalRow).toContainText('12.00 SOCIAL');
    const dustRow = rows.filter({ hasText: 'dust.testnet' });
    await expect(dustRow).toContainText('paid you a royalty');
    await expect(dustRow).not.toContainText('NEAR');
    await expect(dustRow).not.toContainText('0.00');

    await postScarceRow.getByRole('button').click();
    await expect(page).toHaveURL(/\/posts\/9$/);
    await expect(page.locator('.collection-edition-trail')).toHaveCount(0);
    await page.goBack();
    await expect(royaltyRow).toBeVisible();

    await royaltyRow.getByRole('button').click();
    await expect(
      page.locator('.collection-edition-trail').filter({ hasText: '#4' })
    ).toBeVisible();
  });
});
