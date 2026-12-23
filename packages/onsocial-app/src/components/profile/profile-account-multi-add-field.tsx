'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type KeyboardEvent,
} from 'react';
import { UserPlusIcon } from '@onsocial/ui';
import {
  ProfileAccountSearchPicks,
  profileAccountSearchActive,
} from '@/components/profile/profile-account-search-picks';
import { StandingIdentity } from '@/components/profile/standing-identity';
import { NearAccountField } from '@/components/ui/near-account-field';
import {
  nearAccountStatusClass,
  useNearAccountStatus,
} from '@/hooks/use-near-account-status';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { accountIdsEqual } from '@/lib/account-match';
import { markSheetInitialField } from '@/lib/hold-drawer-still';
import {
  nearAccountPlaceholder,
  normalizeNearAccountId,
} from '@/lib/app-near-account';
import { displayName } from '@/lib/profile-display';

export type ProfileAccountMultiAddFace = {
  name?: string | null;
  avatarUrl?: string | null;
};

/**
 * Multi-add account input — same field + profile picks as transfer / invite.
 * Adds one account at a time (Enter or Add row); parents keep chip lists.
 * Bulk paste stays on the host (allowlist only).
 */
export function ProfileAccountMultiAddField({
  active = true,
  excludeAccountIds = [],
  blockedAccountIds = [],
  viewerAccountId = null,
  disabled = false,
  atCap = false,
  onAdd,
  fieldLabel,
  id: idProp,
  initialFocus = false,
}: {
  /** When false (sheet closed), clear the type-in. */
  active?: boolean;
  /** Already on the list — excluded from picks; taken lip when found. */
  excludeAccountIds?: readonly string[];
  /** Cannot add (creator, self, …) — taken lip. */
  blockedAccountIds?: readonly string[];
  viewerAccountId?: string | null;
  disabled?: boolean;
  atCap?: boolean;
  /** Return false to keep the field (e.g. host rejected the add). */
  onAdd: (
    accountId: string,
    face?: ProfileAccountMultiAddFace
  ) => boolean | void;
  fieldLabel?: string;
  id?: string;
  /** The sheet exists to add accounts — caret here on open. */
  initialFocus?: boolean;
}) {
  const reactId = useId();
  const fieldId = idProp ?? `profile-multi-add-${reactId}`;
  const [value, setValue] = useState('');
  const probeValue = active && !disabled && !atCap ? value : '';
  const accountStatus = useNearAccountStatus(probeValue);
  const normalized = normalizeNearAccountId(value);
  const isBlocked = blockedAccountIds.some((id) =>
    accountIdsEqual(id, normalized)
  );
  const isExcluded = excludeAccountIds.some((id) =>
    accountIdsEqual(id, normalized)
  );
  /** Already on the list or blocked — taken lip; no extra hint line. */
  const takenLip = isBlocked || (isExcluded && accountStatus === 'found');
  const statusClass = takenLip
    ? 'is-taken'
    : nearAccountStatusClass(accountStatus);
  const searchActive = profileAccountSearchActive(
    value,
    accountStatus === 'found'
  );
  const profiles = usePostAuthorProfiles(
    accountStatus === 'found' && normalized ? [normalized] : []
  );
  const profile = profiles[normalized];

  useEffect(() => {
    if (!active) setValue('');
  }, [active]);

  const tryAdd = useCallback(
    (accountId: string, face?: ProfileAccountMultiAddFace) => {
      if (disabled || atCap) return;
      const key = normalizeNearAccountId(accountId);
      if (!key) return;
      if (blockedAccountIds.some((id) => accountIdsEqual(id, key))) return;
      if (excludeAccountIds.some((id) => accountIdsEqual(id, key))) return;
      const result = onAdd(key, face);
      if (result === false) return;
      setValue('');
    },
    [atCap, blockedAccountIds, disabled, excludeAccountIds, onAdd]
  );

  const canAddFound =
    !disabled &&
    !atCap &&
    !isBlocked &&
    !isExcluded &&
    accountStatus === 'found' &&
    Boolean(normalized);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    if (!canAddFound) return;
    event.preventDefault();
    tryAdd(normalized, {
      name: profile?.displayName,
      avatarUrl: profile?.avatarUrl,
    });
  };

  const pickExclude = useMemo(
    () => [...excludeAccountIds, ...blockedAccountIds],
    [blockedAccountIds, excludeAccountIds]
  );

  return (
    <div className="profile-account-multi-add" onKeyDown={handleKeyDown}>
      <label className="guild-field" htmlFor={fieldId}>
        {fieldLabel ? (
          <span>{fieldLabel}</span>
        ) : (
          <span className="sr-only">Account</span>
        )}
        <NearAccountField
          id={fieldId}
          inputRef={initialFocus ? markSheetInitialField : undefined}
          value={value}
          onValueChange={setValue}
          disabled={disabled || atCap}
          placeholder={nearAccountPlaceholder()}
          status={takenLip ? 'found' : accountStatus}
          statusClass={statusClass}
          aria-invalid={
            takenLip ||
            accountStatus === 'missing' ||
            accountStatus === 'invalid'
          }
        />
      </label>

      {atCap ? <p className="guild-add-member-hint">List is full.</p> : null}

      {canAddFound ? (
        <div className="collection-allowlist-section">
          <div
            className="standing-list guild-add-member-results"
            role="listbox"
            aria-label="Add account"
          >
            <button
              type="button"
              role="option"
              aria-selected={false}
              className="guild-add-member-result os-disabled-ink"
              disabled={disabled}
              onClick={() =>
                tryAdd(normalized, {
                  name: profile?.displayName,
                  avatarUrl: profile?.avatarUrl,
                })
              }
            >
              <StandingIdentity
                accountId={normalized}
                profileName={displayName(
                  normalized,
                  profile?.displayName || undefined
                )}
                avatarUrl={profile?.avatarUrl ?? null}
              />
              <UserPlusIcon
                aria-hidden
                className="collection-allowlist-row-add"
              />
            </button>
          </div>
        </div>
      ) : null}

      <ProfileAccountSearchPicks
        query={value}
        enabled={searchActive && !disabled && !atCap}
        disabled={disabled || atCap}
        excludeAccountIds={pickExclude}
        viewerAccountId={viewerAccountId}
        listAriaLabel="Matching profiles"
        onPick={(accountId) => tryAdd(accountId)}
      />
    </div>
  );
}
