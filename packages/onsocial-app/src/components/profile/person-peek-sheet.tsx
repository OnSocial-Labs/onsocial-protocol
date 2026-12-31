'use client';

import { useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { OsHugSheet, OsSheetAction, OsSheetActions } from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { PersonPeekGestures } from '@/components/profile/person-peek-gestures';
import { PersonPeekRelationshipWhisper } from '@/components/profile/person-peek-relationship-whisper';
import { PortfolioOrgKindMark } from '@/components/portfolio/portfolio-org-kind-mark';
import { PortfolioBioBlocks } from '@/components/portfolio/portfolio-bio-blocks';
import {
  peekPostAuthorBio,
  peekPostAuthorIndustry,
  peekPostAuthorKind,
  usePostAuthorProfiles,
} from '@/hooks/use-post-author-profiles';
import { useKnownWalletAccount } from '@/hooks/use-wallet-storage-hint';
import { accountAvatarShape } from '@/lib/account-avatar-shape';
import { profileBioFace } from '@/lib/profile-bio-face';
import { profileAboutBlocks } from '@/lib/profile-bio-rich';
import { resolvePortfolioAboutIndustryLabel } from '@/lib/portfolio-about-layout';
import { type PersonPeekTarget } from '@/lib/person-peek-target';
import {
  profileKindFaceLabel,
  profileKindShowsCrafts,
  profileKindShowsIndustry,
  resolveDisplayProfileKind,
} from '@onsocial/sdk';
import { useViewerRelationship } from '@/hooks/use-viewer-relationship';
import { accountIdsEqual } from '@/lib/account-match';
import { isDaoStandingTarget } from '@/lib/dao-standing-account';
import { daoPath } from '@/lib/app-routes';
import { networkPath, portfolioPath } from '@/lib/overlay-routes';
import { openProfilePlace } from '@/lib/profile-place-open';
import { seedPublicProfileFace } from '@/lib/public-profile-face-seed';
import {
  displayName as resolveDisplayName,
  fallbackLabel,
} from '@/lib/profile-display';
import { useDeferSheetCloseUntilRoute } from '@/hooks/use-defer-sheet-close-until-route';
import { SHEET_Z } from '@/lib/sheet-z';

export type { PersonPeekTarget } from '@/lib/person-peek-target';

export interface PersonPeekSheetProps {
  open: boolean;
  onClose: () => void;
  onClosed?: () => void;
  target: PersonPeekTarget | null;
  /**
   * When set, Network stays on the map (recenter) instead of a hard route.
   * Lists can omit this and use the default network href.
   */
  onOpenNetwork?: (target: PersonPeekTarget) => void;
}

/**
 * Shared person peek — who + quiet acts + Visit. Not a mini portfolio.
 */
export function PersonPeekSheet({
  open,
  onClose,
  onClosed,
  target,
  onOpenNetwork,
}: PersonPeekSheetProps) {
  const router = useRouter();
  const pathname = usePathname();
  const viewerAccountId = useKnownWalletAccount();
  const accountId = target?.accountId?.trim() ?? '';
  const sheetOpen = open && Boolean(target && accountId);
  const authorProfiles = usePostAuthorProfiles(
    sheetOpen && accountId ? [accountId] : []
  );
  const warmedProfile = accountId ? authorProfiles[accountId] : undefined;
  const avatarKind =
    target?.kind ??
    warmedProfile?.kind ??
    (accountId ? peekPostAuthorKind(accountId) : undefined) ??
    null;
  const isDao = Boolean(
    target &&
      isDaoStandingTarget(accountId, target.isDao ?? avatarKind === 'dao')
  );
  const displayKind = resolveDisplayProfileKind(avatarKind, isDao);
  const avatarShape = accountAvatarShape(accountId, avatarKind, isDao);
  const rawBio =
    target?.bio?.trim() ||
    warmedProfile?.bio?.trim() ||
    (accountId ? peekPostAuthorBio(accountId)?.trim() : '') ||
    '';
  const faceBioText = profileKindShowsCrafts(displayKind)
    ? profileBioFace(rawBio)
    : '';
  const showFaceBio =
    Boolean(faceBioText) && profileAboutBlocks(faceBioText).length > 0;
  const industryLine = profileKindShowsIndustry(displayKind)
    ? resolvePortfolioAboutIndustryLabel({
        kind: displayKind,
        industry:
          target?.industry?.trim() ||
          warmedProfile?.industry?.trim() ||
          (accountId ? peekPostAuthorIndustry(accountId)?.trim() : '') ||
          '',
      })
    : null;
  const isSelf =
    Boolean(viewerAccountId) &&
    Boolean(accountId) &&
    accountIdsEqual(viewerAccountId!, accountId);
  const label = target
    ? resolveDisplayName(
        accountId,
        target.name ?? warmedProfile?.displayName ?? undefined
      )
    : '';
  const kindEyebrow = profileKindFaceLabel(displayKind);
  const handleLabel = fallbackLabel(accountId);
  const {
    viewerStanding,
    theyStandWithViewer,
    viewerEndorsed,
    isLoading: relationshipLoading,
  } = useViewerRelationship(open && accountId && !isSelf ? accountId : '');

  const visitHref = accountId
    ? isDao
      ? daoPath(accountId)
      : portfolioPath(accountId)
    : '';
  const theirNetworkHref = accountId ? networkPath(accountId) : '';

  const dismissPeek = useCallback(() => {
    onClose();
  }, [onClose]);

  const { cancelPending, navigateThenDeferClose } =
    useDeferSheetCloseUntilRoute({
      sheetOpen,
      pathname,
      onClose: dismissPeek,
    });

  const closePeek = useCallback(() => {
    cancelPending();
    onClose();
  }, [cancelPending, onClose]);

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={closePeek}
      onClosed={onClosed}
      chrome="plain"
      label={label || accountId || 'Profile'}
      closeAriaLabel="Close profile"
      backdropLabel="Close profile"
      zIndex={SHEET_Z.facts}
      panelClassName="os-sheet-cap-short"
      headerClassName="person-peek-sheet-header"
    >
      {target && accountId ? (
        <div className="person-peek">
          <div className="person-peek-identity">
            <AccountAvatar
              accountId={accountId}
              kind={avatarKind}
              isDao={isDao}
              shape={avatarShape}
              src={target.avatarUrl ?? null}
              fallbackInitial={label || accountId}
              size="lg"
              rung="face"
              priority="eager"
            />
            {displayKind === 'org' && kindEyebrow ? (
              <p className="person-peek-kind">
                <PortfolioOrgKindMark />
                {kindEyebrow}
              </p>
            ) : displayKind === 'dao' && kindEyebrow ? (
              <p className="person-peek-kind">{kindEyebrow}</p>
            ) : null}
            <p className="person-peek-name">{label}</p>
            <p className="person-peek-handle">@{handleLabel}</p>
            {showFaceBio ? (
              <div className="person-peek-bio">
                <PortfolioBioBlocks text={faceBioText} headingAs="p" />
              </div>
            ) : null}
            {industryLine ? (
              <p className="person-peek-bio person-peek-industry">
                {industryLine}
              </p>
            ) : null}
          </div>
          {!isSelf ? (
            <PersonPeekRelationshipWhisper
              relationship={{
                viewerStanding,
                theyStandWithViewer,
                viewerEndorsed,
                isLoading: relationshipLoading,
              }}
            />
          ) : null}
          {!isSelf ? (
            <PersonPeekGestures
              pageAccountId={accountId}
              profileName={target.name}
              avatarUrl={target.avatarUrl}
              isDao={isDao}
              relationship={{
                viewerStanding,
                theyStandWithViewer,
                viewerEndorsed,
                isLoading: relationshipLoading,
              }}
            />
          ) : null}
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              ready
              onClick={() => {
                if (!visitHref) {
                  closePeek();
                  return;
                }
                seedPublicProfileFace({
                  accountId,
                  displayName:
                    target?.name ?? warmedProfile?.displayName ?? null,
                  avatarUrl:
                    target?.avatarUrl ?? warmedProfile?.avatarUrl ?? null,
                  bio: rawBio || null,
                  kind: avatarKind,
                  isDao,
                  industry:
                    target?.industry ?? warmedProfile?.industry ?? null,
                });
                navigateThenDeferClose(visitHref, (href) => {
                  openProfilePlace(router, href, { scroll: false });
                });
              }}
            >
              Visit page
            </OsSheetAction>
            {!isSelf ? (
              <OsSheetAction
                type="button"
                ready
                variant="ghost"
                onClick={() => {
                  if (onOpenNetwork && target) {
                    onOpenNetwork(target);
                    closePeek();
                    return;
                  }
                  if (!theirNetworkHref) {
                    closePeek();
                    return;
                  }
                  navigateThenDeferClose(theirNetworkHref, (href) => {
                    router.push(href, { scroll: false });
                  });
                }}
              >
                Network
              </OsSheetAction>
            ) : null}
          </OsSheetActions>
        </div>
      ) : null}
    </OsHugSheet>
  );
}
