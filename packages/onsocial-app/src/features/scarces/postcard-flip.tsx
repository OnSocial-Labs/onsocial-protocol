'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  postcardBackFromHistory,
  postcardFlipNote,
  type PostcardBack,
} from '@/features/scarces/postcard-inscription';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { portfolioPath } from '@/lib/overlay-routes';
import { formatPostTimestamp, postTimestampIso } from '@/lib/post-display';
import { displayName } from '@/lib/profile-display';

/**
 * Front is the drop cover (artwork, expand, play). Back is the latest
 * transfer note. The toggle stays outside the rotating faces so Play
 * never flips the card.
 */
export function PostcardFlip({
  tokenId,
  children,
}: {
  tokenId: string;
  children: ReactNode;
}) {
  const [flipped, setFlipped] = useState(false);
  const [back, setBack] = useState<
    PostcardBack | { kind: 'unavailable' } | null
  >(null);

  useEffect(() => {
    const id = tokenId.trim();
    if (!id) return;
    let cancelled = false;
    const client = createReadOnlyOnSocialClient();
    void client.query.scarces
      .tokenHistory(id, { newestFirst: true, limit: 40 })
      .then((rows) => {
        if (!cancelled) setBack(postcardBackFromHistory(rows));
      })
      .catch(() => {
        if (!cancelled) setBack({ kind: 'unavailable' });
      });
    return () => {
      cancelled = true;
    };
  }, [tokenId]);

  const note = postcardFlipNote(back);
  const inscribed =
    back?.kind === 'note' || back?.kind === 'blank-transfer' ? back : null;
  const senderId = inscribed?.senderId ?? null;
  const sentAtMs = inscribed?.sentAtMs ?? null;
  const sentIso = sentAtMs ? postTimestampIso(sentAtMs) : undefined;

  return (
    <div
      className="postcard-flip"
      data-postcard-flip=""
      data-face={flipped ? 'back' : 'front'}
    >
      <div className="postcard-flip-scene">
        <div
          className="postcard-flip-inner"
          data-flipped={flipped ? 'true' : 'false'}
        >
          <div
            className="postcard-flip-face postcard-flip-front"
            inert={flipped}
          >
            <div className="postcard-flip-face-clip">{children}</div>
          </div>
          <div
            className="postcard-flip-face postcard-flip-back"
            inert={!flipped}
            aria-hidden={!flipped}
            data-postcard-kind={back?.kind ?? 'loading'}
          >
            <div className="postcard-flip-face-clip postcard-flip-back-sheet">
              <p className="postcard-flip-note">{note || '\u00a0'}</p>
              {senderId || sentAtMs ? (
                <p className="postcard-flip-meta">
                  {senderId ? (
                    <Link
                      href={portfolioPath(senderId)}
                      className="postcard-flip-sender"
                    >
                      {displayName(senderId)}
                    </Link>
                  ) : null}
                  {sentAtMs ? (
                    <time
                      className="postcard-flip-when"
                      {...(sentIso ? { dateTime: sentIso } : {})}
                    >
                      {formatPostTimestamp(sentAtMs)}
                    </time>
                  ) : null}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <button
        type="button"
        className="postcard-flip-toggle"
        aria-pressed={flipped}
        aria-label={flipped ? 'Show postcard front' : 'Show postcard back'}
        onClick={() => setFlipped((open) => !open)}
      >
        {flipped ? 'Front' : 'Back'}
      </button>
    </div>
  );
}
