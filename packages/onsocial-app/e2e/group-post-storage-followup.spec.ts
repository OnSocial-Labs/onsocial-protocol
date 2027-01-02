import { expect, test, type Page } from '@playwright/test';
import { E2E_CHROME_TIMEOUT_MS, gotoApp } from './helpers';
import { seedE2eWallet } from './helpers/collection-page';
import { COLLECTIBLES_VAULT_OWNER } from './helpers/collectibles-vault';
import { setE2eGraphGuild } from './helpers/e2e-graph';
import {
  GUILD_E2E_FEED_ROWS,
  GUILD_E2E_FEED_TEXT,
  GUILD_E2E_PATH,
  GUILD_E2E_TITLE,
  stubGuildPage,
} from './helpers/guild-page';

async function stubDeleteReads(page: Page) {
  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    if (
      raw.includes('scarces') ||
      raw.includes('Scarces') ||
      raw.includes('DeleteGuard')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            scarcesEvents: [],
            scarcesTokensCurrent: [],
            scarcesCollectionsCurrent: [],
            scarcesActiveListings: [],
            dataUpdates: [],
          },
        }),
      });
      return;
    }
    await route.fallback();
  });
  await page.route('**/api/onapi/data/group-pool**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        storage_balance: '1000000000000000000000000',
        used_bytes: 0,
        shared_bytes: 0,
        available_bytes: 100000,
        total_capacity_bytes: 100000,
      }),
    });
  });
}

async function openGuildPostMenu(page: Page) {
  const post = page
    .locator('.home-feed-list article')
    .filter({ hasText: GUILD_E2E_FEED_TEXT })
    .first();
  await expect(post).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  await post.getByRole('button', { name: 'More' }).click();
}

test.describe('group post delete and storage offers', () => {
  test('author sees Delete on their guild post', async ({ page }) => {
    await seedE2eWallet(page, 'alice.testnet');
    await setE2eGraphGuild(page, 'owner');
    await stubGuildPage(page, {
      ownerId: 'alice.testnet',
      feedRows: GUILD_E2E_FEED_ROWS,
    });
    await stubDeleteReads(page);
    await gotoApp(page, GUILD_E2E_PATH);
    await expect(
      page.getByRole('heading', { name: GUILD_E2E_TITLE }).first()
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await openGuildPostMenu(page);
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(
      page.getByText('This removes the post from the guild, feeds and profiles.')
    ).toBeVisible();
  });

  test('moderator sees Remove from guild under Copy link', async ({ page }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await setE2eGraphGuild(page, 'owner');
    await stubGuildPage(page, {
      ownerId: COLLECTIBLES_VAULT_OWNER,
      feedRows: GUILD_E2E_FEED_ROWS,
    });
    await stubDeleteReads(page);
    await page.route('**/data/has-group-moderate**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: 'true',
      });
    });
    await gotoApp(page, GUILD_E2E_PATH);
    await openGuildPostMenu(page);
    const remove = page.getByRole('menuitem', { name: 'Remove from guild' });
    await expect(remove).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await remove.click();
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeVisible();
  });

  test('member-driven guild storage proposes instead of saving', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await setE2eGraphGuild(page, 'owner');
    await stubGuildPage(page, {
      ownerId: COLLECTIBLES_VAULT_OWNER,
      memberDriven: true,
    });
    await stubDeleteReads(page);
    await gotoApp(page, GUILD_E2E_PATH);
    await page.getByRole('button', { name: 'Guild settings' }).click();
    await page
      .getByRole('dialog', { name: 'Settings' })
      .getByRole('button', { name: /Guild storage/ })
      .click();
    const storage = page.getByRole('dialog', { name: 'Guild storage' });
    await expect(storage).toBeVisible();
    await storage.getByRole('button', { name: /^(Set|Edit)$/ }).click();
    await expect(
      storage.getByRole('button', { name: 'Propose default' })
    ).toBeVisible();
    await expect(storage.getByRole('button', { name: 'Save default' })).toHaveCount(
      0
    );
  });

  test('owner-run guild storage keeps Save default', async ({ page }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await setE2eGraphGuild(page, 'owner');
    await stubGuildPage(page, { ownerId: COLLECTIBLES_VAULT_OWNER });
    await stubDeleteReads(page);
    await gotoApp(page, GUILD_E2E_PATH);
    await page.getByRole('button', { name: 'Guild settings' }).click();
    await page
      .getByRole('dialog', { name: 'Settings' })
      .getByRole('button', { name: /Guild storage/ })
      .click();
    const storage = page.getByRole('dialog', { name: 'Guild storage' });
    await storage.getByRole('button', { name: /^(Set|Edit)$/ }).click();
    await expect(
      storage.getByRole('button', { name: 'Save default' })
    ).toBeVisible();
  });
});
