import { expect, test } from '@playwright/test';
import { E2E_CHROME_TIMEOUT_MS, gotoApp } from './helpers';
import { setE2eGraphMarket } from './helpers/e2e-graph';
import {
  MARKET_E2E_CREATOR,
  stubMarketCreatorShop,
} from './helpers/market-creator';

const SHOP_PATH = `/market?creator=${encodeURIComponent(MARKET_E2E_CREATOR)}`;

test.describe('market creator shop', () => {
  test('empty creator shop is a door, not a listings-only miss', async ({
    page,
  }) => {
    await setE2eGraphMarket(page, 'shop-empty');
    await stubMarketCreatorShop(page, { drops: 'empty' });
    await gotoApp(page, SHOP_PATH);

    await expect(
      page.locator('[data-market-creator-shop]').first()
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      page.getByRole('link', { name: "View E2e's profile" })
    ).toBeVisible();
    await expect(page.locator('.standing-row-name')).toHaveText('E2e');
    await expect(page.locator('.standing-row-handle')).toHaveText(
      '@e2e.market.testnet'
    );
    await expect(page.getByText('From @', { exact: false })).toHaveCount(0);
    await expect(page.getByText('No live listings from')).toHaveCount(0);
    await expect(page.getByText('No drops or listings from')).toHaveCount(0);
    await expect(page.getByText('Nothing here yet.')).toBeVisible();
    await expect(page.getByText('Shop', { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'Browse Market' })
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Browse Market' })).toHaveClass(
      /os-sheet-action/
    );
    await expect(
      page.getByRole('button', { name: 'Clear creator filter' })
    ).toBeVisible();
    await expect(
      page.locator('.market-creator-filter-clear > svg')
    ).toHaveCSS('opacity', '0.6');
    await expect(
      page.getByRole('tablist', { name: 'Listing type' })
    ).toHaveCount(0);
    await expect(page.getByPlaceholder('Search listings')).toBeVisible();
    await expect(page).toHaveTitle(/E2e • Market/i);
    await expect(
      page.getByRole('button', { name: /Open filter menu/ })
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /Open sort menu/ })
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear creator filter' }).click();
    await expect(page).toHaveURL(/\/market\/?$/);
    await expect(page.locator('.market-creator-shop')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Clear creator filter' })
    ).toHaveCount(0);
  });

  test('SSR catalog hit paints Night Drive without the shop skeleton', async ({
    page,
  }) => {
    await setE2eGraphMarket(page, 'shop');
    await stubMarketCreatorShop(page, { drops: 'night-drive' });
    await gotoApp(page, SHOP_PATH);
    await expect(page.locator('[data-market-creator-skeleton]')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Mint Night Drive' })
    ).toBeVisible();
    await expect(
      page.locator('.series-shop-row, .market-listing-row').filter({
        hasText: 'Quiet Print',
      })
    ).toBeVisible();
    await expect(
      page.locator('[data-market-creator-group="live"]')
    ).toBeVisible();
    await expect(
      page.locator('[data-market-creator-group="past"]')
    ).toBeVisible();
  });

  test('SSR miss keeps the shop skeleton until drops settle', async ({
    page,
  }) => {
    await stubMarketCreatorShop(page, {
      drops: 'night-drive',
      catalogDelayMs: 2500,
    });
    await gotoApp(page, SHOP_PATH);
    await expect(
      page.locator('[data-market-creator-shop]').first()
    ).toBeVisible({ timeout: 8_000 });
    await expect(
      page.locator('[data-market-creator-skeleton]').first()
    ).toBeVisible({ timeout: 8_000 });
    await expect(
      page.locator('.market-listing-row--skeleton').first()
    ).toBeVisible();
    await expect(page.locator('[data-market-loading]')).toBeVisible();
    await expect(
      page.getByRole('tablist', { name: 'Listing type' })
    ).toHaveCount(0);
    await expect(page.getByText('No live listings from')).toHaveCount(0);
    await expect(page.getByText('No drops or listings from')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Mint Night Drive' })
    ).toBeVisible({ timeout: 12_000 });
    await expect(page.locator('[data-market-creator-skeleton]')).toHaveCount(0);
    await expect(
      page.locator('.series-shop-row, .market-listing-row').filter({
        hasText: 'Quiet Print',
      })
    ).toBeVisible();
    await expect(
      page.locator('[data-market-creator-group="live"]')
    ).toBeVisible();
    await expect(
      page.locator('[data-market-creator-group="past"]')
    ).toBeVisible();
    await expect(page.getByText('Album · 2 NEAR')).toBeVisible();
    await expect(page.getByText('Art · 2 NEAR')).toBeVisible();
    await expect(page.getByText('Live ·')).toHaveCount(0);
    await expect(page.getByText('2 drops')).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Open filter menu/ })
    ).toBeVisible();
    await expect(page.locator('.app-drop-card')).toHaveCount(0);
    await expect(
      page.getByRole('tablist', { name: 'Listing type' })
    ).toHaveCount(0);
  });

  test('shop search includes drops', async ({ page }) => {
    await setE2eGraphMarket(page, 'shop');
    await stubMarketCreatorShop(page, { drops: 'night-drive' });
    await gotoApp(page, SHOP_PATH);
    await expect(
      page.getByRole('button', { name: 'Mint Night Drive' })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await page.getByPlaceholder('Search listings').fill('night');
    await expect(
      page.getByRole('button', { name: 'Mint Night Drive' })
    ).toBeVisible();
    await expect(
      page.locator('.series-shop-row, .market-listing-row').filter({
        hasText: 'Quiet Print',
      })
    ).toHaveCount(0);
  });
});
