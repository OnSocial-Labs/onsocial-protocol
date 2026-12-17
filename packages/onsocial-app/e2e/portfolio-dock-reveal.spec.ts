import { expect, test } from '@playwright/test';
import {
  dismissNextDevOverlay,
  e2ePortfolioAccountId,
  gotoApp,
  settledNode,
  waitForPortfolioClientReady,
} from './helpers';
import { E2E_CHROME_TIMEOUT_MS } from './helpers/navigation';

const ACCOUNT = e2ePortfolioAccountId();

test.describe('portfolio summon dock reveal', () => {
  test('shows the grip after closing the account sheet', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, `/@${ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    const dock = settledNode(page, '.portfolio-summon-dock');
    const screenBody = page.locator('.os-app-screen-body').first();
    await screenBody.waitFor({
      state: 'visible',
      timeout: E2E_CHROME_TIMEOUT_MS,
    });

    await screenBody.evaluate((node) => {
      if (!(node instanceof HTMLElement)) return;
      const filler = document.createElement('div');
      filler.style.height = '2400px';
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
    await accountBtn.click();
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