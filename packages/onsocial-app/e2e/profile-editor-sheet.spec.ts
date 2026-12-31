import { expect, test, type Page } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import { seedAuthenticatedNotifications } from './helpers/notifications-auth';

async function stubProfileEditor(
  page: Page,
  opts: {
    hasProfile?: boolean;
    delayMs?: number;
    photos?: Array<{ ref: string; url: string }>;
  } = {}
): Promise<void> {
  const hasProfile = opts.hasProfile ?? true;
  const delayMs = opts.delayMs ?? 0;
  const photos = opts.photos ?? [];
  await page.route('**/api/profile/editor**', async (route) => {
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        accountId: 'alice.testnet',
        hasProfile,
        name: 'Alice',
        location: '',
        industry: '',
        kind: 'person',
        bio: '',
        about: '',
        lead: '',
        aboutAlign: 'left',
        avatarUrl: null,
        bannerUrl: null,
        bannerMedia: null,
        links: {},
        pageConfig: {},
        tags: [],
        photos,
      }),
    });
  });
}

async function openEditor(page: Page): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedAuthenticatedNotifications(page);
  await gotoApp(page, '/');
  await dismissNextDevOverlay(page);
  await page.getByRole('button', { name: /^You, @/ }).click();
  await page
    .getByRole('button', { name: /Account[\s\S]*Profile, log out/ })
    .click();
  const accountMenu = page.getByRole('dialog', { name: 'Account' });
  await expect(accountMenu).toBeVisible({ timeout: 15_000 });
  await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
  await expect(page.getByRole('dialog', { name: 'Edit profile' })).toBeVisible({
    timeout: 15_000,
  });
}

test.describe('Edit profile sheet', () => {
  test('cold load shows skeleton then the name field', async ({ page }) => {
    await stubProfileEditor(page, { delayMs: 400 });
    await openEditor(page);
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor.getByLabel('Loading profile')).toBeVisible();
    await expect(editor.locator('#profile-editor-name')).toBeVisible({
      timeout: 15_000,
    });
    await expect(editor.getByLabel('Loading profile')).toHaveCount(0);
  });

  test('Add link globes mute with glyph opacity', async ({ page }) => {
    await stubProfileEditor(page);
    await openEditor(page);
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor.locator('#profile-editor-name')).toBeVisible({
      timeout: 15_000,
    });
    await editor.getByRole('button', { name: 'Add link' }).click();
    const picker = page.getByRole('dialog', { name: 'Add link' });
    await expect(picker).toBeVisible({ timeout: 15_000 });
    const globe = picker
      .locator('.os-choice-sheet-leading > .portfolio-link-icon')
      .first();
    await expect(globe).toBeVisible();
    await expect(globe).toHaveCSS('opacity', '0.55');
    await picker.getByRole('menuitem', { name: 'Website' }).click();
    const website = page.getByRole('dialog', { name: 'New link' });
    await expect(website).toBeVisible({ timeout: 15_000 });
    const fieldGlobe = website.locator(
      '.os-account-field-leading > .portfolio-link-icon'
    );
    await expect(fieldGlobe).toBeVisible();
    await expect(fieldGlobe).toHaveCSS('opacity', '0.55');
  });

  test('Save stays off until the draft changes', async ({ page }) => {
    await stubProfileEditor(page);
    await openEditor(page);
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    const save = editor.getByRole('button', { name: 'Save', exact: true });
    await expect(editor.locator('#profile-editor-name')).toBeVisible({
      timeout: 15_000,
    });
    await expect(save).toBeDisabled();
    await editor.locator('#profile-editor-name').fill('Alice Prime');
    await expect(save).toBeEnabled();
  });

  test('load failure shows retry guidance', async ({ page }) => {
    await page.route('**/api/profile/editor**', async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Could not load profile.' }),
      });
    });
    await openEditor(page);
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(
      editor.getByText('Check your connection and try again.')
    ).toBeVisible({ timeout: 15_000 });
    await expect(editor.getByRole('button', { name: 'Retry' })).toBeVisible();
  });

  test('About studio hides lead until film or stored lead', async ({ page }) => {
    await stubProfileEditor(page);
    await openEditor(page);
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor.locator('#profile-editor-name')).toBeVisible({
      timeout: 15_000,
    });
    await editor.getByRole('button', { name: 'About' }).click();
    const about = page.getByRole('dialog', { name: 'Edit about' });
    await expect(about).toBeVisible({ timeout: 15_000 });
    await expect(
      about.getByRole('button', { name: 'Add print', exact: true })
    ).toBeVisible();
    await expect(about.locator('#profile-about-editor-lead')).toHaveCount(0);
    await expect(
      about.getByRole('button', { name: 'Add film', exact: true })
    ).toHaveCount(0);
    await about.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(about).toHaveCount(0);
  });

  test('print-only About shows optional film guidance', async ({ page }) => {
    await stubProfileEditor(page, {
      photos: [
        {
          ref: 'https://example.com/print.jpg',
          url: 'https://example.com/print.jpg',
        },
      ],
    });
    await openEditor(page);
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor.locator('#profile-editor-name')).toBeVisible({
      timeout: 15_000,
    });
    await editor.getByRole('button', { name: 'About' }).click();
    const about = page.getByRole('dialog', { name: 'Edit about' });
    await expect(about).toBeVisible({ timeout: 15_000 });
    await expect(
      about.getByText('Print alone works', { exact: false })
    ).toBeVisible();
    await expect(
      about.getByRole('button', { name: 'Add film', exact: true })
    ).toHaveCount(1);
    await expect(about.locator('#profile-about-editor-lead')).toHaveCount(0);
  });

  test('one film still matches live — single tile, add below row', async ({
    page,
  }) => {
    await stubProfileEditor(page, {
      photos: [
        {
          ref: 'https://example.com/print.jpg',
          url: 'https://example.com/print.jpg',
        },
        {
          ref: 'https://example.com/film.jpg',
          url: 'https://example.com/film.jpg',
        },
      ],
    });
    await openEditor(page);
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor.locator('#profile-editor-name')).toBeVisible({
      timeout: 15_000,
    });
    await editor.getByRole('button', { name: 'About' }).click();
    const about = page.getByRole('dialog', { name: 'Edit about' });
    await expect(about).toBeVisible({ timeout: 15_000 });
    await expect(about.locator('.profile-about-edit-film')).toHaveAttribute(
      'data-count',
      '1'
    );
    await expect(about.locator('.profile-about-edit-film > li')).toHaveCount(1);
    await expect(about.locator('#profile-about-editor-lead')).toBeVisible();
    await expect(
      about.getByRole('button', { name: 'Add film', exact: true })
    ).toHaveCount(1);
    await expect(about.locator('.profile-about-edit-film-add')).toBeVisible();
  });

  test('discarding a dirty draft does not flash the loading skeleton', async ({
    page,
  }) => {
    await stubProfileEditor(page);
    await openEditor(page);
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor.locator('#profile-editor-name')).toBeVisible({
      timeout: 15_000,
    });
    await editor.locator('#profile-editor-name').fill('Alice Prime');
    await editor.getByRole('button', { name: 'Back', exact: true }).click();
    const discard = page.getByRole('dialog', { name: /Discard changes/i });
    await expect(discard).toBeVisible({ timeout: 15_000 });
    await discard.getByRole('button', { name: /^Discard$/ }).click();
    await expect(editor.getByLabel('Loading profile')).toHaveCount(0);
    await expect(editor).toBeHidden({ timeout: 15_000 });
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await expect(accountMenu).toBeVisible({ timeout: 15_000 });
  });

  test('clean back returns to the Account menu on home', async ({ page }) => {
    await stubProfileEditor(page);
    await openEditor(page);
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor.locator('#profile-editor-name')).toBeVisible({
      timeout: 15_000,
    });
    await editor.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(editor).toBeHidden({ timeout: 15_000 });
    await expect(page.getByRole('dialog', { name: 'Account' })).toBeVisible({
      timeout: 15_000,
    });
  });

  test('first profile shows Create on the footer', async ({ page }) => {
    await stubProfileEditor(page, { hasProfile: false });
    await openEditor(page);
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor.locator('#profile-editor-name')).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      editor.getByRole('button', { name: 'Create', exact: true })
    ).toBeVisible();
    await expect(
      editor.getByRole('button', { name: 'Save', exact: true })
    ).toHaveCount(0);
  });
});