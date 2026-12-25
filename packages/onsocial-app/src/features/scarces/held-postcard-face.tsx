'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { usePathname } from 'next/navigation';
import { ChevronLeftIcon, ChevronRightIcon, IpfsImg } from '@onsocial/ui';
import { OsMediaFaceShell } from '@/components/os/os-media-face-shell';
import { useRememberOsFaceLeaveOrigin } from '@/components/providers/os-face-leave-provider';
import {
  isUnmodifiedPrimaryClick,
  usePostThreadLayer,
} from '@/features/home/post-thread-layer';
import { PostcardFlip } from '@/features/scarces/postcard-flip';
import { prefetchPostcardBack } from '@/features/scarces/postcard-back-ahead';
import {
  armHeldPostcardReturn,
  heldPostcardReturnPending,
  rememberHeldPostcardReturn,
  type HeldPostcardFaceSide,
  type HeldPostcardReturnHost,
} from '@/features/scarces/held-postcard-return';
import { SCARCE_Z } from '@/features/scarces/scarce-overlay-z';
import { createAppCache } from '@/lib/app-cache';
import { useMediaFacesYielded } from '@/lib/media-face-session';
import { OsRowAction } from '@/lib/os-row-action';

type RememberedOpener = {
  el: HTMLElement;
  aria: string | null;
  text: string;
  dialogLabel: string | null;
};

/**
 * Survives the profile hop, which can unmount the card before Back reopens it.
 * Entries hold DOM nodes, so a hop that never returns must not keep them.
 */
const POSTCARD_OPENER_LIMIT = 8;

const rememberedOpeners = createAppCache<RememberedOpener>({
  name: 'postcard-openers',
  max: POSTCARD_OPENER_LIMIT,
});

function rememberPostcardOpener(tokenId: string) {
  const id = tokenId.trim();
  if (!id) return;
  if (rememberedOpeners.has(id)) return;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return;
  if (active.closest('.held-postcard-face')) return;
  rememberedOpeners.set(id, {
    el: active,
    aria: active.getAttribute('aria-label'),
    text: (active.textContent || '').trim(),
    dialogLabel: active.closest('[role="dialog"]') ? 'dialog' : null,
  });
}

function openerMatches(saved: RememberedOpener, el: HTMLElement): boolean {
  if (el.getClientRects().length === 0) return false;
  if (saved.aria) return el.getAttribute('aria-label') === saved.aria;
  return Boolean(saved.text) && (el.textContent || '').trim() === saved.text;
}

function postcardOpenerElement(saved: RememberedOpener): HTMLElement | null {
  if (
    saved.el.isConnected &&
    saved.el.getClientRects().length > 0 &&
    (!saved.dialogLabel || saved.el.closest('[role="dialog"]'))
  ) {
    return saved.el;
  }
  const matches = [
    ...document.querySelectorAll<HTMLElement>('button, a'),
  ].filter((el) => openerMatches(saved, el));
  if (saved.dialogLabel) {
    const inDialog = matches.find((el) => el.closest('[role="dialog"]'));
    if (inDialog) return inDialog;
  }
  return matches[0] ?? null;
}

function focusPostcardOpener(tokenId: string) {
  const saved = rememberedOpeners.get(tokenId.trim());
  if (!saved) return;
  postcardOpenerElement(saved)?.focus({ preventScroll: true });
}

function forgetPostcardOpener(tokenId: string) {
  rememberedOpeners.delete(tokenId.trim());
}

/**
 * Held postcard face — the card full size: front art, the transfer note on
 * the flip. The flip lives here only; vault rows, edition lists, and the
 * drop cover open this face instead of flipping inline. Back closes just
 * the face. The header action pill turns the card, and a tap on the card does too.
 * Several held copies walk with
 * chevrons or ← → without leaving.
 */
export function HeldPostcardFace({
  open,
  onClose,
  title,
  cover = null,
  collectionId = null,
  tokenId,
  resumeFace = 'front',
  returnHost = 'shelf',
  onPrev,
  onNext,
  warmTokenIds,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  cover?: string | null;
  collectionId?: string | null;
  tokenId: string;
  /** Side to show when Back reopens this card after a sender hop. */
  resumeFace?: HeldPostcardFaceSide;
  /** Host that should reopen this card after the sender hop. */
  returnHost?: HeldPostcardReturnHost;
  /** Walk held copies without leaving the face. */
  onPrev?: () => void;
  onNext?: () => void;
  /** Adjacent copies to warm so a walk paints the next note at once. */
  warmTokenIds?: readonly string[];
}) {
  const art = cover?.trim() || '';
  const hasNav = Boolean(onPrev || onNext);
  const facesYielded = useMediaFacesYielded();
  const { leaveToProfile } = usePostThreadLayer();
  const rememberFaceLeaveOrigin = useRememberOsFaceLeaveOrigin();
  const pathname = usePathname();
  // Yield hides this card. On a drop overlay that uncovers the drop until the
  // profile route is the screen. Keep the card up until that path lands.
  const profileFaceOnScreen = /^\/@[^/]+$/.test(pathname);
  const seenPathRef = useRef<string | null>(null);
  const startFace: HeldPostcardFaceSide = resumeFace;
  const [flipped, setFlipped] = useState(resumeFace === 'back');
  const lastFlippedRef = useRef(flipped);
  const resumeAppliedRef = useRef<string | null>(null);
  const turnLabel = flipped ? 'Show front' : 'Show back';

  // A closed face can stay mounted on the front. Back reopens the saved side
  // before paint, and that reopen is not a user turn.
  useLayoutEffect(() => {
    if (!open) {
      resumeAppliedRef.current = null;
      return;
    }
    const key = `${tokenId}:${resumeFace}`;
    if (resumeAppliedRef.current === key) return;
    resumeAppliedRef.current = key;
    const next = resumeFace === 'back';
    lastFlippedRef.current = next;
    setFlipped(next);
  }, [open, resumeFace, tokenId]);

  const onFaceChange = useCallback((face: HeldPostcardFaceSide) => {
    setFlipped(face === 'back');
  }, []);

  // The side that held focus becomes inert. Land on the header turn control.
  // Skip the first paint so open focus stays on Back, or on the sender.
  useLayoutEffect(() => {
    if (lastFlippedRef.current === flipped) return;
    lastFlippedRef.current = flipped;
    document
      .querySelector<HTMLButtonElement>(
        '.held-postcard-face .os-app-screen-actions .os-sheet-action'
      )
      ?.focus({ preventScroll: true });
  }, [flipped]);

  // A hop can leave this card mounted. Mark the return once this screen
  // is left, so Back can reopen the card. The shelf consumes the key.
  useEffect(() => {
    if (!open) {
      seenPathRef.current = null;
      return;
    }
    const seen = seenPathRef.current;
    seenPathRef.current = pathname;
    if (seen && seen !== pathname) armHeldPostcardReturn();
  }, [open, pathname]);

  useEffect(() => {
    if (!open) return;
    void prefetchPostcardBack(tokenId);
    for (const id of warmTokenIds ?? []) void prefetchPostcardBack(id);
  }, [open, tokenId, warmTokenIds]);

  // Focusing Back can scroll the overflow-hidden host, which carries this
  // absolute face up and clips the close control. The host stays at rest
  // while the card is open.
  useLayoutEffect(() => {
    if (!open) return;
    const face = document.querySelector('.held-postcard-face');
    const host = face?.parentElement;
    if (!(host instanceof HTMLElement)) return;
    const pin = () => {
      if (host.scrollTop !== 0) host.scrollTop = 0;
    };
    pin();
    host.addEventListener('scroll', pin);
    const frame = window.requestAnimationFrame(pin);
    return () => {
      window.cancelAnimationFrame(frame);
      host.removeEventListener('scroll', pin);
      pin();
    };
  }, [open, tokenId]);

  // Remember while the opener still has focus, and put focus back on it
  // before the drop sheet covers itself. Profile Back lets that sheet focus
  // Back first; covering then has to save the opener, or close returns to Back.
  useLayoutEffect(() => {
    if (!open) return;
    rememberPostcardOpener(tokenId);
    focusPostcardOpener(tokenId);
  }, [open, tokenId]);

  useEffect(() => {
    if (!open) return;
    // After the drop trap, and before this card's trap records the opener.
    queueMicrotask(() => focusPostcardOpener(tokenId));
  }, [open, tokenId]);

  useEffect(() => {
    if (open) return;
    // A hop unmounts the card while the profile is opening. Leave focus there.
    if (heldPostcardReturnPending(tokenId)) return;
    // The drop sheet can focus Back again after this card leaves. Restore
    // the opener after that, or close lands on the drop Back control.
    let frame = 0;
    let cancelled = false;
    let tries = 0;
    const restoreWhenDropSettles = () => {
      if (cancelled) return;
      if (document.querySelector('.held-postcard-face')) {
        frame = window.requestAnimationFrame(restoreWhenDropSettles);
        return;
      }
      // The drop trap can take focus back to Back after the card leaves.
      // Keep the opener until that settle finishes.
      focusPostcardOpener(tokenId);
      tries += 1;
      const saved = rememberedOpeners.get(tokenId.trim());
      const opener = saved ? postcardOpenerElement(saved) : null;
      if (opener && document.activeElement !== opener && tries < 12) {
        frame = window.requestAnimationFrame(restoreWhenDropSettles);
        return;
      }
      forgetPostcardOpener(tokenId);
    };
    frame = window.requestAnimationFrame(restoreWhenDropSettles);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [open, tokenId]);

  useEffect(() => {
    if (!open || startFace !== 'back') return;
    let frame = 0;
    let tries = 0;
    const focusSender = () => {
      const face = document.querySelector('.held-postcard-face');
      const link = document.querySelector(
        '.held-postcard-face .postcard-flip-meta a.drops-discovery-party'
      );
      // The trap records the opener only while focus is still outside the
      // card. It moves focus in after the enter frame. Landing on the sender
      // before that leaves close with nowhere to return.
      if (
        face instanceof HTMLElement &&
        link instanceof HTMLElement &&
        face.contains(document.activeElement)
      ) {
        link.focus();
        return;
      }
      tries += 1;
      if (tries < 30) frame = window.requestAnimationFrame(focusSender);
    };
    frame = window.requestAnimationFrame(focusSender);
    return () => window.cancelAnimationFrame(frame);
  }, [open, startFace, tokenId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' && onPrev) {
        event.preventDefault();
        onPrev();
      } else if (event.key === 'ArrowRight' && onNext) {
        event.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onPrev, onNext]);

  const leaveFromSender = (event: MouseEvent<HTMLDivElement>) => {
    if (!isUnmodifiedPrimaryClick(event)) return;
    const node = event.target;
    if (!(node instanceof Element)) return;
    const anchor = node.closest('.postcard-flip-meta a.drops-discovery-party');
    if (!(anchor instanceof HTMLAnchorElement)) return;
    const href = anchor.getAttribute('href');
    if (!href) return;
    // The drop may park under the profile, or the page may unmount.
    // Either way Back has to reopen this card on the side that left.
    // Overlay URLs live in window.location. Profile Back follows the Next
    // screen, so that vault or drop page is the leave origin.
    rememberHeldPostcardReturn(tokenId, flipped ? 'back' : 'front', returnHost);
    if (pathname) rememberFaceLeaveOrigin(pathname);
    if (leaveToProfile(href)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return (
    <OsMediaFaceShell
      open={open}
      onClose={onClose}
      title={title}
      closeAriaLabel="Back from postcard"
      zIndex={SCARCE_Z.nestedOverCommerce}
      screenHeader
      stageLayout="fixed"
      className="held-postcard-face"
      contentClassName="held-postcard-face-body"
      yielded={facesYielded && profileFaceOnScreen}
      mediaPostKey={`held-postcard:${collectionId?.trim() || tokenId.trim()}`}
      actions={
        <OsRowAction
          className="os-header-commit"
          onClick={() => setFlipped((side) => !side)}
        >
          {turnLabel}
        </OsRowAction>
      }
    >
      <div
        className="held-postcard-face-stack"
        onClickCapture={leaveFromSender}
      >
        <PostcardFlip
          key={`${tokenId}:${startFace}`}
          tokenId={tokenId}
          startFace={startFace}
          flipped={flipped}
          onFaceChange={onFaceChange}
        >
          {art ? (
            <IpfsImg src={art} alt="" decoding="async" />
          ) : (
            <span className="held-postcard-face-art is-empty" aria-hidden />
          )}
        </PostcardFlip>
        {hasNav ? (
          <div
            className="drop-art-overlay-nav-row held-postcard-face-nav"
            role="group"
            aria-label="Held copies"
          >
            {onPrev ? (
              <button
                type="button"
                className="drop-art-overlay-nav drop-art-overlay-nav--prev"
                aria-label="Previous copy"
                onClick={onPrev}
              >
                <ChevronLeftIcon className="drop-cal-nav-icon" aria-hidden />
              </button>
            ) : (
              <span className="drop-art-overlay-nav-spacer" aria-hidden />
            )}
            {onNext ? (
              <button
                type="button"
                className="drop-art-overlay-nav drop-art-overlay-nav--next"
                aria-label="Next copy"
                onClick={onNext}
              >
                <ChevronRightIcon className="drop-cal-nav-icon" aria-hidden />
              </button>
            ) : (
              <span className="drop-art-overlay-nav-spacer" aria-hidden />
            )}
          </div>
        ) : null}
      </div>
    </OsMediaFaceShell>
  );
}
