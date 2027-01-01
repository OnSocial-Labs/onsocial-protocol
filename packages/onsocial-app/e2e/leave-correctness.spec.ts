import { expect, test } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

/**
 * Unified dock Back leave contract:
 * - Cold deep-link (no previous in-tab screen) falls back to Home (never `/`).
 * - In-tab navigation pops back one step to the screen that opened it.
 */
test.describe('leave correctness', () => {
  test('Cold Messages inbox dock Back leaves to Home', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/home\/?$/);
  });

  test('Cold Drops index dock Back leaves to Home, not Market', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/drops');
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/home\/?$/);
  });

  test('Cold Leaderboard close leaves to Home', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/leaderboard');
    await dismissNextDevOverlay(page);
    // Appear-page sheet: leading ‹ owns leave (dock Back masked).
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/home\/?$/);
  });

  test('In-tab Messages inbox dock Back returns to the opener', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/discover(?:\?|$)/);
  });

  test('In-tab Drops index dock Back returns to Market when opened from Market', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/market');
    await dismissNextDevOverlay(page);
    await gotoApp(page, '/drops');
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/market(?:\?|$)/);
  });

  test('In-tab Leaderboard close returns to the opener', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await gotoApp(page, '/leaderboard');
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/messages(?:\?|$)/);
  });
});
