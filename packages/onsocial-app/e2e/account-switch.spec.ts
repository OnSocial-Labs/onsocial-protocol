import { expect, test, type Page } from '@playwright/test';
import { E2E_WALLET_ACCOUNT_KEY } from '../src/lib/e2e-wallet-account';
import {
  ACCOUNT_MENU_BUTTON,
  openAccountMenu,
  openWalletFromDock,
} from './helpers/account-customize';
import {
  dismissNextDevOverlay,
  E2E_CHROME_TIMEOUT_MS,
  gotoApp,
} from './helpers';

const ACCOUNT = 'alice.near';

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
});
