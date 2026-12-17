'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ProtocolMotionArrow } from '@onsocial/ui';
import { EndorseToggle } from '@/components/ui/endorse-toggle';
import { StandingToggle } from '@/components/ui/standing-toggle';
import { useStandingButtonClick } from '@/hooks/use-standing-button-click';
import { EndorseComposeSheet } from '@/components/panels/endorse-compose-sheet';
import { DmComposeSheet } from '@/features/messages/dm-compose-sheet';
import { SHEET_Z } from '@/lib/sheet-z';
import { ProfileSupportSheet } from '@/components/portfolio/profile-support-sheet';
import { messagesPath } from '@/lib/app-routes';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useViewerEndorsement } from '@/hooks/use-viewer-endorsement';
import { useViewerMute } from '@/hooks/use-viewer-mute';
import { useViewerStanding } from '@/hooks/use-viewer-standing';
import { rememberDaoStandingTarget } from '@/lib/dao-standing-account';
import { displayName } from '@/lib/profile-display';
import {
  isBlockEitherWay,
  isViewerMuting,
} from '@/lib/viewer-mute-block-filter';
import {
  formatStandingActionError,
  isWalletUserCancellation,
} from '@/lib/wallet-errors';

export type PersonPeekRelationship = {
  viewerStanding: boolean;
  theyStandWithViewer: boolean;
  viewerEndorsed: boolean;
  isLoading: boolean;
};

/**
 * Peek action row — same verbs/sheets and fluid one-line rhythm as the
 * face. Relationship comes from the peek shell (one read for whisper + acts).
 */
export function PersonPeekGestures({
  pageAccountId,
  profileName,
  avatarUrl,
  isDao = false,
  relationship,
}: {
  pageAccountId: string;
  profileName?: string | null;
  avatarUrl?: string | null;
  isDao?: boolean;
  relationship: PersonPeekRelationship;
}) {
  const router = useRouter();
  const { isConnected, connect, isLoading: walletLoading } = useAppWallet();
  const { setTxResult } = useAppTransactionFeedback();
  const { viewerStanding, theyStandWithViewer, viewerEndorsed, isLoading } =
    relationship;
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
    if (shouldStand && !isConnected) {
      await connect();
      return;
    }
    if (blockEitherWay) {
      setTxResult({
        type: 'error',
        msg: 'Standing is unavailable while a block is in place.',
      });
      return;
    }
    if (isDao) rememberDaoStandingTarget(pageAccountId);
    try {
      await updateStanding(
        {
          accountId: pageAccountId,
          name: profileName?.trim() || null,
          bio: null,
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

  if (walletLoading || (isConnected && isLoading)) {
    return (
      <div className="person-peek-gestures" aria-busy>
        <div
          className="person-peek-gesture-row person-peek-gesture-row--loading"
          aria-hidden
        >
          <span className="person-peek-gesture-shimmer" />
        </div>
      </div>
    );
  }

  if (!isConnected) {
    if (isDao) return null;
    return (
      <div className="person-peek-gestures">
        <div
          className="person-peek-gesture-row"
          role="group"
          aria-label="Actions"
        >
          <button
            type="button"
            className="person-peek-gesture person-peek-gesture--message group"
            onClick={() => router.push(messagesPath({ peer: pageAccountId }))}
          >
            Message
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="person-peek-gestures">
      <div
        className="person-peek-gesture-row"
        role="group"
        aria-label="Actions"
      >
        <button
          type="button"
          className={`person-peek-gesture person-peek-gesture--stand group standing-action${standButton.standButtonClassSuffix}`}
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

        {!isDao ? (
          <>
            <span className="person-peek-gesture-sep" aria-hidden>
              ·
            </span>
            <button
              type="button"
              className={`person-peek-gesture person-peek-gesture--endorse group${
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

        <span className="person-peek-gesture-sep" aria-hidden>
          ·
        </span>
        <button
          type="button"
          className="person-peek-gesture person-peek-gesture--support group"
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
            <span className="person-peek-gesture-sep" aria-hidden>
              ·
            </span>
            <button
              type="button"
              className="person-peek-gesture person-peek-gesture--message group"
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

      <ProfileSupportSheet
        open={supportOpen}
        pageAccountId={pageAccountId}
        profileName={profileName}
        avatarUrl={avatarUrl}
        onOpenChange={setSupportOpen}
      />
      {!isDao ? (
        <>
          <EndorseComposeSheet
            open={endorseOpen}
            pageAccountId={pageAccountId}
            profileName={profileName}
            avatarUrl={avatarUrl}
            onOpenChange={setEndorseOpen}
          />
          <DmComposeSheet
            open={messageOpen}
            pageAccountId={pageAccountId}
            profileName={profileName}
            avatarUrl={avatarUrl}
            onOpenChange={setMessageOpen}
            zIndex={SHEET_Z.nested}
          />
        </>
      ) : null}
    </div>
  );
}
