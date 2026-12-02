'use client';

import { useCallback, useMemo } from 'react';
import type { PostRow } from '@onsocial/sdk';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useOptionalPortfolioPostPeeks } from '@/contexts/portfolio-post-peeks-context';
import { useRegisterWritingCompose } from '@/contexts/writing-compose-context';
import { usePersonalComposer } from '@/features/home/use-personal-composer';
import { resolveDaoDirectoryName } from '@/features/protocol/dao-directory';
import { useDaoPageCapability } from '@/hooks/use-dao-page-capability';
import { accountIdsEqual } from '@/lib/account-match';
import { toProfilePostPeek } from '@/lib/fetch-profile-peeks';

interface PortfolioPersonalComposerProps {
  pageAccountId: string;
  /** Writing shelf: the dock pen starts an article. */
  dockPen?: 'post' | 'article';
  /** DAO public face — council (`canProposeCall`) composes As DAO. */
  isDao?: boolean;
}

/**
 * Personal / As-DAO compose on portfolio — registers the dock pen and
 * mounts the shared composer sheet. Confirmed roots refresh drawer peeks.
 */
export function PortfolioPersonalComposer({
  pageAccountId,
  dockPen = 'post',
  isDao = false,
}: PortfolioPersonalComposerProps) {
  const { accountId, isConnected } = useAppWallet();
  const peeks = useOptionalPortfolioPostPeeks();
  // Writing hard-refresh may lack `isDao`; still probe Call propose so
  // catalog DAOs keep the article pen without a heuristic hit.
  const { eligibility } = useDaoPageCapability(
    pageAccountId,
    isDao || dockPen === 'article'
  );
  const canProposeCall = Boolean(eligibility?.canProposeCall);
  const isOwner =
    isConnected &&
    Boolean(accountId) &&
    accountIdsEqual(accountId!, pageAccountId);
  const canCompose = Boolean(isOwner || canProposeCall);
  const faceDaoAccountId = canProposeCall ? pageAccountId : null;
  const faceDaoLabel = useMemo(
    () =>
      faceDaoAccountId
        ? resolveDaoDirectoryName(faceDaoAccountId)
        : null,
    [faceDaoAccountId]
  );

  const destinationLabel = useMemo(
    () => `@${pageAccountId} · Public`,
    [pageAccountId]
  );

  const onConfirmed = useCallback(
    (post: PostRow) => {
      // Drawer peeks are author roots + quotes, not replies into other threads.
      if (post.parentPath) return;
      if (post.accountId !== pageAccountId) return;
      peeks?.prependPostPeek(toProfilePostPeek(post));
    },
    [pageAccountId, peeks]
  );

  const { sheet, openPost } = usePersonalComposer({
    registerPen: canCompose,
    dockPen,
    destinationLabel,
    faceDaoAccountId,
    faceDaoLabel,
    onConfirmed,
  });

  useRegisterWritingCompose(canCompose ? openPost : null);

  if (!canCompose) return null;
  return sheet;
}
