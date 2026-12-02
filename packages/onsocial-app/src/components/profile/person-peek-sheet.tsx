'use client';

import { useRouter } from 'next/navigation';
import { OsHugSheet, OsSheetAction, OsSheetActions } from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { PersonPeekGestures } from '@/components/profile/person-peek-gestures';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { peekPostAuthorKind } from '@/hooks/use-post-author-profiles';
import { useViewerRelationship } from '@/hooks/use-viewer-relationship';
import { accountIdsEqual } from '@/lib/account-match';
import { isDaoStandingTarget } from '@/lib/dao-standing-account';
import { daoPath } from '@/lib/app-routes';
import { networkPath, portfolioPath } from '@/lib/overlay-routes';
import { displayName as resolveDisplayName } from '@/lib/profile-display';
import { SHEET_Z } from '@/lib/sheet-z';

export type PersonPeekTarget = {
  accountId: string;
  name?: string | null;
  avatarUrl?: string | null;
  isDao?: boolean;
};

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
  const { accountId: viewerAccountId } = useAppWallet();
  const accountId = target?.accountId?.trim() ?? '';
  const kind = accountId ? peekPostAuthorKind(accountId) : null;
  const isDao = Boolean(
    target && isDaoStandingTarget(accountId, target.isDao ?? kind === 'dao')
  );
  const isSelf =
    Boolean(viewerAccountId) &&
    Boolean(accountId) &&
    accountIdsEqual(viewerAccountId!, accountId);
  const label = target
    ? resolveDisplayName(accountId, target.name ?? undefined)
    : '';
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
  const sheetOpen = open && Boolean(target && accountId);

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={onClose}
      onClosed={onClosed}
      chrome="plain"
      label={label || accountId || 'Profile'}
      closeAriaLabel="Close profile"
      backdropLabel="Close profile"
      zIndex={SHEET_Z.facts}
      panelClassName="os-sheet-cap-short"
    >
      {target && accountId ? (
        <div className="person-peek">
          <div className="person-peek-identity">
            <AccountAvatar
              accountId={accountId}
              kind={kind}
              isDao={isDao}
              src={target.avatarUrl ?? null}
              fallbackInitial={label || accountId}
              size="lg"
            />
            <p className="person-peek-handle">@{accountId}</p>
          </div>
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
                onClose();
                if (visitHref) router.push(visitHref, { scroll: false });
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
                    onClose();
                    return;
                  }
                  onClose();
                  if (theirNetworkHref) {
                    router.push(theirNetworkHref, { scroll: false });
                  }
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
