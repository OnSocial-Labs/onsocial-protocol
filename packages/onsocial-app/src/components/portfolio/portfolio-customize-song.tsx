'use client';

import { useMemo } from 'react';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import { useResolvedPinnedSong } from '@/hooks/use-portfolio-pin-choices';
import type { PinnedSongChoice } from '@/lib/pinned-song-choices';
import {
  PortfolioCustomizePin,
  type CustomizePinChoice,
} from '@/components/portfolio/portfolio-customize-pin';

function songByline(entry: PinnedSongChoice): string | null {
  return entry.creatorId ? `@${entry.creatorId}` : null;
}

function songPinChoice(entry: PinnedSongChoice): CustomizePinChoice {
  return {
    id: entry.id,
    title: entry.title,
    source: entry.source,
    byline: songByline(entry),
    search: [
      entry.creatorId,
      ...(entry.tracks ?? []).map((track) => track.title),
    ]
      .filter(Boolean)
      .join(' '),
    mediaUrl: entry.mediaUrl ?? null,
    ...(entry.tracks ? { tracks: entry.tracks } : {}),
  };
}

export function PortfolioCustomizeSong({
  accountId,
  songId,
  songStart = null,
  choices,
  ready,
  disabled,
  applyFailed,
  onSave,
}: {
  accountId: string;
  songId: string | null;
  songStart?: number | null;
  choices: readonly PinnedSongChoice[];
  ready: boolean;
  disabled: boolean;
  applyFailed: () => boolean;
  onSave: (
    songId: string | null,
    songStart?: number | null
  ) => Promise<string | null>;
}) {
  const resolved = useResolvedPinnedSong(accountId, songId);

  const pins = useMemo<CustomizePinChoice[]>(() => {
    const mapped = choices.map(songPinChoice);
    if (
      resolved.eligible &&
      resolved.choice &&
      !mapped.some((entry) => entry.id === resolved.choice?.id)
    ) {
      return [songPinChoice(resolved.choice), ...mapped];
    }
    return mapped;
  }, [choices, resolved.choice, resolved.eligible]);

  return (
    <PortfolioCustomizePin
      label="Song"
      sheetTitle="Song"
      noneLabel="No song"
      findLabel="Find a song"
      pinnedId={songId}
      pinnedStart={songStart}
      savedMessage={txToastSuccess.songSaved}
      failedMessage={txToastError.songSaveFailed}
      choices={pins}
      ready={ready}
      pinEligible={songId ? resolved.eligible : false}
      disabled={disabled}
      applyFailed={applyFailed}
      onSave={onSave}
    />
  );
}
