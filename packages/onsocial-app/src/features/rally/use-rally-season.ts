'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSeasonParticipation } from '@/contexts/season-participation-context';
import { fetchWalletSocialBalanceYocto } from '@/features/boost/boost-position';
import {
  fetchJoinRallyMinYocto,
  fetchRallyClaim,
  fetchRallyMe,
  fetchRallyRegistry,
  fetchRallyStandings,
  fetchRallyStatus,
  peekRallyRegistry,
  formatJoinRallyMinLabel,
  formatRallyMarkCaption,
  formatRallyPrizeLine,
  listPastRallySeasons,
  resolveRallyCanJoin,
  resolveRallyLifecyclePhase,
  resolveRallyMarkNudge,
  resolveRallyOccasion,
  resolveRallyPresentation,
  resolveRallyStandingStrip,
  shouldFetchRallyJoinAffordance,
  type RallyBoardRow,
  type RallyClaimRecord,
  type RallyLifecyclePhase,
  type RallyRegistryEntry,
  type RallyRegistrySnapshot,
  type RallyStanding,
} from '@/lib/rally-season';
import { shouldRefreshWhileVisible } from '@/lib/visible-poll';

const REGISTRY_REFRESH_MS = 60_000;

export type RallyOccasion = {
  loaded: boolean;
  entry: RallyRegistryEntry | null;
  seasonId: string | null;
  pageTitle: string;
};

export type RallyMarkState = {
  loaded: boolean;
  visible: boolean;
  nudge: boolean;
  label: string;
  ariaLabel: string;
};

export type RallyPlayerState = {
  loaded: boolean;
  seasonId: string;
  pageTitle: string;
  phase: RallyLifecyclePhase | null;
  /** True when the sheet shows a past season instead of the current rally. */
  isPast: boolean;
  joined: boolean;
  standing: RallyStanding | null;
  claim: RallyClaimRecord | null;
  joinMinYocto: bigint | null;
  joinMinLabel: string | null;
  balanceYocto: bigint | null;
  hasEnoughSocial: boolean;
  canJoin: boolean;
  canCollect: boolean;
  joinPending: boolean;
  claimPending: boolean;
  prizeLine: string;
  standingStrip: RallyBoardRow[];
  refresh: () => void;
};

export type RallySeasonState = {
  occasion: RallyOccasion;
  mark: RallyMarkState;
  player: RallyPlayerState;
  /** Settled seasons behind the current one — the Past rallies drawer. */
  pastSeasons: RallyRegistryEntry[];
  /** Swap the sheet to another season (`null` = back to the current rally). */
  selectSeason: (seasonId: string | null) => void;
  /** True when `seasonId` is a known season (current or past). */
  hasSeason: (seasonId: string) => boolean;
  refresh: () => void;
};

function parseStatusMinYocto(raw: string | null | undefined): bigint | null {
  if (!raw) return null;
  try {
    const yocto = BigInt(raw);
    return yocto > 0n ? yocto : null;
  } catch {
    return null;
  }
}

function phaseFromEntry(
  entry: RallyRegistryEntry | null
): RallyLifecyclePhase | null {
  if (!entry) return null;
  if (entry.is_live) return 'live';
  if (entry.claim_open) return 'claim_open';
  return null;
}

export function useRallySeason(
  accountId: string | null,
  detail: boolean
): RallySeasonState {
  const {
    participateSyncVersion,
    deriveSeasonClaim,
    reconcileSeasonClaimFromApi,
    reconcileSeasonJoinFromApi,
    resolveSeasonJoinedFor,
    isSeasonJoinPending,
    isSeasonClaimPending,
    hasSeasonJoinConfirmed,
  } = useSeasonParticipation();

  const [reloadNonce, setReloadNonce] = useState(0);
  const cachedRegistry = peekRallyRegistry() ?? null;
  const [occasionLoaded, setOccasionLoaded] = useState(
    () => cachedRegistry != null
  );
  const [registry, setRegistry] = useState<RallyRegistrySnapshot | null>(
    () => cachedRegistry
  );
  const [selectedSeasonId, setSelectedSeasonId] = useState<string | null>(null);
  const [standing, setStanding] = useState<RallyStanding | null>(null);
  const [apiClaim, setApiClaim] = useState<RallyClaimRecord | null>(null);
  const [snapshotLoaded, setSnapshotLoaded] = useState(!accountId);
  const [phase, setPhase] = useState<RallyLifecyclePhase | null>(null);
  const [joinMinYocto, setJoinMinYocto] = useState<bigint | null>(null);
  const [balanceYocto, setBalanceYocto] = useState<bigint | null>(null);
  const [chainLabel, setChainLabel] = useState<string | null>(null);
  const [poolYocto, setPoolYocto] = useState<string | null>(null);
  const [boardRows, setBoardRows] = useState<RallyBoardRow[]>([]);
  const [participantCount, setParticipantCount] = useState<number | null>(null);
  const [detailLoaded, setDetailLoaded] = useState(!detail);
  const [detailGate, setDetailGate] = useState(detail);
  const [tracked, setTracked] = useState({
    seasonId: null as string | null,
    accountId,
  });

  const refresh = useCallback(() => {
    setReloadNonce((value) => value + 1);
  }, []);

  const selectSeason = useCallback((seasonId: string | null) => {
    setSelectedSeasonId(seasonId);
  }, []);

  const occasionEntry = resolveRallyOccasion(registry);
  const selectedEntry = selectedSeasonId
    ? (registry?.seasons.find((row) => row.seasonId === selectedSeasonId) ??
      null)
    : null;
  // Selection only steers the open sheet — the mark always tracks the occasion.
  const entry = detail && selectedEntry ? selectedEntry : occasionEntry;
  const pastSeasons = useMemo(
    () =>
      listPastRallySeasons(
        registry,
        resolveRallyOccasion(registry)?.seasonId ?? null
      ),
    [registry]
  );
  const hasSeason = useCallback(
    (seasonId: string) =>
      Boolean(registry?.seasons.some((row) => row.seasonId === seasonId)),
    [registry]
  );

  const seasonId = entry?.seasonId ?? null;
  if (tracked.seasonId !== seasonId || tracked.accountId !== accountId) {
    setTracked({ seasonId, accountId });
    setStanding(null);
    setApiClaim(null);
    setSnapshotLoaded(!seasonId || !accountId);
    setPhase(phaseFromEntry(entry));
    setJoinMinYocto(null);
    setBalanceYocto(null);
    setChainLabel(null);
    setPoolYocto(null);
    setBoardRows([]);
    setParticipantCount(null);
    setDetailLoaded(!detail);
  }
  if (detailGate !== detail) {
    setDetailGate(detail);
    if (detail) setDetailLoaded(false);
  }

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const next = await fetchRallyRegistry();
      if (cancelled) return;
      setRegistry(next);
      setOccasionLoaded(true);
    };
    if (shouldRefreshWhileVisible(document.hidden)) void load();
    const timer = window.setInterval(() => {
      if (!shouldRefreshWhileVisible(document.hidden)) return;
      void load();
    }, REGISTRY_REFRESH_MS);
    const onVisible = () => {
      if (!shouldRefreshWhileVisible(document.hidden)) return;
      void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [reloadNonce]);

  useEffect(() => {
    if (!seasonId || !accountId) return;
    let cancelled = false;
    void (async () => {
      const [nextStanding, nextClaim] = await Promise.all([
        fetchRallyMe(seasonId, accountId),
        fetchRallyClaim(seasonId, accountId),
      ]);
      if (cancelled) return;
      setStanding(nextStanding);
      setApiClaim(nextClaim);
      reconcileSeasonJoinFromApi(seasonId, Boolean(nextStanding));
      if (nextClaim) {
        reconcileSeasonClaimFromApi(seasonId, Boolean(nextClaim.claimed));
      }
      setSnapshotLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    accountId,
    reconcileSeasonClaimFromApi,
    reconcileSeasonJoinFromApi,
    reloadNonce,
    seasonId,
  ]);

  useEffect(() => {
    if (
      !shouldFetchRallyJoinAffordance({
        seasonId,
        live: Boolean(entry?.is_live),
        sheetOpen: detail,
        accountId,
      })
    ) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const [chainMin, balance] = await Promise.all([
        fetchJoinRallyMinYocto(),
        accountId
          ? fetchWalletSocialBalanceYocto(accountId).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setJoinMinYocto(chainMin);
      setBalanceYocto(balance);
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, detail, entry?.is_live, reloadNonce, seasonId]);

  useEffect(() => {
    if (!detail || !seasonId) return;
    let cancelled = false;
    void (async () => {
      const [status, board] = await Promise.all([
        fetchRallyStatus(seasonId),
        fetchRallyStandings(seasonId),
      ]);
      if (cancelled) return;
      setChainLabel(status?.onChainConfig?.label ?? null);
      setPoolYocto(status?.indexedPoolYocto ?? null);
      setBoardRows(board?.rows ?? []);
      setParticipantCount(board?.total ?? null);
      setPhase(
        resolveRallyLifecyclePhase(
          status?.onChainConfig ?? null,
          status?.settlement ?? null
        ) ?? phaseFromEntry(entry)
      );
      setJoinMinYocto(
        (current) => current ?? parseStatusMinYocto(status?.joinMinYocto)
      );
      setDetailLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [detail, entry, reloadNonce, seasonId]);

  const presentation = resolveRallyPresentation(
    seasonId ?? 'season-one',
    chainLabel ?? entry?.label
  );
  const joined = seasonId
    ? resolveSeasonJoinedFor(seasonId, Boolean(standing))
    : false;
  const claim = deriveSeasonClaim(apiClaim);
  const joinPending = seasonId ? isSeasonJoinPending(seasonId) : false;
  const claimPending = seasonId ? isSeasonClaimPending(seasonId) : false;
  const resolvedPhase = phase ?? phaseFromEntry(entry);
  const hasEnoughSocial =
    joinMinYocto != null &&
    balanceYocto != null &&
    balanceYocto >= joinMinYocto;
  const canJoin = resolveRallyCanJoin({
    seasonId,
    accountId,
    phase: resolvedPhase,
    joined,
    joinMinYocto,
    hasEnoughSocial,
  });
  const canCollect =
    resolvedPhase === 'claim_open' && Boolean(claim && claim.claimed === false);
  const prizeLine = formatRallyPrizeLine({
    poolYocto,
    participantCount,
  });
  const standingStrip = resolveRallyStandingStrip({
    rows: boardRows,
    viewerAccountId: accountId,
    viewerStanding: standing,
  });
  const hasJoinOverride = seasonId ? hasSeasonJoinConfirmed(seasonId) : false;
  const hasClaimOverride = Boolean(
    seasonId && claim?.claimed && apiClaim && apiClaim.claimed !== true
  );
  const isPast = Boolean(
    selectedEntry && selectedEntry.seasonId !== occasionEntry?.seasonId
  );

  useEffect(() => {
    if (!seasonId) return;
    if (!hasJoinOverride && !hasClaimOverride) return;
    const timers = [2_000, 5_000].map((ms) => window.setTimeout(refresh, ms));
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [hasClaimOverride, hasJoinOverride, refresh, seasonId]);

  const label = formatRallyMarkCaption({
    collectYocto: canCollect ? claim?.amountYocto : null,
    rank: joined ? standing?.rank : null,
  });
  const snapshotReady = !seasonId || !accountId || snapshotLoaded;
  const detailReady = !detail || !seasonId || detailLoaded;
  const loaded = occasionLoaded && snapshotReady && detailReady;

  return useMemo(() => {
    void participateSyncVersion;
    const occasion: RallyOccasion = {
      loaded: occasionLoaded,
      entry: occasionEntry,
      seasonId: occasionEntry?.seasonId ?? null,
      pageTitle: presentation.pageTitle,
    };
    const ariaLabel = !entry
      ? presentation.pageTitle
      : canCollect
        ? `${label || 'SOCIAL'} ready to collect from ${presentation.pageTitle}`
        : joined && label
          ? `${label} in ${presentation.pageTitle}`
          : canJoin
            ? `Join ${presentation.pageTitle}`
            : presentation.pageTitle;
    const mark: RallyMarkState = {
      loaded: occasionLoaded && snapshotReady,
      visible: Boolean(occasionEntry),
      nudge: resolveRallyMarkNudge({
        visible: Boolean(occasionEntry),
        canJoin,
        canCollect,
      }),
      label,
      ariaLabel,
    };
    const player: RallyPlayerState = {
      loaded,
      seasonId: seasonId ?? '',
      pageTitle: presentation.pageTitle,
      phase: resolvedPhase,
      isPast,
      joined,
      standing,
      claim,
      joinMinYocto,
      joinMinLabel: joinMinYocto ? formatJoinRallyMinLabel(joinMinYocto) : null,
      balanceYocto,
      hasEnoughSocial,
      canJoin,
      canCollect,
      joinPending,
      claimPending,
      prizeLine,
      standingStrip,
      refresh,
    };
    return {
      occasion,
      mark,
      player,
      pastSeasons,
      selectSeason,
      hasSeason,
      refresh,
    };
  }, [
    balanceYocto,
    canCollect,
    canJoin,
    claim,
    claimPending,
    entry,
    hasEnoughSocial,
    hasSeason,
    isPast,
    joinMinYocto,
    joinPending,
    joined,
    label,
    loaded,
    occasionEntry,
    occasionLoaded,
    participateSyncVersion,
    pastSeasons,
    presentation.pageTitle,
    prizeLine,
    refresh,
    resolvedPhase,
    seasonId,
    selectSeason,
    snapshotReady,
    standing,
    standingStrip,
  ]);
}
