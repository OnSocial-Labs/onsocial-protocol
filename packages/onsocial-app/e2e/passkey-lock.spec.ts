import { expect, test } from '@playwright/test';
import { seedE2eWallet } from './helpers/collection-page';
import { COLLECTIBLES_VAULT_OWNER } from './helpers/collectibles-vault';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  gotoApp,
  openAccountMenu,
  openWalletFromDock,
} from './helpers';

const LOCK_KEY = 'onsocial.app.passkey-lock';

test.describe('passkey lock', () => {
  test('wallet drawer shows Passkey lock off by default', async ({ page }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expect(
      page.getByRole('heading', { name: 'Account not found' })
    ).toHaveCount(0);
    await expect(
      page.getByRole('main').locator('.portfolio-identity').first()
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await dismissNextDevOverlay(page);
    await openWalletFromDock(page);
    const accountMenu = await openAccountMenu(page);
    const toggle = accountMenu.getByRole('switch', { name: /Passkey lock/i });
    await expect(toggle).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(toggle).toContainText('Off for this device');
    await expect(
      accountMenu.getByRole('switch', { name: /Safe mode/i })
    ).toBeVisible();
  });

  test('turning the lock on without a usable passkey leaves it off', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'PublicKeyCredential', {
        configurable: true,
        value: undefined,
      });
    });
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expect(
      page.getByRole('heading', { name: 'Account not found' })
    ).toHaveCount(0);
    await expect(
      page.getByRole('main').locator('.portfolio-identity').first()
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await dismissNextDevOverlay(page);
    await openWalletFromDock(page);
    const accountMenu = await openAccountMenu(page);
    const toggle = accountMenu.getByRole('switch', { name: /Passkey lock/i });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(toggle).toContainText(
      "This device can't lock with a passkey."
    );
  });

  test('a closed locked app opens on the passkey lock screen', async ({
    page,
  }) => {
    await page.addInitScript(
      ([key, accountId]) => {
        window.localStorage.setItem(
          key,
          JSON.stringify({
            enabled: true,
            accountId,
            credentialId: 'e2e-passkey-lock',
          })
        );
        window.sessionStorage.removeItem('onsocial.app.passkey-lock.session');
      },
      [LOCK_KEY, COLLECTIBLES_VAULT_OWNER] as const
    );
    await gotoApp(page, '/home');
    const lock = page.getByRole('dialog', { name: 'Passkey lock' });
    await expect(lock).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(lock).toContainText(
      'Unlock with the passkey for this device.'
    );
    await expect(
      lock.getByRole('button', { name: 'Unlock passkey' })
    ).toBeVisible();
    await expect(page.locator('.app-passkey-lock-app')).toBeHidden();
  });
});
