/** @vitest-environment jsdom */

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchProfileSocialStandings = vi.hoisted(() => vi.fn());

vi.mock('@/lib/profile-social-standings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/profile-social-standings')>()),
  fetchProfileSocialStandings,
}));

vi.mock('@/lib/app-near-rpc', () => ({
  getSpendableNearBalance: () => '0',
  normalizeFtBalanceYocto: (value: unknown) =>
    typeof value === 'bigint' ? value : 0n,
  viewAccount: async () => ({}),
  viewNearContract: async () => '0',
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWalletActions: () => ({
    getSigningWallet: async () => ({ wallet: {}, accountId: 'owner.near' }),
  }),
  WalletConnectedReviewError: class WalletConnectedReviewError extends Error {
    accountId = 'owner.near';
  },
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({
    setTxResult: () => undefined,
    trackTransaction: async () => true,
  }),
}));

import {
  clearPostAuthorProfileCache,
  seedPostAuthorProfile,
} from '@/hooks/use-post-author-profiles';
import { AppThankTokenSheet } from '@/features/tokens/app-thank-token-sheet';

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  clearPostAuthorProfileCache();
  fetchProfileSocialStandings.mockReset();
});

describe('thank-token recipients and the shared profile entity', () => {
  it('keeps a saved name over a standings page the indexer has not caught up with', async () => {
    seedPostAuthorProfile(
      { accountId: 'me.near', displayName: 'New', avatarUrl: null },
      { notify: true, replace: true }
    );
    fetchProfileSocialStandings.mockResolvedValue({
      accountId: 'owner.near',
      direction: 'incoming',
      limit: 24,
      offset: 0,
      hasMore: false,
      total: 1,
      accounts: [{ accountId: 'me.near', name: 'Old', avatarUrl: null }],
    });
    render(
      <AppThankTokenSheet
        open
        token={{
          contractId: 'token.near',
          name: 'Thank',
          symbol: 'THX',
          createdAt: 1,
          renounced: false,
        }}
        accountId="owner.near"
        onClose={() => undefined}
      />
    );
    await waitFor(() => {
      expect(screen.getByText('New')).toBeTruthy();
    });
    expect(screen.queryByText('Old')).toBeNull();
  });
});
