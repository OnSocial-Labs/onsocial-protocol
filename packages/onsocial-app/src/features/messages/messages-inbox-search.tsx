'use client';

import { MessageFillIcon } from '@onsocial/ui';
import { OsAppChromeNavSearch } from '@/components/app/os-app-chrome-nav-search';
import type { DmInboxRow } from '@/features/messages/messages-views';
import { PROFILE_SEARCH_MAX_QUERY_LENGTH } from '@/lib/profile-account-search';

export const DM_PEOPLE_SEARCH_DEBOUNCE_MS = 200;

export function filterDmInboxRows(
  rows: readonly DmInboxRow[],
  query: string
): DmInboxRow[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...rows];
  return rows.filter((row) =>
    [row.title, row.peerAccountId, row.preview].some((part) =>
      part.toLowerCase().includes(needle)
    )
  );
}

/** Nav search for `/messages`. Filters the inbox; the panel searches people. */
export function MessagesInboxSearch({
  value,
  onValueChange,
}: {
  value: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <OsAppChromeNavSearch
      value={value}
      onValueChange={onValueChange}
      placeholder="Search messages and people"
      maxLength={PROFILE_SEARCH_MAX_QUERY_LENGTH}
      clearAriaLabel="Clear search"
      ariaLabel="Search messages and people"
      idleClassName="discover-nav-search-field"
      leadingIcon={
        <MessageFillIcon className="search-field-icon" aria-hidden />
      }
    />
  );
}
