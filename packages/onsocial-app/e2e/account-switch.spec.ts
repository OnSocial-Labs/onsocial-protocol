import { expect, test, type Page } from '@playwright/test';
import { E2E_WALLET_ACCOUNT_KEY } from '../src/lib/e2e-wallet-account';
import { E2E_PROFILE_ACCOUNT } from '../src/lib/e2e-graph-stubs';
import {
  ACCOUNT_MENU_BUTTON,
  openAccountMenu,
  openWalletFromDock,
} from './helpers/account-customize';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import { setE2eGraphProfile } from './helpers/e2e-graph';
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

async function stubProfileAuthorFeed(page: Page): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';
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
              accountId: E2E_PROFILE_ACCOUNT,
              postId: 'account-switch-profile-face',
              value: JSON.stringify({
                v: 1,
                text: 'A feed row whose author opens the saved face.',
              }),
              blockHeight: 200,
              blockTimestamp: 1_700_000_000,
              receiptId: 'receipt-account-switch-profile-face',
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
              authorName: '',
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

  test('does not paint a previous viewer saved profile face after sign-out', async ({
    page,
  }) => {
    const persistedName = 'Persisted Only Face';
    const profilePath = `/@${E2E_PROFILE_ACCOUNT}`;

    await setE2eGraphProfile(page, 'banner');
    await gotoApp(page, '/home');
    await page.evaluate(
      ([key, accountId]) => {
        window.localStorage.setItem(key, accountId);
      },
      [E2E_WALLET_ACCOUNT_KEY, ACCOUNT] as const
    );
    await gotoApp(page, profilePath);
    await dismissNextDevOverlay(page);
    await expect(page.locator('.portfolio-name').first()).toHaveText(
      'Banner E2E',
      { timeout: E2E_CHROME_TIMEOUT_MS }
    );

    await expect
      .poll(async () =>
        page.evaluate(async (accountId) => {
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open('onsocial-public-faces-v1', 1);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          const rows = await new Promise<Array<{ accountId: string }>>(
            (resolve, reject) => {
              const tx = db.transaction('faces', 'readonly');
              const req = tx.objectStore('faces').getAll();
              req.onsuccess = () =>
                resolve((req.result as Array<{ accountId: string }>) ?? []);
              req.onerror = () => reject(req.error);
            }
          );
          db.close();
          return rows.some((row) => row.accountId === accountId);
        }, E2E_PROFILE_ACCOUNT)
      )
      .toBe(true);

    await page.evaluate(
      async ([accountId, displayName]) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open('onsocial-public-faces-v1', 1);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction('faces', 'readwrite');
          const store = tx.objectStore('faces');
          const req = store.get(accountId);
          req.onsuccess = () => {
            const record = req.result as
              | {
                  accountId: string;
                  savedAt: number;
                  seed: { displayName: string };
                }
              | undefined;
            if (!record) {
              reject(new Error('missing persisted face'));
              return;
            }
            record.seed.displayName = displayName;
            store.put(record);
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      },
      [E2E_PROFILE_ACCOUNT, persistedName] as const
    );

    const readPersistedFaceName = async () =>
      page.evaluate(async (accountId) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open('onsocial-public-faces-v1', 1);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const record = await new Promise<
          { seed?: { displayName?: string } } | undefined
        >((resolve, reject) => {
          const tx = db.transaction('faces', 'readonly');
          const req = tx.objectStore('faces').get(accountId);
          req.onsuccess = () =>
            resolve(
              req.result as { seed?: { displayName?: string } } | undefined
            );
          req.onerror = () => reject(req.error);
        });
        db.close();
        return record?.seed?.displayName ?? null;
      }, E2E_PROFILE_ACCOUNT);
    await expect.poll(readPersistedFaceName).toBe(persistedName);

    const holdProfileNetwork = async () => {
      let release: (() => void) | undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const hold = async (route: { continue: () => Promise<void> }) => {
        await held;
        await route.continue();
      };
      await page.route('**/api/profile/shell**', hold);
      await page.route('**/api/offers**', hold);
      await page.route(`**${profilePath}**`, async (route) => {
        if (route.request().resourceType() === 'document') {
          await route.continue();
          return;
        }
        await held;
        await route.continue();
      });
      return () => release?.();
    };

    await stubProfileAuthorFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.getByRole('tab', { name: 'Global' }).click();
    const profileLink = page
      .locator(`.home-feed-list a.post-card-identity[href="${profilePath}"]`)
      .first();
    await expect(profileLink).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect.poll(readPersistedFaceName).toBe(persistedName);
    let releaseHeld = await holdProfileNetwork();
    await profileLink.click();
    await expect(page).toHaveURL(new RegExp(profilePath.replace('.', '\\.')));
    await expect(page.getByText(persistedName).first()).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    releaseHeld();
    await page.unroute('**/api/profile/shell**');
    await page.unroute('**/api/offers**');
    await page.unroute(`**${profilePath}**`);
    await gotoApp(page, profilePath);
    await dismissNextDevOverlay(page);

    await confirmLogOut(page);
    await expect(
      page.locator('.portfolio-summon-account[aria-label="Connect"]').first()
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });

    const remainingFaces = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('onsocial-public-faces-v1', 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const count = await new Promise<number>((resolve, reject) => {
        const tx = db.transaction('faces', 'readonly');
        const req = tx.objectStore('faces').count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return count;
    });
    expect(remainingFaces).toBe(0);

    await page.evaluate(
      ([key, accountId]) => {
        window.localStorage.setItem(key, accountId);
      },
      [E2E_WALLET_ACCOUNT_KEY, 'bob.near'] as const
    );
    await stubProfileAuthorFeed(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.getByRole('tab', { name: 'Global' }).click();
    const signedOutProfileLink = page
      .locator(`.home-feed-list a.post-card-identity[href="${profilePath}"]`)
      .first();
    await expect(signedOutProfileLink).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    releaseHeld = await holdProfileNetwork();
    await signedOutProfileLink.click();
    await expect(page).toHaveURL(new RegExp(profilePath.replace('.', '\\.')));
    const heldCover = page.locator('[data-profile-place="true"]');
    await expect(heldCover).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      heldCover.locator('[data-hero-layout="unknown"]')
    ).toBeVisible();
    await expect(heldCover.locator('.portfolio-hero-wash')).toBeVisible();
    await expect(page.getByText(persistedName)).toHaveCount(0);
    await expect(heldCover.locator('.portfolio-name')).not.toHaveText(
      persistedName
    );
    releaseHeld();
    await expect(page.locator('.portfolio-name').first()).toHaveText(
      'Banner E2E',
      { timeout: E2E_CHROME_TIMEOUT_MS }
    );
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
