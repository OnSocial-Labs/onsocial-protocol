'use client';

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { accountIdsEqual } from '@/lib/account-match';
import {
  deriveSeasonClaimRecord,
  hasSeasonJoinOverride,
  reconcileSeasonClaimed,
  reconcileSeasonJoined,
  recordSeasonClaimed,
  recordSeasonJoined,
  resolveSeasonJoined,
  type RallyClaimRecord,
} from '@/lib/season-participation-ledger';

type SeasonParticipationContextValue = {
  participateSyncVersion: number;
  beginSeasonClaim: (seasonId: string) => void;
  confirmSeasonClaim: (seasonId: string) => void;
  endSeasonClaim: (seasonId: string) => void;
  isSeasonClaimPending: (seasonId: string) => boolean;
  deriveSeasonClaim: <T extends RallyClaimRecord>(
    claim: T | null | undefined
  ) => T | null;
  reconcileSeasonClaimFromApi: (seasonId: string, apiClaimed: boolean) => void;
  beginSeasonJoin: (seasonId: string) => void;
  confirmSeasonJoin: (seasonId: string) => void;
  endSeasonJoin: (seasonId: string) => void;
  isSeasonJoinPending: (seasonId: string) => boolean;
  resolveSeasonJoinedFor: (seasonId: string, apiJoined: boolean) => boolean;
  hasSeasonJoinConfirmed: (seasonId: string) => boolean;
  reconcileSeasonJoinFromApi: (seasonId: string, apiJoined: boolean) => void;
};

type SeasonLedger = {
  viewer: string | null;
  confirmedClaims: Map<string, true>;
  confirmedJoins: Map<string, true>;
  pendingClaims: Set<string>;
  pendingJoins: Set<string>;
};

const SeasonParticipationContext =
  createContext<SeasonParticipationContextValue | null>(null);

function sameSeasonViewer(left: string | null, right: string | null): boolean {
  if (!left || !right) return left === right;
  return accountIdsEqual(left, right);
}

function emptySeasonLedger(viewer: string | null): SeasonLedger {
  return {
    viewer,
    confirmedClaims: new Map(),
    confirmedJoins: new Map(),
    pendingClaims: new Set(),
    pendingJoins: new Set(),
  };
}

function copySeasonLedger(ledger: SeasonLedger): SeasonLedger {
  return {
    viewer: ledger.viewer,
    confirmedClaims: new Map(ledger.confirmedClaims),
    confirmedJoins: new Map(ledger.confirmedJoins),
    pendingClaims: new Set(ledger.pendingClaims),
    pendingJoins: new Set(ledger.pendingJoins),
  };
}

export function SeasonParticipationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { accountId } = useAppWallet();
  const viewer = accountId ?? null;
  const [ledger, setLedger] = useState(() => emptySeasonLedger(viewer));
  const [participateSyncVersion, setParticipateSyncVersion] = useState(0);
  const ledgerCurrent = sameSeasonViewer(ledger.viewer, viewer);
  // Children stay mounted. Drop the previous account's join/claim ledger
  // during this render so the new viewer never paints it.
  const live = ledgerCurrent ? ledger : emptySeasonLedger(viewer);
  if (!ledgerCurrent) {
    setLedger(emptySeasonLedger(viewer));
    setParticipateSyncVersion((version) => version + 1);
  }

  // Bind each write to the viewer of this render. A join or claim that
  // finishes after an account switch still carries the previous viewer.
  const writeLedger = useCallback(
    (owner: string | null, mutate: (next: SeasonLedger) => boolean) => {
      setLedger((current) => {
        if (!sameSeasonViewer(current.viewer, owner)) return current;
        const next = copySeasonLedger(current);
        if (!mutate(next)) return current;
        return next;
      });
      setParticipateSyncVersion((version) => version + 1);
    },
    []
  );

  const beginSeasonClaim = useCallback(
    (seasonId: string) => {
      writeLedger(viewer, (next) => {
        if (next.pendingClaims.has(seasonId)) return false;
        next.pendingClaims.add(seasonId);
        return true;
      });
    },
    [viewer, writeLedger]
  );

  const confirmSeasonClaim = useCallback(
    (seasonId: string) => {
      writeLedger(viewer, (next) => {
        recordSeasonClaimed(next.confirmedClaims, seasonId);
        return true;
      });
    },
    [viewer, writeLedger]
  );

  const endSeasonClaim = useCallback(
    (seasonId: string) => {
      writeLedger(viewer, (next) => {
        if (!next.pendingClaims.has(seasonId)) return false;
        next.pendingClaims.delete(seasonId);
        return true;
      });
    },
    [viewer, writeLedger]
  );

  const isSeasonClaimPending = useCallback(
    (seasonId: string) => live.pendingClaims.has(seasonId),
    [live.pendingClaims]
  );

  const deriveSeasonClaim = useCallback(
    <T extends RallyClaimRecord>(claim: T | null | undefined) =>
      deriveSeasonClaimRecord(claim, live.confirmedClaims),
    [live.confirmedClaims]
  );

  const reconcileSeasonClaimFromApi = useCallback(
    (seasonId: string, apiClaimed: boolean) => {
      if (!live.confirmedClaims.has(seasonId) || !apiClaimed) return;
      setLedger((current) => {
        if (!sameSeasonViewer(current.viewer, viewer)) return current;
        const next = copySeasonLedger(current);
        if (
          !reconcileSeasonClaimed(next.confirmedClaims, seasonId, apiClaimed)
        ) {
          return current;
        }
        return next;
      });
      setParticipateSyncVersion((version) => version + 1);
    },
    [live.confirmedClaims, viewer]
  );

  const beginSeasonJoin = useCallback(
    (seasonId: string) => {
      writeLedger(viewer, (next) => {
        if (next.pendingJoins.has(seasonId)) return false;
        next.pendingJoins.add(seasonId);
        return true;
      });
    },
    [viewer, writeLedger]
  );

  const confirmSeasonJoin = useCallback(
    (seasonId: string) => {
      writeLedger(viewer, (next) => {
        recordSeasonJoined(next.confirmedJoins, seasonId);
        return true;
      });
    },
    [viewer, writeLedger]
  );

  const endSeasonJoin = useCallback(
    (seasonId: string) => {
      writeLedger(viewer, (next) => {
        if (!next.pendingJoins.has(seasonId)) return false;
        next.pendingJoins.delete(seasonId);
        return true;
      });
    },
    [viewer, writeLedger]
  );

  const isSeasonJoinPending = useCallback(
    (seasonId: string) => live.pendingJoins.has(seasonId),
    [live.pendingJoins]
  );

  const resolveSeasonJoinedFor = useCallback(
    (seasonId: string, apiJoined: boolean) =>
      resolveSeasonJoined(live.confirmedJoins, seasonId, apiJoined),
    [live.confirmedJoins]
  );

  const hasSeasonJoinConfirmed = useCallback(
    (seasonId: string) => hasSeasonJoinOverride(live.confirmedJoins, seasonId),
    [live.confirmedJoins]
  );

  const reconcileSeasonJoinFromApi = useCallback(
    (seasonId: string, apiJoined: boolean) => {
      if (!live.confirmedJoins.has(seasonId) || !apiJoined) return;
      setLedger((current) => {
        if (!sameSeasonViewer(current.viewer, viewer)) return current;
        const next = copySeasonLedger(current);
        if (!reconcileSeasonJoined(next.confirmedJoins, seasonId, apiJoined)) {
          return current;
        }
        return next;
      });
      setParticipateSyncVersion((version) => version + 1);
    },
    [live.confirmedJoins, viewer]
  );

  return (
    <SeasonParticipationContext.Provider
      value={{
        participateSyncVersion,
        beginSeasonClaim,
        confirmSeasonClaim,
        endSeasonClaim,
        isSeasonClaimPending,
        deriveSeasonClaim,
        reconcileSeasonClaimFromApi,
        beginSeasonJoin,
        confirmSeasonJoin,
        endSeasonJoin,
        isSeasonJoinPending,
        resolveSeasonJoinedFor,
        hasSeasonJoinConfirmed,
        reconcileSeasonJoinFromApi,
      }}
    >
      {children}
    </SeasonParticipationContext.Provider>
  );
}

export function useSeasonParticipation(): SeasonParticipationContextValue {
  const context = useContext(SeasonParticipationContext);
  if (!context) {
    throw new Error(
      'useSeasonParticipation must be used within a SeasonParticipationProvider'
    );
  }
  return context;
}
