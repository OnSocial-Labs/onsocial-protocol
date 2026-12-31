// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SeasonParticipationProvider,
  useSeasonParticipation,
} from '@/contexts/season-participation-context';

const wallet = vi.hoisted(() => ({
  accountId: 'alice.near' as string | null,
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: wallet.accountId,
  }),
}));

afterEach(() => {
  cleanup();
});

function MountProbe() {
  const [mounted] = useState(() => 'kept');
  useEffect(() => {
    return () => {
      document.body.dataset.seasonChildUnmounted = '1';
    };
  }, []);
  return <span>{mounted}</span>;
}

function JoinProbe() {
  const season = useSeasonParticipation();
  return (
    <button type="button" onClick={() => season.confirmSeasonJoin('season-1')}>
      {season.hasSeasonJoinConfirmed('season-1') ? 'joined' : 'open'}
    </button>
  );
}

describe('SeasonParticipationProvider', () => {
  it('keeps children mounted when the wallet account changes', () => {
    wallet.accountId = 'alice.near';
    delete document.body.dataset.seasonChildUnmounted;
    const view = render(
      <SeasonParticipationProvider>
        <MountProbe />
      </SeasonParticipationProvider>
    );
    expect(screen.getByText('kept')).toBeTruthy();

    wallet.accountId = 'bob.near';
    view.rerender(
      <SeasonParticipationProvider>
        <MountProbe />
      </SeasonParticipationProvider>
    );

    expect(screen.getByText('kept')).toBeTruthy();
    expect(document.body.dataset.seasonChildUnmounted).toBeUndefined();
  });

  it('drops the previous account join when the wallet changes', () => {
    wallet.accountId = 'alice.near';
    const view = render(
      <SeasonParticipationProvider>
        <JoinProbe />
      </SeasonParticipationProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'open' }));
    expect(screen.getByRole('button', { name: 'joined' })).toBeTruthy();

    wallet.accountId = 'bob.near';
    view.rerender(
      <SeasonParticipationProvider>
        <JoinProbe />
      </SeasonParticipationProvider>
    );

    expect(screen.getByRole('button', { name: 'open' })).toBeTruthy();
  });

  it('ignores a join completion from the previous account', () => {
    wallet.accountId = 'alice.near';
    const confirmRef: { current: (() => void) | null } = { current: null };
    function Capture() {
      const season = useSeasonParticipation();
      useEffect(() => {
        confirmRef.current = () => season.confirmSeasonJoin('season-1');
      }, [season]);
      return (
        <span>
          {season.hasSeasonJoinConfirmed('season-1') ? 'joined' : 'open'}
        </span>
      );
    }
    const view = render(
      <SeasonParticipationProvider>
        <Capture />
      </SeasonParticipationProvider>
    );
    const aliceConfirm = confirmRef.current;
    wallet.accountId = 'bob.near';
    view.rerender(
      <SeasonParticipationProvider>
        <Capture />
      </SeasonParticipationProvider>
    );
    act(() => {
      aliceConfirm?.();
    });
    expect(screen.getByText('open')).toBeTruthy();
  });

  it('ignores a claim completion from the previous account', () => {
    wallet.accountId = 'alice.near';
    const confirmRef: { current: (() => void) | null } = { current: null };
    function Capture() {
      const season = useSeasonParticipation();
      useEffect(() => {
        confirmRef.current = () => season.confirmSeasonClaim('season-1');
      }, [season]);
      return (
        <span>
          {season.deriveSeasonClaim({
            seasonId: 'season-1',
            claimed: false,
          })?.claimed
            ? 'claimed'
            : 'open'}
        </span>
      );
    }
    const view = render(
      <SeasonParticipationProvider>
        <Capture />
      </SeasonParticipationProvider>
    );
    const aliceConfirm = confirmRef.current;
    wallet.accountId = 'bob.near';
    view.rerender(
      <SeasonParticipationProvider>
        <Capture />
      </SeasonParticipationProvider>
    );
    act(() => {
      aliceConfirm?.();
    });
    expect(screen.getByText('open')).toBeTruthy();
  });

  it('does not remount the app when the wallet account changes', () => {
    const gate = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../components/providers/app-providers.tsx'
      ),
      'utf8'
    );
    expect(gate).toContain(
      'return <SeasonParticipationProvider>{children}</SeasonParticipationProvider>;'
    );
    expect(gate).not.toMatch(/SeasonParticipationProvider\s+key=/);
  });
});
