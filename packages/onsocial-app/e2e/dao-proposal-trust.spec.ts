import { expect, test, type Page, type Route } from '@playwright/test';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import { E2E_VAULT_OWNER } from '../src/lib/e2e-graph-stubs';
import { gotoApp, waitForPortfolioClientReady } from './helpers';
import { PROPOSAL_STATUS_CHANGED_MESSAGE } from '../src/features/protocol/protocol-proposal-trust';

const DAO = 'governance.onsocial.testnet';
const VIEWER = E2E_VAULT_OWNER;
const PROPOSAL_ID = 7;
const SUBMITTED_MS = Date.now();
const SUBMITTED_NS = String(BigInt(SUBMITTED_MS) * 1_000_000n);
const CREATED_AT = new Date(SUBMITTED_MS).toISOString();

function nearViewResult(value: unknown) {
  const bytes = Array.from(Buffer.from(JSON.stringify(value), 'utf8'));
  return {
    jsonrpc: '2.0',
    id: 'onsocial-bff',
    result: { result: bytes },
  };
}

function proposalBody(status: 'InProgress' | 'Approved') {
  return {
    success: true,
    daoAccountId: DAO,
    proposalId: PROPOSAL_ID,
    live: true,
    proposal: {
      id: PROPOSAL_ID,
      proposer: 'alice.testnet',
      description: 'Signal the trust path',
      kind: { Vote: null },
      status,
      vote_counts: { council: ['0', '0', '0'] },
      votes: {},
      submission_time: SUBMITTED_NS,
    },
    daoPolicy: null,
  };
}

function feedBody() {
  return {
    success: true,
    daoAccountId: DAO,
    syncing: false,
    daoPolicy: {
      proposal_period: String(30n * 24n * 60n * 60n * 1_000_000_000n),
      proposal_bond: '0',
      default_vote_policy: {
        quorum: '0',
        threshold: [1, 2],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'council',
          kind: { Group: [VIEWER] },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:VoteRemove'],
        },
      ],
    },
    applications: [
      {
        app_id: `protocol-proposal-${PROPOSAL_ID}`,
        label: 'Signal the trust path',
        status: 'proposal_submitted',
        description: 'Signal the trust path',
        created_at: CREATED_AT,
        governance_scope: 'protocol',
        protocol_kind: 'signaling',
        protocol_subject: 'Signal',
        protocol_target_account: DAO,
        protocol_target_method: 'vote',
        governance_proposal: {
          proposal_id: PROPOSAL_ID,
          status: 'InProgress',
          proposer: 'alice.testnet',
          description: 'Signal the trust path',
          dao_account: DAO,
          tx_hash: null,
          submitted_at: SUBMITTED_NS,
          kind: { Vote: null },
          snapshot: {
            id: PROPOSAL_ID,
            proposer: 'alice.testnet',
            description: 'Signal the trust path',
            kind: { Vote: null },
            status: 'InProgress',
            vote_counts: { council: ['0', '0', '0'] },
            votes: {},
            submission_time: SUBMITTED_NS,
          },
        },
      },
    ],
  };
}

/** Portfolio identity views. Other accounts keep the BFF. */
async function stubDaoIdentity(page: Page) {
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
    if (accountId !== DAO) {
      await route.continue();
      return;
    }
    if (method === 'get_config') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          nearViewResult({
            name: 'OnSocial Governance',
            purpose: 'Signal the trust path',
            metadata: '',
          })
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
            proposal_period: String(30n * 24n * 60n * 60n * 1_000_000_000n),
            proposal_bond: '0',
            roles: [
              {
                name: 'council',
                kind: { Group: [VIEWER] },
                permissions: ['*:VoteApprove', '*:VoteReject', '*:VoteRemove'],
              },
            ],
          })
        ),
      });
      return;
    }
    if (method === 'get_staking_contract') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(nearViewResult('')),
      });
      return;
    }
    if (method === 'delegation_balance_of') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(nearViewResult('0')),
      });
      return;
    }
    await route.continue();
  });
}

async function stubGovernance(
  page: Page,
  phase: { vote: boolean },
  liveHits: string[]
) {
  await page.route('**/api/governance/proposal**', async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('live') === 'true') {
      liveHits.push(url.search);
    }
    const status = phase.vote ? 'Approved' : 'InProgress';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(proposalBody(status)),
    });
  });

  await page.route('**/api/governance?*', async (route: Route) => {
    const url = new URL(route.request().url());
    if (
      url.pathname.endsWith('/proposal') ||
      url.pathname.includes('/proposal')
    ) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(feedBody()),
    });
  });
}

test.describe('DAO proposal trust', () => {
  test('detail open and vote re-read live status; on-chain links the DAO', async ({
    page,
  }) => {
    const liveHits: string[] = [];
    const phase = { vote: false };
    await seedE2eMockSigner(page, VIEWER);
    await stubDaoIdentity(page);
    await stubGovernance(page, phase, liveHits);

    await gotoApp(page, `/@${DAO}`);
    const identity = page
      .getByRole('main')
      .locator('.portfolio-identity')
      .first();
    await expect(identity).toBeVisible({ timeout: 30_000 });
    await waitForPortfolioClientReady(page);

    const tools = page.getByRole('navigation', { name: 'DAO tools' });
    await tools.getByRole('button', { name: 'Proposals' }).click();
    await expect(
      page.getByRole('textbox', { name: 'Search proposals' })
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Signal the trust path').first()).toBeVisible({
      timeout: 30_000,
    });
    const proposalLink = page.getByRole('link', { name: 'View proposal #7' });
    await expect(proposalLink).toBeVisible();
    await proposalLink.click();

    await expect
      .poll(() => liveHits.length, { timeout: 15_000 })
      .toBeGreaterThan(0);

    await page.getByRole('button', { name: 'On-chain' }).click();
    const onChain = page.getByRole('dialog', { name: /Proposal #7|On-chain/ });
    await expect(onChain).toBeVisible();
    const daoLink = onChain.getByRole('link', { name: 'View on Nearblocks' });
    await expect(daoLink).toHaveAttribute(
      'href',
      new RegExp(`/address/${DAO.replace(/\./g, '\\.')}`)
    );
    await expect(
      onChain.getByRole('link', { name: 'View transaction' })
    ).toHaveCount(0);
    await onChain
      .getByRole('button', { name: 'Close on-chain details' })
      .click();
    await expect(onChain).toBeHidden();

    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Vote', exact: true })
      .click();
    const actions = page.getByRole('dialog', { name: 'Vote' });
    phase.vote = true;
    const hitsBeforeApprove = liveHits.length;
    await actions.getByRole('button', { name: 'Approve' }).click();

    await expect(page.getByText(PROPOSAL_STATUS_CHANGED_MESSAGE)).toBeVisible({
      timeout: 15_000,
    });
    await expect.poll(() => liveHits.length).toBeGreaterThan(hitsBeforeApprove);
    const calls = await page.evaluate(
      () => window.__onsocialE2eSignerCalls?.length ?? 0
    );
    expect(calls).toBe(0);
  });
});
