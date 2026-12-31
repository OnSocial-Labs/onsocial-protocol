'use client';

import { useEffect, useMemo, useState } from 'react';
import { Divider, profileAvatarPriorityForIndex } from '@onsocial/ui';
import { StandingIdentity } from '@/components/profile/standing-identity';
import { accountIdsEqual } from '@/lib/account-match';
import {
  fetchDiscoverProfiles,
  type DiscoverProfileSummary,
} from '@/lib/discover-profiles';
import {
  PROFILE_SEARCH_MIN_QUERY_LENGTH,
  normalizeProfileSearchQuery,
} from '@/lib/profile-account-search';
import {
  seedProfileEntityRows,
  withProfileEntityRow,
  withProfileEntityRows,
} from '@/lib/profile-row-entity';

const SEARCH_DEBOUNCE_MS = 220;
const SEARCH_RESULT_LIMIT = 8;

export function profileAccountSearchActive(
  query: string,
  accountResolved: boolean
): boolean {
  if (accountResolved) return false;
  return (
    normalizeProfileSearchQuery(query).length >= PROFILE_SEARCH_MIN_QUERY_LENGTH
  );
}

/**
 * Discover profile rows while typing an account — same pick list as
 * transfer, invite, and multi-add sheets.
 */
export function ProfileAccountSearchPicks({
  query,
  excludeAccountIds = [],
  includeAccountIds,
  enabled,
  disabled = false,
  onPick,
  viewerAccountId = null,
  emptyHint = null,
  listAriaLabel = 'Matching profiles',
}: {
  query: string;
  excludeAccountIds?: readonly string[];
  /**
   * When set, only these accounts may appear (e.g. guild roster). Same
   * discover fetch + row chrome as unrestricted search.
   */
  includeAccountIds?: readonly string[];
  /** When false, hide the list (e.g. account already resolved). */
  enabled: boolean;
  disabled?: boolean;
  onPick: (accountId: string) => void;
  viewerAccountId?: string | null;
  /** Optional empty copy. Default is silent — lip / results own the state. */
  emptyHint?: string | null;
  listAriaLabel?: string;
}) {
  const [profiles, setProfiles] = useState<DiscoverProfileSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [resultKey, setResultKey] = useState<string | null>(null);
  const normalizedQuery = normalizeProfileSearchQuery(query);
  const searchActive =
    enabled &&
    !disabled &&
    normalizedQuery.length >= PROFILE_SEARCH_MIN_QUERY_LENGTH;
  const requestKey = searchActive
    ? `${normalizedQuery}\0${viewerAccountId ?? ''}`
    : '';
  const pending = searchActive && resultKey !== requestKey;

  useEffect(() => {
    if (!searchActive) return;
    const key = `${normalizedQuery}\0${viewerAccountId ?? ''}`;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchDiscoverProfiles(
        normalizedQuery,
        viewerAccountId,
        0,
        controller.signal
      )
        .then((response) => {
          if (controller.signal.aborted) return;
          seedProfileEntityRows(response.profiles);
          setProfiles(
            withProfileEntityRows(response.profiles, withProfileEntityRow)
          );
          setError(null);
          setResultKey(key);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setProfiles([]);
          setError('Could not search profiles.');
          setResultKey(key);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [normalizedQuery, searchActive, viewerAccountId]);

  const visibleProfiles = useMemo(() => {
    if (!searchActive) return [];
    return withProfileEntityRows(profiles, withProfileEntityRow)
      .filter((profile) => {
        if (
          excludeAccountIds.some((id) => accountIdsEqual(profile.accountId, id))
        ) {
          return false;
        }
        if (
          includeAccountIds &&
          !includeAccountIds.some((id) =>
            accountIdsEqual(profile.accountId, id)
          )
        ) {
          return false;
        }
        return true;
      })
      .slice(0, SEARCH_RESULT_LIMIT);
  }, [excludeAccountIds, includeAccountIds, profiles, searchActive]);

  if (!searchActive) return null;

  const showEmpty =
    Boolean(emptyHint) && !pending && visibleProfiles.length === 0 && !error;
  const showList = visibleProfiles.length > 0;
  if (!error && !showEmpty && !showList) return null;

  return (
    <div className="collection-allowlist-section">
      {error ? (
        <p className="guild-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {showEmpty ? <p className="guild-add-member-hint">{emptyHint}</p> : null}
      {showList ? (
        <div
          className={`standing-list guild-add-member-results${
            pending ? ' is-refreshing' : ''
          }`}
          role="listbox"
          aria-label={listAriaLabel}
          aria-busy={pending || undefined}
        >
          {visibleProfiles.map((profile, index) => (
            <div key={profile.accountId}>
              {index > 0 ? <Divider variant="item" /> : null}
              <button
                type="button"
                role="option"
                aria-selected={false}
                className="guild-add-member-result os-disabled-ink"
                disabled={disabled}
                onClick={() => onPick(profile.accountId)}
              >
                <StandingIdentity
                  accountId={profile.accountId}
                  profileName={profile.name}
                  avatarUrl={profile.avatarUrl}
                  priority={profileAvatarPriorityForIndex(index)}
                />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
