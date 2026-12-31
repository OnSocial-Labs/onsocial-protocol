import { expect, test } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp, setLookPreviewFile } from './helpers';

const LOOK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

test.describe('create guild voice', () => {
  test.describe.configure({ mode: 'serial' });

  test('is a task sheet with footer Connect, not Connect wallet', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/groups/create');

    await expect(
      page.getByRole('heading', { name: 'Create guild' })
    ).toBeVisible();
    await expect(page.locator('.guild-look-preview')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Add banner', exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Add badge', exact: true })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add logo' })).toHaveCount(0);
    await expect(page.getByText('Cover', { exact: true })).toHaveCount(0);
    await expect(page.locator('.os-write-dock-tool')).toHaveCount(0);
    const banner = page.locator('.guild-look-preview-banner');
    const badge = page.locator('.guild-look-preview-badge');
    const nameField = page.locator('#guild-create-name');
    const bannerBox = await banner.boundingBox();
    const badgeBox = await badge.boundingBox();
    const nameBox = await nameField.boundingBox();
    expect(bannerBox).toBeTruthy();
    expect(badgeBox).toBeTruthy();
    expect(nameBox).toBeTruthy();
    expect(badgeBox!.y).toBeGreaterThan(bannerBox!.y + bannerBox!.height - 4);
    expect(
      Math.abs(
        badgeBox!.y + badgeBox!.height / 2 - (nameBox!.y + nameBox!.height / 2)
      )
    ).toBeLessThan(16);
    await expect(page.locator('.guild-look-preview-badge-empty')).toHaveText(
      '+'
    );
    await expect(page.locator('.os-app-screen')).not.toHaveAttribute(
      'data-header-owns-connect',
      ''
    );
    await expect(page.locator('.portfolio-summon-dock')).toHaveCount(0);
    await expect(page.locator('.portfolio-summon-hint--connect')).toHaveCount(
      0
    );
    await expect(page.getByText('Connect wallet')).toHaveCount(0);
    await expect(
      page
        .locator('.os-app-screen-actions')
        .getByRole('button', { name: 'Close' })
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Back', exact: true })
    ).toBeVisible();
    const footer = page.locator('.os-app-screen-footer');
    await expect(footer.getByRole('button', { name: 'Connect' })).toBeVisible();

    await expect(
      page.getByRole('button', { name: 'Add about', exact: true })
    ).toBeVisible();
    await expect(page.locator('#guild-create-description')).not.toBeVisible();
    await expect(page.getByRole('button', { name: 'Advanced' })).toHaveCount(0);

    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: 'Add about', exact: true }).click();
    await expect(page.locator('#guild-create-description')).toBeVisible();
    await page
      .locator('#guild-create-description')
      .fill('Builder Room ships weekly.');
    await page.getByRole('button', { name: 'Hide about', exact: true }).click();
    await expect(page.locator('#guild-create-description')).not.toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Edit about', exact: true })
    ).toBeVisible();

    await expect(page.getByRole('radio', { name: 'Open' })).toBeVisible();
    await expect(
      page.getByRole('radio', { name: 'Invite only' })
    ).toBeVisible();
    await expect(
      page.getByRole('radio', { name: 'Collaborative' })
    ).toBeVisible();
  });

  test('previews banner and badge like the guild page', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/groups/create');

    await expect(
      page.getByRole('heading', { name: 'Create guild' })
    ).toBeVisible();
    const banner = page.locator('.guild-look-preview-banner');
    const badge = page.locator('.guild-look-preview-badge');
    const nameField = page.locator('#guild-create-name');
    await expect(banner).toBeVisible();
    await expect(badge).toBeVisible();
    const bannerBox = await banner.boundingBox();
    const badgeBox = await badge.boundingBox();
    const nameBox = await nameField.boundingBox();
    expect(bannerBox).toBeTruthy();
    expect(badgeBox).toBeTruthy();
    expect(nameBox).toBeTruthy();
    expect(badgeBox!.y).toBeGreaterThan(bannerBox!.y + bannerBox!.height - 4);
    expect(
      Math.abs(
        badgeBox!.y + badgeBox!.height / 2 - (nameBox!.y + nameBox!.height / 2)
      )
    ).toBeLessThan(16);
    // Live guild face: clamp(7.25rem, 26vw, 10.25rem) — ~116px at 390 wide.
    expect(bannerBox!.height).toBeLessThan(130);

    await setLookPreviewFile(
      page,
      '[data-guild-look-file="banner"]',
      {
        name: 'banner.png',
        mimeType: 'image/png',
        buffer: LOOK_PNG,
      },
      page.getByRole('button', { name: 'Remove banner' })
    );
    await banner.hover();
    await expect(
      page.getByRole('button', { name: 'Remove banner' })
    ).toBeVisible();

    await setLookPreviewFile(
      page,
      '[data-guild-look-file="badge"]',
      {
        name: 'badge.png',
        mimeType: 'image/png',
        buffer: LOOK_PNG,
      },
      page.getByRole('button', { name: 'Remove badge' })
    );
    await badge.hover();
    await expect(
      page.getByRole('button', { name: 'Remove badge' })
    ).toBeVisible();

    await banner.hover();
    await page.getByRole('button', { name: 'Remove banner' }).click();
    await expect(
      page.getByRole('button', { name: 'Add banner', exact: true })
    ).toBeVisible();
    await badge.hover();
    await page.getByRole('button', { name: 'Remove badge' }).click();
    await expect(
      page.getByRole('button', { name: 'Add badge', exact: true })
    ).toBeVisible();
  });

  test('header Back leaves to Guilds', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await gotoApp(page, '/groups/create');
    await expect(
      page.getByRole('heading', { name: 'Create guild' })
    ).toBeVisible();
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.waitForURL(/\/groups\/?$/, { timeout: 15_000 });
    await expect(
      page.getByRole('heading', { name: 'Create guild' })
    ).toHaveCount(0);
  });

  test('dirty header Back asks before leaving', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await gotoApp(page, '/groups/create');
    await expect(
      page.getByRole('heading', { name: 'Create guild' })
    ).toBeVisible();
    await dismissNextDevOverlay(page);
    await page.locator('#guild-create-name').fill('Builders');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    const discard = page.getByRole('dialog', { name: 'Discard guild?' });
    await expect(discard).toBeVisible();
    await discard
      .locator('.os-sheet-action--primary')
      .filter({ hasText: 'Keep editing' })
      .click();
    await expect(discard).toHaveCount(0);
    await expect(page).toHaveURL(/\/groups\/create\/?$/);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(
      page.getByRole('dialog', { name: 'Discard guild?' })
    ).toBeVisible();
    await page
      .locator('.os-sheet-action--danger')
      .filter({ hasText: 'Discard' })
      .click();
    await page.waitForURL(/\/groups\/?$/, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Guilds' })).toBeVisible();
  });

  test('dirty browser Back asks before leaving', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await gotoApp(page, '/groups/create');
    await expect(
      page.getByRole('heading', { name: 'Create guild' })
    ).toBeVisible();
    await dismissNextDevOverlay(page);
    await page.locator('#guild-create-name').fill('Builders');
    await page.goBack();
    const discard = page.getByRole('dialog', { name: 'Discard guild?' });
    await expect(discard).toBeVisible();
    await expect(page).toHaveURL(/\/groups\/create\/?$/);
    await discard
      .locator('.os-sheet-action--danger')
      .filter({ hasText: 'Discard' })
      .click();
    await page.waitForURL(/\/groups\/?$/, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Guilds' })).toBeVisible();
  });

  test('asks before a refresh once something is typed', async ({ page }) => {
    await gotoApp(page, '/groups/create');
    await expect(
      page.getByRole('heading', { name: 'Create guild' })
    ).toBeVisible();
    const unloadBlocked = () =>
      page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
    expect(await unloadBlocked()).toBe(false);
    await dismissNextDevOverlay(page);
    await page.locator('#guild-create-name').fill('Builders');
    await expect.poll(unloadBlocked).toBe(true);
    await page.locator('#guild-create-name').fill('');
    await expect.poll(unloadBlocked).toBe(false);
  });

  test('tracks field focus so the footer stays over the keyboard', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/groups/create');

    const form = page.locator('.guild-create-form');
    const footer = page.locator('.os-app-screen-footer');
    await expect(
      page.getByRole('heading', { name: 'Create guild' })
    ).toBeVisible();
    await expect(form).toBeVisible();
    await expect(form).not.toHaveAttribute('data-form-focused');

    await dismissNextDevOverlay(page);
    const nameField = page.locator('#guild-create-name');
    await nameField.scrollIntoViewIfNeeded();
    await nameField.click();
    await nameField.focus();
    await expect(form).toHaveAttribute('data-form-focused', '');
    await expect(page.locator('#guild-create-name')).toBeInViewport();
    await expect(footer).toBeInViewport();
  });
});
