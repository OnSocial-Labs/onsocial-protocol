import { expect, test, type Page } from '@playwright/test';
import { E2E_WALLET_ACCOUNT_KEY } from '../src/lib/e2e-wallet-account';
import {
  ACCOUNT_MENU_BUTTON,
  openAccountMenu,
  openWalletFromDock,
} from './helpers/account-customize';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import {
  dismissNextDevOverlay,
  E2E_CHROME_TIMEOUT_MS,
  gotoApp,
} from './helpers';

const ACCOUNT = 'alice.near';

type GraphBody = { query?: string };

async function stubHomeFeed(page: Page): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';
    // Signed-in Home opens Pulse (`feedPulse`) after outgoing standings.
    // Matching only `postsFeed` lets that load fail with “Could not load feed.”
    if (
      query.includes('ProfileStatsBatch') ||
      query.includes('profileSearch')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: [],
            profileKinds: [],
            reputationScores: [],
          },
        }),
      });
      return;
    }
    if (query.includes('standingsCurrent')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { standingsCurrent: [] } }),
      });
      return;
    }
    // The open-post heart stays disabled until the viewer reaction read settles.
    if (query.includes('ViewerPostReactions')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { reactionsCurrent: [] } }),
      });
      return;
    }
    if (query.includes('PostReactionCounts')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { reactionCounts: [] } }),
      });
      return;
    }
    if (query.includes('SavesForPaths')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { savesCurrent: [] } }),
      });
      return;
    }
    if (query.includes('ViewerReposts')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { reposts: [] } }),
      });
      return;
    }
    if (query.includes('SocialSpendEvents')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { socialSpendEvents: [] } }),
      });
      return;
    }
    if (query.includes('ThreadCountsByPaths')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            threadReplyCounts: [],
            quoteCounts: [],
            repostCounts: [],
          },
        }),
      });
      return;
    }
    const field = query.includes('feedPulse')
      ? 'feedPulse'
      : query.includes('postsFeed')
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
      body: JSON.stringify({
        data: {
          [field]: [
            {
              accountId: ACCOUNT,
              postId: 'account-switch-1',
              value: JSON.stringify({ v: 1, text: 'Account switch row' }),
              blockHeight: 200,
              blockTimestamp: 1_700_000_000,
              receiptId: 'receipt-account-switch-1',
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
            },
          ],
        },
      }),
    });
  });
}

/** Log out confirms inline in the Account shortcuts, not in a second sheet. */
async function confirmLogOut(page: Page): Promise<void> {
  await openWalletFromDock(page);
  await openAccountMenu(page);
  const shortcuts = page.getByRole('navigation', { name: 'Account shortcuts' });
  await shortcuts.getByRole('button', { name: /Log out/ }).click();
  await expect(shortcuts.getByText('Log out?')).toBeVisible({
    timeout: E2E_CHROME_TIMEOUT_MS,
  });
  await shortcuts.getByRole('button', { name: /^Log out$/ }).click();
}

test.describe('account switch and log out', () => {
  test('logs out of the e2e paint wallet and shows Connect', async ({
    page,
  }) => {
    await page.addInitScript(
      ([key, accountId]) => {
        window.localStorage.setItem(key, accountId);
      },
      [E2E_WALLET_ACCOUNT_KEY, ACCOUNT] as const
    );
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await expect(
      page.locator('.portfolio-summon-account').first()
    ).toHaveAttribute('aria-label', new RegExp(ACCOUNT), {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });

    await confirmLogOut(page);

    await expect(
      page.locator('.portfolio-summon-account[aria-label="Connect"]').first()
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect
      .poll(() =>
        page.evaluate(
          (key) => localStorage.getItem(key),
          E2E_WALLET_ACCOUNT_KEY
        )
      )
      .toBeNull();
  });

  test('opens the wallet picker from Switch wallet on the e2e paint wallet', async ({
    page,
  }) => {
    await page.addInitScript(
      ([key, accountId]) => {
        window.localStorage.setItem(key, accountId);
      },
      [E2E_WALLET_ACCOUNT_KEY, ACCOUNT] as const
    );
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await openWalletFromDock(page);
    await page.getByRole('button', { name: ACCOUNT_MENU_BUTTON }).click();
    await page.getByRole('button', { name: /Switch wallet/ }).click();
    // The popup root is a zero-size host; its fixed modal is what paints.
    const picker = page.locator('.hot-connector-popup');
    await expect(picker).toBeAttached({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(picker).toContainText('Select wallet', {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(picker.getByText('Select wallet')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(picker).not.toBeAttached({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      page.locator('.portfolio-summon-account').first()
    ).toHaveAttribute('aria-label', new RegExp(ACCOUNT), {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
  });

  test('moves focus into the wallet sheet when You opens it from the keyboard', async ({
    page,
  }) => {
    await page.addInitScript(
      ([key, accountId]) => {
        window.localStorage.setItem(key, accountId);
      },
      [E2E_WALLET_ACCOUNT_KEY, ACCOUNT] as const
    );
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const you = page.locator('.portfolio-summon-account.is-you').first();
    await you.focus();
    await page.keyboard.press('Enter');
    const walletPanel = page.locator(
      '.glass-sheet-panel.account-drawer-panel.is-open:not(.account-menu-sheet)'
    );
    await expect(walletPanel).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect
      .poll(() =>
        walletPanel.evaluate((panel) => panel.contains(document.activeElement))
      )
      .toBe(true);
    await expect(walletPanel.getByText('Profile, log out')).toBeVisible();
  });

  test('drops a Messages thread query after log out and stays on Messages', async ({
    page,
  }) => {
    await page.addInitScript(
      ([key, accountId]) => {
        window.localStorage.setItem(key, accountId);
      },
      [E2E_WALLET_ACCOUNT_KEY, ACCOUNT] as const
    );
    await gotoApp(page, '/messages?thread=alice.near::bob.near');
    await dismissNextDevOverlay(page);
    await expect(
      page.locator('.portfolio-summon-account').first()
    ).toHaveAttribute('aria-label', new RegExp(ACCOUNT), {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });

    await confirmLogOut(page);

    await expect(
      page.locator('.portfolio-summon-account[aria-label="Connect"]').first()
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(page).toHaveURL(/\/messages\/?$/);
  });

  test('keeps an open post after log out and drops the previous like', async ({
    page,
  }) => {
    await seedE2eMockSigner(page, ACCOUNT, { succeed: true });
    await stubHomeFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const feed = page.locator('.home-feed-list');
    await expect(feed.locator('article.post-card').first()).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    const card = feed.locator('article.post-card').first();
    await card.getByRole('link', { name: 'Open post' }).first().click();
    const layer = page.locator('.post-thread-sheet-panel');
    await expect(layer.getByRole('heading', { name: 'Post' })).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });

    await confirmLogOut(page);

    await expect(layer.getByRole('heading', { name: 'Post' })).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(
      page.locator('.portfolio-summon-account[aria-label="Connect"]').first()
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      layer.locator('button.post-card-react-heart').first()
    ).toHaveAttribute('aria-pressed', 'false');
  });

  test('likes inside an open post and matches the covered feed heart', async ({
    page,
  }) => {
    await seedE2eMockSigner(page, ACCOUNT, { succeed: true });
    await stubHomeFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const feed = page.locator('.home-feed-list');
    const card = feed.locator('article.post-card').first();
    await expect(card).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const feedHeart = card.locator('button.post-card-react-heart').first();
    await card.getByRole('link', { name: 'Open post' }).first().click();
    const layer = page.locator('.post-thread-sheet-panel');
    await expect(layer.getByRole('heading', { name: 'Post' })).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    const threadHeart = layer.locator('button.post-card-react-heart').first();
    const before = await threadHeart.getAttribute('aria-pressed');
    await threadHeart.click();
    const next = before === 'true' ? 'false' : 'true';
    await expect(threadHeart).toHaveAttribute('aria-pressed', next);
    await expect(feedHeart).toHaveAttribute('aria-pressed', next);
  });
});
