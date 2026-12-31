'use client';

import { useState } from 'react';
import { ProtocolMotionArrow } from '@onsocial/ui';
import { EndorseToggle } from '@/components/ui/endorse-toggle';
import { StandingToggle } from '@/components/ui/standing-toggle';
import { useStandingButtonClick } from '@/hooks/use-standing-button-click';
import { PortfolioDaoCouncilMarks } from '@/components/portfolio/portfolio-dao-council-marks';
import { PortfolioOwnerPayoutMarks } from '@/components/portfolio/portfolio-owner-payout-marks';
import { EndorseComposeSheet } from '@/components/panels/endorse-compose-sheet';
import { ProfileSupportSheet } from '@/components/portfolio/profile-support-sheet';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useDaoPageCapability } from '@/hooks/use-dao-page-capability';
import { usePeerMessagingReach } from '@/hooks/use-peer-messaging-reach';
import { useViewerMute } from '@/hooks/use-viewer-mute';
import { useViewerRelationship } from '@/hooks/use-viewer-relationship';
import { useViewerEndorsement } from '@/hooks/use-viewer-endorsement';
import { useViewerStanding } from '@/hooks/use-viewer-standing';
import { useKnownWalletAccount } from '@/hooks/use-wallet-storage-hint';
import { accountIdsEqual } from '@/lib/account-match';
import { useStartDmProfileMessage } from '@/features/messages/dm-profile-message';
import { displayName } from '@/lib/profile-display';
import { txToastInfo } from '@/lib/transaction-toast-copy';
import type { ResolvedMood } from '@/lib/moods/types';
import {
  isBlockEitherWay,
  isViewerMuting,
} from '@/lib/viewer-mute-block-filter';
import {
  isWalletUserCancellation,
  formatStandingActionError,
} from '@/lib/wallet-errors';
import { rememberDaoStandingTarget } from '@/lib/dao-standing-account';
import { PortfolioDaoGestureStandingCount } from '@/components/portfolio/portfolio-dao-gesture-standing-count';

interface PortfolioIdentityGesturesProps {
  pageAccountId: string;
  profileName?: string | null;
  bio?: string | null;
  avatarUrl?: string | null;
  mood?: ResolvedMood | null;
  /** DAO org face — Stand · Support (no Endorse / Message). */
  isDao?: boolean;
  /** SSR incoming stand count — live-adjusted in gesture row for DAO faces. */
  incomingStandingCount?: number;
  /** Cookie wallet hint for first HTML — not auth. */
  walletHintAccountId?: string | null;
  ownerPayoutMarks?:
    | import('@/lib/owner-payout-marks-cache').OwnerPayoutMarksSnapshot
    | null;
}

/**
 * Face gesture slot under bio.
 * Connected visitor: Stand · Endorse · Support · Message.
 * DAO visitor: Stand · Support.
 * Owner: payout marks (Activity lives on the dock bell).
 * DAO council (canProposeCall): Stand · count · Support, then Gift · Boost marks
 * (Boost hidden on Governance / Treasury).
 * Mute/block live on post overflow and wallet lists — not here.
 */
export function PortfolioIdentityGestures({
  pageAccountId,
  profileName,
  bio,
  avatarUrl,
  mood = null,
  isDao = false,
  incomingStandingCount,
  walletHintAccountId = null,
  ownerPayoutMarks = null,
}: PortfolioIdentityGesturesProps) {
  const knownAccount = useKnownWalletAccount(walletHintAccountId);
  const daoCapability = useDaoPageCapability(pageAccountId, isDao);
  const canProposeCall = Boolean(daoCapability.eligibility?.canProposeCall);

  const isSelf =
    Boolean(knownAccount) && accountIdsEqual(knownAccount!, pageAccountId);

  if (!knownAccount) {
    if (isDao && incomingStandingCount != null && incomingStandingCount > 0) {
      return (
        <div className="portfolio-identity-gestures">
          <PortfolioDaoGestureStandingCount
            accountId={pageAccountId}
            baseCount={incomingStandingCount}
          />
        </div>
      );
    }
    return null;
  }

  if (isDao) {
    // Council still Stand · count · Support; Gift · Boost append below.
    return (
      <>
        <PortfolioIdentityGesturesVisitor
          pageAccountId={pageAccountId}
          profileName={profileName}
          bio={bio}
          avatarUrl={avatarUrl}
          mood={mood}
          isDao
          incomingStandingCount={incomingStandingCount}
        />
        {canProposeCall ? (
          <PortfolioDaoCouncilMarks daoAccountId={pageAccountId} />
        ) : null}
      </>
    );
  }

  if (isSelf) {
    // Marks render their own .portfolio-identity-gestures wrapper.
    return (
      <PortfolioOwnerPayoutMarks
        key={pageAccountId}
        accountId={pageAccountId}
        initialMarks={ownerPayoutMarks}
      />
    );
  }

  return (
    <PortfolioIdentityGesturesVisitor
      pageAccountId={pageAccountId}
      profileName={profileName}
      bio={bio}
      avatarUrl={avatarUrl}
      mood={mood}
      isDao={false}
      incomingStandingCount={incomingStandingCount}
    />
  );
}

/** Connected visitor row — mounts only under AppTransactionFeedbackProvider. */
function PortfolioIdentityGesturesVisitor({
  pageAccountId,
  profileName,
  bio,
  avatarUrl,
  mood = null,
  isDao = false,
  incomingStandingCount,
}: PortfolioIdentityGesturesProps) {
  const startMessage = useStartDmProfileMessage();
  const { setTxResult } = useAppTransactionFeedback();
  const { viewerStanding, theyStandWithViewer, viewerEndorsed } =
    useViewerRelationship(pageAccountId);
  const { updateStanding, isStandingPendingForTarget } =
    useViewerStanding(pageAccountId);
  const { isEndorsePendingForTarget } = useViewerEndorsement(pageAccountId);
  const { isMuting } = useViewerMute();
  const [supportOpen, setSupportOpen] = useState(false);
  const [endorseOpen, setEndorseOpen] = useState(false);
  const peerReach = usePeerMessagingReach(pageAccountId, !isDao);
  const showMessage = !isDao;
  const messageUnavailable = peerReach === 'unreachable';

  const pending = isStandingPendingForTarget(pageAccountId);
  const endorsePending = isEndorsePendingForTarget(pageAccountId);
  const label = displayName(pageAccountId, profileName ?? undefined);
  const blockEitherWay = isBlockEitherWay(pageAccountId);
  const viewerMuted = isMuting(pageAccountId) || isViewerMuting(pageAccountId);
  const messagingBlocked = blockEitherWay || viewerMuted;

  async function runStanding(shouldStand: boolean) {
    if (pending) return;
    if (blockEitherWay) {
      setTxResult({
        type: 'error',
        msg: 'Unblock to stand.',
      });
      return;
    }
    if (isDao) {
      rememberDaoStandingTarget(pageAccountId);
    }
    try {
      await updateStanding(
        {
          accountId: pageAccountId,
          name: profileName?.trim() || null,
          bio: bio ?? null,
          avatarUrl: avatarUrl ?? null,
          isDao: isDao || undefined,
          theyStandWithViewer,
        },
        shouldStand
      );
    } catch (error) {
      if (isWalletUserCancellation(error)) return;
      setTxResult({
        type: 'error',
        msg: formatStandingActionError(error),
      });
    }
  }

  const standButton = useStandingButtonClick({
    subjectLabel: label,
    viewerStanding,
    pending,
    onStand: () => runStanding(true),
    onStepBack: () => runStanding(false),
  });

  return (
    <div className="portfolio-identity-gestures">
      <div
        className="portfolio-identity-gesture-row"
        role="group"
        aria-label="Social gestures"
      >
        <button
          type="button"
          className={`portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--stand group${standButton.standButtonClassSuffix}`}
          disabled={pending}
          onClick={standButton.onClick}
          onBlur={standButton.onBlur}
          aria-label={standButton.standAriaLabel}
        >
          <StandingToggle
            active={viewerStanding}
            pending={pending}
            armedStepBack={standButton.armedStepBack}
          />
        </button>

        {isDao && incomingStandingCount != null ? (
          <PortfolioDaoGestureStandingCount
            accountId={pageAccountId}
            baseCount={incomingStandingCount}
          />
        ) : null}

        {!isDao ? (
          <>
            <span className="portfolio-identity-gesture-sep" aria-hidden>
              ·
            </span>

            <button
              type="button"
              className={`portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--endorse group${
                viewerEndorsed ? ' is-endorsed' : ''
              }`}
              disabled={endorsePending}
              onClick={() => {
                if (blockEitherWay) {
                  setTxResult({
                    type: 'error',
                    msg: 'Unblock to endorse.',
                  });
                  return;
                }
                setEndorseOpen(true);
              }}
              aria-label={
                viewerEndorsed
                  ? `Edit endorsement for ${label}`
                  : `Endorse ${label}`
              }
            >
              <EndorseToggle active={viewerEndorsed} pending={endorsePending} />
            </button>
          </>
        ) : null}

        <span className="portfolio-identity-gesture-sep" aria-hidden>
          ·
        </span>

        <button
          type="button"
          className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--support group"
          onClick={() => setSupportOpen(true)}
          aria-label={`Support ${label}`}
        >
          <span className="signal-group signal-group-reputation" aria-hidden>
            <ProtocolMotionArrow className="signal-metric-arrow" />
          </span>
          Support
        </button>

        {showMessage ? (
          <>
            <span className="portfolio-identity-gesture-sep" aria-hidden>
              ·
            </span>

            <button
              type="button"
              className={`portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--message group${
                messageUnavailable ? ' is-muted' : ''
              }`}
              disabled={messagingBlocked}
              onClick={() => {
                if (messagingBlocked) return;
                if (messageUnavailable) {
                  setTxResult({
                    type: 'info',
                    msg: txToastInfo.peerNeedsMessages,
                  });
                  return;
                }
                startMessage({ peer: pageAccountId, name: label });
              }}
              aria-label={
                viewerMuted
                  ? `Unmute to message ${label}`
                  : blockEitherWay
                    ? `Messaging unavailable for ${label}`
                    : messageUnavailable
                      ? `Message ${label}. ${txToastInfo.peerNeedsMessages}`
                      : `Message ${label}`
              }
            >
              Message
            </button>
          </>
        ) : null}
      </div>
      <ProfileSupportSheet
        open={supportOpen}
        pageAccountId={pageAccountId}
        profileName={profileName}
        mood={mood}
        onOpenChange={setSupportOpen}
      />
      {!isDao ? (
        <EndorseComposeSheet
          open={endorseOpen}
          pageAccountId={pageAccountId}
          profileName={profileName}
          avatarUrl={avatarUrl}
          mood={mood}
          onOpenChange={setEndorseOpen}
        />
      ) : null}
    </div>
  );
}
