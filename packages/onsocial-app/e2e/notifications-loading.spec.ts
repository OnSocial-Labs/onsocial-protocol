import { expect, test, type Page } from '@playwright/test';
import {
  NOTIFICATIONS_E2E_ACCOUNT,
  seedAuthenticatedNotifications,
} from './helpers/notifications-auth';

const firstNotification = {
  id: 'notification-first',
  recipient: NOTIFICATIONS_E2E_ACCOUNT,
  actor: null,
  type: 'app_event',
  dedupeKey: 'first',
  read: false,
  source: {
    contract: null,
    receiptId: null,
    blockHeight: null,
  },
  context: { text: 'First update' },
  createdAt: '2026-09-10T09:00:00.000Z',
};

const refreshedNotification = {
  ...firstNotification,
  id: 'notification-refreshed',
  dedupeKey: 'refreshed',
  context: { text: 'Refreshed update' },
  createdAt: '2026-09-10T09:05:00.000Z',
};

const earlierNotification = {
  ...firstNotification,
  id: 'notification-earlier',
  dedupeKey: 'earlier',
  context: { text: 'Earlier update' },
  createdAt: '2026-09-10T08:00:00.000Z',
};

type StubOptions = {
  delayInitial?: boolean;
  delayRefresh?: boolean;
  delayAppend?: boolean;
  failInitial?: boolean;
  failAppend?: boolean;
};

async function stubNotifications(
  page: Page,
  options: StubOptions = {}
): Promise<{
  releaseInitial: () => void;
  releaseRefresh: () => void;
  releaseAppend: () => void;
  setUnread: (count: number) => void;
  listCalls: () => number;
}> {
  let unread = 0;
  let listCallCount = 0;
  let appendFailures = options.failAppend ? 1 : 0;
  let releaseInitial!: () => void;
  let releaseRefresh!: () => void;
  let releaseAppend!: () => void;
  const initialGate = new Promise<void>((resolve) => {
    releaseInitial = resolve;
  });
  const refreshGate = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  const appendGate = new Promise<void>((resolve) => {
    releaseAppend = resolve;
  });

  await page.route('**/api/onapi/developer/notifications**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/count')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          recipient: NOTIFICATIONS_E2E_ACCOUNT,
          unread,
        }),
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
    if (url.pathname.endsWith('/read')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ updated: 1 }),
      });
      return;
    }

    // Background Mentions prefetch must not count as an All refresh.
    if (url.searchParams.get('type') === 'mention,reply') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ notifications: [], nextCursor: null }),
      });
      return;
    }

    const cursor = url.searchParams.get('cursor');
    if (cursor) {
      if (appendFailures > 0) {
        appendFailures -= 1;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Notifications unavailable' }),
        });
        return;
      }
      if (options.delayAppend) await appendGate;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          notifications: [earlierNotification],
          nextCursor: null,
        }),
      });
      return;
    }

    listCallCount += 1;
    if (listCallCount === 1) {
      if (options.delayInitial) await initialGate;
      if (options.failInitial) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Notifications unavailable' }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          notifications: [firstNotification],
          nextCursor: 'cursor-earlier',
        }),
      });
      return;
    }

    if (options.delayRefresh) await refreshGate;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        notifications: [refreshedNotification],
        nextCursor: 'cursor-earlier',
      }),
    });
  });

  return {
    releaseInitial,
    releaseRefresh,
    releaseAppend,
    setUnread: (count) => {
      unread = count;
    },
    listCalls: () => listCallCount,
  };
}

async function expectAuthenticatedActivity(page: Page): Promise<void> {
  await expect(
    page.getByText('Activity', { exact: true }).first()
  ).toBeVisible();
  await expect(page.getByText('First update', { exact: true })).toBeVisible({
    timeout: 30_000,
  });
}

test.describe('authenticated notifications loading', () => {
  test.beforeEach(async ({ page }) => {
    await seedAuthenticatedNotifications(page);
  });

  test('keeps the cold skeleton until the authenticated activity fetch settles', async ({
    page,
  }) => {
    const stub = await stubNotifications(page, { delayInitial: true });
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });

    await expect(
      page.locator('.notifications-activity-list.standing-list-skeleton')
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole('tab', { name: 'All', exact: true })
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Mentions' })).toBeVisible();
    await expect(page.locator('.notifications-activity-row')).toHaveCount(0);
    await expect(
      page.locator('.notifications-activity-row--skeleton')
    ).toHaveCount(6);

    stub.releaseInitial();
    await expectAuthenticatedActivity(page);
    await expect(
      page.locator('.notifications-activity-list.standing-list-skeleton')
    ).toHaveCount(0);
  });

  test('preserves painted activity while a soft unread refresh is pending', async ({
    page,
  }) => {
    const stub = await stubNotifications(page, { delayRefresh: true });
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
    await expectAuthenticatedActivity(page);

    stub.setUnread(1);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(stub.listCalls, { timeout: 15_000 }).toBe(2);
    await expect(page.getByText('First update', { exact: true })).toBeVisible();
    await expect(
      page.locator('.notifications-activity-list--refreshing')
    ).toHaveAttribute('aria-busy', 'true');
    await expect(
      page.locator('.notifications-activity-row--skeleton')
    ).toHaveCount(0);

    stub.releaseRefresh();
    await expect(
      page.getByText('Refreshed update', { exact: true })
    ).toBeVisible();
    await expect(
      page.locator('.notifications-activity-list--refreshing')
    ).toHaveCount(0);
  });

  test('shows footer pending dots without replacing painted activity', async ({
    page,
  }) => {
    const stub = await stubNotifications(page, { delayAppend: true });
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
    await expectAuthenticatedActivity(page);

    // The list is shorter than the viewport, so the sentinel fires the
    // append on its own — no Load-earlier button anymore.
    await expect(page.getByText('First update', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('status', { name: 'Loading more' })
    ).toBeVisible();
    await expect(
      page.locator('.notifications-activity-row--skeleton')
    ).toHaveCount(0);

    stub.releaseAppend();
    await expect(
      page.getByText('Earlier update', { exact: true })
    ).toBeVisible();
  });

  test('shows append errors over painted activity and retries pagination', async ({
    page,
  }) => {
    await stubNotifications(page, { failAppend: true });
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
    await expectAuthenticatedActivity(page);

    // The sentinel fires the append on its own (short list); it fails.
    const appendError = page
      .getByRole('alert')
      .filter({ hasText: "More activity didn't load." });
    await expect(appendError).toBeVisible();
    await expect(page.getByText('First update', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();

    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(
      page.getByText('Earlier update', { exact: true })
    ).toBeVisible();
    await expect(appendError).toHaveCount(0);
  });

  test('offers Try again when the first load fails', async ({ page }) => {
    const stub = await stubNotifications(page, {
      failInitial: true,
      delayRefresh: true,
    });
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });

    const coldError = page
      .getByRole('alert')
      .filter({ hasText: "Activity didn't load." });
    await expect(coldError).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Notifications unavailable')).toHaveCount(0);
    await expect(page.getByText('No activity yet.')).toHaveCount(0);

    await coldError.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(stub.listCalls).toBe(2);
    await expect(page.getByText('No activity yet.')).toHaveCount(0);
    await expect(page.getByText('No mentions yet.')).toHaveCount(0);
    await expect(
      page.locator('.notifications-activity-list.standing-list-skeleton')
    ).toBeVisible();
    await expect(
      page.locator('.notifications-activity-row--skeleton')
    ).toHaveCount(6);

    stub.releaseRefresh();
    await expect(
      page.getByText('Refreshed update', { exact: true })
    ).toBeVisible();
    await expect(coldError).toHaveCount(0);
    await expect(page.getByText('No activity yet.')).toHaveCount(0);
  });
});

test.describe('signed-out notifications', () => {
  test('names the Connect action', async ({ page }) => {
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Connect to see your activity.')).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page
        .locator('.notifications-panel')
        .getByRole('button', { name: 'Connect' })
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Mentions' })).toHaveCount(0);
  });
});
