'use client';

import { useLayoutEffect } from 'react';
import { useClaimPlaceLayerDockBack } from '@/contexts/dock-chrome-context';
import {
  readerDockBackLive,
  type ReaderDockPlaceKind,
} from '@/features/home/reader-dock-back';

/**
 * The only place-layer dock claim. `active` is `readerDockBackLive`.
 */
export function PlaceLayerDockClaim({
  kind,
  topOpen,
  onProfileHop,
  readDockVisible,
  fallbackHref,
  onBack,
}: {
  kind: ReaderDockPlaceKind | null;
  topOpen: boolean;
  onProfileHop: boolean;
  readDockVisible: boolean;
  fallbackHref: string;
  onBack: () => void;
}) {
  const active = readerDockBackLive({
    kind,
    topOpen,
    onProfileHop,
    readDockVisible,
  });
  useClaimPlaceLayerDockBack(
    active,
    active
      ? {
          fallbackHref,
          ariaLabel: 'Back',
          onBack,
        }
      : null
  );
  return null;
}

/** Tell the place stack this Read's reply thread. Keyed by layer id. */
export function usePublishReadThread(
  id: string,
  open: boolean,
  onChange: (id: string, open: boolean) => void
): void {
  useLayoutEffect(() => {
    onChange(id, open);
    return () => onChange(id, false);
  }, [id, onChange, open]);
}
