'use client';

import { useEffect, useSyncExternalStore } from 'react';
import {
  peekScarcePersonalNote,
  prefetchScarcePersonalNotes,
  scarceNotesVersion,
  subscribeScarceNotes,
} from '@/features/scarces/scarce-note-ahead';
import type { ScarcePersonalNote } from '@/features/scarces/scarce-transfer-note';

function tokenKey(tokenIds: readonly string[]): string {
  return [...new Set(tokenIds.map((id) => id.trim()).filter(Boolean))]
    .sort()
    .join('\0');
}

/** Personal notes for the copies on screen. Unknown copies stay quiet. */
export function useScarcePersonalNotes(
  tokenIds: readonly string[],
  enabled: boolean
): {
  noteFor: (tokenId: string) => ScarcePersonalNote | null | undefined;
  anyNote: boolean;
} {
  const key = enabled ? tokenKey(tokenIds) : '';
  useSyncExternalStore(subscribeScarceNotes, scarceNotesVersion, () => 0);
  useEffect(() => {
    if (!key) return;
    void prefetchScarcePersonalNotes(key.split('\0'));
  }, [key]);

  const noteFor = (tokenId: string) =>
    enabled ? peekScarcePersonalNote(tokenId) : null;
  const anyNote = enabled
    ? tokenIds.some((id) => Boolean(peekScarcePersonalNote(id)?.memo))
    : false;
  return { noteFor, anyNote };
}
