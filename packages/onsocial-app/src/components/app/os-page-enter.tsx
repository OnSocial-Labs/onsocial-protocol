'use client';

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import {
  capturePendingAvatarMorph,
  consumePendingAvatarMorph,
  consumeProfilePlaceCoverEntered,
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
 * Keyed on pathname only so query-param filter/thread updates stay mounted.
 * Plays one expand-in over `--os-motion-appear` on in-app hops, skips cold
 * loads and settled profile cover handoffs, and disables motion under
 * `prefers-reduced-motion: reduce`.
 */
export function OsPageEnter({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const rootRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const node = rootRef.current;
    if (node && consumeProfilePlaceCoverEntered(pathname)) {
      node.dataset.enter = 'settled';
      return;
    }
    markOsPageEnterReady();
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
    <div key={pathname} ref={rootRef} className="os-page-enter">
      {children}
    </div>
  );
}
