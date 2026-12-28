'use client';

import { useMemo, useSyncExternalStore } from 'react';
import {
  getGlobalViewerBlockLedgerVersion,
  subscribeGlobalViewerBlockLedger,
} from '@/lib/viewer-block-global';
import {
  getGlobalViewerMuteLedgerVersion,
  subscribeGlobalViewerMuteLedger,
} from '@/lib/viewer-mute-global';
import type { PostRow } from '@onsocial/sdk';
import { isRepostRefType } from '@/lib/post-relation';
import { getViewerHiddenAccountIdSet } from '@/lib/viewer-mute-block-filter';

function subscribeHiddenAuthors(onChange: () => void) {
  const mute = subscribeGlobalViewerMuteLedger(onChange);
  const block = subscribeGlobalViewerBlockLedger(onChange);
  return () => {
    mute();
    block();
  };
}

function hiddenAuthorsVersion() {
  return `${getGlobalViewerMuteLedgerVersion()}:${getGlobalViewerBlockLedgerVersion()}`;
}

function serverHiddenAuthorsVersion() {
  return '';
}

/** Changes when the viewer mutes or blocks someone. Empty during hydration. */
export function useHiddenAuthorsVersion(): string {
  return useSyncExternalStore(
    subscribeHiddenAuthors,
    hiddenAuthorsVersion,
    serverHiddenAuthorsVersion
  );
}

type AuthoredRow = Pick<
  PostRow,
  'accountId' | 'parentAuthor' | 'refAuthor' | 'refType'
>;

/** Posts whose author, answered author, or reposted author is not hidden. */
export function withoutHiddenPostAuthors<T extends AuthoredRow>(
  rows: readonly T[]
): T[] {
  const hidden = getViewerHiddenAccountIdSet();
  if (hidden.size === 0) return [...rows];
  const shown = (id: string | null | undefined) =>
    !id || !hidden.has(id.trim().toLowerCase());
  return rows.filter(
    (row) =>
      shown(row.accountId) &&
      shown(row.parentAuthor) &&
      (!isRepostRefType(row.refType) || shown(row.refAuthor))
  );
}

/** Rows without the authors this viewer has muted or blocked. */
export function useWithoutHiddenAuthors<T extends AuthoredRow>(
  rows: readonly T[]
): readonly T[] {
  const version = useHiddenAuthorsVersion();
  return useMemo(
    () => (version ? withoutHiddenPostAuthors(rows) : rows),
    [rows, version]
  );
}
