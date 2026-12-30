'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import { useCallback, useId, useState } from 'react';
import {
  ChevronLeftIcon,
  Divider,
  GlassSheet,
  OsIconAction,
  osGestureSheetBodyClassName,
  useScrollLock,
} from '@onsocial/ui';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { SheetChromeHeader } from '@/components/panels/sheet-chrome-header';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { usePortfolioMoodPreviewOptional } from '@/contexts/portfolio-mood-preview-context';
import { useSeasonParticipation } from '@/contexts/season-participation-context';
import { CommerceSheetFooter } from '@/features/scarces/commerce-sheet-footer';
import { RallyPastSheet } from '@/features/rally/rally-past-sheet';
import { RallySheetSport } from '@/features/rally/rally-sheet-sport';
import { useRallyPastClaimHints } from '@/features/rally/use-rally-past-claim-hints';
import type { RallyPlayerState } from '@/features/rally/use-rally-season';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { extractNearTransactionHashes } from '@/lib/app-near-rpc';
import { refreshAppSocialBalanceAfterClaim } from '@/lib/app-social-balance-sync';
import { formatSocialCompact } from '@/lib/format-social-balance';
import { supportSheetPanelStyle } from '@/lib/moods/resolve';
import {
  resolveRallySheetView,
  type RallyRegistryEntry,
} from '@/lib/rally-season';
import {
  txToastConfirming,
  txToastError,
  txToastPending,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

const APP_SOCIAL_SPEND_APP_ID = 'onpage';

interface PortfolioRallySheetProps {
  open: boolean;
  player: RallyPlayerState;
  pastSeasons?: RallyRegistryEntry[];
  onSelectSeason?: (seasonId: string | null) => void;
  onOpenChange: (open: boolean) => void;
  zIndex?: number;
  /** Dummy Back seat. URL-owned rally sheets pass false. */
  history?: boolean;
}

function RallySheetLoadingSkeleton() {
  return (
    <div
      className="portfolio-boost-view"
      role="status"
      aria-label="Loading rally"
    >
      <span className="standing-row-shimmer portfolio-boost-shimmer-eyebrow" />
      <span className="standing-row-shimmer portfolio-boost-shimmer-amount" />
    </div>
  );
}

export function PortfolioRallySheet({
  open,
  player,
  pastSeasons = [],
  onSelectSeason,
  onOpenChange,
  zIndex = 56,
  history = true,
}: PortfolioRallySheetProps) {
  const titleId = useId();
  const [closing, setClosing] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const sheetOpen = open && !closing;
  const moodPreview = usePortfolioMoodPreviewOptional();
  const mood = moodPreview?.effectiveMood ?? null;
  const panelStyle = mood ? supportSheetPanelStyle(mood.cssVars) : undefined;

  const { accountId, isConnected, connect } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const {
    beginSeasonJoin,
    confirmSeasonJoin,
    endSeasonJoin,
    beginSeasonClaim,
    confirmSeasonClaim,
    endSeasonClaim,
  } = useSeasonParticipation();

  const [action, setAction] = useState<'join' | 'collect' | 'connect' | null>(
    null
  );

  const pastHints = useRallyPastClaimHints(
    pastSeasons,
    accountId,
    sheetOpen && pastSeasons.length > 0
  );

  useScrollLock(open || closing);

  const requestClose = useCallback(() => {
    setClosing(true);
  }, []);

  const handleSheetClosed = useCallback(() => {
    setClosing(false);
    setAction(null);
    setPastOpen(false);
    onOpenChange(false);
  }, [onOpenChange]);

  const handleBackToPastRallies = useCallback(() => {
    onSelectSeason?.(null);
    setPastOpen(true);
  }, [onSelectSeason]);

  const handleSelectPastSeason = useCallback(
    (seasonId: string) => {
      setPastOpen(false);
      onSelectSeason?.(seasonId);
    },
    [onSelectSeason]
  );

  const signing = action === 'join' || action === 'collect';
  const shortfallYocto =
    player.joinMinYocto != null &&
    player.balanceYocto != null &&
    player.balanceYocto < player.joinMinYocto
      ? player.joinMinYocto - player.balanceYocto
      : 0n;
  const view = resolveRallySheetView({
    loaded: player.loaded,
    pageTitle: player.pageTitle,
    phase: player.phase,
    joined: player.joined,
    rank: player.standing?.rank,
    canCollect: player.canCollect,
    collectYocto: player.claim?.amountYocto,
    collected: Boolean(player.claim?.claimed),
    joinMinLabel: player.joinMinLabel,
    isConnected,
    archived: player.isPast,
  });

  async function sendSignedSpend(
    build: (client: Awaited<ReturnType<typeof getClient>>['client']) => {
      receiverId: string;
      actions: Array<{
        methodName: string;
        args: Record<string, unknown>;
        gas: string;
        deposit: string;
      }>;
    }
  ) {
    const bundle = await getClient();
    const payload = build(bundle.client);
    return bundle.wallet.signAndSendTransaction({
      network: ACTIVE_NEAR_NETWORK,
      signerId: bundle.accountId,
      receiverId: payload.receiverId,
      actions: payload.actions.map((step) => ({
        type: 'FunctionCall' as const,
        params: {
          methodName: step.methodName,
          args: step.args,
          gas: step.gas,
          deposit: step.deposit,
        },
      })),
    });
  }

  async function handleConnect() {
    if (action) return;
    setAction('connect');
    try {
      await connect();
    } finally {
      setAction(null);
    }
  }

  async function handleJoin() {
    const seasonId = player.seasonId;
    if (!seasonId || player.joined || player.joinMinYocto == null || action) {
      return;
    }
    if (!isConnected) {
      await handleConnect();
      return;
    }
    if (!player.hasEnoughSocial) return;

    setAction('join');
    beginSeasonJoin(seasonId);
    try {
      const payment = await sendSignedSpend((client) =>
        client.socialSpend.buildSpendTransaction({
          amount: player.joinMinYocto!.toString(),
          appId: APP_SOCIAL_SPEND_APP_ID,
          action: 'join_rally',
          targetType: 'rally',
          targetId: seasonId,
          seasonId,
        })
      );
      const confirmed = await trackTransaction({
        txHashes: extractNearTransactionHashes(payment),
        submittedMessage: txToastPending.joiningRally(player.pageTitle),
        successMessage: txToastSuccess.joinedRally(player.pageTitle),
        failureMessage: txToastError.joinRallyFailed,
      });
      if (confirmed) {
        confirmSeasonJoin(seasonId);
        await refreshAppSocialBalanceAfterClaim();
        player.refresh();
      }
    } catch (cause) {
      if (!isWalletUserCancellation(cause)) {
        setTxResult({
          type: 'error',
          msg: plainCaughtFailure(txToastError.joinRallyFailed),
        });
      }
    } finally {
      endSeasonJoin(seasonId);
      setAction(null);
    }
  }

  async function handleCollect() {
    const claim = player.claim;
    const seasonId = player.seasonId;
    if (!seasonId || !claim || claim.claimed || action) return;
    if (!isConnected) {
      await handleConnect();
      return;
    }

    setAction('collect');
    beginSeasonClaim(seasonId);
    try {
      const payment = await sendSignedSpend((client) =>
        client.socialSpend.buildClaimSeasonRewardTransaction({
          seasonId: claim.seasonId,
          amount: claim.amountYocto,
          proof: claim.proof,
        })
      );
      const confirmed = await trackTransaction({
        txHashes: extractNearTransactionHashes(payment),
        submittedMessage: txToastConfirming.collectingSocial,
        successMessage: txToastSuccess.socialCollected,
        failureMessage: txToastError.collectSocialFailed,
      });
      if (confirmed) {
        confirmSeasonClaim(seasonId);
        await refreshAppSocialBalanceAfterClaim();
        player.refresh();
      }
    } catch (cause) {
      if (!isWalletUserCancellation(cause)) {
        setTxResult({
          type: 'error',
          msg: plainCaughtFailure(txToastError.collectSocialFailed),
        });
      }
    } finally {
      endSeasonClaim(seasonId);
      setAction(null);
    }
  }

  const footerState = (() => {
    if (!player.loaded) return null;
    // Past rallies are read-only unless the collect window is still open.
    if (player.isPast && !player.canCollect) return null;
    if (!isConnected) {
      return {
        visible: true,
        primaryLabel: 'Connect',
        primaryPendingLabel: 'Connecting…',
        canSubmit: action == null,
        pending: action === 'connect',
        disabled: action != null,
        primaryType: 'button' as const,
        onPrimaryClick: () => {
          void handleConnect();
        },
      };
    }
    if (player.canCollect) {
      return {
        visible: true,
        primaryLabel: 'Collect',
        primaryPendingLabel: 'Collecting…',
        canSubmit: !signing,
        pending: action === 'collect' || player.claimPending,
        disabled: signing,
        primaryType: 'button' as const,
        onPrimaryClick: () => {
          void handleCollect();
        },
      };
    }
    if (player.phase === 'live' && !player.joined) {
      const ready =
        player.joinMinYocto != null && player.hasEnoughSocial && !signing;
      return {
        visible: true,
        primaryLabel: player.joinMinLabel
          ? `Join · ${player.joinMinLabel} SOCIAL`
          : 'Join',
        primaryPendingLabel: 'Joining…',
        canSubmit: ready,
        pending: action === 'join' || player.joinPending,
        disabled: !ready,
        primaryType: 'button' as const,
        onPrimaryClick: () => {
          void handleJoin();
        },
      };
    }
    return null;
  })();

  return (
    <>
      <GlassSheet
        open={sheetOpen}
        onClose={requestClose}
        onClosed={handleSheetClosed}
        tone="os"
        sizing="hug"
        history={history}
        moodId={mood?.id}
        panelStyle={panelStyle}
        panelClassName="os-gesture-sheet-panel os-gesture-sheet-panel--tall profile-support-sheet-panel"
        initialDetent="full"
        peekRatio={1}
        zIndex={zIndex}
        ariaLabelledBy={titleId}
        backdropLabel="Close rally"
        bodyClassName={`profile-support-sheet-body ${osGestureSheetBodyClassName}`}
        header={
          <SheetChromeHeader
            variant="title"
            actionsClassName="standing-sheet-actions--payout"
            onClose={requestClose}
            closeAriaLabel="Close rally"
          >
            {player.isPast ? (
              <OsIconAction
                className="rally-sheet-back"
                ariaLabel="Back to past rallies"
                onClick={handleBackToPastRallies}
              >
                <ChevronLeftIcon
                  className="glass-sheet-close-icon"
                  aria-hidden
                />
              </OsIconAction>
            ) : null}
            <div className="standing-sheet-subject">
              <div className="standing-sheet-subject-copy">
                <p className="portfolio-payout-sheet-eyebrow">{view.eyebrow}</p>
                <h2
                  id={titleId}
                  className="portfolio-payout-sheet-total portfolio-boost-sheet-title"
                  aria-label={view.ariaLabel}
                >
                  {!player.loaded ? (
                    <span
                      className="standing-row-shimmer portfolio-boost-shimmer-title"
                      aria-hidden
                    />
                  ) : (
                    <>
                      <span className="portfolio-boost-sheet-title-amount">
                        {view.title}
                      </span>
                      {view.titleUnit ? (
                        <span className="portfolio-payout-sheet-unit">
                          {view.titleUnit}
                        </span>
                      ) : null}
                    </>
                  )}
                </h2>
                {player.loaded && player.prizeLine ? (
                  <p className="portfolio-payout-sheet-sub">
                    {player.prizeLine}
                  </p>
                ) : null}
              </div>
            </div>
          </SheetChromeHeader>
        }
        footer={
          footerState ? (
            <CommerceSheetFooter
              formId="portfolio-rally-sheet"
              keyboardOpen={false}
              state={footerState}
            />
          ) : undefined
        }
      >
        {!player.loaded ? (
          <RallySheetLoadingSkeleton />
        ) : (
          <OsPageBodyAppear>
            <div className="portfolio-rally-view">
              {view.body ? (
                <p className="portfolio-boost-intro">{view.body}</p>
              ) : null}

              {isConnected &&
              player.phase === 'live' &&
              !player.joined &&
              shortfallYocto > 0n ? (
                <p className="profile-support-error" role="alert">
                  Need {formatSocialCompact(shortfallYocto)} more SOCIAL.
                </p>
              ) : null}

              <RallySheetSport rows={player.standingStrip} />

              {!player.isPast && pastSeasons.length > 0 ? (
                <>
                  <Divider variant="item" />
                  <button
                    type="button"
                    className="rally-past-entry"
                    onClick={() => setPastOpen(true)}
                  >
                    <span className="rally-past-entry-label">Past rallies</span>
                    {pastHints.hasCollect ? (
                      <span
                        className="rally-past-entry-dot"
                        aria-label="SOCIAL ready to collect from a past rally"
                      />
                    ) : null}
                  </button>
                </>
              ) : null}
            </div>
          </OsPageBodyAppear>
        )}
      </GlassSheet>

      <RallyPastSheet
        open={pastOpen && sheetOpen}
        entries={pastSeasons}
        claims={pastHints.claims}
        isConnected={isConnected}
        onSelect={handleSelectPastSeason}
        onClose={() => setPastOpen(false)}
      />
    </>
  );
}
