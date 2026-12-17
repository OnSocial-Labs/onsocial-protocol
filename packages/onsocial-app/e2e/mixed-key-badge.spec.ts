import { expect, test, type Page } from '@playwright/test';
import { E2E_WALLET_ACCOUNT_KEY } from '../src/lib/e2e-wallet-account';
import { THEME_STORAGE_KEY } from '../src/lib/theme-init';
import { dismissNextDevOverlay, gotoApp } from './helpers';

const ACCOUNT = 'alice.testnet';
const ED25519_KEY = 'ed25519:11111111111111111111111111111111';
const PQ_KEY = 'ml-dsa-65-hash:7Xx2X4vHb9dG8pJ5tZqD3mN6kRfWcA1sLuYoP2eB4hT';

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

test.describe('account drawer identity', () => {
  test('does not show a post-quantum status pill on the handle row', async ({
    page,
  }) => {
    await stubSettledWalletReads(page);
    await paintAccount(page);
    await gotoApp(page, '/');
    await dismissNextDevOverlay(page);

    for (const keys of [[ED25519_KEY], [ED25519_KEY, PQ_KEY]] as const) {
      await page.unroute('**/api/near/rpc');
      await stubKeyList(page, [...keys]);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => document.body.dataset.appHydrated === 'true'
      );
      await dismissNextDevOverlay(page);
      await page.getByRole('button', { name: /^You, @/ }).click();
      const identity = page
        .locator(
          '.glass-sheet-panel.account-drawer-panel.is-open:not(.account-menu-sheet)'
        )
        .locator('.account-drawer-identity');
      await expect(identity).toBeVisible();
      await expect(identity.getByRole('status')).toHaveCount(0);
      await expect(identity.locator('.account-key-posture')).toHaveCount(0);
      await page
        .locator(
          '.glass-sheet-panel.account-drawer-panel.is-open:not(.account-menu-sheet)'
        )
        .getByRole('button', { name: 'Close' })
        .click();
    }
  });
});