'use client';

import { useEffect } from 'react';
import { OverlayPanelChrome } from '@/components/overlay/overlay-panel-chrome';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { PortfolioAboutPanel } from '@/components/portfolio/portfolio-about-panel';
import { PortfolioAboutPending } from '@/components/portfolio/portfolio-about-pending';
import { useOverlayDismiss } from '@/contexts/overlay-dismiss-context';
import { useAppCacheKeys } from '@/hooks/use-app-cache-keys';
import { portfolioPath } from '@/lib/overlay-routes';
import { prefetchProfilePlace } from '@/lib/profile-place-prefetch';
import {
  peekPublicProfileFace,
  publicProfileFaceAboutKnown,
  publicProfileFaceCache,
} from '@/lib/public-profile-face-seed';

function aboutPhotosPending(
  photoCount: number | null | undefined,
  photos: unknown
): boolean {
  return (photoCount ?? 0) > 0 && photos == null;
}

function AboutOpeningBody({ accountId }: { accountId: string }) {
  const stamp = useAppCacheKeys(publicProfileFaceCache(), accountId);
  const seed = stamp && accountId ? peekPublicProfileFace(accountId) : null;
  const photosPending = aboutPhotosPending(seed?.photoCount, seed?.photos);
  useEffect(() => {
    if (accountId && photosPending) void prefetchProfilePlace(accountId);
  }, [accountId, photosPending]);
  if (seed && publicProfileFaceAboutKnown(seed) && !photosPending) {
    return (
      <PortfolioAboutPanel
        accountId={seed.accountId}
        profileName={seed.displayName}
        bio={seed.bio}
        about={seed.about}
        lead={seed.lead}
        aboutAlign={seed.aboutAlign}
        tags={seed.tags}
        photos={seed.photos}
        isDao={seed.isDao}
        profileKind={seed.kind}
        industry={seed.industry}
        articlePresence={seed.articlePresence}
      />
    );
  }
  return (
    <>
      <p className="sr-only">Loading about…</p>
      <PortfolioAboutPending />
    </>
  );
}

export function PortfolioAboutColdShell({
  accountId,
  embedded = false,
  onDockBack,
}: {
  accountId: string;
  embedded?: boolean;
  onDockBack?: () => void;
}) {
  return (
    <OsAppScreen
      title="About"
      compactChrome
      leading={null}
      dockBack
      onDockBack={onDockBack}
      backFallbackHref={accountId ? portfolioPath(accountId) : '/'}
      embedded={embedded}
    >
      <AboutOpeningBody accountId={accountId} />
    </OsAppScreen>
  );
}

export function PortfolioAboutOverlayLoading({
  accountId,
}: {
  accountId: string;
}) {
  const dismiss = useOverlayDismiss();
  return (
    <>
      <OverlayPanelChrome ariaTitle="About" hideTitle />
      <PortfolioAboutColdShell
        accountId={accountId}
        embedded
        onDockBack={dismiss}
      />
    </>
  );
}
