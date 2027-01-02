import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { E2E_CHROME_TIMEOUT_MS, gotoApp } from './helpers';
import { seedE2eWallet } from './helpers/collection-page';
import { COLLECTIBLES_VAULT_OWNER } from './helpers/collectibles-vault';
import { setE2eGraphGuild } from './helpers/e2e-graph';
import {
  GUILD_E2E_FEED_ROWS,
  GUILD_E2E_FEED_TEXT,
  GUILD_E2E_PATH,
  stubGuildPage,
} from './helpers/guild-page';

const OUT = process.env.E2E_WALKTHROUGH_DIR ?? '';

async function still(page: Page, name: string) {
  if (!OUT) return;
  fs.mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(350);
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  fs.copyFileSync(file, path.join('/opt/cursor/artifacts', `${name}.png`));
}

async function stubReads(page: Page) {
  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    if (raw.includes('scarces') || raw.includes('Scarces') || raw.includes('DeleteGuard')) {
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
    if (raw.includes('StorageOfferEvents')) {
      const body = JSON.parse(raw) as { variables?: { op?: string; author?: string; targetId?: string } };
      const op = body.variables?.op;
      const rows =
        op === 'share_storage'
          ? [
              {
                operation: 'share_storage',
                author: 'bob.testnet',
                targetId: COLLECTIBLES_VAULT_OWNER,
                poolId: '',
                maxBytes: '4096',
                extraData: JSON.stringify({ status: 'offered' }),
                blockHeight: 9,
              },
              {
                operation: 'share_storage',
                author: 'cara.testnet',
                targetId: COLLECTIBLES_VAULT_OWNER,
                poolId: '',
                maxBytes: '2048',
                extraData: JSON.stringify({ status: 'offered' }),
                blockHeight: 8,
              },
              {
                operation: 'share_storage',
                author: COLLECTIBLES_VAULT_OWNER,
                targetId: 'dave.testnet',
                poolId: '',
                maxBytes: '1024',
                extraData: JSON.stringify({ status: 'offered' }),
                blockHeight: 7,
              },
            ].filter((row) =>
              body.variables?.targetId
                ? row.targetId === body.variables.targetId
                : row.author === body.variables?.author
            )
          : [];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { storageUpdates: rows } }),
      });
      return;
    }
    await route.fallback();
  });
  await page.route('**/api/onapi/data/get**', async (route) => {
    const url = new URL(route.request().url());
    const keys = (url.searchParams.get('keys') ?? url.searchParams.get('key') ?? '')
      .split(',')
      .filter(Boolean);
    const entries = keys.map((key) => ({
      requested_key: key,
      full_key: key,
      deleted: false,
      corrupted: false,
      value: {
        pool_id: key.split('/')[0],
        max_bytes: 4096,
        offered_at: '1',
      },
    }));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(url.searchParams.get('key') ? entries[0] : entries),
    });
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

test.describe('follow-up stills', () => {
  test.skip(!OUT, 'stills only');

  for (const width of [390, 1280] as const) {
    test(`settled stills at ${width}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({
        width,
        height: width === 390 ? 844 : 800,
      });

      await seedE2eWallet(page, 'alice.testnet');
      await setE2eGraphGuild(page, 'owner');
      await stubGuildPage(page, {
        ownerId: 'alice.testnet',
        feedRows: GUILD_E2E_FEED_ROWS,
      });
      await stubReads(page);
      await gotoApp(page, GUILD_E2E_PATH);
      const post = page
        .locator('.home-feed-list article')
        .filter({ hasText: GUILD_E2E_FEED_TEXT })
        .first();
      await expect(post).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await post.getByRole('button', { name: 'More' }).click();
      await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
      await still(page, `after-${width}-guild-author-post-menu`);
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      await still(page, `after-${width}-guild-author-delete-confirm`);

      await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
      await stubGuildPage(page, {
        ownerId: COLLECTIBLES_VAULT_OWNER,
        feedRows: GUILD_E2E_FEED_ROWS,
      });
      await stubReads(page);
      await gotoApp(page, GUILD_E2E_PATH);
      await post.waitFor();
      await page
        .locator('.home-feed-list article')
        .filter({ hasText: GUILD_E2E_FEED_TEXT })
        .first()
        .getByRole('button', { name: 'More' })
        .click();
      await expect(
        page.getByRole('menuitem', { name: 'Remove from guild' })
      ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await still(page, `after-${width}-guild-moderator-post-menu`);
      await page.getByRole('menuitem', { name: 'Remove from guild' }).click();
      await still(page, `after-${width}-guild-moderator-remove-confirm`);

      await gotoApp(page, '/home');
      await page.getByRole('button', { name: /You, @/ }).click();
      await page.getByRole('button', { name: /^Storage/ }).click();
      await expect(page.getByText('OFFERS FOR YOU')).toBeVisible({
        timeout: E2E_CHROME_TIMEOUT_MS,
      });
      await still(page, `after-${width}-storage-sheet-2-offers`);

      await page.route('**/api/onapi/graph/query', async (route) => {
        const raw = route.request().postData() ?? '';
        if (raw.includes('StorageOfferEvents')) {
          const body = JSON.parse(raw) as {
            variables?: { op?: string; targetId?: string };
          };
          const rows =
            body.variables?.op === 'share_storage'
              ? [
                  {
                    operation: 'share_storage',
                    author: 'bob.testnet',
                    targetId: COLLECTIBLES_VAULT_OWNER,
                    poolId: '',
                    maxBytes: '4096',
                    extraData: JSON.stringify({ status: 'offered' }),
                    blockHeight: 9,
                  },
                  {
                    operation: 'share_storage',
                    author: COLLECTIBLES_VAULT_OWNER,
                    targetId: 'dave.testnet',
                    poolId: '',
                    maxBytes: '1024',
                    extraData: JSON.stringify({ status: 'offered' }),
                    blockHeight: 7,
                  },
                ].filter((row) =>
                  body.variables?.targetId
                    ? row.targetId === body.variables.targetId
                    : row.author ===
                      (body.variables as { author?: string } | undefined)?.author
                )
              : [];
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ data: { storageUpdates: rows } }),
          });
          return;
        }
        await route.fallback();
      });
      await gotoApp(page, '/home');
      await page.getByRole('button', { name: /You, @/ }).click();
      await page.getByRole('button', { name: /^Storage/ }).click();
      await expect(page.getByText('OFFERS FOR YOU')).toBeVisible();
      await still(page, `after-${width}-storage-sheet-1-offer`);

      await page.evaluate(() => {
        localStorage.removeItem('onsocial.e2e.mockSignerSuccess');
      });
      await page
        .getByRole('button', { name: 'Accept storage offer from bob.testnet' })
        .click();
      await expect(
        page.getByText("Couldn't accept this offer. Try again.")
      ).toBeVisible({ timeout: 8000 });
      await still(page, `after-${width}-storage-accept-failure`);

      await page.getByRole('button', { name: 'Share' }).click();
      await expect(page.getByText('Sent offers')).toBeVisible();
      await still(page, `after-${width}-sent-offers`);
      await page.evaluate(() => {
        localStorage.removeItem('onsocial.e2e.mockSignerSuccess');
      });
      await page.getByRole('button', { name: /Withdraw storage offer/ }).click();
      await expect(
        page.getByText(
          "Couldn't withdraw this offer. It may already have been accepted or declined."
        )
      ).toBeVisible({ timeout: 8000 });
      await still(page, `after-${width}-sent-offers-withdraw-failure`);

      await stubGuildPage(page, {
        ownerId: COLLECTIBLES_VAULT_OWNER,
        memberDriven: true,
      });
      await stubReads(page);
      await gotoApp(page, GUILD_E2E_PATH);
      await page.getByRole('button', { name: 'Guild settings' }).click();
      await page
        .getByRole('dialog', { name: 'Settings' })
        .getByRole('button', { name: /Guild storage/ })
        .click();
      const storage = page.getByRole('dialog', { name: 'Guild storage' });
      await storage.getByRole('button', { name: /^(Set|Edit)$/ }).click();
      await expect(
        storage.getByRole('button', { name: 'Propose default' })
      ).toBeVisible();
      await still(page, `after-${width}-member-driven-default-editor`);
      await storage.getByRole('button', { name: 'Cancel' }).click();
      await page.route('**/api/storage/group-grants**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            grants: [
              { accountId: 'bob.testnet', maxBytes: 4096, usedBytes: 0 },
            ],
            defaultQuota: null,
          }),
        });
      });
      await gotoApp(page, GUILD_E2E_PATH);
      await page.getByRole('button', { name: 'Guild settings' }).click();
      await page
        .getByRole('dialog', { name: 'Settings' })
        .getByRole('button', { name: /Guild storage/ })
        .click();
      await expect(page.getByText('Propose removal')).toBeVisible({
        timeout: E2E_CHROME_TIMEOUT_MS,
      });
      await still(page, `after-${width}-member-driven-granted-to`);

      await page
        .getByRole('dialog', { name: 'Guild storage' })
        .getByRole('button', { name: 'Add storage for members' })
        .click();
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      const fields = page.getByPlaceholder('account.testnet');
      await fields.nth(0).fill('dave.testnet');
      await fields.nth(1).fill('erin.testnet');
      await still(page, `after-${width}-member-driven-composer-2-members`);

      await page.route('**/api/onapi/data/proposals**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: 'p-quota',
              sequence_number: 1,
              title: 'Group update',
              description: '',
              type: 'group_update_group_sponsor_quota_set',
              proposer: COLLECTIBLES_VAULT_OWNER,
              data: {
                GroupUpdate: {
                  changes: {
                    update_type: 'group_sponsor_quota_set',
                    target_id: 'bob.testnet',
                    enabled: true,
                    allowance_max_bytes: 4096,
                    daily_refill_bytes: 0,
                  },
                },
              },
              created_at: '1',
              status: 'active',
              voting_config: {
                participation_quorum_bps: 5100,
                majority_threshold_bps: 5001,
                voting_period: '604800000000000',
              },
            },
            {
              id: 'p-default',
              sequence_number: 2,
              title: 'Group update',
              description: '',
              type: 'group_update_group_sponsor_default_set',
              proposer: COLLECTIBLES_VAULT_OWNER,
              data: {
                GroupUpdate: {
                  changes: {
                    update_type: 'group_sponsor_default_set',
                    enabled: true,
                    allowance_max_bytes: 4096,
                    daily_refill_bytes: 0,
                  },
                },
              },
              created_at: '1',
              status: 'active',
              voting_config: {
                participation_quorum_bps: 5100,
                majority_threshold_bps: 5001,
                voting_period: '604800000000000',
              },
            },
          ]),
        });
      });
      await gotoApp(page, `${GUILD_E2E_PATH}?sheet=proposals`);
      await expect(page.getByText('Add 4.1 KB of guild storage')).toBeVisible({
        timeout: E2E_CHROME_TIMEOUT_MS,
      });
      await expect(page.getByText('Set default storage to 4.1 KB')).toBeVisible();
      await still(page, `after-${width}-sponsor-proposal-cards`);

      await stubGuildPage(page, { ownerId: COLLECTIBLES_VAULT_OWNER });
      await stubReads(page);
      await gotoApp(page, GUILD_E2E_PATH);
      await page.getByRole('button', { name: 'Guild settings' }).click();
      await page
        .getByRole('dialog', { name: 'Settings' })
        .getByRole('button', { name: /Guild storage/ })
        .click();
      await expect(
        page.getByRole('dialog', { name: 'Guild storage' })
      ).toBeVisible();
      await still(page, `after-${width}-owner-run-guild-storage-sheet`);
    });
  }
});
