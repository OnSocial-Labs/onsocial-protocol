import { expect, test, type Page } from '@playwright/test';
import { seedE2eWallet } from './helpers/collection-page';
import { e2ePaintAccountId } from './helpers/e2e-signers';
import { E2E_CHROME_TIMEOUT_MS, gotoApp } from './helpers';

const VIEWER = e2ePaintAccountId('alice.testnet');
const DAO_ID = 'adf-aureveil-278286663.sputnik-dao.near';

async function stubDaosHome(
  page: Page,
  peeks: Array<{
    proposalId: number;
    status: string;
    label: string;
    createdAt: string;
    open: boolean;
  }>
): Promise<void> {
  await page.route('**/api/governance/my-daos**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        accountId: VIEWER,
        daos: [
          {
            daoAccountId: DAO_ID,
            roleNames: ['council'],
            updatedAt: '2026-12-01T00:00:00.000Z',
            name: 'Aureveil',
          },
        ],
        indexedDaoAccountIds: [DAO_ID],
      }),
    });
  });

  await page.route('**/api/governance/proposal-peeks**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        daoAccountIds: [DAO_ID],
        limit: 24,
        peeks: peeks.map((peek) => ({
          daoAccountId: DAO_ID,
          daoName: 'Aureveil',
          proposalId: peek.proposalId,
          proposer: 'alice.testnet',
          label: peek.label,
          status: peek.status,
          createdAt: peek.createdAt,
          open: peek.open,
        })),
      }),
    });
  });
}

test.describe('DAOs Latest peeks', () => {
  test('shows newest proposals first, including a newer closed one', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eWallet(page, VIEWER);
    await stubDaosHome(page, [
      {
        proposalId: 168,
        status: 'Approved',
        label: 'Newest approved payout',
        createdAt: '2026-12-20T00:00:00.000Z',
        open: false,
      },
      {
        proposalId: 57,
        status: 'InProgress',
        label: 'Older open vote',
        createdAt: '2026-11-01T00:00:00.000Z',
        open: true,
      },
    ]);

    await gotoApp(page, '/daos');
    await expect(page.getByRole('heading', { name: 'DAOs' })).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    const latest = page.getByLabel('Latest proposals from your DAOs');
    await expect(latest).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const rows = latest.locator('.launcher-home-peek-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Newest approved payout');
    await expect(rows.nth(0)).toContainText('Approved');
    await expect(rows.nth(1)).toContainText('Older open vote');
    await expect(rows.nth(1)).toContainText('In review');
  });

  test('empty Latest says there are no proposals yet', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eWallet(page, VIEWER);
    await stubDaosHome(page, []);

    await gotoApp(page, '/daos');
    await expect(page.getByRole('heading', { name: 'DAOs' })).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(page.getByText('No proposals yet.')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(page.getByText('Nothing open right now.')).toHaveCount(0);
  });
});
