import { expect, test, type Page } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

async function phonePortrait(page: Page): Promise<void> {
  const current = page.viewportSize();
  if (current && current.width <= 430 && current.height >= 640) return;
  await page.setViewportSize({ width: 390, height: 844 });
}

async function tabUntilConnect(page: Page, limit = 40): Promise<void> {
  for (let i = 0; i < limit; i += 1) {
    const hit = await page.evaluate(() =>
      Boolean(document.activeElement?.classList.contains('gate-connect-button'))
    );
    if (hit) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Keyboard never reached Let’s connect');
}

test.describe('phone keyboard and reduced motion', () => {
  test('gate Let’s connect is reachable by keyboard', async ({ page }) => {
    await phonePortrait(page);
    await gotoApp(page, '/');
    await dismissNextDevOverlay(page);
    const button = page.locator('.gate .gate-connect-button');
    await expect(button).toBeVisible({ timeout: 15_000 });
    // The button stays out of the tab order until the wallet check finishes.
    await expect(button).not.toHaveAttribute('aria-hidden', 'true');
    await tabUntilConnect(page);
    await expect(button).toBeFocused();
  });

  test('Home, Discover, Messages, and Activity take keyboard focus', async ({
    page,
  }) => {
    await phonePortrait(page);
    for (const path of ['/home', '/discover', '/messages', '/notifications']) {
      await gotoApp(page, path);
      await dismissNextDevOverlay(page);
      if (path === '/messages') {
        // Identity settle swaps the inbox skeleton for the signed-out
        // Connect seat. Tab before that remount leaves focus on BODY.
        await expect(page.locator('.messages-panel')).toBeVisible();
        await expect(
          page.getByRole('status', { name: 'Loading messages' })
        ).toHaveCount(0);
        await expect(
          page.getByText('Connect to read your messages.', { exact: true })
        ).toBeVisible();
      }
      await expect(page.getByRole('button').first()).toBeVisible();
      await page.keyboard.press('Tab');
      const tag = await page.evaluate(
        () => document.activeElement?.tagName ?? ''
      );
      expect(tag.length).toBeGreaterThan(0);
      expect(tag).not.toBe('BODY');
    }
  });

  test('reduced motion skips the launcher enter animation', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await phonePortrait(page);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: 'Open launcher' }).click();
    const sheet = page.locator('.os-launcher-sheet');
    await expect(sheet).toBeVisible();
    const animation = await sheet.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        name: style.animationName,
        duration: style.animationDuration,
      };
    });
    expect(
      animation.name === 'none' || animation.duration === '0s'
    ).toBeTruthy();
  });
});
