import { expect, test, type Page, type Route } from '@playwright/test';
import { E2E_CHROME_TIMEOUT_MS, gotoApp } from './helpers';
import { expectMarketChrome } from './helpers/market';
import { dismissNextDevOverlay } from './helpers/navigation';

const DOLLAR_LISTING_TITLE = 'The Secret Life of Cats';
const DOLLAR_TOKEN_ID = 'the-secret-life-of-cats-e2e:1';
const DUST_NEAR_ASK = '0.000000000000000000000001 NEAR';

function dollarListingRow() {
  const now = Date.now();
  return {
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
  };
}

async function stubDollarMarketListing(page: Page): Promise<void> {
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
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: { scarcesActiveListings: [dollarListingRow()] },
      }),
    });
  });
}

function contractViewBytes(value: unknown): number[] {
  return Array.from(Buffer.from(JSON.stringify(value), 'utf8'));
}

async function fulfillContractView(
  route: Route,
  value: unknown
): Promise<void> {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'onsocial-bff',
      result: { result: contractViewBytes(value) },
    }),
  });
}

async function openSignedOutBuySheet(page: Page) {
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
  await expect(
    sheet.getByRole('button', { name: 'Connect', exact: true })
  ).toBeVisible();
  return sheet;
}

test.describe('signed-out market buy sheet price', () => {
  test('shows $1 while the live lookup is pending and after a sticker loads', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubDollarMarketListing(page);

    let releaseLookup: (() => void) | undefined;
    const lookupHeld = new Promise<void>((resolve) => {
      releaseLookup = resolve;
    });

    await page.route('**/api/near/rpc', async (route) => {
      const body = route.request().postDataJSON() as {
        params?: { request_type?: string; method_name?: string };
      };
      if (body.params?.request_type !== 'call_function') {
        await route.continue();
        return;
      }
      if (body.params.method_name === 'get_dollar_price') {
        await lookupHeld;
        await fulfillContractView(route, {
          usd_e6: '1000000',
          min_near: '0',
        });
        return;
      }
      if (body.params.method_name === 'get_dollar_oracle') {
        await fulfillContractView(route, {
          oracle_contract: 'price-oracle.testnet',
          asset_id: 'wrap.near',
          max_age_seconds: 60,
        });
        return;
      }
      await route.continue();
    });

    const sheet = await openSignedOutBuySheet(page);
    await expect(sheet.locator('.scarce-buy-price')).toHaveText('$1');

    releaseLookup?.();
    await expect(sheet.locator('.scarce-buy-price')).toHaveText('$1');
  });

  test('keeps the known $1 after the live lookup fails', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubDollarMarketListing(page);

    await page.route('**/api/near/rpc', async (route) => {
      const body = route.request().postDataJSON() as {
        params?: { request_type?: string; method_name?: string };
      };
      if (
        body.params?.request_type === 'call_function' &&
        body.params?.method_name === 'get_dollar_price'
      ) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'lookup failed' }),
        });
        return;
      }
      await route.continue();
    });

    const sheet = await openSignedOutBuySheet(page);
    await expect(sheet.locator('.scarce-buy-price')).toHaveText('$1');
  });

  test('shows the NEAR ask with decimals after a successful lookup finds no sticker', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubDollarMarketListing(page);

    await page.route('**/api/near/rpc', async (route) => {
      const body = route.request().postDataJSON() as {
        params?: { request_type?: string; method_name?: string };
      };
      if (
        body.params?.request_type === 'call_function' &&
        body.params?.method_name === 'get_dollar_price'
      ) {
        await fulfillContractView(route, null);
        return;
      }
      await route.continue();
    });

    const sheet = await openSignedOutBuySheet(page);
    const price = sheet.locator('.scarce-buy-price');
    await expect(price).toHaveText(DUST_NEAR_ASK);
    await expect(price).not.toHaveText('$1');
    const box = await price.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.height).toBeLessThan(28);
  });
});
