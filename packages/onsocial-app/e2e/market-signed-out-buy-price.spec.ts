import { expect, test } from '@playwright/test';
import { E2E_CHROME_TIMEOUT_MS, gotoApp } from './helpers';
import { expectMarketChrome } from './helpers/market';
import { dismissNextDevOverlay } from './helpers/navigation';

const DOLLAR_LISTING_TITLE = 'The Secret Life of Cats';
const DOLLAR_TOKEN_ID = 'the-secret-life-of-cats-e2e:1';

test.describe('signed-out market buy sheet price', () => {
  test('shows the listing dollar price and keeps Connect', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      let query = '';
      try {
        query = String((JSON.parse(raw) as { query?: string }).query ?? '');
      } catch {
        query = raw;
      }
      if (!query.includes('ScarcesActiveListings')) {
        await route.continue();
        return;
      }
      const now = Date.now();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            scarcesActiveListings: [
              {
                listingKey: `native:${DOLLAR_TOKEN_ID}`,
                kind: 'native',
                listingId: null,
                tokenId: DOLLAR_TOKEN_ID,
                sellerId: 'greenghost.onsocial.testnet',
                creatorId: 'test03.onsocial.testnet',
                appId: null,
                price: '1',
                priceNumeric: '1',
                usdE6: '1000000',
                reservePrice: null,
                buyNowPrice: null,
                highestBid: null,
                bidCount: 0,
                copies: 1,
                remaining: 1,
                mintedCount: 1,
                expiresAt: null,
                title: DOLLAR_LISTING_TITLE,
                media: null,
                sourcePostPath: null,
                cardBg: null,
                extraJson: null,
                mediumKind: 'writing',
                audioFormat: null,
                facets: [],
                listedBlockHeight: 1,
                listedBlockTimestamp: now,
                updatedBlockHeight: 1,
                updatedBlockTimestamp: now,
              },
            ],
          },
        }),
      });
    });

    // Live sticker lookup stays empty so the sheet must use the known listing price.
    await page.route('**/api/near/rpc', async (route) => {
      const body = route.request().postDataJSON() as {
        params?: { request_type?: string; method_name?: string };
      };
      if (
        body.params?.request_type === 'call_function' &&
        body.params?.method_name === 'get_dollar_price'
      ) {
        const bytes = Array.from(Buffer.from('null', 'utf8'));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 'onsocial-bff',
            result: { result: bytes },
          }),
        });
        return;
      }
      await route.continue();
    });

    await gotoApp(page, '/market');
    await expectMarketChrome(page);
    await dismissNextDevOverlay(page);

    const row = page.locator('#market-listing-results .market-listing-row');
    await expect(row.getByText(DOLLAR_LISTING_TITLE)).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(row.locator('.market-listing-price')).toContainText('$1');
    await row.getByRole('button', { name: /^Buy / }).click();

    const sheet = page.getByRole('dialog', { name: /^Buy/ });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('.scarce-buy-price')).toHaveText('$1');
    await expect(
      sheet.getByRole('button', { name: 'Connect', exact: true })
    ).toBeVisible();
  });
});
