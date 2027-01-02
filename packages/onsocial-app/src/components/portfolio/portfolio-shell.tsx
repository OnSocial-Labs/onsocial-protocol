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
  /** Cover paints a reserved hero until avatarMode and heroSource are known. */
  layoutKnown?: boolean;
  moodKnown?: boolean;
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
  layoutKnown = true,
  moodKnown = true,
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
  const [faceMedia, setFaceMedia] = useState<'waiting' | 'ready' | 'late'>(
    'waiting'
  );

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
  const resolved = layoutKnown
    ? resolvePageFace({
        config,
        avatarMode,
        avatarMedia,
        bannerMedia,
      })
    : { hero: null, isCoverLayout: false };
  const { hero, isCoverLayout } = resolved;
  const hasBanner = layoutKnown && Boolean(hero);
  const isMoodOnly = layoutKnown && !hasBanner;
  const isGlassFinish = moodKnown && mood.id === 'glass';
  const shellStyle = moodKnown ? portfolioMoodShellStyle(mood.cssVars) : {};
  const swipeOpens = portfolioSwipeOpensPage(
    livePortfolioPathname(usePathname())
  );

  useLayoutEffect(() => {
    if (!frame) return;
    let settled = false;
    let observer: MutationObserver | null = null;
    let cap = 0;
    const stopWatching = () => {
      observer?.disconnect();
      observer = null;
      if (cap) {
        window.clearTimeout(cap);
        cap = 0;
      }
    };
    const mark = () => {
      const heroNode = frame.querySelector(
        '.portfolio-profile-banner, .portfolio-avatar-cover, .portfolio-hero-video'
      );
      const avatar = frame.querySelector('.portfolio-avatar');
      const heroReady =
        !heroNode ||
        heroNode.classList.contains('is-decoded') ||
        heroNode.getAttribute('data-banner-cached') === 'true' ||
        (heroNode instanceof HTMLImageElement && heroNode.complete);
      const avatarReady =
        !avatar ||
        avatar.classList.contains('is-loaded') ||
        avatar.classList.contains('is-cached') ||
        Boolean(
          avatar.querySelector(
            '.profile-avatar__fallback, .portfolio-avatar-fallback'
          )
        );
      if (heroReady && avatarReady) {
        settled = true;
        setFaceMedia('ready');
        stopWatching();
      }
    };
    mark();
    if (settled) return;
    observer = new MutationObserver(mark);
    observer.observe(frame, {
      attributes: true,
      subtree: true,
      attributeFilter: ['class', 'data-banner-cached'],
    });
    cap = window.setTimeout(() => {
      cap = 0;
      if (!settled) {
        settled = true;
        setFaceMedia('late');
        stopWatching();
      }
    }, 300);
    return stopWatching;
  }, [frame, hero?.url, avatarMedia?.url]);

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
        data-mood={moodKnown ? mood.id : undefined}
        data-mood-preview={isPreviewingMood ? 'true' : undefined}
        data-has-banner={hasBanner ? 'true' : undefined}
        data-mood-only={isMoodOnly ? 'true' : undefined}
        data-avatar-mode={layoutKnown ? avatarMode : undefined}
        data-avatar-cover={isCoverLayout ? 'true' : undefined}
        data-hero-layout={layoutKnown ? 'known' : 'unknown'}
        data-face-preview={isPreviewing ? 'true' : undefined}
        data-face-media={faceMedia}
        style={shellStyle as CSSProperties}
      >
        <div className="portfolio-page" suppressHydrationWarning>
          {isGlassFinish ? (
            <div className="portfolio-glass-sheet" aria-hidden="true" />
          ) : null}

          <div
            className={
              !layoutKnown
                ? 'portfolio-banner-region portfolio-banner-region--reserved'
                : hasBanner
                  ? 'portfolio-banner-region'
                  : 'portfolio-banner-region portfolio-banner-region--mood-only'
            }
            aria-hidden="true"
          >
            {!layoutKnown ? <span className="portfolio-hero-wash" /> : null}
            {hero && isCoverLayout ? (
              <PortfolioHeroTop hero={hero} layout="cover" />
            ) : null}
            {hero && !isCoverLayout ? (
              <PortfolioHeroTop hero={hero} layout="banner" />
            ) : null}
          </div>

          <div className="portfolio-hero">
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
