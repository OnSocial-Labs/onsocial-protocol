import { expect, test, type Page } from '@playwright/test';
import {
  E2E_DOLLAR_LISTING_TITLE,
  e2eDollarMarketListingRow,
} from '../src/lib/e2e-graph-stubs';
import { seedE2eWallet } from './helpers/collection-page';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  gotoApp,
} from './helpers';

const OWNER = 'greenghost.onsocial.testnet';

async function stubOwnerListings(page: Page, fail = false, lazy = false) {
  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    let query = '';
    let variables: Record<string, unknown> = {};
    try {
      const body = JSON.parse(raw) as {
        query?: string;
        variables?: Record<string, unknown>;
      };
      query = String(body.query ?? '');
      variables = body.variables ?? {};
    } catch {
      query = raw;
    }

    if (
      query.includes('ScarcesActiveListings') &&
      variables.sellerId === OWNER
    ) {
      if (fail) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ errors: [{ message: 'indexer down' }] }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            scarcesActiveListings: [
              lazy
                ? {
                    ...e2eDollarMarketListingRow(),
                    listingKey: 'lazy:lazy-e2e-1',
                    kind: 'lazy',
                    listingId: 'lazy-e2e-1',
                    tokenId: null,
                  }
                : e2eDollarMarketListingRow(),
            ],
          },
        }),
      });
      return;
    }
    await route.continue();
  });
}

async function openListings(page: Page) {
  await seedE2eWallet(page, OWNER);
  await gotoApp(page, `/@${OWNER}`);
  await dismissNextDevOverlay(page);
}

test.describe('Listings drawer', () => {
  test('shows the dollar price, opens Manage, and returns from detail', async ({
    page,
  }) => {
    await stubOwnerListings(page);
    await openListings(page);

    await page
      .getByRole('button', { name: '1 listing needs attention — open' })
      .click({ timeout: E2E_CHROME_TIMEOUT_MS });

    const listings = page.getByRole('dialog', { name: 'Listings' });
    await expect(listings).toBeVisible();
    await expect(listings.getByText(E2E_DOLLAR_LISTING_TITLE)).toBeVisible();
    await expect(listings.getByText('Fixed · $1')).toBeVisible();

    await expect(
      listings.getByRole('button', { name: 'Delist', exact: true })
    ).toHaveCount(0);
    await listings
      .getByRole('button', {
        name: `Manage ${E2E_DOLLAR_LISTING_TITLE}`,
      })
      .click();
    const menu = page.getByRole('dialog', { name: E2E_DOLLAR_LISTING_TITLE });
    await expect(menu.getByRole('menuitem', { name: /History/ })).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: /Transfer/ })
    ).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: /Change price/ })
    ).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: /Open in Market/ })
    ).toHaveCount(0);
    await menu.getByRole('menuitem', { name: /Delist/ }).click();

    const confirm = page.getByRole('dialog', { name: 'Delist', exact: true });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByText(E2E_DOLLAR_LISTING_TITLE)).toBeVisible();
    await expect(
      confirm.getByText('This listing comes off Market.')
    ).toBeVisible();
    await expect(
      confirm.getByRole('button', { name: 'Delist', exact: true })
    ).toHaveClass(/os-sheet-action--danger/);
    const cancel = confirm.getByRole('button', { name: 'Cancel', exact: true });
    await expect(cancel).toBeVisible();
    await expect(
      confirm.getByRole('button', { name: 'Delist', exact: true })
    ).toHaveCSS('background-color', 'rgb(242, 92, 92)');
    await expect(
      confirm.getByRole('button', { name: 'Delist', exact: true })
    ).toHaveCSS('color', 'rgb(255, 255, 255)');
    await cancel.click();
    await expect(confirm).toBeHidden();
    await menu.getByRole('button', { name: 'Close' }).click();
    await expect(listings.getByText(E2E_DOLLAR_LISTING_TITLE)).toBeVisible();

    await listings
      .getByRole('button', {
        name: `Open listing ${E2E_DOLLAR_LISTING_TITLE}`,
      })
      .click();
    const buy = page.getByRole('dialog', { name: 'Listing' });
    await expect(buy).toBeVisible();
    await buy.getByRole('button', { name: 'Close listing' }).last().click();
    await expect(listings).toBeVisible();
    await expect(listings.getByText('Fixed · $1')).toBeVisible();
  });

  test('opens Cancel listing from the lazy listing Manage menu', async ({
    page,
  }) => {
    await stubOwnerListings(page, false, true);
    await openListings(page);
    await page
      .getByRole('button', { name: '1 listing needs attention — open' })
      .click({ timeout: E2E_CHROME_TIMEOUT_MS });

    const listings = page.getByRole('dialog', { name: 'Listings' });
    await expect(listings.getByText(E2E_DOLLAR_LISTING_TITLE)).toBeVisible();
    await expect(
      listings.getByRole('button', { name: 'Cancel', exact: true })
    ).toHaveCount(0);
    await listings
      .getByRole('button', { name: `Manage ${E2E_DOLLAR_LISTING_TITLE}` })
      .click();

    const menu = page.getByRole('dialog', { name: E2E_DOLLAR_LISTING_TITLE });
    await expect(menu.getByText('Your listing')).toBeVisible();
    await menu.getByRole('menuitem', { name: /Cancel listing/ }).click();

    const confirm = page.getByRole('dialog', {
      name: 'Cancel listing',
      exact: true,
    });
    await expect(
      confirm.getByText('This listing comes off Market.')
    ).toBeVisible();
    await expect(
      confirm.getByRole('button', { name: 'Cancel listing', exact: true })
    ).toHaveCSS('background-color', 'rgb(242, 92, 92)');
    await expect(
      confirm.getByRole('button', { name: 'Cancel listing', exact: true })
    ).toHaveCSS('color', 'rgb(255, 255, 255)');
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(confirm).toBeHidden();
    await expect(listings.getByText(E2E_DOLLAR_LISTING_TITLE)).toBeVisible();
  });

  test('shows a load failure with Retry', async ({ page }) => {
    await stubOwnerListings(page, true);
    await openListings(page);
    await page
      .getByRole('button', { name: 'Couldn’t load listings — open' })
      .click({ timeout: E2E_CHROME_TIMEOUT_MS });
    const listings = page.getByRole('dialog', { name: 'Listings' });
    await expect(listings.getByText('Couldn’t load listings.')).toBeVisible();
    await expect(
      listings.getByRole('button', { name: 'Retry', exact: true })
    ).toBeVisible();
    await expect(
      listings.getByText('Nothing needs your attention right now.')
    ).toHaveCount(0);
  });
});
