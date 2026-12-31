import { expect, test } from '@playwright/test';
import { gotoApp } from './helpers';

test.describe('instant profile open', () => {
  test('tap paints the seeded face and action row before the RSC returns', async ({
    page,
  }) => {
    await gotoApp(page, '/home');
    const profileLink = page.locator('a[href^="/@"]').first();
    await expect(profileLink).toBeVisible({ timeout: 30_000 });
    const href = await profileLink.getAttribute('href');
    expect(href).toBeTruthy();
    const path = (href ?? '').split('?')[0] ?? '';

    let releaseRsc: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      releaseRsc = resolve;
    });
    await page.route(`**${path}`, async (route) => {
      if (route.request().resourceType() === 'document') {
        await route.continue();
        return;
      }
      await held;
      await route.continue();
    });

    await profileLink.click();
    const face = page.locator(
      '[data-profile-place="true"] .portfolio-identity'
    );
    await expect(face).toBeVisible({ timeout: 2_000 });
    await expect(
      page.locator('[data-profile-place="true"] .portfolio-name')
    ).toBeVisible();
    await expect(
      page.locator(
        '[data-profile-place="true"] .portfolio-identity-gestures, [data-profile-place="true"] .portfolio-identity'
      )
    ).toBeVisible();
    await expect(
      page.locator(
        '[data-profile-place="true"] .portfolio-avatar img, [data-profile-place="true"] .portfolio-avatar-fallback'
      )
    ).toBeVisible();

    releaseRsc?.();
    await expect(page.locator('.portfolio-identity').first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator('[data-profile-place="true"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(page).toHaveURL(new RegExp(`${path.replace('.', '\\.')}$`));
  });
});
