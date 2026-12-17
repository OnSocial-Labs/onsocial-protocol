import { expect, type Locator, type Page } from '@playwright/test';
import { E2E_CHROME_TIMEOUT_MS } from './navigation';

/** Wallet Account row — label + description for screen readers. */
export const ACCOUNT_MENU_BUTTON =
  /Account[\s\S]*Profile, alerts, log out/;

export function walletPanelLocator(page: Page): Locator {
  return page.locator(
    '.glass-sheet-panel.account-drawer-panel.is-open:not(.account-menu-sheet)'
  );
}

export async function openWalletFromDock(page: Page): Promise<Locator> {
  const dockAccount = page
    .locator('.portfolio-summon-account[aria-haspopup="dialog"]')
    .first();
  await dockAccount.waitFor({
    state: 'visible',
    timeout: E2E_CHROME_TIMEOUT_MS,
  });
  await dockAccount.click();
  const walletPanel = walletPanelLocator(page);
  await expect(walletPanel).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  return walletPanel;
}

export async function openAccountMenu(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: ACCOUNT_MENU_BUTTON }).click();
  const accountMenu = page.getByRole('dialog', { name: 'Account' });
  await expect(accountMenu).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  return accountMenu;
}

export async function openCustomizeFromMenu(page: Page): Promise<Locator> {
  const accountMenu = page.getByRole('dialog', { name: 'Account' });
  await accountMenu.getByRole('button', { name: /Customize page/i }).click();
  const customize = page.getByRole('dialog', { name: /Customize/i });
  await expect(customize).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  return customize;
}

/** Dock → Account menu → Customize hug sheet. */
export async function openCustomizeSheet(page: Page): Promise<Locator> {
  await openWalletFromDock(page);
  await openAccountMenu(page);
  return openCustomizeFromMenu(page);
}

export async function openMoodSheetFromCustomize(
  page: Page,
  customize: Locator
): Promise<Locator> {
  await customize.locator('.customize-mood-option').click();
  const moodSheet = page.getByRole('dialog', { name: /Moods/i });
  await expect(moodSheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  return moodSheet;
}