import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/app-config', () => ({
  SOCIAL_SPEND_CONTRACT: 'social-spend.onsocial.testnet',
}));

import {
  DAO_CLAIM_SUPPORT_CALL_GAS,
  buildDaoClaimSupportProposalPayload,
} from './dao-claim-support';

describe('buildDaoClaimSupportProposalPayload', () => {
  it('builds a full-pot claim Call to social-spend', () => {
    const payload = buildDaoClaimSupportProposalPayload({
      daoLabel: 'OnSocial Governance',
    });

    expect(payload.proposal.description).toContain('Claim unclaimed Support');
    expect(payload.proposal.description).toContain('OnSocial Governance');
    const kind = payload.proposal.kind as {
      FunctionCall: {
        receiver_id: string;
        actions: Array<{
          method_name: string;
          args: string;
          deposit: string;
          gas: string;
        }>;
      };
    };
    expect(kind.FunctionCall.receiver_id).toBe('social-spend.onsocial.testnet');
    expect(kind.FunctionCall.actions[0]?.method_name).toBe(
      'claim_target_balance'
    );
    expect(kind.FunctionCall.actions[0]?.deposit).toBe('0');
    expect(kind.FunctionCall.actions[0]?.gas).toBe(DAO_CLAIM_SUPPORT_CALL_GAS);

    const decoded = JSON.parse(
      Buffer.from(kind.FunctionCall.actions[0]!.args, 'base64').toString('utf8')
    ) as Record<string, unknown>;
    expect(decoded).toEqual({});
  });

  it('includes amount when partial claim is requested', () => {
    const payload = buildDaoClaimSupportProposalPayload({
      amountYocto: '1000000000000000000000000',
      amountLabel: '1 SOCIAL',
    });
    expect(payload.proposal.description).toContain('1 SOCIAL');
    const kind = payload.proposal.kind as {
      FunctionCall: { actions: Array<{ args: string }> };
    };
    const decoded = JSON.parse(
      Buffer.from(kind.FunctionCall.actions[0]!.args, 'base64').toString('utf8')
    ) as { amount?: string };
    expect(decoded.amount).toBe('1000000000000000000000000');
  });
});

describe('DAO support pot UX contract', () => {
  const treasurySrc = readFileSync(
    path.join(process.cwd(), 'src/features/protocol/dao-treasury-sheet.tsx'),
    'utf8'
  );
  const chromeSrc = readFileSync(
    path.join(
      process.cwd(),
      'src/components/portfolio/portfolio-dao-org-chrome.tsx'
    ),
    'utf8'
  );

  it('makes the Support pot row directly clickable for eligible proposers and read-only for visitors', () => {
    expect(treasurySrc).toContain('canProposeClaim && onProposeClaim');
    expect(treasurySrc).toContain('Visitor Support · Propose claim');
    expect(treasurySrc).toContain('Visitor Support · unclaimed');
    expect(treasurySrc).not.toContain('claim via Manage');
  });

  it('hands the live Support pot into confirm and refetches on Manage / after submit', () => {
    expect(treasurySrc).toContain('onProposeClaim(supportYocto!)');
    expect(chromeSrc).toContain('openClaimConfirm(supportYocto)');
    expect(chromeSrc).toContain('void openClaimConfirm()');
    expect(chromeSrc).toContain('refreshClaimableSupport');
    expect(chromeSrc).toContain('invalidateDaoWorkspaceCache(daoAccountId)');
    expect(chromeSrc).toContain('invalidateBoostPositionReads(daoAccountId)');
    expect(chromeSrc).toContain('invalidateDaoClaimableSupportReads(daoAccountId)');
    expect(chromeSrc).toContain('clearDaoProposalsOverlayDeepLink');
    expect(chromeSrc).toContain('No unclaimed Support to collect.');
  });

  it('gates the mount support-balance fetch on canProposeCall without a Treasury-tool gift cue', () => {
    expect(chromeSrc).toContain('if (!canProposeCall) {');
    expect(chromeSrc).not.toContain('portfolio-dao-tools-gift');
    expect(chromeSrc).toContain('canProposeClaim={canProposeCall}');
    expect(chromeSrc).toContain('DAO_OPEN_CLAIM_CONFIRM_EVENT');
    expect(chromeSrc).toContain('DAO_OPEN_BOOST_EVENT');
  });
});

describe('DAO council face marks + Boost drawer', () => {
  const marksSrc = readFileSync(
    path.join(
      process.cwd(),
      'src/components/portfolio/portfolio-dao-council-marks.tsx'
    ),
    'utf8'
  );
  const gesturesSrc = readFileSync(
    path.join(
      process.cwd(),
      'src/components/portfolio/portfolio-identity-gestures.tsx'
    ),
    'utf8'
  );
  const boostSrc = readFileSync(
    path.join(process.cwd(), 'src/features/protocol/dao-boost-sheet.tsx'),
    'utf8'
  );

  it('keeps Stand · Support for council and appends Gift · Boost marks', () => {
    expect(gesturesSrc).toContain('PortfolioIdentityGesturesVisitor');
    expect(gesturesSrc).toContain('PortfolioDaoCouncilMarks');
    expect(gesturesSrc).toContain('{canProposeCall ? (');
    expect(gesturesSrc).not.toContain('canProposeCall || isSelf');
    expect(gesturesSrc).toContain('Stand · count · Support');
    expect(marksSrc).toContain('Propose claim');
    expect(marksSrc).toContain('requestDaoClaimConfirm');
    expect(marksSrc).toContain('requestDaoBoostOpen');
    expect(marksSrc).toContain('DAO_CLAIMABLE_SUPPORT_INVALIDATE_EVENT');
    expect(marksSrc).toContain('GiftFillIcon');
    expect(marksSrc).toContain('FireFillIcon');
    // Gift-only boards: no hold that collapses when the pot is empty.
    expect(marksSrc).toContain('if (!allowBoost && !showSupport)');
    expect(marksSrc).toContain(
      'useBoostPosition(allowBoost ? daoAccountId : \'\')'
    );
  });

  it('registers Proposals overlay open so the page-drawer chevron conceals', () => {
    const proposalsSheet = readFileSync(
      path.join(process.cwd(), 'src/features/protocol/dao-proposals-sheet.tsx'),
      'utf8'
    );
    expect(proposalsSheet).toContain('setDaoProposalsOverlayOpen(open)');
  });

  it('hosts DAO Boost with the person Boost body and Propose actions', () => {
    expect(boostSrc).toContain('GlassSheet');
    expect(boostSrc).toContain('CommerceSheetFooter');
    expect(boostSrc).toContain('BoostLiveClaimableAmount');
    expect(boostSrc).toContain('portfolio-boost-view');
    expect(boostSrc).toContain('BoostNetworkPulse');
    expect(boostSrc).toContain('Propose collect');
    expect(boostSrc).toContain('Propose Boost');
    expect(boostSrc).toContain('Treasury');
    expect(boostSrc).toContain(
      'applyLockBonus(lockedYocto + amountYocto, currentOption.bonusPercent)'
    );
    expect(boostSrc).toContain(
      'You’re already on the longest commitment.'
    );
    expect(boostSrc).not.toContain('DaoPageSlideOverScreen');
  });
});
