// @vitest-environment jsdom
import { createElement } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchSupport = vi.fn();
const useBoostPosition = vi.fn();

vi.mock('@/lib/portfolio-dao-entity', () => ({
  daoBoostProposeAllowed: (id: string) =>
    !id.includes('governance') && !id.includes('treasury'),
}));

vi.mock('@/lib/social-spend-profile', () => ({
  fetchProfileSupportBalanceYocto: (...args: unknown[]) => fetchSupport(...args),
}));

vi.mock('@/features/boost/use-boost-position', () => ({
  useBoostPosition: (accountId: string) => useBoostPosition(accountId),
}));

vi.mock('@/components/portfolio/portfolio-support-collect-info-sheet', () => ({
  PortfolioSupportCollectInfoSheet: () => null,
}));

import { PortfolioDaoCouncilMarks } from '@/components/portfolio/portfolio-dao-council-marks';
import { GOVERNANCE_DAO_ACCOUNT } from '@/lib/app-config';

describe('PortfolioDaoCouncilMarks empty hold', () => {
  beforeEach(() => {
    fetchSupport.mockReset();
    useBoostPosition.mockReset();
    useBoostPosition.mockReturnValue({
      loaded: true,
      hasPosition: false,
      lockedYocto: 0n,
      claimableYocto: 0n,
      canUnlock: false,
      status: 'ready',
    });
  });

  it('does not reserve a payout shimmer on boards that forbid Boost while the pot is empty', async () => {
    let resolvePot: (value: bigint) => void = () => undefined;
    fetchSupport.mockReturnValue(
      new Promise<bigint>((resolve) => {
        resolvePot = resolve;
      })
    );

    const { container, rerender } = render(
      createElement(PortfolioDaoCouncilMarks, {
        daoAccountId: GOVERNANCE_DAO_ACCOUNT,
      })
    );

    expect(screen.queryByLabelText('Loading payouts')).toBeNull();
    expect(container.querySelector('.portfolio-identity-gestures')).toBeNull();
    expect(useBoostPosition).toHaveBeenCalledWith('');

    resolvePot(0n);
    await waitFor(() => {
      expect(container.querySelector('.portfolio-identity-gestures')).toBeNull();
    });

    rerender(
      createElement(PortfolioDaoCouncilMarks, {
        daoAccountId: 'community-dao.testnet',
      })
    );
    expect(useBoostPosition).toHaveBeenCalledWith('community-dao.testnet');
  });

  it('shows Gift when a Gift-only board has a live pot', async () => {
    fetchSupport.mockResolvedValue(5n * 10n ** 24n);

    render(
      createElement(PortfolioDaoCouncilMarks, {
        daoAccountId: GOVERNANCE_DAO_ACCOUNT,
      })
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /unclaimed support/i })
      ).toBeTruthy();
    });
    expect(screen.queryByLabelText('Loading payouts')).toBeNull();
  });
});
