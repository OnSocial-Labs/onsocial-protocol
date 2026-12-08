import { expect, test, type Page } from '@playwright/test';
import {
  clearComposerThreadDrafts,
  openHomePostComposer,
} from './helpers/compose-thread';
import { dismissNextDevOverlay, E2E_CHROME_TIMEOUT_MS } from './helpers';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';

const DRAFT = 'Craft fan exclusive chrome draft';

async function openCraftFan(page: Page) {
  await clearComposerThreadDrafts(page);
  await seedE2eMockSigner(page);
  await openHomePostComposer(page);
  await dismissNextDevOverlay(page);
  const field = page.getByRole('textbox', { name: 'Share something…' });
  await field.fill(DRAFT);
  const craft = page.getByRole('button', {
    name: 'Tighten, Sharpen, or Clarify',
  });
  await expect(craft).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  await craft.click();
  await expect(page.getByRole('menu', { name: 'Craft' })).toBeVisible();
}

test.describe('compose craft fan', () => {
  test('fan open hides tools and count; plate has no gaps', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCraftFan(page);

    const fan = page.getByRole('menu', { name: 'Craft' });
    await expect(fan.getByRole('menuitem', { name: 'Clarify' })).toBeVisible();
    await expect(fan.getByRole('menuitem', { name: 'Sharpen' })).toBeVisible();
    await expect(fan.getByRole('menuitem', { name: 'Tighten' })).toBeVisible();

    const tools = page.getByRole('group', {
      name: 'Add to post',
      includeHidden: true,
    });
    await expect(tools).toHaveCSS('visibility', 'hidden');
    await expect(tools).toHaveCSS('opacity', '0');

    const count = page.locator('.guild-composer-char-count');
    await expect(count).toHaveCSS('visibility', 'hidden');
    await expect(count).toHaveCSS('opacity', '0');

    await expect(
      page.getByRole('button', { name: 'Post', exact: true })
    ).toBeDisabled();

    await expect(fan).toHaveCSS('background-color', /rgb/);
    const gap = await fan.evaluate((node) => getComputedStyle(node).gap);
    expect(gap === '0px' || gap === 'normal').toBe(true);
  });

  test('Post stays inactive while craft is pending', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/onapi/summaries/tighten', async (route) => {
      await gate;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ text: `${DRAFT} polished` }),
      });
    });

    await openCraftFan(page);
    await page.getByRole('menuitem', { name: 'Tighten' }).click();

    const post = page.getByRole('button', { name: 'Post', exact: true });
    await expect(post).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Tightening' })
    ).toBeDisabled();

    release?.();
    await expect(post).toBeEnabled({ timeout: E2E_CHROME_TIMEOUT_MS });
  });
});
