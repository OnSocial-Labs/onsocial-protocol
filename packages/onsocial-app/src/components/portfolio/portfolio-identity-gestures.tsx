'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ProtocolMotionArrow } from '@onsocial/ui';
import { EndorseToggle } from '@/components/ui/endorse-toggle';
import { StandingToggle } from '@/components/ui/standing-toggle';
import { useStandingButtonClick } from '@/hooks/use-standing-button-click';
import { PortfolioDaoCouncilMarks } from '@/components/portfolio/portfolio-dao-council-marks';
import { PortfolioOwnerPayoutMarks } from '@/components/portfolio/portfolio-owner-payout-marks';
import { EndorseComposeSheet } from '@/components/panels/endorse-compose-sheet';
import { DmComposeSheet } from '@/features/messages/dm-compose-sheet';
import { ProfileSupportSheet } from '@/components/portfolio/profile-support-sheet';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useDaoPageCapability } from '@/hooks/use-dao-page-capability';
import { useViewerMute } from '@/hooks/use-viewer-mute';
import { useViewerRelationship } from '@/hooks/use-viewer-relationship';
import { useViewerEndorsement } from '@/hooks/use-viewer-endorsement';
import { useViewerStanding } from '@/hooks/use-viewer-standing';
import { accountIdsEqual } from '@/lib/account-match';
import { messagesPath } from '@/lib/app-routes';
import { displayName } from '@/lib/profile-display';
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
import { GestureSlotHold } from '@/components/portfolio/portfolio-gesture-slot-hold';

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
  incomingStandingCount = 0,
}: PortfolioIdentityGesturesProps) {
  const { accountId: viewerAccountId, isConnected, isLoading } = useAppWallet();
  const daoCapability = useDaoPageCapability(pageAccountId, isDao);
  const canProposeCall = Boolean(daoCapability.eligibility?.canProposeCall);

  const isSelf =
    Boolean(viewerAccountId) &&
    accountIdsEqual(viewerAccountId!, pageAccountId);

  if (isLoading) {
    return <GestureSlotHold />;
  }

  if (!isConnected || !viewerAccountId) {
    if (isDao && incomingStandingCount > 0) {
      return (
        <div className="portfolio-identity-gestures">
          <PortfolioDaoGestureStandingCount
            accountId={pageAccountId}
            baseCount={incomingStandingCount}
          />
        </div>
      );
    }
    if (isDao) return null;
    return <PortfolioIdentityLoggedOutMessage pageAccountId={pageAccountId} />;
  }

  if (isDao) {
    if (daoCapability.isLoading) {
      return <GestureSlotHold />;
    }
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
    return <PortfolioOwnerPayoutMarks accountId={pageAccountId} />;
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
  incomingStandingCount = 0,
}: PortfolioIdentityGesturesProps) {
  const { setTxResult } = useAppTransactionFeedback();
  const { viewerStanding, theyStandWithViewer, viewerEndorsed, isLoading } =
    useViewerRelationship(pageAccountId);
  const { updateStanding, isStandingPendingForTarget } =
    useViewerStanding(pageAccountId);
  const { isEndorsePendingForTarget } = useViewerEndorsement(pageAccountId);
  const { isMuting } = useViewerMute();
  const [supportOpen, setSupportOpen] = useState(false);
  const [endorseOpen, setEndorseOpen] = useState(false);
  const [messageOpen, setMessageOpen] = useState(false);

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
        msg: 'Standing is unavailable while a block is in place.',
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
      {isLoading ? (
        <GestureSlotHold bare />
      ) : (
        <div
          className="portfolio-identity-gesture-row"
          role="group"
          aria-label="Social gestures"
        >
          <button
            type="button"
            className={`portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--stand group${standButton.standButtonClassSuffix}`}
            disabled={pending || blockEitherWay}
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

          {isDao ? (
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
                disabled={endorsePending || blockEitherWay}
                onClick={() => {
                  if (blockEitherWay) {
                    setTxResult({
                      type: 'error',
                      msg: 'Endorsement is unavailable while a block is in place.',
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
                <EndorseToggle
                  active={viewerEndorsed}
                  pending={endorsePending}
                />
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

          {!isDao ? (
            <>
              <span className="portfolio-identity-gesture-sep" aria-hidden>
                ·
              </span>

              <button
                type="button"
                className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--message group"
                disabled={messagingBlocked}
                onClick={() => {
                  if (messagingBlocked) return;
                  setMessageOpen(true);
                }}
                aria-label={
                  viewerMuted
                    ? `Unmute to message ${label}`
                    : blockEitherWay
                      ? `Messaging unavailable for ${label}`
                      : `Message ${label}`
                }
              >
                Message
              </button>
            </>
          ) : null}
        </div>
      )}
      <ProfileSupportSheet
        open={supportOpen}
        pageAccountId={pageAccountId}
        profileName={profileName}
        avatarUrl={avatarUrl}
        mood={mood}
        onOpenChange={setSupportOpen}
      />
      {!isDao ? (
        <>
          <EndorseComposeSheet
            open={endorseOpen}
            pageAccountId={pageAccountId}
            profileName={profileName}
            avatarUrl={avatarUrl}
            mood={mood}
            onOpenChange={setEndorseOpen}
          />
          <DmComposeSheet
            open={messageOpen}
            pageAccountId={pageAccountId}
            profileName={profileName}
            avatarUrl={avatarUrl}
            mood={mood}
            onOpenChange={setMessageOpen}
          />
        </>
      ) : null}
    </div>
  );
}

/** Logged-out face — Message opens that person's thread; footer owns Connect. */
function PortfolioIdentityLoggedOutMessage({
  pageAccountId,
}: {
  pageAccountId: string;
}) {
  const router = useRouter();

  return (
    <div className="portfolio-identity-gestures">
      <button
        type="button"
        className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--message group"
        onClick={() => router.push(messagesPath({ peer: pageAccountId }))}
        aria-label="Message"
      >
        Message
      </button>
    </div>
  );
}
