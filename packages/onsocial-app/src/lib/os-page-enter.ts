'use client';

import { readMotionAppearMs } from '@/lib/os-motion-appear';
import { profileFaceAccountId } from '@/lib/profile-place-open';

const MORPH_AVATAR_SELECTOR =
  '.account-avatar, .drops-discovery-party-avatar, .guild-facepile-avatar, .avatar-shell';
const PENDING_MORPH_MAX_AGE_MS = 1_500;
const COVER_ENTER_MAX_AGE_MS = 8_000;

export type PendingAvatarMorph = {
  accountId: string;
  rect: { left: number; top: number; width: number; height: number };
  at: number;
};

let pendingMorph: PendingAvatarMorph | null = null;
let initialMountSettled = false;
let lastCoverEnter: { accountId: string; at: number } | null = null;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** True after the initial SSR/hydration paint so cold loads never replay enter motion. */
export function markOsPageEnterReady(): void {
  initialMountSettled = true;
  if (typeof document !== 'undefined' && document.documentElement?.dataset) {
    document.documentElement.dataset.osNavReady = '1';
  }
}

export function hasOsPageEnterSettled(): boolean {
  return initialMountSettled;
}

/**
 * Record that the profile cover already ran the shared enter animation on tap,
 * so when the server `[accountId]` route commits underneath it swaps in place
 * without replaying a second fade/expand.
 */
export function noteProfilePlaceCoverEntered(accountId: string): void {
  const normalized = accountId.trim().toLowerCase();
  if (!normalized) return;
  lastCoverEnter = { accountId: normalized, at: Date.now() };
}

export function hasProfilePlaceCoverEntered(
  pathname: string | null | undefined
): boolean {
  if (!lastCoverEnter) return false;
  const targetAccountId = profileFaceAccountId(pathname);
  if (!targetAccountId) {
    lastCoverEnter = null;
    return false;
  }
  const fresh = Date.now() - lastCoverEnter.at <= COVER_ENTER_MAX_AGE_MS;
  if (!fresh) {
    lastCoverEnter = null;
    return false;
  }
  return lastCoverEnter.accountId === targetAccountId;
}

/** Locate the closest visible avatar inside or alongside a tapped profile trigger. */
export function findMorphAvatarElement(trigger: Element | null): Element | null {
  if (!trigger) return null;
  const inside = trigger.querySelector(MORPH_AVATAR_SELECTOR);
  if (inside) return inside;
  const row = trigger.closest(
    '.standing-row, .post-card-header, .drops-discovery-party, .person-peek-identity, .launcher-mine-card'
  );
  return row?.querySelector(MORPH_AVATAR_SELECTOR) ?? null;
}

/** Record a tapped avatar so the destination profile header can morph from its rect. */
export function capturePendingAvatarMorph(
  trigger: Element | null,
  href: string | null | undefined
): PendingAvatarMorph | null {
  if (typeof window === 'undefined' || prefersReducedMotion()) return null;
  const accountId = profileFaceAccountId(href);
  if (!accountId) return null;
  const avatar = findMorphAvatarElement(trigger);
  if (!avatar) return null;
  const box = avatar.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return null;
  pendingMorph = {
    accountId,
    rect: {
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
    },
    at: Date.now(),
  };
  return pendingMorph;
}

export function consumePendingAvatarMorph(
  pathname: string | null | undefined
): PendingAvatarMorph | null {
  if (!pendingMorph) return null;
  const current = pendingMorph;
  pendingMorph = null;
  if (Date.now() - current.at > PENDING_MORPH_MAX_AGE_MS) return null;
  const targetAccountId = profileFaceAccountId(pathname);
  if (!targetAccountId || targetAccountId !== current.accountId) return null;
  return current;
}

/**
 * FLIP morph from the tapped source avatar rect into the destination header
 * avatar over `--os-motion-appear`. Never waits for data; no-op under reduced motion.
 */
export function morphTargetAvatarFromRect(
  target: HTMLElement | null,
  sourceRect: PendingAvatarMorph['rect']
): (() => void) | null {
  if (!target || prefersReducedMotion()) return null;
  if (typeof target.animate !== 'function') return null;
  const dest = target.getBoundingClientRect();
  if (dest.width <= 0 || dest.height <= 0) return null;
  // Use unscaled layout dimensions when an ancestor (`.portfolio-page`) is
  // mid-`os-content-focus-in` scale so the FLIP ratio matches settled geometry.
  const destWidth = target.offsetWidth > 0 ? target.offsetWidth : dest.width;
  const destHeight = target.offsetHeight > 0 ? target.offsetHeight : dest.height;
  const dx =
    sourceRect.left + sourceRect.width / 2 - (dest.left + dest.width / 2);
  const dy =
    sourceRect.top + sourceRect.height / 2 - (dest.top + dest.height / 2);
  const scaleX = Math.max(0.25, Math.min(2.5, sourceRect.width / destWidth));
  const scaleY = Math.max(0.25, Math.min(2.5, sourceRect.height / destHeight));
  const durationMs = readMotionAppearMs();
  const anim = target.animate(
    [
      {
        transform: `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`,
        transformOrigin: 'center center',
      },
      {
        transform: 'translate(0px, 0px) scale(1, 1)',
        transformOrigin: 'center center',
      },
    ],
    {
      duration: durationMs,
      easing: 'cubic-bezier(0.2, 0.9, 0.24, 1)',
      fill: 'none',
    }
  );
  return () => {
    try {
      anim.cancel();
    } catch {
      // Ignore already-finished animations.
    }
  };
}

export function resetOsPageEnterForTests(): void {
  pendingMorph = null;
  initialMountSettled = false;
  lastCoverEnter = null;
}
