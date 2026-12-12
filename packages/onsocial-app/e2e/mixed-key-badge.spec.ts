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

async function openAccountSheet(page: Page): Promise<void> {
  await gotoApp(page, '/');
  await dismissNextDevOverlay(page);
  await page.getByRole('button', { name: /^You, @/ }).click();
  await expect(page.locator('.account-drawer-identity')).toBeVisible();
}

test.describe('mixed account key badge', () => {
  test('shows a settled pill for a mixed account and nothing for ed25519-only', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await stubKeyList(page, [ED25519_KEY]);
    await paintAccount(page);
    await openAccountSheet(page);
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
      await page.getByRole('button', { name: /^You, @/ }).click();
      const badge = page
        .locator('.account-drawer-identity')
        .getByRole('status', { name: 'PQ ready' });
      await expect(badge).toBeVisible();
      await page.evaluate(() => {
        for (const animation of document.getAnimations()) {
          const iterations = animation.effect?.getComputedTiming().iterations;
          if (iterations === Infinity) continue;
          try {
            animation.finish();
          } catch {
            // A running loop cannot finish. The still is the settled frame.
          }
        }
      });
      const path = stillPath(shot.name);
      if (path) await page.screenshot({ path });
    }
  });
});
