import { expect, test, type Locator } from '@playwright/test';
import { E2E_CHROME_TIMEOUT_MS, gotoApp } from './helpers';
import { setE2eGraphMarket } from './helpers/e2e-graph';
import {
  MARKET_E2E_CREATOR,
  stubMarketCreatorShop,
} from './helpers/market-creator';

const SHOP_PATH = `/market?creator=${encodeURIComponent(MARKET_E2E_CREATOR)}`;
const PEEK_BIO = 'Builder shaping quiet social tools on testnet.';
const LONG_PRESS_MS = 520;

async function longPress(locator: Locator): Promise<void> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('long-press target has no layout box');
  }
  const page = locator.page();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(LONG_PRESS_MS);
  await page.mouse.up();
}

test.describe('person peek drawer', () => {
  test('long-press creator face opens bio and Visit routes to portfolio', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphMarket(page, 'shop-empty');
    await stubMarketCreatorShop(page, { drops: 'empty' });
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      let query = '';
      try {
        query = String((JSON.parse(raw) as { query?: string }).query ?? '');
      } catch {
        query = raw;
      }
      if (query.includes('ProfileStatsBatch')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              profileSearch: [
                {
                  accountId: MARKET_E2E_CREATOR,
                  name: 'E2e',
                  bio: PEEK_BIO,
                  avatar: null,
                  kind: 'person',
                  industry: null,
                  openJobsCount: 0,
                  offerCount: 0,
                },
              ],
              profileKinds: [],
              reputationScores: [],
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await gotoApp(page, SHOP_PATH);
    await expect(page.locator('.standing-row-name')).toHaveText('E2e', {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });

    const hit = page.locator('a.standing-row-hit').first();
    await expect(hit).toBeVisible();
    await longPress(hit);

    const sheet = page.getByRole('dialog', { name: 'E2e' });
    await expect(sheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(sheet.locator('.person-peek-name')).toHaveText('E2e');
    await expect(sheet.locator('.person-peek-handle')).toHaveText(
      `@${MARKET_E2E_CREATOR}`
    );
    await expect(sheet.getByText(PEEK_BIO, { exact: false })).toBeVisible();
    await sheet.getByRole('button', { name: 'Visit page' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/@${MARKET_E2E_CREATOR.replace('.', '\\.')}`),
      { timeout: E2E_CHROME_TIMEOUT_MS }
    );
  });
});