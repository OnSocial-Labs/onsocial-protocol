import { expect, test, type Page } from '@playwright/test';
import {
  dismissNextDevOverlay,
  gotoApp,
  waitForPortfolioClientReady,
} from './helpers/navigation';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import { SIGNED_CHROME_VIEWER } from './helpers';

const ACCOUNT = 'alice.testnet';

const ONE_OFFER = {
  offerId: 'o-1',
  title: 'Brand identity',
  description: 'Marks and type.',
  url: 'https://studio.example/book',
  since: 1,
};

const SECOND_OFFER = {
  offerId: 'o-2',
  title: 'Workshops',
  description: 'A day with the team.',
  url: null,
  since: 2,
};

async function stubOffers(
  page: Page,
  offers: Array<typeof ONE_OFFER | typeof SECOND_OFFER>
) {
  await page.route('**/api/offers**', async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('accountIds')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          titles: { [ACCOUNT]: offers[0]?.title ?? '' },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ offers }),
    });
  });
}

test('one offer sits on the meta line and opens Message', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
  await setE2eGraphProfile(page, 'links');
  await stubOffers(page, [ONE_OFFER]);

  await gotoApp(page, `/@${ACCOUNT}`);
  await waitForPortfolioClientReady(page);
  const identity = page.locator('.portfolio-identity');
  await expect(identity).toBeVisible();
  await dismissNextDevOverlay(page);

  const offer = identity
    .locator('.portfolio-location')
    .getByRole('button', { name: 'View offers' });
  await expect(offer).toBeVisible();
  await expect(offer).toHaveText('Offers');
  await expect(page.locator('.portfolio-offer-lines')).toHaveCount(0);
  await offer.click();

  const sheet = page.getByRole('dialog', { name: 'Brand identity' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Marks and type.')).toBeVisible();
  await expect(
    sheet.getByRole('link', { name: 'studio.example' })
  ).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: 'Message', exact: true })
  ).toBeVisible();
  await sheet.getByRole('button', { name: 'Message', exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/@${ACCOUNT}`));
  await expect(
    page.getByText('Connect to read your messages.', { exact: true })
  ).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: /Message/ })).toHaveCount(0);
});

test('several offers open a list, then the offer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
  await setE2eGraphProfile(page, 'links');
  await stubOffers(page, [ONE_OFFER, SECOND_OFFER]);

  await gotoApp(page, `/@${ACCOUNT}`);
  await waitForPortfolioClientReady(page);
  const identity = page.locator('.portfolio-identity');
  await expect(identity).toBeVisible();
  await dismissNextDevOverlay(page);

  const offer = identity
    .locator('.portfolio-location')
    .getByRole('button', { name: 'View 2 offers' });
  await expect(offer).toHaveText('Offers · 2');
  await offer.click();

  const list = page.getByRole('dialog', { name: 'Offers' });
  await expect(list).toBeVisible();
  await list.getByRole('button', { name: /Workshops/ }).click();

  const sheet = page.getByRole('dialog', { name: 'Workshops' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('A day with the team.')).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: 'Message', exact: true })
  ).toBeVisible();
});

test('a signed-out offer omits Message', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setE2eGraphProfile(page, 'links');
  await stubOffers(page, [ONE_OFFER]);

  await gotoApp(page, `/@${ACCOUNT}`);
  await waitForPortfolioClientReady(page);
  const identity = page.locator('.portfolio-identity');
  await expect(identity).toBeVisible();
  await dismissNextDevOverlay(page);

  const offer = identity
    .locator('.portfolio-location')
    .getByRole('button', { name: 'View offers' });
  await offer.click();

  const sheet = page.getByRole('dialog', { name: 'Brand identity' });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: 'Message', exact: true })
  ).toHaveCount(0);
});
