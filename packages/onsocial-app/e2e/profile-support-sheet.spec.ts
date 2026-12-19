import { expect, test } from '@playwright/test';
import {
  expectSignedVisitorGestures,
  openSignedVisitorProfile,
} from './helpers/signed-journey-chrome';
import { dismissNextDevOverlay } from './helpers/navigation';

test.describe('profile support sheet', () => {
  test('header is the verb, the person, and the full id', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { target } = await openSignedVisitorProfile(page);
    await expectSignedVisitorGestures(page, target);
    await dismissNextDevOverlay(page);
    await page.locator('.portfolio-identity-gesture--support').click();

    const sheet = page.getByRole('dialog', { name: /^Support / });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('.gesture-sheet-verb')).toHaveText('Support');
    await expect(sheet.locator('.gesture-sheet-person')).not.toHaveText('');
    await expect(sheet.locator('.gesture-sheet-handle')).toHaveText(
      `@${target}`
    );
    await expect(sheet.locator('.scarce-buy-party')).toHaveCount(0);
    await expect(
      sheet.getByRole('textbox', { name: 'Amount in SOCIAL' })
    ).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(sheet.locator('.gesture-sheet-verb')).toHaveText('Support');
    await expect(sheet.locator('.gesture-sheet-handle')).toHaveText(
      `@${target}`
    );
  });
});
