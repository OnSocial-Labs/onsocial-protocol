'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { MouseEvent } from 'react';
import { useOverlayDismissIfMounted } from '@/contexts/overlay-dismiss-context';
import { subscribeBrowserPath } from '@/lib/browser-path';
import { aboutPath, portfolioFeedPath } from '@/lib/overlay-routes';
import { openPortfolioFaceOverlay } from '@/lib/portfolio-face-overlay-nav';
import { prefetchProfilePlace } from '@/lib/profile-place-prefetch';
import {
  portfolioSwipeOpensPage,
  requestPortfolioFeedReveal,
} from '@/lib/portfolio-feed-reveal';

function modifiedClick(event: MouseEvent<HTMLAnchorElement>) {
  return (
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  );
}

/** Quiet face door — only when the About room is set. */
export function PortfolioAboutLink({ accountId }: { accountId: string }) {
  const router = useRouter();
  const href = aboutPath(accountId);
  return (
    <Link
      href={href}
      className="portfolio-about-link"
      scroll={false}
      onPointerDown={() => {
        void prefetchProfilePlace(accountId);
      }}
      onClick={(event) => {
        void prefetchProfilePlace(accountId);
        if (modifiedClick(event)) return;
        event.preventDefault();
        openPortfolioFaceOverlay(href, (next) => router.replace(next));
      }}
    >
      About
    </Link>
  );
}

/** About closer — leaves the essay for the face page (Open page). */
export function PortfolioAboutOpenPageLink({
  accountId,
}: {
  accountId: string;
}) {
  const dismissOverlay = useOverlayDismissIfMounted();

  return (
    <Link
      href={portfolioFeedPath(accountId)}
      className="portfolio-about-link"
      scroll={false}
      onClick={(event) => {
        if (!dismissOverlay) return;
        event.preventDefault();
        dismissOverlay();
        // The page drawer owns its own Back seat. Opening it while the
        // address is still /about lets Close pop that seat and leave /about.
        const revealOnFace = () => {
          if (!portfolioSwipeOpensPage(window.location.pathname)) return false;
          requestPortfolioFeedReveal();
          return true;
        };
        if (revealOnFace()) return;
        const stop = subscribeBrowserPath(() => {
          if (revealOnFace()) stop();
        });
        window.setTimeout(stop, 1500);
      }}
    >
      Open page
    </Link>
  );
}
