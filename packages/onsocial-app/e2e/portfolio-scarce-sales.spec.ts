import { expect, test, type Page, type Route } from '@playwright/test';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  gotoApp,
  waitForPortfolioClientReady,
} from './helpers';

const ACCOUNT = 'alice.testnet';
const ONE_NEAR = '1000000000000000000000000';
const PAGE_TOTAL = '40000000000000000000000000';
const LIFETIME_TOTAL = '41000000000000000000000000';

type GraphBody = {
  query?: string;
  variables?: Record<string, unknown>;
};

function saleRow(index: number) {
  return {
    eventType: 'LAZY_LISTING_UPDATE',
    operation: 'purchased',
    author: 'buyer.testnet',
    blockHeight: 1000 - index,
    blockTimestamp: 1_700_000_000_000_000_000 - index,
    tokenId: `s:${index + 1}`,
    collectionId: null,
    listingId: null,
    ownerId: null,
    creatorId: ACCOUNT,
    buyerId: 'buyer.testnet',
    sellerId: null,
    bidder: null,
    oldOwner: null,
    senderId: null,
    accountId: null,
    appId: null,
    scarceContractId: null,
    amount: null,
    price: ONE_NEAR,
    oldPrice: null,
    newPrice: null,
    bidAmount: null,
    marketplaceFee: null,
    appPoolAmount: null,
    creatorPayment: ONE_NEAR,
    paymentYocto: ONE_NEAR,
    usdE6: null,
    quantity: null,
    totalSupply: null,
    redeemCount: null,
    maxRedeems: null,
    reservePrice: null,
    buyNowPrice: null,
    expiresAt: null,
    reason: null,
    memo: null,
    extraData: JSON.stringify({ title: `Print ${index + 1}` }),
  };
}

async function seedOwner(page: Page): Promise<void> {
  await page.addInitScript(
    `(() => {
      try {
        localStorage.setItem('onsocial.app.wallet.accountId', ${JSON.stringify(ACCOUNT)});
        localStorage.setItem('onsocial.e2e.accountId', ${JSON.stringify(ACCOUNT)});
      } catch (error) {}
    })();`
  );
}

async function stubSalesGraph(page: Page): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';
    if (query.includes('ScarcesCreatorEarnings')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            scarcesCreatorEarnings: [
              {
                creatorId: ACCOUNT,
                totalYocto: LIFETIME_TOTAL,
                salesYocto: LIFETIME_TOTAL,
                royaltiesYocto: '0',
              },
            ],
          },
        }),
      });
      return;
    }
    if (query.includes('ScarcesCreatorEarningEvents')) {
      const offset =
        typeof body.variables?.offset === 'number' ? body.variables.offset : 0;
      const rows =
        offset === 0
          ? Array.from({ length: 40 }, (_, index) => saleRow(index))
          : [saleRow(40)];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { scarcesCreatorEarningEvents: rows },
        }),
      });
      return;
    }
    await route.continue();
  });
}

test.describe('owner scarce sales total', () => {
  test('shows the lifetime total when the recent page stops at 40', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedOwner(page);
    await stubSalesGraph(page);
    await gotoApp(page, `/@${ACCOUNT}`);
    await dismissNextDevOverlay(page);
    await waitForPortfolioClientReady(page);

    const sales = page.getByRole('button', {
      name: '41.00 NEAR from scarce sales',
      exact: true,
    });
    await expect(sales).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(sales).toContainText('41.00');
    await expect(
      page.getByRole('button', {
        name: '40.00 NEAR from scarce sales',
        exact: true,
      })
    ).toHaveCount(0);

    await sales.click();
    await expect(page.getByText('Scarce sales', { exact: true })).toBeVisible();
    await expect(page.locator('.portfolio-payout-sheet-total')).toHaveCount(1);
    await expect(page.locator('.portfolio-payout-sheet-total')).toContainText(
      '41.00'
    );
    await expect(page.getByText('Print 1', { exact: true })).toBeVisible();
    await expect(page.getByText('Print 10', { exact: true })).toBeVisible();
    expect(PAGE_TOTAL).not.toBe(LIFETIME_TOTAL);
  });
});
