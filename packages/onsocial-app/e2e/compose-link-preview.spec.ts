import { expect, test, type Route } from '@playwright/test';
import { openHomePostComposer } from './helpers/compose-thread';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import { expectSiteNameUsesLinkInk } from './helpers/link-ink';

test.describe('Compose link preview', () => {
  test('shows a dismissible preview card while composing a URL', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page);
    await page.route('**/api/link-preview?**', async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          url: 'https://example.com/page',
          host: 'example.com',
          title: 'Example page',
          description: 'A sample page',
          image: null,
        }),
      });
    });

    await openHomePostComposer(page);
    const field = page.getByRole('textbox', { name: 'Share something…' });
    await field.fill('Look https://example.com/page');

    const card = page.locator('.post-compose-link .post-card-link-card');
    const dismiss = page.getByRole('button', { name: 'Remove link preview' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('example.com');
    await expect(card).toContainText('Example page');
    await expectSiteNameUsesLinkInk(card);

    await dismiss.click();
    await expect(card).toHaveCount(0);
    await expect(page.locator('.post-compose-link')).toHaveCount(0);
    await expect(field).toHaveValue('Look https://example.com/page');
  });

  test('paints one host row when the page has no preview metadata', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page);
    await page.route('**/api/link-preview?**', async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          url: 'https://example.com/page',
          host: 'example.com',
          title: null,
          description: null,
          image: null,
        }),
      });
    });

    await openHomePostComposer(page);
    const field = page.getByRole('textbox', { name: 'Share something…' });
    await field.fill('Look https://example.com/page');

    const card = page.locator('.post-compose-link .post-card-link-card');
    await expect(card).toBeVisible();
    await expect(card).toHaveClass(/is-host-only/);
    await expect(card).not.toHaveClass(/is-pending/);
    await expect(card).toHaveText('example.com');
    await expect(card.locator('.post-card-link-card-desc')).toHaveCount(0);
    await expect(card.locator('.post-card-link-card-host')).toHaveCount(0);
    await expect(
      card.locator('.post-card-link-card-title.is-host')
    ).toHaveCount(1);
    await expectSiteNameUsesLinkInk(card);
  });
});
