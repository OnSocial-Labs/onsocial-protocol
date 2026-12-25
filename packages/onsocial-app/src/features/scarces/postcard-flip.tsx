'use client';

import {
  useEffect,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { DiscoveryPartyStack } from '@/components/discovery/discovery-party-stack';
import {
  postcardFlipNote,
  type PostcardBack,
} from '@/features/scarces/postcard-inscription';
import {
  peekPostcardBack,
  prefetchPostcardBack,
  retryPostcardBack,
} from '@/features/scarces/postcard-back-ahead';
import type { HeldPostcardFaceSide } from '@/features/scarces/held-postcard-return';
import { OsEmptyAction } from '@/lib/os-empty-action';
import {
  formatWritingShelfTimestamp,
  postTimestampIso,
} from '@/lib/post-display';

/**
 * Front is the drop cover. Back is the latest transfer note.
 * A tap on the card turns it. The header button is the named turn control.
 * The sender stays the shared profile link.
 */
export function PostcardFlip({
  tokenId,
  startFace = 'front',
  flipped: flippedProp,
  onFaceChange,
  children,
}: {
  tokenId: string;
  startFace?: HeldPostcardFaceSide;
  /** When set, the header owns the side. */
  flipped?: boolean;
  onFaceChange?: (face: HeldPostcardFaceSide) => void;
  children: ReactNode;
}) {
  const [uncontrolled, setUncontrolled] = useState(startFace === 'back');
  const flipped = flippedProp ?? uncontrolled;
  const [back, setBack] = useState<PostcardBack | null>(() =>
    peekPostcardBack(tokenId)
  );

  useEffect(() => {
    const id = tokenId.trim();
    if (!id) return;
    let cancelled = false;
    void prefetchPostcardBack(id).then((next) => {
      if (!cancelled) setBack(next);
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

  const turnTo = (next: boolean) => {
    if (flippedProp === undefined) setUncontrolled(next);
    onFaceChange?.(next ? 'back' : 'front');
  };

  const turnFromBack = (event: MouseEvent<HTMLDivElement>) => {
    const node = event.target;
    if (!(node instanceof Element)) return;
    if (node.closest('a, button')) return;
    turnTo(false);
  };

  return (
    <div className="postcard-flip-column">
      <div className="held-postcard-face-stage">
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
                <div className="postcard-flip-face-clip">
                  <div
                    className="held-postcard-face-art"
                    onClick={() => turnTo(true)}
                  >
                    {children}
                  </div>
                </div>
              </div>
              <div
                className="postcard-flip-face postcard-flip-back"
                inert={!flipped}
                aria-hidden={!flipped}
                aria-busy={back == null}
                data-postcard-kind={back?.kind ?? 'loading'}
              >
                <div
                  className="postcard-flip-face-clip postcard-flip-back-sheet"
                  onClick={turnFromBack}
                >
                  <p className="postcard-flip-note">{note}</p>
                  {back?.kind === 'unavailable' ? (
                    <OsEmptyAction
                      onClick={() => {
                        setBack(null);
                        void retryPostcardBack(tokenId).then(setBack);
                      }}
                    >
                      Try again
                    </OsEmptyAction>
                  ) : null}
                  {senderId || sentAtMs ? (
                    <p className="postcard-flip-meta">
                      {senderId ? (
                        <DiscoveryPartyStack
                          accountId={senderId}
                          lead={false}
                          handle={false}
                        />
                      ) : null}
                      {sentAtMs ? (
                        <time
                          className="postcard-flip-when"
                          {...(sentIso ? { dateTime: sentIso } : {})}
                        >
                          {formatWritingShelfTimestamp(sentAtMs)}
                        </time>
                      ) : null}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
