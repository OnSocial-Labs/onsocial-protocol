'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { OverlayPanelChrome } from '@/components/overlay/overlay-panel-chrome';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { useOverlayDismiss } from '@/contexts/overlay-dismiss-context';
import {
  PortfolioWritingList,
  PortfolioWritingPending,
} from '@/components/portfolio/portfolio-writing-list';
import {
  WritingIdentityToolbar,
  WritingSearchHeading,
} from '@/components/portfolio/portfolio-writing-chrome';
import { useAppCacheKeys } from '@/hooks/use-app-cache-keys';
import { rememberEssayReopen } from '@/lib/essay-return';
import { displayName } from '@/lib/profile-display';
import { portfolioPath, writingArticlePath } from '@/lib/overlay-routes';
import {
  peekPublicProfileFace,
  publicProfileFaceCache,
} from '@/lib/public-profile-face-seed';
import {
  getWritingShelfWarmServerSnapshot,
  getWritingShelfWarmSnapshot,
  startWritingShelfWarm,
  subscribeWritingShelfWarm,
} from '@/lib/writing-shelf-warm';
import { filterDeletedPersonalPosts } from '@/features/home/personal-post-delete';
import { usePersonalPostDeleteEpoch } from '@/features/home/use-personal-post-deleted';

function WritingOpeningBody({ accountId }: { accountId: string }) {
  const router = useRouter();
  useEffect(() => {
    if (accountId) startWritingShelfWarm(accountId);
  }, [accountId]);
  const warm = useSyncExternalStore(
    subscribeWritingShelfWarm,
    getWritingShelfWarmSnapshot,
    getWritingShelfWarmServerSnapshot
  );
  const stamp = useAppCacheKeys(publicProfileFaceCache(), accountId);
  const seed = stamp && accountId ? peekPublicProfileFace(accountId) : null;
  usePersonalPostDeleteEpoch();
  const articles =
    accountId && warm.accountId === accountId && warm.articles
      ? filterDeletedPersonalPosts(warm.articles)
      : null;
  const titleLabel = seed?.displayName?.trim() || displayName(accountId);

  if (articles) {
    return (
      <PortfolioWritingList
        accountId={accountId}
        titleLabel={titleLabel}
        avatarUrl={seed?.avatarUrl ?? null}
        articles={articles}
        query=""
        showSearch={false}
        onOpenArticle={(post) => {
          rememberEssayReopen({
            accountId: post.accountId,
            postId: post.postId,
          });
          router.push(writingArticlePath(post.accountId, post.postId));
        }}
      />
    );
  }
  return (
    <>
      <p className="sr-only">Loading writing…</p>
      <PortfolioWritingPending />
    </>
  );
}

/** Shared Writing chrome for overlay soft-open. */
export function PortfolioWritingColdShell({
  accountId,
  embedded = false,
  onDockBack,
}: {
  accountId: string;
  embedded?: boolean;
  onDockBack?: () => void;
}) {
  const stamp = useAppCacheKeys(publicProfileFaceCache(), accountId);
  const seed = stamp && accountId ? peekPublicProfileFace(accountId) : null;
  const warm = useSyncExternalStore(
    subscribeWritingShelfWarm,
    getWritingShelfWarmSnapshot,
    getWritingShelfWarmServerSnapshot
  );
  const titleLabel =
    seed?.displayName?.trim() || (accountId ? displayName(accountId) : '');
  usePersonalPostDeleteEpoch();
  const articleCount =
    accountId && warm.accountId === accountId && warm.articles
      ? filterDeletedPersonalPosts(warm.articles).length
      : null;

  return (
    <OsAppScreen
      title="Writing"
      compactChrome
      glassChrome
      scrollTuck="search"
      leading={null}
      dockBack
      onDockBack={onDockBack}
      backFallbackHref={accountId ? portfolioPath(accountId) : '/'}
      embedded={embedded}
      heading={<WritingSearchHeading interactive={false} />}
      toolbar={
        accountId ? (
          <WritingIdentityToolbar
            accountId={accountId}
            titleLabel={titleLabel}
            avatarUrl={seed?.avatarUrl ?? null}
            articleCount={articleCount}
          />
        ) : null
      }
    >
      <WritingOpeningBody accountId={accountId} />
    </OsAppScreen>
  );
}

/** Soft-nav Writing overlay while the intercept route resolves. */
export function PortfolioWritingOverlayLoading({
  accountId,
}: {
  accountId: string;
}) {
  const dismiss = useOverlayDismiss();
  return (
    <>
      <OverlayPanelChrome ariaTitle="Writing" hideTitle />
      <PortfolioWritingColdShell
        accountId={accountId}
        embedded
        onDockBack={dismiss}
      />
    </>
  );
}
