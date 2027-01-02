'use client';

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import {
  capturePendingAvatarMorph,
  consumePendingAvatarMorph,
  hasOsPageEnterSettled,
  hasProfilePlaceCoverEntered,
  markOsPageEnterReady,
  morphTargetAvatarFromRect,
  noteProfilePlaceCoverEntered,
} from '@/lib/os-page-enter';
import {
  readProfilePlace,
  subscribeProfilePlace,
} from '@/lib/profile-place-open';

/**
 * Captures tapped avatars on in-app profile links and coordinates the single
 * shared enter motion across instant profile covers and route templates.
 */
export function OsPageEnterHost() {
  useEffect(() => {
    markOsPageEnterReady();

    let cancelMorph: (() => void) | null = null;
    let morphFrame = 0;

    const onClick = (event: MouseEvent) => {
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0
      ) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      capturePendingAvatarMorph(anchor, anchor.getAttribute('href'));
    };

    const unsubscribeCover = subscribeProfilePlace(() => {
      const place = readProfilePlace();
      if (!place) return;
      noteProfilePlaceCoverEntered(place.accountId);
      const morph = consumePendingAvatarMorph(`/@${place.accountId}`);
      if (!morph) return;
      window.cancelAnimationFrame(morphFrame);
      cancelMorph?.();
      morphFrame = window.requestAnimationFrame(() => {
        const coverAvatar = document.querySelector<HTMLElement>(
          '[data-profile-place="true"] .portfolio-avatar'
        );
        cancelMorph = morphTargetAvatarFromRect(coverAvatar, morph.rect);
      });
    });

    document.addEventListener('click', onClick, true);
    return () => {
      window.cancelAnimationFrame(morphFrame);
      cancelMorph?.();
      unsubscribeCover();
      document.removeEventListener('click', onClick, true);
    };
  }, []);

  return null;
}

/**
 * Shared route-enter surface across `(app)` and `[accountId]` routes.
 * Plays the unified `os-content-focus-in` enter over `--os-motion-focus-in` on
 * settled inner content (keeping dock/portal ancestors transform-free and
 * loading skeletons opacity-only), skips cold loads and settled profile cover
 * handoffs, and disables motion under `prefers-reduced-motion: reduce`.
 * Pass `remountOnPathname={false}` inside streaming layouts (like `[accountId]`)
 * so child Suspense boundaries never remount during SSR hydration.
 */
export function OsPageEnter({
  children,
  remountOnPathname = true,
}: {
  children: ReactNode;
  remountOnPathname?: boolean;
}) {
  const pathname = usePathname();
  const rootRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const node = rootRef.current;
    // Skip cold loads (before OsPageEnterHost marks navigation ready) and
    // settled instant-profile cover handoffs so neither flashes or replays.
    if (
      node &&
      (!hasOsPageEnterSettled() || hasProfilePlaceCoverEntered(pathname))
    ) {
      node.dataset.enter = 'settled';
      return;
    }
    if (node && node.dataset.enter === 'settled') {
      delete node.dataset.enter;
    }
    const morph = consumePendingAvatarMorph(pathname);
    if (!morph) return;
    const container = node ?? document;
    const targetAvatar = container.querySelector<HTMLElement>(
      '.portfolio-avatar'
    );
    const cancel = morphTargetAvatarFromRect(targetAvatar, morph.rect);
    return () => {
      cancel?.();
    };
  }, [pathname]);

  return (
    <div
      key={remountOnPathname ? pathname : undefined}
      ref={rootRef}
      className="os-page-enter"
    >
      {children}
    </div>
  );
}
