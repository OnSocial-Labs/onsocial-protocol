'use client';

import {
  useLayoutEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { resolveDisplayProfileKind, type ProfileKind } from '@onsocial/sdk';
import { MoodThemeProvider } from '@onsocial/ui';
import { PortfolioHeroTop } from '@/components/portfolio/portfolio-hero-top';
import { useProtocolFacePairActiveAccount } from '@/components/portfolio/protocol-face-pair';
import { useRegisterOsPortalHost } from '@/contexts/os-portal-host-context';
import { portfolioMoodShellStyle } from '@/lib/moods/resolve';
import type {
  PageAvatarMode,
  PublicPageConfig,
  ResolvedPageHero,
} from '@/lib/page-data';
import { resolvePageFace } from '@/lib/page-face';
import {
  livePortfolioPathname,
  portfolioSwipeOpensPage,
} from '@/lib/portfolio-feed-reveal';
import type { ResolvedMood } from '@/lib/moods/types';

interface PortfolioShellProps {
  pageAccountId: string;
  isDao?: boolean;
  /** Optional `profile/kind` for avatar geometry on the frame. */
  profileKind?: ProfileKind | null;
  mood: ResolvedMood;
  config: PublicPageConfig;
  avatarMode?: PageAvatarMode;
  avatarMedia?: ResolvedPageHero | null;
  bannerMedia?: ResolvedPageHero | null;
  isPreviewing?: boolean;
  isPreviewingMood?: boolean;
  children: ReactNode;
}

export function PortfolioShell({
  pageAccountId,
  isDao = false,
  profileKind = null,
  mood,
  config,
  avatarMode = 'standard',
  avatarMedia = null,
  bannerMedia = null,
  isPreviewing = false,
  isPreviewingMood = false,
  children,
}: PortfolioShellProps) {
  const activePairAccount = useProtocolFacePairActiveAccount();
  // The last registered card wins. In the pair, only the settled face may
  // register — otherwise sheets portal into the off-screen card and drop out
  // of the accessibility tree.
  const ownsPortalHost =
    activePairAccount == null || activePairAccount === pageAccountId;
  const registerHost = useRegisterOsPortalHost<HTMLElement>();
  const [frame, setFrame] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!frame || !ownsPortalHost) {
      registerHost(null);
      return;
    }
    registerHost(frame);
    return () => {
      registerHost(null);
    };
  }, [frame, ownsPortalHost, registerHost]);
  const { hero, isCoverLayout } = resolvePageFace({
    config,
    avatarMode,
    avatarMedia,
    bannerMedia,
  });
  const hasBanner = Boolean(hero);
  const isMoodOnly = !hasBanner;
  const isGlassFinish = mood.id === 'glass';
  const shellStyle = portfolioMoodShellStyle(mood.cssVars);
  const swipeOpens = portfolioSwipeOpensPage(
    livePortfolioPathname(usePathname())
  );

  return (
    <MoodThemeProvider moodId={mood.id} style={shellStyle as CSSProperties}>
      <main
        ref={setFrame}
        className={`frame app-surface portfolio-frame${
          swipeOpens ? ' is-portfolio-swipe' : ''
        }`}
        data-page-account={pageAccountId}
        suppressHydrationWarning
        data-profile-kind={resolveDisplayProfileKind(profileKind, isDao)}
        data-mood={mood.id}
        data-mood-preview={isPreviewingMood ? 'true' : undefined}
        data-has-banner={hasBanner ? 'true' : undefined}
        data-mood-only={isMoodOnly ? 'true' : undefined}
        data-avatar-mode={avatarMode}
        data-avatar-cover={isCoverLayout ? 'true' : undefined}
        data-face-preview={isPreviewing ? 'true' : undefined}
        style={shellStyle as CSSProperties}
      >
        <div className="portfolio-page" suppressHydrationWarning>
          {isGlassFinish ? (
            <div className="portfolio-glass-sheet" aria-hidden="true" />
          ) : null}

          <div
            className={
              hasBanner
                ? 'portfolio-banner-region'
                : 'portfolio-banner-region portfolio-banner-region--mood-only'
            }
            aria-hidden="true"
          >
            {hero && isCoverLayout ? (
              <PortfolioHeroTop hero={hero} layout="cover" />
            ) : null}
            {hero && !isCoverLayout ? (
              <PortfolioHeroTop hero={hero} layout="banner" />
            ) : null}
          </div>

          <div className="portfolio-hero portfolio-hero--strip-overlap">
            <div className="portfolio-hero-stack">
              <div className="portfolio-hero-band" aria-hidden />
              {children}
            </div>
            <div className="portfolio-face-slot" aria-hidden />
          </div>
        </div>
      </main>
    </MoodThemeProvider>
  );
}
