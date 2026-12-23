'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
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
 * A tap on the card turns it. The sender stays the shared profile link.
 */
export function PostcardFlip({
  tokenId,
  startFace = 'front',
  onFaceChange,
  children,
}: {
  tokenId: string;
  startFace?: HeldPostcardFaceSide;
  onFaceChange?: (face: HeldPostcardFaceSide) => void;
  children: ReactNode;
}) {
  const [flipped, setFlipped] = useState(startFace === 'back');
  const [back, setBack] = useState<PostcardBack | null>(() =>
    peekPostcardBack(tokenId)
  );
  const frontTurnRef = useRef<HTMLButtonElement>(null);
  const backTurnRef = useRef<HTMLButtonElement>(null);
  const lastFlippedRef = useRef(flipped);

  useEffect(() => {
    onFaceChange?.(flipped ? 'back' : 'front');
  }, [flipped, onFaceChange]);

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

  const turnTo = (next: boolean) => setFlipped(next);

  // The side that held focus becomes inert, which drops focus to the page.
  // Land on the turn control for the side now showing. Skip the first paint
  // so open focus stays on Back, or on the sender when Back reopens the card.
  useLayoutEffect(() => {
    if (lastFlippedRef.current === flipped) return;
    lastFlippedRef.current = flipped;
    const node = flipped ? backTurnRef.current : frontTurnRef.current;
    node?.focus({ preventScroll: true });
  }, [flipped]);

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
                  <button
                    ref={frontTurnRef}
                    type="button"
                    className="held-postcard-face-art"
                    aria-label="Show postcard back"
                    aria-pressed={flipped}
                    onClick={() => turnTo(true)}
                  >
                    {children}
                  </button>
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
                  <button
                    ref={backTurnRef}
                    type="button"
                    className="postcard-flip-turn"
                    aria-label="Show postcard front"
                    aria-pressed={flipped}
                    onClick={() => turnTo(false)}
                  />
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
