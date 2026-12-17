import { expect, test } from '@playwright/test';
import {
  dismissNextDevOverlay,
  e2ePortfolioAccountId,
  gotoApp,
  settledNode,
  waitForPortfolioClientReady,
} from './helpers';
import { seedE2eWallet } from './helpers/collection-page';
import { E2E_CHROME_TIMEOUT_MS } from './helpers/navigation';

const ACCOUNT = e2ePortfolioAccountId();

test.describe('portfolio summon dock reveal', () => {
  test('shows the grip after closing the account sheet', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // Logged out, the dock is Connect — the account sheet control is You.
    await seedE2eWallet(page, ACCOUNT);
    await gotoApp(page, `/@${ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    const dock = settledNode(page, '.portfolio-summon-dock');
    // The face is a locked card. Dock tuck listens on `.portfolio-page`
    // (window capture), not an OS screen body — that node is not on this face.
    const screenBody = page.locator('.portfolio-page').first();
    await screenBody.waitFor({
      state: 'visible',
      timeout: E2E_CHROME_TIMEOUT_MS,
    });

    await screenBody.evaluate((node) => {
      if (!(node instanceof HTMLElement)) return;
      node.style.overflowY = 'auto';
      const filler = document.createElement('div');
      filler.style.height = '2400px';
      filler.style.minHeight = '2400px';
      filler.style.flexShrink = '0';
      node.appendChild(filler);
      const fire = (top: number) => {
        node.scrollTop = top;
        node.dispatchEvent(new Event('scroll', { bubbles: true }));
      };
      fire(80);
      fire(260);
    });
    await expect(dock).toHaveClass(/is-scroll-hidden/);

    const accountBtn = page
      .locator('.portfolio-summon-account[aria-haspopup="dialog"]')
      .first();
    await accountBtn.waitFor({
      state: 'attached',
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    // A tucked dock is pointer-events: none. Dispatch on the node so the
    // sheet can open while the grip is still hidden.
    await accountBtn.dispatchEvent('click');
    const accountSheet = page.getByRole('dialog');
    await accountSheet.waitFor({
      state: 'visible',
      timeout: E2E_CHROME_TIMEOUT_MS,
    });

    await accountSheet.getByRole('button', { name: 'Close' }).first().click();
    await expect(accountSheet).toHaveCount(0, {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(dock).not.toHaveClass(/is-scroll-hidden/);
  });
});
