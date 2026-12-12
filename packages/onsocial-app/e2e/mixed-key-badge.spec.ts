import { expect, test, type Page } from '@playwright/test';
import { E2E_WALLET_ACCOUNT_KEY } from '../src/lib/e2e-wallet-account';
import { THEME_STORAGE_KEY } from '../src/lib/theme-init';
import { dismissNextDevOverlay, gotoApp } from './helpers';

const ACCOUNT = 'alice.testnet';
const ED25519_KEY = 'ed25519:11111111111111111111111111111111';
const PQ_KEY = 'ml-dsa-65-hash:7Xx2X4vHb9dG8pJ5tZqD3mN6kRfWcA1sLuYoP2eB4hT';

/**
 * Stills are opt-in. Set OS_PQ_BADGE_STILL_DIR to a directory; the spec
 * itself contains no host path.
 */
function stillPath(name: string): string | null {
  const dir = process.env.OS_PQ_BADGE_STILL_DIR?.trim();
  if (!dir) return null;
  return `${dir}/${name}.png`;
}

async function stubKeyList(page: Page, publicKeys: string[]): Promise<void> {
  await page.route('**/api/near/rpc', async (route) => {
    const body = route.request().postDataJSON() as {
      params?: { request_type?: string };
    } | null;
    if (body?.params?.request_type === 'view_access_key_list') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'onsocial-bff',
          result: {
            keys: publicKeys.map((publicKey) => ({
              public_key: publicKey,
              access_key: { nonce: 1, permission: 'FullAccess' },
            })),
          },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'onsocial-bff',
        result: {},
      }),
    });
  });
}

/** Wallet lines the sheet paints while those reads are in flight. */
async function stubSettledWalletReads(page: Page): Promise<void> {
  await page.route('**/api/token/balance**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ balanceYocto: '0' }),
    });
  });
  await page.route('**/api/rewards/overview**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ overview: null }),
    });
  });
  await page.route('**/api/onapi/data/platform-allowance**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        current_allowance: 0,
        first_write_ns: null,
        is_platform_sponsored: false,
        config: {
          onboarding_bytes: 0,
          daily_refill_bytes: 0,
          max_allowance_bytes: 0,
        },
      }),
    });
  });
  await page.route('**/api/onapi/data/storage-balance**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(null),
    });
  });
}

async function paintAccount(page: Page): Promise<void> {
  await page.addInitScript(
    ([walletKey, themeKey, account]) => {
      window.localStorage.setItem(walletKey, account);
      const theme = window.localStorage.getItem(themeKey);
      if (theme !== 'light' && theme !== 'dark') {
        window.localStorage.setItem(themeKey, 'dark');
      }
    },
    [E2E_WALLET_ACCOUNT_KEY, THEME_STORAGE_KEY, ACCOUNT] as const
  );
}

async function finishFiniteAnimations(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      const iterations = animation.effect?.getComputedTiming().iterations;
      if (iterations === Infinity) continue;
      try {
        animation.finish();
      } catch {
        // Infinite or already-finished effects cannot finish.
      }
    }
  });
}

/**
 * The account sheet is fully open: enter animation done, identity and the
 * optional badge sit inside the viewport, and their boxes have stopped moving.
 * Loading and shimmer inside the sheet are gone.
 */
async function waitForSettledAccountSheet(
  page: Page,
  badgeName?: string
): Promise<void> {
  const panel = page.locator('.glass-sheet-panel.account-drawer-panel.is-open');
  await expect(panel).toBeVisible();
  await finishFiniteAnimations(page);
  await expect(panel).not.toHaveClass(/glass-sheet-panel--enter/);
  await expect(panel.locator('.is-loading')).toHaveCount(0);
  await expect(panel.locator('[class*="shimmer"]')).toHaveCount(0);
  await expect(panel.locator('[aria-busy="true"]')).toHaveCount(0);

  const identity = panel.locator('.account-drawer-identity');
  await expect(identity).toBeVisible();
  if (badgeName) {
    await expect(
      identity.getByRole('status', { name: badgeName })
    ).toBeVisible();
  }

  await page.waitForFunction((expectedBadge) => {
    const open = document.querySelector(
      '.glass-sheet-panel.account-drawer-panel.is-open'
    );
    if (
      !open ||
      open.classList.contains('glass-sheet-panel--enter') ||
      open.classList.contains('is-dragging')
    ) {
      return false;
    }
    if (
      open.querySelector('.is-loading, [class*="shimmer"], [aria-busy="true"]')
    ) {
      return false;
    }
    const identityEl = open.querySelector('.account-drawer-identity');
    if (!identityEl) return false;
    const margin = 16;
    const view = { w: window.innerWidth, h: window.innerHeight };
    const inside = (box: DOMRect) =>
      box.width > 8 &&
      box.height > 8 &&
      box.top >= margin &&
      box.left >= 0 &&
      box.bottom <= view.h - margin &&
      box.right <= view.w;
    const identityBox = identityEl.getBoundingClientRect();
    const panelBox = open.getBoundingClientRect();
    if (!inside(identityBox)) return false;
    if (panelBox.height < view.h * 0.35) return false;
    if (panelBox.top > view.h * 0.62) return false;
    if (panelBox.bottom > view.h + 1) return false;
    const badge = expectedBadge
      ? identityEl.querySelector('.account-key-posture')
      : null;
    if (expectedBadge) {
      if (!badge) return false;
      const label = badge.getAttribute('aria-label');
      if (label !== expectedBadge) return false;
      if (!inside(badge.getBoundingClientRect())) return false;
    }
    const key = [
      identityBox.top,
      identityBox.left,
      identityBox.width,
      identityBox.height,
      panelBox.top,
      panelBox.height,
    ]
      .map((value) => Math.round(value))
      .join(',');
    const mark = window as Window & {
      __accountSheetBox?: string;
      __accountSheetSince?: number;
    };
    const now = performance.now();
    if (mark.__accountSheetBox !== key) {
      mark.__accountSheetBox = key;
      mark.__accountSheetSince = now;
      return false;
    }
    return now - (mark.__accountSheetSince ?? now) >= 150;
  }, badgeName ?? null);
}

async function openSettledAccountSheet(
  page: Page,
  badgeName?: string
): Promise<void> {
  await page.getByRole('button', { name: /^You, @/ }).click();
  await waitForSettledAccountSheet(page, badgeName);
}

test.describe('mixed account key badge', () => {
  test('shows a settled pill for a mixed account and nothing for ed25519-only', async ({
    page,
  }) => {
    await stubSettledWalletReads(page);
    await stubKeyList(page, [ED25519_KEY]);
    await paintAccount(page);
    await gotoApp(page, '/');
    await dismissNextDevOverlay(page);
    await openSettledAccountSheet(page);
    await expect(
      page.locator('.account-drawer-identity').getByRole('status')
    ).toHaveCount(0);

    await page.unroute('**/api/near/rpc');
    await stubKeyList(page, [ED25519_KEY, PQ_KEY]);
    const shots: Array<{
      width: number;
      theme: 'light' | 'dark';
      name: string;
    }> = [
      { width: 390, theme: 'light', name: 'mixed-key-badge-390-light' },
      { width: 390, theme: 'dark', name: 'mixed-key-badge-390-dark' },
      { width: 1280, theme: 'light', name: 'mixed-key-badge-1280-light' },
      { width: 1280, theme: 'dark', name: 'mixed-key-badge-1280-dark' },
    ];

    for (const shot of shots) {
      await page.setViewportSize({
        width: shot.width,
        height: shot.width === 390 ? 844 : 800,
      });
      await page.evaluate(
        ([themeKey, theme]) => {
          window.localStorage.setItem(themeKey, theme);
        },
        [THEME_STORAGE_KEY, shot.theme] as const
      );
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => document.body.dataset.appHydrated === 'true'
      );
      await dismissNextDevOverlay(page);
      await openSettledAccountSheet(page, 'PQ ready');
      await finishFiniteAnimations(page);
      const path = stillPath(shot.name);
      if (path) await page.screenshot({ path });
    }
  });
});
