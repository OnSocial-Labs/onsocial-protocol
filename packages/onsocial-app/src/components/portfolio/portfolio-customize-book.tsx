'use client';

import { useMemo } from 'react';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import { useResolvedPinnedBook } from '@/hooks/use-portfolio-pin-choices';
import type { PinnedBookChoice } from '@/lib/pinned-book-choices';
import {
  PortfolioCustomizePin,
  type CustomizePinChoice,
} from '@/components/portfolio/portfolio-customize-pin';

function bookByline(entry: PinnedBookChoice): string | null {
  const format = entry.format === 'issue' ? 'Issue' : 'Book';
  return entry.source === 'collected' && entry.creatorId
    ? `${format} · @${entry.creatorId}`
    : format;
}

function bookPinChoice(entry: PinnedBookChoice): CustomizePinChoice {
  return {
    id: entry.id,
    title: entry.title,
    source: entry.source,
    byline: bookByline(entry),
    search: entry.creatorId,
    mediaUrl: entry.mediaUrl ?? null,
  };
}

export function PortfolioCustomizeBook({
  accountId,
  bookId,
  choices,
  ready,
  disabled,
  applyFailed,
  onSave,
}: {
  accountId: string;
  bookId: string | null;
  choices: readonly PinnedBookChoice[];
  ready: boolean;
  disabled: boolean;
  applyFailed: () => boolean;
  onSave: (bookId: string | null) => Promise<string | null>;
}) {
  const resolved = useResolvedPinnedBook(accountId, bookId);

  const pins = useMemo<CustomizePinChoice[]>(() => {
    const mapped = choices.map(bookPinChoice);
    if (
      resolved.eligible &&
      resolved.choice &&
      !mapped.some((entry) => entry.id === resolved.choice?.id)
    ) {
      return [bookPinChoice(resolved.choice), ...mapped];
    }
    return mapped;
  }, [choices, resolved.choice, resolved.eligible]);

  return (
    <PortfolioCustomizePin
      label="Book"
      sheetTitle="Book"
      noneLabel="No book"
      findLabel="Find a book"
      pinnedId={bookId}
      savedMessage={txToastSuccess.bookSaved}
      failedMessage={txToastError.bookSaveFailed}
      choices={pins}
      ready={ready}
      pinEligible={bookId ? resolved.eligible : false}
      disabled={disabled}
      applyFailed={applyFailed}
      onSave={onSave}
    />
  );
}
