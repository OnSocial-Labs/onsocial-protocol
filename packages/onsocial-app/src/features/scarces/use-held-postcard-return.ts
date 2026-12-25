'use client';

import { useLayoutEffect, useSyncExternalStore } from 'react';
import {
  heldPostcardReturnFaceFor,
  readHeldPostcardReturnRecord,
  subscribeHeldPostcardReturn,
  takeHeldPostcardReturn,
  type HeldPostcardFaceSide,
  type HeldPostcardReturnHost,
  type HeldPostcardReturnRecord,
} from '@/features/scarces/held-postcard-return';

const serverRecord = (): HeldPostcardReturnRecord | null => null;

/** Saved postcard return for this tab. Server and the first hydrate see none. */
export function useHeldPostcardReturnRecord(): HeldPostcardReturnRecord | null {
  return useSyncExternalStore(
    subscribeHeldPostcardReturn,
    readHeldPostcardReturnRecord,
    serverRecord
  );
}

function postcardCardIsUp(): boolean {
  const card = document.querySelector('.held-postcard-face');
  if (!(card instanceof HTMLElement)) return false;
  const style = getComputedStyle(card);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

function setReturnCover(host: HeldPostcardReturnHost | null) {
  const root = document.documentElement;
  if (!host) {
    delete root.dataset.postcardReturnCover;
    return;
  }
  root.dataset.postcardReturnCover = host;
}

/**
 * Reopen side for this host after a sender Back.
 * The host stays covered until the card is on screen, then the key is consumed.
 * Render stays on the store so hydrate matches the server. The cover reads
 * session storage in the layout pass, before that first paint.
 */
export function useHeldPostcardReturnResume(
  host: HeldPostcardReturnHost,
  tokenId?: string,
  enabled = true
): { tokenId: string; face: HeldPostcardFaceSide } | null {
  const record = useHeldPostcardReturnRecord();
  const wanted = tokenId?.trim() ?? '';
  const anyToken = tokenId === undefined;
  const recordToken = record?.tokenId?.trim() ?? '';
  const tokenOk = anyToken || (wanted !== '' && wanted === recordToken);
  const face =
    enabled && recordToken && tokenOk
      ? heldPostcardReturnFaceFor(record, recordToken, host)
      : null;

  useLayoutEffect(() => {
    if (!enabled) return;
    const current = readHeldPostcardReturnRecord();
    const id = current?.tokenId?.trim() ?? '';
    if (!id || (!anyToken && wanted !== id)) return;
    const side = heldPostcardReturnFaceFor(current, id, host);
    if (!side) return;

    const settle = () => {
      if (!postcardCardIsUp()) {
        setReturnCover(host);
        return false;
      }
      takeHeldPostcardReturn(id);
      setReturnCover(null);
      return true;
    };
    if (settle()) return;

    let frame = 0;
    const tick = () => {
      if (settle()) return;
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
      if (document.documentElement.dataset.postcardReturnCover === host) {
        setReturnCover(null);
      }
    };
  }, [anyToken, enabled, face, host, record, wanted]);

  if (!face || !recordToken) return null;
  return { tokenId: recordToken, face };
}

/**
 * Cover the return host even before that host remounts. Back from a drop
 * overlay lands on Collectibles first; the overlay URL comes back after.
 */
export function useHeldPostcardReturnCover(): void {
  const record = useHeldPostcardReturnRecord();

  useLayoutEffect(() => {
    if (!record?.left) return;
    const host = record.host;
    const settle = () => {
      if (!postcardCardIsUp()) {
        setReturnCover(host);
        return false;
      }
      setReturnCover(null);
      return true;
    };
    if (settle()) return;

    let frame = 0;
    const started = performance.now();
    const tick = () => {
      if (settle()) return;
      // A missed restore must not leave Collectibles covered.
      if (performance.now() - started > 1200) {
        setReturnCover(null);
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [record]);
}

/** Stays mounted with the app so Back can cover before the host remounts. */
export function HeldPostcardReturnCover() {
  useHeldPostcardReturnCover();
  return null;
}
