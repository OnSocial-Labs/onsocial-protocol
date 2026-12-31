'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ChevronLeftIcon,
  Divider,
  OsIconAction,
  RefreshIcon,
  profileAvatarPriorityForIndex,
  standingIdentityLabel,
} from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { StandingIdentity } from '@/components/profile/standing-identity';
import { OsAppChromeNavSearch } from '@/components/app/os-app-chrome-nav-search';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsSlideOverScreen } from '@/components/app/os-slide-over-screen';
import { CollectionActivitySkeleton } from '@/features/scarces/collection-page-skeleton';
import {
  doorLogEntryIso,
  doorLogStaffVerb,
  fetchCollectionDoorLog,
  filterDoorLogEntries,
  type DoorLogEntry,
} from '@/features/scarces/ticket-door-log';
import type { PassStaffVoice } from '@/features/scarces/ticket-pass-payload';
import {
  arePostAuthorProfilesResolved,
  usePostAuthorProfiles,
} from '@/hooks/use-post-author-profiles';
import { eventGuestTallyLine } from '@/features/events/event-guests';
import { fetchCollectionRedeemAttendance } from '@/features/scarces/ticket-attendance';
import { LIVE_DROP_SUPPLY_MS } from '@/features/scarces/use-live-drop-supply';
import { QuantityCount } from '@/features/scarces/quantity-count';
import { visibleQuantity } from '@/features/scarces/quantity-count-format';
import { emptyCopy } from '@/lib/empty-copy';
import { portfolioPath } from '@/lib/overlay-routes';
import { osChromePageClassName } from '@/lib/os-chrome-page';
import { OS_COPY_FEEDBACK_MS } from '@/lib/os-copy-feedback';
import { SHEET_Z } from '@/lib/sheet-z';

const DOOR_LOG_Z = SHEET_Z.overShell;

function doorLogDataKey(
  collectionId: string,
  refreshNonce: number,
  voice: PassStaffVoice
) {
  return `${collectionId.trim()}:${refreshNonce}:${voice}`;
}

/** cold — first paint (skeleton only); soft — poll/revision/reopen; manual — user ↻ */
type DoorLogLoadMode = 'cold' | 'soft' | 'manual';

function doorLogPackMatches(
  pack: { key: string } | null,
  collectionId: string,
  voice: PassStaffVoice
) {
  const id = collectionId.trim();
  return (
    pack != null &&
    pack.key.startsWith(`${id}:`) &&
    pack.key.endsWith(`:${voice}`)
  );
}

function doorLogSkeletonLabel(voice: PassStaffVoice): string {
  return voice === 'redeem' ? 'Loading redeem log' : 'Loading door log';
}

/**
 * Organizer Door log — OsSlideOverScreen list of who was admitted,
 * by which staff, and when (newest first).
 */
export function CollectionDoorLogSheet({
  open,
  onClose,
  collectionId,
  voice = 'admit',
  attendanceLine = null,
  /** Bump after a successful admit so an open log (or next open) refetches. */
  revision = 0,
  /** Live drops / active door — poll on the same cadence as supply + guest roster. */
  liveRefresh = false,
}: {
  open: boolean;
  onClose: () => void;
  collectionId: string;
  voice?: PassStaffVoice;
  /** Totals line under the title (e.g. `128 sold · 47 in`). */
  attendanceLine?: string | null;
  revision?: number;
  liveRefresh?: boolean;
}) {
  const [sheetOpen, setSheetOpen] = useState(open);
  if (open && !sheetOpen) setSheetOpen(true);

  const [refreshNonce, setRefreshNonce] = useState(0);
  const [query, setQuery] = useState('');
  const [busyRefreshing, setBusyRefreshing] = useState(false);
  const [freshEntryKeys, setFreshEntryKeys] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [liveSyncedHint, setLiveSyncedHint] = useState(false);
  const [fetched, setFetched] = useState<{
    key: string;
    entries: DoorLogEntry[];
    error: string | null;
    tally: string | null;
  } | null>(null);

  const dataKey = doorLogDataKey(collectionId, refreshNonce, voice);
  const fetchedRef = useRef(fetched);
  fetchedRef.current = fetched;
  const entryKeysRef = useRef<Set<string>>(new Set());
  const listSettledRef = useRef(false);
  const lastHandledRevision = useRef(revision);
  const prevRefreshNonceRef = useRef(refreshNonce);

  const requestClose = useCallback(() => {
    setSheetOpen(false);
  }, []);

  const handleClosed = useCallback(() => {
    setQuery('');
    setRefreshNonce(0);
    setBusyRefreshing(false);
    prevRefreshNonceRef.current = 0;
    setFreshEntryKeys(new Set());
    setLiveSyncedHint(false);
    entryKeysRef.current = new Set();
    listSettledRef.current = false;
    onClose();
  }, [onClose]);

  const refreshMs = liveRefresh ? LIVE_DROP_SUPPLY_MS : 0;

  const applyDoorLogFetch = useCallback(
    (
      key: string,
      next: DoorLogEntry[],
      tally: string | null,
      soft: boolean
    ) => {
      const prevKeys = entryKeysRef.current;
      const hadPrior = listSettledRef.current && prevKeys.size > 0;
      const nextKeys = new Set(next.map((entry) => entry.key));
      if (soft && hadPrior) {
        const added: string[] = [];
        for (const entry of next) {
          if (!prevKeys.has(entry.key)) added.push(entry.key);
        }
        if (added.length > 0) {
          setFreshEntryKeys(new Set(added));
          setLiveSyncedHint(true);
        }
      }
      entryKeysRef.current = nextKeys;
      listSettledRef.current = true;
      setFetched({ key, entries: next, error: null, tally });
    },
    []
  );

  const loadDoorLog = useCallback(
    (key: string, mode: DoorLogLoadMode, isStale?: () => boolean) => {
      if (mode === 'manual') setBusyRefreshing(true);
      return Promise.all([
        fetchCollectionDoorLog(collectionId, { voice }),
        fetchCollectionRedeemAttendance(collectionId),
      ])
        .then(([next, attendance]) => {
          if (isStale?.()) return;
          const tally =
            attendance && attendance.collectionId === collectionId.trim()
              ? eventGuestTallyLine({
                  kind: 'in',
                  present: Math.min(
                    attendance.minted,
                    attendance.fullyRedeemedCount
                  ),
                  sold: attendance.minted,
                  redeemed: voice === 'redeem',
                })
              : null;
          applyDoorLogFetch(key, next, tally, mode === 'soft');
          if (mode === 'manual') setBusyRefreshing(false);
        })
        .catch(() => {
          if (isStale?.()) return;
          if (mode === 'manual') setBusyRefreshing(false);
          setFetched((current) =>
            current && current.entries.length > 0
              ? current
              : {
                  key,
                  entries: [],
                  error:
                    voice === 'redeem'
                      ? 'Could not load redeem history.'
                      : 'Could not load door log.',
                  tally: null,
                }
          );
        });
    },
    [applyDoorLogFetch, collectionId, voice]
  );

  useEffect(() => {
    if (!sheetOpen) return;
    let cancelled = false;
    let timer = 0;
    const key = dataKey;
    const load = (mode: DoorLogLoadMode) => {
      if (cancelled) return;
      void loadDoorLog(key, mode, () => cancelled);
    };
    const prior = fetchedRef.current;
    const manualFetch = refreshNonce > prevRefreshNonceRef.current;
    prevRefreshNonceRef.current = refreshNonce;
    const softOpen =
      !manualFetch &&
      doorLogPackMatches(prior, collectionId, voice) &&
      prior!.key === key &&
      prior!.entries != null;
    const openMode: DoorLogLoadMode = manualFetch
      ? 'manual'
      : softOpen
        ? 'soft'
        : 'cold';
    const arm = () => {
      window.clearInterval(timer);
      timer = 0;
      if (refreshMs <= 0 || document.hidden) return;
      timer = window.setInterval(() => load('soft'), refreshMs);
    };
    const onVisibility = () => {
      if (document.hidden) {
        window.clearInterval(timer);
        timer = 0;
        return;
      }
      load(listSettledRef.current ? 'soft' : 'cold');
      arm();
    };
    load(openMode);
    arm();
    if (refreshMs > 0) {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      if (refreshMs > 0) {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [collectionId, dataKey, loadDoorLog, refreshMs, refreshNonce, sheetOpen, voice]);

  useEffect(() => {
    if (revision === lastHandledRevision.current) return;
    lastHandledRevision.current = revision;
    if (!sheetOpen) return;
    void loadDoorLog(
      dataKey,
      listSettledRef.current ? 'soft' : 'cold'
    );
  }, [dataKey, loadDoorLog, revision, sheetOpen]);

  useEffect(() => {
    if (!liveSyncedHint && freshEntryKeys.size === 0) return;
    const id = window.setTimeout(() => {
      setLiveSyncedHint(false);
      setFreshEntryKeys(new Set());
    }, OS_COPY_FEEDBACK_MS);
    return () => window.clearTimeout(id);
  }, [freshEntryKeys, liveSyncedHint]);

  const pack = doorLogPackMatches(fetched, collectionId, voice) ? fetched : null;
  const settled = pack?.key === dataKey;
  const entries = pack?.entries ?? null;
  const loadError = settled ? pack?.error ?? null : null;
  const liveTally = pack?.tally ?? null;
  const listReady = entries != null;
  const showSkeleton = !listReady;

  const accountIds = useMemo(() => {
    if (!entries?.length) return [] as string[];
    const ids = new Set<string>();
    for (const entry of entries) {
      ids.add(entry.guestId);
      ids.add(entry.staffId);
    }
    return [...ids];
  }, [entries]);

  const profiles = usePostAuthorProfiles(accountIds);

  const nameByAccount = useMemo(() => {
    const map: Record<string, string | null | undefined> = {};
    for (const id of accountIds) {
      map[id] = profiles[id]?.displayName ?? null;
    }
    return map;
  }, [accountIds, profiles]);

  const visible = useMemo(
    () => (entries ? filterDoorLogEntries(entries, query, nameByAccount) : []),
    [entries, nameByAccount, query]
  );

  const redeemVoice = voice === 'redeem';
  const title = redeemVoice ? 'Redeem log' : 'Door log';
  const attendance = liveTally || attendanceLine?.trim() || '';
  const countLine = attendance
    ? attendance
    : entries == null || entries.length === 0
      ? ''
      : entries.length === 1
        ? redeemVoice
          ? '1 redeem'
          : '1 check-in'
        : redeemVoice
          ? `${entries.length} redeems`
          : `${entries.length} check-ins`;
  const staffVerb = doorLogStaffVerb(voice);

  const refreshNow = useCallback(() => {
    if (busyRefreshing || showSkeleton) return;
    void loadDoorLog(dataKey, 'manual');
  }, [busyRefreshing, dataKey, loadDoorLog, showSkeleton]);

  const refreshNowLabel = redeemVoice ? 'Refresh redeem log' : 'Refresh door log';

  return (
    <OsSlideOverScreen
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      title={title}
      compactChrome
      heading={
        <OsAppChromeNavSearch
          value={query}
          onValueChange={setQuery}
          placeholder="Search log"
          clearAriaLabel={
            redeemVoice ? 'Clear redeem log search' : 'Clear door log search'
          }
          ariaLabel={
            redeemVoice
              ? 'Search redeem log by guest, staff, or pass'
              : 'Search door log by guest, staff, or pass'
          }
          idleClassName="discover-nav-search-field"
        />
      }
      closeAriaLabel="Back"
      closeIcon={
        <ChevronLeftIcon className="glass-sheet-close-icon" aria-hidden />
      }
      zIndex={DOOR_LOG_Z}
      className="collection-door-log-slide"
      contentClassName={osChromePageClassName('collection-door-log')}
      actions={
        liveRefresh ? null : (
          <OsIconAction
            className={
              busyRefreshing && !showSkeleton ? 'is-refreshing' : undefined
            }
            ariaLabel={redeemVoice ? 'Refresh redeem log' : 'Refresh door log'}
            aria-busy={busyRefreshing && !showSkeleton ? true : undefined}
            disabled={showSkeleton || busyRefreshing}
            onClick={() => setRefreshNonce((n) => n + 1)}
          >
            <RefreshIcon aria-hidden className="glass-sheet-close-icon" />
          </OsIconAction>
        )
      }
    >
      {countLine || liveSyncedHint || liveRefresh ? (
        <p className="scarce-fans-lede">
          {countLine}
          {liveSyncedHint ? (
            <span className="collection-door-log-updated-hint">
              {countLine ? ' · ' : ''}
              Updated just now
            </span>
          ) : null}
          {liveRefresh ? (
            <>
              {countLine || liveSyncedHint ? ' · ' : null}
              <button
                type="button"
                className={`collection-door-log-refresh-now${
                  busyRefreshing && !showSkeleton ? ' is-refreshing' : ''
                }`}
                disabled={showSkeleton || busyRefreshing}
                aria-busy={busyRefreshing && !showSkeleton ? true : undefined}
                aria-label={refreshNowLabel}
                onClick={refreshNow}
              >
                Refresh now
              </button>
            </>
          ) : null}
        </p>
      ) : null}

      {loadError ? (
        <p className="ticket-door-error" role="alert">
          {loadError}
        </p>
      ) : null}

      {showSkeleton ? (
        <CollectionActivitySkeleton
          rows={6}
          label={doorLogSkeletonLabel(voice)}
        />
      ) : (
        <OsPageBodyAppear>
          {entries!.length === 0 ? (
            <p className="collection-door-log-empty">
              {redeemVoice
                ? 'No redeems yet. Codes scanned at the counter show up here.'
                : 'No check-ins yet. Passes admitted at the door show up here.'}
              {liveRefresh ? (
                <>
                  {' '}
                  New scans sync every few seconds once the indexer catches up.
                </>
              ) : null}
            </p>
          ) : visible.length === 0 ? (
            <p className="collection-door-log-empty">{emptyCopy.noMatches}</p>
          ) : (
            <div
              className={`standing-list collection-door-log-list${
                busyRefreshing && !showSkeleton ? ' is-refreshing' : ''
              }`}
              aria-busy={busyRefreshing && !showSkeleton ? true : undefined}
            >
              {visible.map((entry, index) => {
                const guestProfile = profiles[entry.guestId];
                const staffProfile = profiles[entry.staffId];
                const guestLabel = standingIdentityLabel(
                  entry.guestId,
                  guestProfile?.displayName
                ).label;
                const staffLabel = standingIdentityLabel(
                  entry.staffId,
                  staffProfile?.displayName
                ).label;
                const countVerb = redeemVoice ? 'redeemed' : 'admitted';
                const timeIso = doorLogEntryIso(entry.blockTimestamp);

                return (
                  <div key={entry.key}>
                    {index > 0 ? <Divider variant="item" /> : null}
                    <div
                      className={`standing-row collection-door-log-row${
                        freshEntryKeys.has(entry.key) ? ' is-fresh' : ''
                      }`}
                    >
                      <div className="standing-row-main">
                        <Link
                          href={portfolioPath(entry.guestId)}
                          className="standing-row-hit"
                          scroll={false}
                          aria-label={`View ${guestLabel}'s profile`}
                        />
                        <StandingIdentity
                          accountId={entry.guestId}
                          profileName={guestProfile?.displayName}
                          avatarUrl={guestProfile?.avatarUrl}
                          priority={profileAvatarPriorityForIndex(index)}
                        >
                          <span className="collection-door-log-meta">
                            <span className="collection-door-log-seat">
                              {entry.seatLabel}
                              {visibleQuantity(entry.redeemCount) ? (
                                <>
                                  {' · '}
                                  <QuantityCount
                                    quantity={entry.redeemCount}
                                    verb={countVerb}
                                  />
                                </>
                              ) : null}
                            </span>
                            <span className="collection-door-log-staff-line">
                              <span className="collection-door-log-staff-verb">
                                {staffVerb}
                              </span>
                              <Link
                                href={portfolioPath(entry.staffId)}
                                className="scarce-buy-party collection-door-log-staff-party"
                                scroll={false}
                                aria-label={`View ${staffLabel}'s profile`}
                                onClick={(event) => event.stopPropagation()}
                              >
                                <AccountAvatar
                                  accountId={entry.staffId}
                                  kind={staffProfile?.kind}
                                  src={staffProfile?.avatarUrl ?? null}
                                  size="sm"
                                  priority={profileAvatarPriorityForIndex(index)}
                                  fallbackInitial={staffLabel}
                                  shellLoading={
                                    !staffProfile?.avatarUrl &&
                                    !arePostAuthorProfilesResolved([
                                      entry.staffId,
                                    ])
                                  }
                                  className="scarce-buy-party-avatar"
                                />
                                <span className="scarce-buy-party-name">
                                  {staffLabel}
                                </span>
                              </Link>
                            </span>
                          </span>
                        </StandingIdentity>
                      </div>
                      <div className="standing-row-aside collection-door-log-aside">
                        {entry.timeAbsolute || entry.timeLabel ? (
                          <time dateTime={timeIso}>
                            {entry.timeAbsolute ? (
                              <span className="collection-door-log-absolute">
                                {entry.timeAbsolute}
                              </span>
                            ) : null}
                            {entry.timeLabel ? (
                              <span className="standing-row-time">
                                {entry.timeLabel}
                              </span>
                            ) : null}
                          </time>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </OsPageBodyAppear>
      )}
    </OsSlideOverScreen>
  );
}