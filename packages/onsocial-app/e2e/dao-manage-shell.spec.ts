import { expect, test, type Page, type Route } from '@playwright/test';
import {
  clickPortaledSheetControl,
  expectGlassSheetVisible,
  expectPortfolioIdentityOrSkip,
  gotoApp,
  waitForPortfolioClientReady,
} from './helpers';
import { seedE2eWallet } from './helpers/collection-page';
import { COLLECTIBLES_VAULT_OWNER } from './helpers/collectibles-vault';

function nearViewResult(value: unknown) {
  const bytes = Array.from(Buffer.from(JSON.stringify(value), 'utf8'));
  return {
    jsonrpc: '2.0',
    id: 'onsocial-bff',
    result: { result: bytes },
  };
}

/** Propose lists kinds from the feed policy, not the browser `get_policy` stub. */
const COUNCIL_DAO_POLICY = {
  proposal_period: String(30n * 24n * 60n * 60n * 1_000_000_000n),
  proposal_bond: '0',
  default_vote_policy: {
    quorum: '0',
    threshold: [1, 2] as [number, number],
    weight_kind: 'RoleWeight',
  },
  roles: [
    {
      name: 'council',
      kind: { Group: [COLLECTIBLES_VAULT_OWNER] },
      permissions: [
        '*:VoteApprove',
        '*:VoteReject',
        '*:VoteRemove',
        '*:AddProposal',
      ],
    },
  ],
};

/** Feed `daoPolicy` can be null when the backend `get_policy` view fails. */
async function stubGovernanceFeedPolicy(page: Page) {
  await page.route('**/api/governance?*', async (route: Route) => {
    const url = new URL(route.request().url());
    if (
      url.pathname !== '/api/governance' ||
      url.searchParams.get('daoAccountId') !== DAO_ACCOUNT
    ) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        scope: url.searchParams.get('scope') ?? 'protocol',
        daoAccountId: DAO_ACCOUNT,
        syncing: false,
        daoPolicy: COUNCIL_DAO_POLICY,
        applications: [],
      }),
    });
  });
}

async function stubDaoCouncilPropose(page: Page) {
  await page.route('**/api/near/rpc', async (route: Route) => {
    let method = '';
    let accountId = '';
    try {
      const body = route.request().postDataJSON() as {
        params?: { method_name?: string; account_id?: string };
      };
      method = body.params?.method_name ?? '';
      accountId = body.params?.account_id ?? '';
    } catch {
      await route.continue();
      return;
    }
    if (accountId !== DAO_ACCOUNT) {
      await route.continue();
      return;
    }
    if (method === 'get_staking_contract') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          nearViewResult('staking-governance.onsocial.testnet')
        ),
      });
      return;
    }
    if (method === 'get_policy') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(nearViewResult(COUNCIL_DAO_POLICY)),
      });
      return;
    }
    await route.continue();
  });
}

async function stubProposeChainReads(
  page: Page,
  opts?: { boostStatus?: number }
) {
  await page.route('**/api/governance/dao/boost-infra**', async (route) => {
    const status = opts?.boostStatus ?? 200;
    await route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(
        status === 200
          ? {
              context: {
                contractId: 'boost.onsocial.testnet',
                infraPoolYocto: '1',
                ownerId: DAO_ACCOUNT,
                infraWithdrawAuthority: DAO_ACCOUNT,
                treasuryDaoAccountId: 'treasury.onsocial.testnet',
                defaultReceiverId: 'treasury.onsocial.testnet',
                canWithdrawBoostInfra: true,
                canSetBoostInfraAuthority: true,
              },
            }
          : {
              error: 'Boost infra context unavailable',
              context: null,
            }
      ),
    });
  });
  await page.route('**/api/governance/dao/assets**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        assets: [
          {
            tokenId: '',
            symbol: 'NEAR',
            name: 'NEAR',
            icon: null,
            decimals: 24,
            balanceSmallest: '1',
          },
        ],
      }),
    });
  });
  await page.route(
    '**/api/governance/dao/managed-contracts**',
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ contracts: [] }),
      });
    }
  );
  await page.route(
    '**/api/governance/dao/social-spend-treasury**',
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ context: null }),
      });
    }
  );
}

/** Settles the Manage stake-path check as a SOCIAL member path. */
async function stubConfirmedSocialStakePath(page: Page) {
  await page.route('**/api/near/rpc', async (route: Route) => {
    let method = '';
    let accountId = '';
    try {
      const body = route.request().postDataJSON() as {
        params?: { method_name?: string; account_id?: string };
      };
      method = body.params?.method_name ?? '';
      accountId = body.params?.account_id ?? '';
    } catch {
      await route.continue();
      return;
    }
    if (accountId !== DAO_ACCOUNT) {
      await route.continue();
      return;
    }
    if (method === 'get_staking_contract') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          nearViewResult('staking-governance.onsocial.testnet')
        ),
      });
      return;
    }
    if (method === 'get_policy') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          nearViewResult({
            roles: [
              {
                name: 'delegated_proposers',
                kind: { Member: '1000' },
                permissions: ['*:AddProposal'],
              },
            ],
          })
        ),
      });
      return;
    }
    await route.continue();
  });
}

const DAO_ACCOUNT =
  process.env.E2E_DAO_ACCOUNT ?? 'governance.onsocial.testnet';
const daoPath = `/@${DAO_ACCOUNT}`;

test.describe('DAO manage shell', () => {
  test('face chips open Manage with visitor tools', async ({ page }) => {
    await stubConfirmedSocialStakePath(page);
    await gotoApp(page, daoPath);
    await expectPortfolioIdentityOrSkip(page, DAO_ACCOUNT);
    await waitForPortfolioClientReady(page);

    const tools = page.getByRole('navigation', { name: 'DAO tools' });
    await expect(tools.getByRole('button', { name: 'Proposals' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(tools.getByRole('button', { name: 'Members' })).toBeVisible();
    await expect(tools.getByRole('button', { name: 'Treasury' })).toBeVisible();
    const manageButton = tools.getByRole('button', { name: 'Manage' });
    await expect(manageButton).toHaveAttribute('aria-expanded', 'false');

    await manageButton.click();
    await expect(manageButton).toHaveAttribute('aria-expanded', 'true');
    await expectGlassSheetVisible(page);
    const manageDialog = page.getByRole('dialog', { name: 'Manage' });
    await expect(manageDialog).toBeVisible();
    await expect(manageDialog).toHaveClass(/os-choice-sheet-panel/);
    await expect(manageDialog).toHaveClass(/os-sheet-cap-short/);
    await expect(
      manageDialog.getByRole('heading', { name: 'Manage' })
    ).toBeVisible();
    await expect(
      manageDialog.getByRole('menuitem', { name: /Propose/ })
    ).toHaveCount(0);
    await expect(
      manageDialog.getByRole('menuitem', { name: /Stake/ })
    ).toBeVisible({
      timeout: 30_000,
    });
    // Settings is council-only (canPropose) — visitors keep Info.
    await expect(
      manageDialog.getByRole('menuitem', { name: /Settings/ })
    ).toHaveCount(0);
    await expect(
      manageDialog.getByRole('menuitem', { name: /Info/ })
    ).toBeVisible();
    await expect(
      manageDialog.getByRole('menuitem', { name: /Edit profile/ })
    ).toHaveCount(0);

    await clickPortaledSheetControl(
      page,
      manageDialog.getByRole('button', { name: 'Close', exact: true })
    );
    await expect(manageButton).toHaveAttribute('aria-expanded', 'false');
  });

  test('Propose still lists Signal, Transfer, and membership when boost-infra returns 502', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await stubDaoCouncilPropose(page);
    await stubGovernanceFeedPolicy(page);
    await stubProposeChainReads(page, { boostStatus: 502 });
    await gotoApp(page, daoPath);
    await expect(
      page.getByRole('main').locator('.portfolio-identity').first()
    ).toBeVisible({ timeout: 30_000 });
    await waitForPortfolioClientReady(page);

    await page.getByRole('button', { name: 'Manage' }).click();
    const manageDialog = page.getByRole('dialog', { name: 'Manage' });
    await expect(manageDialog).toBeVisible();
    await manageDialog
      .getByRole('menuitem', { name: 'Propose Create a governance' })
      .click();

    const propose = page.getByRole('dialog', { name: 'Propose' });
    await expect(propose).toBeVisible({ timeout: 30_000 });
    await expect(
      propose.getByText(
        'Could not verify proposal eligibility. Close and try again.'
      )
    ).toHaveCount(0);
    await expect(propose.getByRole('menuitem', { name: /Signal/ })).toBeVisible(
      {
        timeout: 30_000,
      }
    );
    await expect(
      propose.getByRole('menuitem', { name: /Transfer/ })
    ).toBeVisible();
    await expect(
      propose.getByRole('menuitem', { name: /Join role/ })
    ).toBeVisible();
    await expect(
      propose.getByRole('menuitem', { name: /Withdraw boost/ })
    ).toHaveCount(0);
    await expect(
      propose.getByRole('menuitem', { name: /Boost authority/ })
    ).toHaveCount(0);
  });

  test('visitor Manage hides Propose until the wallet can propose', async ({
    page,
  }) => {
    await gotoApp(page, daoPath);
    await expectPortfolioIdentityOrSkip(page, DAO_ACCOUNT);
    await waitForPortfolioClientReady(page);

    await page.getByRole('button', { name: 'Manage' }).click();
    const manageDialog = page.getByRole('dialog', { name: 'Manage' });
    await expect(manageDialog).toBeVisible();
    await expect(
      manageDialog.getByRole('menuitem', { name: /Propose/ })
    ).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Propose' })).toHaveCount(0);
    await expect(page.getByText('Connect a wallet to propose.')).toHaveCount(0);
  });

  test('Manage Info opens the policy snapshot', async ({ page }) => {
    await gotoApp(page, daoPath);
    await expectPortfolioIdentityOrSkip(page, DAO_ACCOUNT);
    await waitForPortfolioClientReady(page);

    await page.getByRole('button', { name: 'Manage' }).click();
    await page.getByRole('menuitem', { name: /Info/ }).click();
    const info = page.getByRole('dialog', { name: 'Info' });
    await expect(info).toBeVisible({ timeout: 30_000 });
    await expect(info).toHaveAttribute('data-sizing', 'hug');
    await expect(info.getByText('On-chain policy for this DAO.')).toBeVisible();
    await expect(
      info.getByText('Connect a wallet to see your position.')
    ).toBeVisible({ timeout: 30_000 });
  });

  test('family kind deep-link opens Proposals', async ({ page }) => {
    await gotoApp(page, `${daoPath}?kind=boost`);
    await expectPortfolioIdentityOrSkip(page, DAO_ACCOUNT);
    await waitForPortfolioClientReady(page);

    await expect(
      page.getByRole('navigation', { name: 'DAO tools' }).getByRole('button', {
        name: 'Proposals',
      })
    ).toHaveAttribute('aria-expanded', 'true', { timeout: 30_000 });
    await expect(
      page.getByRole('textbox', { name: 'Search proposals' })
    ).toBeVisible({ timeout: 30_000 });
  });

  test('long purpose face ellipsis opens a bio hug, not About', async ({
    page,
  }) => {
    await gotoApp(page, daoPath);
    await expectPortfolioIdentityOrSkip(page, DAO_ACCOUNT);
    await waitForPortfolioClientReady(page);

    const identity = page
      .getByRole('main')
      .locator('.portfolio-identity')
      .first();
    await expect(
      identity.getByRole('link', { name: 'About', exact: true })
    ).toHaveCount(0);

    const expand = identity.getByRole('button', { name: 'Read full bio' });
    await expect(expand).toBeVisible({ timeout: 30_000 });
    await expand.getByText(/OnSocial exists to give every user/).click();
    await expectGlassSheetVisible(page);

    const bio = page.getByRole('dialog').filter({
      has: page.getByRole('button', { name: 'Close bio' }),
    });
    await expect(bio).toBeVisible();
    await expect(bio).toHaveAttribute('data-sizing', 'hug');
    await expect(bio).not.toHaveAttribute('data-surface', 'page');
    await expect(
      bio.getByText(/The DAO exists only to protect these principles/)
    ).toBeVisible();
    await expect(
      bio.locator('.portfolio-bio--full .portfolio-about-bio').first()
    ).toHaveCSS('text-align', 'center');
    await expect(page).not.toHaveURL(/\/about(?:\/|$|\?)/);

    const close = bio.getByRole('button', { name: 'Close bio' });
    // Close is portaled into the horizontal face pager — see clickPortaledSheetControl.
    await clickPortaledSheetControl(page, close);
    await expect(bio).toHaveCount(0, { timeout: 10_000 });
    await expect(page).toHaveURL((url) => url.pathname === `/@${DAO_ACCOUNT}`);
    await expect(
      page.getByRole('button', { name: 'Back', exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('tab', { name: 'Governance', selected: true })
    ).toBeVisible();
    await expect(expand).toBeVisible();
  });

  test('Members and Treasury open as hug drawers, not pages or slide-overs', async ({
    page,
  }) => {
    await gotoApp(page, daoPath);
    await expectPortfolioIdentityOrSkip(page, DAO_ACCOUNT);
    await waitForPortfolioClientReady(page);

    const tools = page.getByRole('navigation', { name: 'DAO tools' });
    await tools.getByRole('button', { name: 'Members' }).click();
    await expectGlassSheetVisible(page);
    const membersSheet = page.locator(
      '.glass-sheet-root.is-visible .dao-org-hug'
    );
    await expect(membersSheet).toBeVisible({ timeout: 30_000 });
    await expect(membersSheet).toHaveAttribute('data-sizing', 'hug');
    await expect(membersSheet).toHaveAttribute('data-surface', 'glass');
    await expect(page.locator('.glass-sheet-root.is-visible')).toHaveAttribute(
      'data-presentation',
      'enter'
    );
    await expect(page.locator('.glass-sheet-root.is-visible')).toHaveAttribute(
      'data-stack-op',
      'present'
    );
    const membersDialog = page.getByRole('dialog', { name: 'Members' });
    await expect(membersDialog).toBeVisible();
    // Backdrop + header share this aria-label; only the header lives in the dialog.
    const membersClose = membersDialog.getByRole('button', {
      name: 'Close members',
    });
    await expect(membersClose).toBeVisible();
    await expect(membersSheet.locator('.os-app-screen--embedded')).toHaveCount(
      0
    );
    await expect(page.locator('.os-page-sheet-panel.dao-org-hug')).toHaveCount(
      0
    );
    await expect(page.locator('.dao-members-slide')).toHaveCount(0);
    await expect(page.locator('[data-os-slide-over="true"]')).toHaveCount(0);

    await clickPortaledSheetControl(page, membersClose);
    await expect(membersSheet).toHaveCount(0, { timeout: 10_000 });

    await tools.getByRole('button', { name: 'Treasury' }).click();
    await expectGlassSheetVisible(page);
    const treasurySheet = page.locator(
      '.glass-sheet-root.is-visible .dao-org-hug'
    );
    await expect(treasurySheet).toBeVisible({ timeout: 30_000 });
    await expect(treasurySheet).toHaveAttribute('data-sizing', 'hug');
    await expect(treasurySheet).toHaveAttribute('data-surface', 'glass');
    const treasuryDialog = page.getByRole('dialog', { name: 'Treasury' });
    await expect(treasuryDialog).toBeVisible();
    await expect(
      treasuryDialog.getByRole('button', { name: 'Close treasury' })
    ).toBeVisible();
    await expect(treasurySheet.locator('.os-app-screen--embedded')).toHaveCount(
      0
    );
    await expect(page.locator('.dao-treasury-slide')).toHaveCount(0);
    await expect(page.locator('[data-os-slide-over="true"]')).toHaveCount(0);
  });
});
