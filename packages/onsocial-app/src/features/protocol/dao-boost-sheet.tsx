'use client';

/**
 * DAO Manage → Boost — lock / collect / increase / renew / extend / unlock
 * via add_proposal. Position belongs to the DAO after approval.
 */

import {
  useEffect,
  useId,
  useMemo,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import type { BoostLockPeriod } from '@onsocial/sdk/advanced';
import { GlassSheet, osGestureSheetBodyClassName } from '@onsocial/ui';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { ListLoadError } from '@/components/panels/list-load-error';
import { SheetChromeHeader } from '@/components/panels/sheet-chrome-header';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWalletActions } from '@/contexts/app-wallet-context';
import { usePortfolioMoodPreviewOptional } from '@/contexts/portfolio-mood-preview-context';
import { BoostNetworkPulse } from '@/features/boost/boost-network-pulse';
import {
  BOOST_CLAIM_DUST_YOCTO,
  BOOST_DEFAULT_LOCK_MONTHS,
  BOOST_LOCK_PERIOD_OPTIONS,
  BOOST_MIN_LOCK_SOCIAL_LABEL,
  BOOST_MIN_LOCK_YOCTO,
  applyLockBonus,
  fetchWalletSocialBalanceYocto,
  formatBoostSharePercent,
  formatTimeRemainingLabel,
  formatUnlockDateLabel,
  formatYoctoSocialFixed,
  isLongerLockPeriod,
  longerLockPeriodOptions,
  lockPeriodOption,
  parseYoctoOrZero,
  previewBoostSharePercent,
  previewUnlockDateLabel,
  resolveCurrentLockMonths,
} from '@/features/boost/boost-position';
import {
  BoostAmountField,
  BoostLiveClaimableAmount,
  BoostModeSlot,
  BoostSheetLoadingSkeleton,
} from '@/features/boost/boost-sheet-ui';
import { useBoostNetworkPulse } from '@/features/boost/use-boost-network';
import { useBoostPosition } from '@/features/boost/use-boost-position';
import { LeaderboardChartAction } from '@/features/leaderboard/leaderboard-chart-action';
import {
  CommerceSheetFooter,
  type CommerceSheetFooterState,
} from '@/features/scarces/commerce-sheet-footer';
import { useCommerceSheetKeyboard } from '@/features/scarces/commerce-sheet-keyboard';
import { useSocialTokenIcon } from '@/hooks/use-social-token-icon';
import {
  buildDaoBoostCollectProposalPayload,
  buildDaoBoostExtendProposalPayload,
  buildDaoBoostLockProposalPayload,
  buildDaoBoostRenewProposalPayload,
  buildDaoBoostUnlockProposalPayload,
} from '@/features/protocol/dao-boost-lock';
import { DaoProposeConfirmSheet } from '@/features/protocol/dao-propose-confirm-sheet';
import type { ProtocolProposalPayload } from '@/features/protocol/protocol-create';
import { submitProtocolProposal } from '@/features/protocol/protocol-create';
import type { ProtocolGovernanceEligibility } from '@/features/protocol/protocol-eligibility';
import { finalizeAmountInput, normalizeAmountInput } from '@/lib/amount-input';
import { bumpDaoWorkspacePrefetch } from '@/lib/dao-workspace-prefetch';
import { daoBoostProposeAllowed } from '@/lib/portfolio-dao-entity';
import {
  formatSocialCompact,
  yoctoToSocial,
} from '@/lib/format-social-balance';
import { supportSheetPanelStyle } from '@/lib/moods/resolve';
import { SHEET_Z } from '@/lib/sheet-z';
import {
  SOCIAL_SPEND_AMOUNT_INPUT_DECIMALS,
  socialToYocto,
} from '@/lib/social-spend-profile';
import {
  txToastGovError,
  txToastGovPending,
  txToastGovSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

type DaoBoostMode =
  | 'lock'
  | 'collect'
  | 'increase'
  | 'renew'
  | 'extend'
  | 'unlock';

type PendingConfirm = {
  title: string;
  body: string;
  actionLabel: string;
  payload: ProtocolProposalPayload;
};

export function DaoBoostSheet({
  open,
  daoAccountId,
  daoName,
  eligibility,
  eligibilityLoading = false,
  onClose,
  onRequestStake,
  onProposed,
}: {
  open: boolean;
  daoAccountId: string;
  daoName: string;
  eligibility: ProtocolGovernanceEligibility | null;
  eligibilityLoading?: boolean;
  onClose: () => void;
  onRequestStake?: () => void;
  onProposed?: (proposalId: number | null) => void;
}) {
  const formId = useId();
  const titleId = useId();
  const [closing, setClosing] = useState(false);
  const { getSigningWallet } = useAppWalletActions();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const moodPreview = usePortfolioMoodPreviewOptional();
  const mood = moodPreview?.effectiveMood ?? null;
  // Governance / Treasury must not mount Propose Boost (fairness gate).
  const sheetOpen = open && !closing && daoBoostProposeAllowed(daoAccountId);
  const { keyboardStyle, keyboardOpen } = useCommerceSheetKeyboard(sheetOpen);
  const panelStyle = useMemo((): CSSProperties | undefined => {
    const moodStyle = mood
      ? (supportSheetPanelStyle(mood.cssVars) as CSSProperties)
      : undefined;
    if (!moodStyle && !keyboardStyle) return undefined;
    return { ...moodStyle, ...keyboardStyle };
  }, [keyboardStyle, mood]);
  const {
    loaded,
    status,
    hasPosition,
    lockedYocto,
    claimableYocto,
    ratePerSecondYocto,
    canUnlock,
    account,
    lockStatus,
    refresh,
  } = useBoostPosition(daoAccountId, { live: open });
  const network = useBoostNetworkPulse(sheetOpen);
  const socialIcon = useSocialTokenIcon();

  const [mode, setMode] = useState<DaoBoostMode>('lock');
  const [amountInput, setAmountInput] = useState('');
  const [months, setMonths] = useState<BoostLockPeriod>(
    BOOST_DEFAULT_LOCK_MONTHS
  );
  const [extendMonths, setExtendMonths] = useState<BoostLockPeriod | null>(
    null
  );
  const [treasuryYocto, setTreasuryYocto] = useState<bigint | null>(null);
  const [treasuryLoading, setTreasuryLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);

  const currentLockMonths = resolveCurrentLockMonths(account, lockStatus);
  const extendOptions = longerLockPeriodOptions(currentLockMonths);

  useEffect(() => {
    if (open) setClosing(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setAmountInput('');
    setMonths(BOOST_DEFAULT_LOCK_MONTHS);
    setExtendMonths(null);
    setError(null);
    setConfirm(null);
    setPending(false);
    let cancelled = false;
    setTreasuryLoading(true);
    void fetchWalletSocialBalanceYocto(daoAccountId)
      .then((next) => {
        if (!cancelled) setTreasuryYocto(next);
      })
      .catch(() => {
        if (!cancelled) setTreasuryYocto(null);
      })
      .finally(() => {
        if (!cancelled) setTreasuryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, daoAccountId]);

  useEffect(() => {
    if (!open || !loaded || status === 'error') return;
    queueMicrotask(() => {
      if (!hasPosition) {
        setMode('lock');
        return;
      }
      setMode(canUnlock ? 'unlock' : 'collect');
    });
  }, [open, loaded, hasPosition, canUnlock, status]);

  const normalizedAmount = finalizeAmountInput(
    amountInput,
    SOCIAL_SPEND_AMOUNT_INPUT_DECIMALS
  );
  let amountYocto = 0n;
  try {
    amountYocto = normalizedAmount
      ? BigInt(socialToYocto(normalizedAmount))
      : 0n;
  } catch {
    amountYocto = 0n;
  }
  const belowMinimum = amountYocto > 0n && amountYocto < BOOST_MIN_LOCK_YOCTO;
  const insufficient =
    treasuryYocto != null && amountYocto > 0n && amountYocto > treasuryYocto;
  const amountReady =
    amountYocto >= BOOST_MIN_LOCK_YOCTO && !insufficient && !pending;

  const modeChips = useMemo(() => {
    if (!hasPosition) return [] as { id: DaoBoostMode; label: string }[];
    if (canUnlock) {
      return [
        { id: 'unlock' as const, label: 'Unlock' },
        { id: 'renew' as const, label: 'Renew' },
        ...(extendOptions.length > 0
          ? [{ id: 'extend' as const, label: 'Extend' }]
          : []),
      ];
    }
    return [
      { id: 'collect' as const, label: 'Collect' },
      { id: 'increase' as const, label: 'Increase' },
      { id: 'renew' as const, label: 'Renew' },
      ...(extendOptions.length > 0
        ? [{ id: 'extend' as const, label: 'Extend' }]
        : []),
    ];
  }, [canUnlock, extendOptions.length, hasPosition]);

  const footer = ((): {
    label: string;
    ready: boolean;
    onClick: () => void;
  } | null => {
    if (!loaded || status === 'error') return null;
    if (mode === 'lock' || mode === 'increase') {
      return {
        label: mode === 'increase' ? 'Propose increase' : 'Propose Boost',
        ready: amountReady,
        onClick: () => {
          if (!amountReady) {
            if (belowMinimum) {
              setError(`Minimum is ${BOOST_MIN_LOCK_SOCIAL_LABEL} SOCIAL.`);
            } else if (insufficient) {
              setError('DAO treasury does not hold enough SOCIAL.');
            }
            return;
          }
          const lockMonths: BoostLockPeriod =
            mode === 'increase'
              ? ((lockPeriodOption(currentLockMonths)?.months ??
                  BOOST_DEFAULT_LOCK_MONTHS) as BoostLockPeriod)
              : months;
          const amountLabel = formatSocialCompact(amountYocto.toString());
          const period =
            lockPeriodOption(lockMonths)?.label ?? `${lockMonths} months`;
          setConfirm({
            title: mode === 'increase' ? 'Propose increase?' : 'Propose Boost?',
            body:
              mode === 'increase'
                ? `Add ${amountLabel} SOCIAL to the DAO Boost lock (${period}).`
                : `Lock ${amountLabel} SOCIAL for ${period} from the DAO treasury into Boost.`,
            actionLabel: 'DAO Boost',
            payload: buildDaoBoostLockProposalPayload({
              daoAccountId,
              amountYocto: amountYocto.toString(),
              months: lockMonths,
              daoLabel: daoName,
            }),
          });
        },
      };
    }
    if (mode === 'collect') {
      const claimLabel = formatSocialCompact(claimableYocto.toString());
      return {
        label: 'Propose collect',
        ready: claimableYocto >= BOOST_CLAIM_DUST_YOCTO && !pending,
        onClick: () => {
          if (claimableYocto < BOOST_CLAIM_DUST_YOCTO) {
            setError('Nothing to collect yet.');
            return;
          }
          setConfirm({
            title: 'Propose collect?',
            body: `Collect ${claimLabel} SOCIAL Boost rewards into the DAO wallet.`,
            actionLabel: 'DAO Boost collect',
            payload: buildDaoBoostCollectProposalPayload({
              daoAccountId,
              daoLabel: daoName,
              amountLabel: claimLabel,
            }),
          });
        },
      };
    }
    if (mode === 'unlock') {
      return {
        label: 'Propose unlock',
        ready: canUnlock && !pending,
        onClick: () => {
          setConfirm({
            title: 'Propose unlock?',
            body: `Unlock the DAO Boost position and return principal to the DAO wallet.`,
            actionLabel: 'DAO Boost unlock',
            payload: buildDaoBoostUnlockProposalPayload({
              daoAccountId,
              daoLabel: daoName,
            }),
          });
        },
      };
    }
    if (mode === 'renew') {
      return {
        label: 'Propose renew',
        ready: !pending,
        onClick: () => {
          setConfirm({
            title: 'Propose renew?',
            body: `Renew the DAO Boost lock for another period of the same length.`,
            actionLabel: 'DAO Boost renew',
            payload: buildDaoBoostRenewProposalPayload({
              daoAccountId,
              daoLabel: daoName,
            }),
          });
        },
      };
    }
    if (mode === 'extend') {
      const canExtend =
        extendMonths != null &&
        isLongerLockPeriod(extendMonths, currentLockMonths);
      return {
        label: canExtend
          ? `Propose extend to ${lockPeriodOption(extendMonths)?.short}`
          : 'Pick a period',
        ready: Boolean(canExtend) && !pending,
        onClick: () => {
          if (!extendMonths || !canExtend) {
            setError('Pick a longer period than the current commitment.');
            return;
          }
          setConfirm({
            title: 'Propose extend?',
            body: `Extend the DAO Boost lock to ${lockPeriodOption(extendMonths)?.label ?? `${extendMonths} months`}.`,
            actionLabel: 'DAO Boost extend',
            payload: buildDaoBoostExtendProposalPayload({
              daoAccountId,
              months: extendMonths,
              daoLabel: daoName,
            }),
          });
        },
      };
    }
    return null;
  })();

  const submitConfirm = async () => {
    if (!confirm || pending) return;
    setPending(true);
    setError(null);
    try {
      const { accountId: signerId, wallet } = await getSigningWallet();
      const response = await submitProtocolProposal({
        daoAccountId,
        accountId: signerId,
        wallet,
        payload: confirm.payload,
      });
      const confirmed = await trackTransaction({
        txHashes: response.txHashes,
        submittedMessage: txToastGovPending.actionSubmitted(
          confirm.actionLabel
        ),
          successMessage: txToastGovSuccess.actionProposed(confirm.actionLabel),
        failureMessage: txToastGovError.actionFailed(confirm.actionLabel),
      });
      if (confirmed) {
        bumpDaoWorkspacePrefetch(daoAccountId);
        setConfirm(null);
        // Chain collect waits for approve/execute — sheet open / leave
        // Proposals takes truth via allowDecrease (not here at propose).
        await refresh();
        onProposed?.(response.proposalId);
      }
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastGovError.actionFailed('Boost'),
      });
    } finally {
      setPending(false);
    }
  };

  const requestConfirm = (event: FormEvent) => {
    event.preventDefault();
    footer?.onClick();
  };

  const commitOption =
    lockPeriodOption(months) ?? BOOST_LOCK_PERIOD_OPTIONS[0]!;
  const currentOption = lockPeriodOption(currentLockMonths);
  const extendOption = extendMonths ? lockPeriodOption(extendMonths) : null;

  const footerState = ((): CommerceSheetFooterState | null => {
    if (!footer) return null;
    return {
      visible: true,
      primaryLabel: footer.label,
      primaryPendingLabel: 'Proposing…',
      canSubmit: footer.ready && !pending,
      pending,
      disabled: !footer.ready || pending,
      primaryType: 'submit',
    };
  })();

  const requestClose = () => {
    if (pending) return;
    setClosing(true);
  };

  const switchMode = (next: DaoBoostMode) => {
    if (pending || next === mode) return;
    setError(null);
    setAmountInput('');
    setExtendMonths(null);
    setMode(next);
  };

  const applyAmountInput = (raw: string) => {
    setAmountInput(
      normalizeAmountInput(raw, SOCIAL_SPEND_AMOUNT_INPUT_DECIMALS)
    );
    setError(null);
  };

  const applyMaxAmount = () => {
    if (treasuryYocto == null || treasuryYocto <= 0n) return;
    setAmountInput(
      finalizeAmountInput(
        yoctoToSocial(treasuryYocto.toString()),
        SOCIAL_SPEND_AMOUNT_INPUT_DECIMALS
      )
    );
    setError(null);
  };

  const treasuryAvailableLabel = treasuryLoading
    ? 'Loading treasury…'
    : treasuryYocto != null
      ? `Treasury ${formatSocialCompact(treasuryYocto)} available`
      : 'Treasury balance unavailable';

  const increaseInfluenceYocto =
    mode === 'increase' && amountReady && currentOption
      ? applyLockBonus(lockedYocto + amountYocto, currentOption.bonusPercent)
      : null;
  const extendInfluenceYocto =
    mode === 'extend' && extendOption && account
      ? applyLockBonus(
          parseYoctoOrZero(account.locked_amount),
          extendOption.bonusPercent
        )
      : null;
  const summaryInfluenceYocto =
    mode === 'extend' && extendInfluenceYocto != null
      ? extendInfluenceYocto
      : increaseInfluenceYocto;
  const summaryUnlockPreviewMonths =
    mode === 'extend' && extendOption
      ? extendOption.months
      : mode === 'renew' && currentOption
        ? currentOption.months
        : mode === 'increase' && amountReady && currentOption
          ? currentOption.months
          : null;
  const currentEffectiveYocto = parseYoctoOrZero(account?.effective_boost);
  const previewEffectiveYocto = summaryInfluenceYocto ?? currentEffectiveYocto;
  const sharePercent = previewBoostSharePercent({
    currentEffectiveYocto,
    previewEffectiveYocto,
    networkTotalEffectiveYocto: parseYoctoOrZero(
      network.stats?.total_effective_boost
    ),
  });
  const summaryBonusOption =
    mode === 'extend' && extendOption
      ? extendOption
      : mode === 'increase' && currentOption
        ? currentOption
        : null;

  const networkPulse = (
    <BoostNetworkPulse
      boosterCount={network.boosterCount}
      totalLockedYocto={network.stats?.total_locked ?? null}
      scheduledPoolYocto={network.stats?.scheduled_pool ?? null}
      activeWeeklyRateBps={network.stats?.active_weekly_rate_bps ?? null}
      loading={!network.loaded}
      error={network.statsError}
      onRetry={() => {
        void network.refresh();
      }}
    />
  );

  return (
    <>
      <GlassSheet
        open={sheetOpen}
        onClose={requestClose}
        onClosed={() => {
          setClosing(false);
          onClose();
        }}
        tone="os"
        sizing="hug"
        moodId={mood?.id}
        panelStyle={panelStyle}
        panelClassName={`os-gesture-sheet-panel os-gesture-sheet-panel--tall profile-support-sheet-panel${
          keyboardOpen ? ' is-keyboard-open' : ''
        }`}
        initialDetent="full"
        peekRatio={1}
        zIndex={SHEET_Z.overShell}
        ariaLabelledBy={titleId}
        backdropLabel="Close boost"
        bodyClassName={`profile-support-sheet-body ${osGestureSheetBodyClassName}`}
        header={
          <SheetChromeHeader
            className="portfolio-support-collect-info-header"
            actionsClassName="standing-sheet-actions--payout"
            actions={
              <LeaderboardChartAction
                track="influence"
                ariaLabel="Open influence leaderboard"
                zIndex={SHEET_Z.overShell + 2}
              />
            }
            onClose={requestClose}
            closeAriaLabel="Close boost"
          >
            <div className="standing-sheet-subject">
              <div className="standing-sheet-subject-copy">
                <p className="portfolio-payout-sheet-eyebrow">Boost</p>
                <h2
                  id={titleId}
                  className="portfolio-payout-sheet-total portfolio-boost-sheet-title"
                  aria-label={
                    !loaded
                      ? 'Loading boost'
                      : status === 'error'
                        ? 'Boost unavailable'
                        : hasPosition
                          ? `${formatSocialCompact(lockedYocto)} SOCIAL locked`
                          : 'Lock SOCIAL'
                  }
                >
                  {!loaded ? (
                    <span
                      className="standing-row-shimmer portfolio-boost-shimmer-title"
                      aria-hidden
                    />
                  ) : status === 'error' ? (
                    <span aria-hidden>Boost unavailable</span>
                  ) : hasPosition ? (
                    <>
                      <span
                        className="portfolio-boost-sheet-title-amount"
                        aria-hidden
                      >
                        {formatSocialCompact(lockedYocto)}
                      </span>
                      <span className="portfolio-payout-sheet-unit" aria-hidden>
                        SOCIAL locked
                      </span>
                    </>
                  ) : (
                    <span aria-hidden>Lock SOCIAL</span>
                  )}
                </h2>
              </div>
            </div>
          </SheetChromeHeader>
        }
        footer={
          footerState ? (
            <CommerceSheetFooter
              formId={formId}
              keyboardOpen={keyboardOpen}
              state={footerState}
            />
          ) : undefined
        }
      >
        <div className="portfolio-boost-sheet-body">
          <form id={formId} onSubmit={requestConfirm}>
            {!loaded ? (
              <BoostSheetLoadingSkeleton />
            ) : status === 'error' ? (
              <ListLoadError
                message="Couldn’t load the DAO’s lock."
                onRetry={() => {
                  void refresh();
                }}
              />
            ) : (
              <OsPageBodyAppear>
                {hasPosition && account ? (
                  <div className="portfolio-boost-view">
                    <section
                      className="portfolio-boost-collect"
                      aria-live="off"
                    >
                      <div className="portfolio-boost-collect-body">
                        <p className="portfolio-payout-sheet-eyebrow">
                          Ready to collect
                        </p>
                        <BoostLiveClaimableAmount valueYocto={claimableYocto} />
                        {ratePerSecondYocto > 0n ? (
                          <p className="portfolio-boost-collect-rate">
                            +{formatYoctoSocialFixed(ratePerSecondYocto, 4)}
                            /sec
                          </p>
                        ) : null}
                      </div>
                    </section>

                    <div
                      className="portfolio-boost-mode-row"
                      role="group"
                      aria-label="Boost actions"
                    >
                      {modeChips.map((chip) => (
                        <button
                          key={chip.id}
                          type="button"
                          className={`os-surface-chip${
                            mode === chip.id ? ' is-selected' : ''
                          }`}
                          aria-pressed={mode === chip.id}
                          disabled={pending}
                          onClick={() => switchMode(chip.id)}
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>

                    <BoostModeSlot mode={mode}>
                      {!canUnlock && mode === 'increase' ? (
                        <BoostAmountField
                          amountInput={amountInput}
                          onAmountInput={applyAmountInput}
                          onMax={applyMaxAmount}
                          balanceYocto={treasuryYocto}
                          tokenIconSrc={socialIcon}
                          disabled={pending}
                          availableLabel={treasuryAvailableLabel}
                        />
                      ) : null}

                      {mode === 'extend' ? (
                        extendOptions.length > 0 || currentOption ? (
                          <div
                            className="portfolio-boost-periods"
                            role="group"
                            aria-label="Extend lock period"
                            style={
                              {
                                '--boost-period-cols': String(
                                  Math.max(
                                    (currentOption ? 1 : 0) +
                                      extendOptions.length,
                                    1
                                  )
                                ),
                              } as CSSProperties
                            }
                          >
                            {currentOption ? (
                              <button
                                type="button"
                                className={`os-surface-chip${
                                  extendMonths == null ? ' is-selected' : ''
                                }`}
                                disabled
                                aria-current={
                                  extendMonths == null ? 'true' : undefined
                                }
                              >
                                {currentOption.short}
                                <span className="portfolio-boost-period-bonus">
                                  +{currentOption.bonusPercent}%
                                </span>
                              </button>
                            ) : null}
                            {extendOptions.map((option) => (
                              <button
                                key={option.months}
                                type="button"
                                className={`os-surface-chip${
                                  extendMonths === option.months
                                    ? ' is-selected'
                                    : ''
                                }`}
                                aria-pressed={extendMonths === option.months}
                                disabled={pending}
                                onClick={() =>
                                  setExtendMonths((current) =>
                                    current === option.months
                                      ? null
                                      : option.months
                                  )
                                }
                              >
                                {option.short}
                                <span className="portfolio-boost-period-bonus">
                                  +{option.bonusPercent}%
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="portfolio-boost-note">
                            You’re already on the longest commitment.
                          </p>
                        )
                      ) : null}

                      {mode === 'renew' ? (
                        <p className="portfolio-boost-note portfolio-boost-note--center">
                          Renews for another{' '}
                          {currentOption?.label ??
                            `${currentLockMonths} months`}{' '}
                          without unlocking — live after approval.
                        </p>
                      ) : null}

                      {mode === 'collect' && !canUnlock ? (
                        <p className="portfolio-boost-note portfolio-boost-note--center">
                          Into the DAO wallet — live after approval.
                        </p>
                      ) : null}

                      {mode === 'unlock' ? (
                        <p className="portfolio-boost-note portfolio-boost-note--center">
                          Unlocks principal and rewards into the DAO wallet —
                          live after approval.
                        </p>
                      ) : null}

                      {error ? (
                        <p className="profile-support-error" role="alert">
                          {error}
                        </p>
                      ) : null}
                    </BoostModeSlot>

                    <section
                      className="portfolio-boost-summary"
                      aria-label="Commitment"
                    >
                      <div className="portfolio-boost-summary-row">
                        <span className="portfolio-boost-summary-label">
                          Influence
                        </span>
                        <span className="portfolio-boost-summary-value">
                          {formatSocialCompact(
                            summaryInfluenceYocto ?? account.effective_boost
                          )}
                        </span>
                      </div>
                      <div className="portfolio-boost-summary-row">
                        <span className="portfolio-boost-summary-label">
                          Share
                        </span>
                        {network.loaded ? (
                          <span className="portfolio-boost-summary-value">
                            {formatBoostSharePercent(sharePercent)}
                          </span>
                        ) : (
                          <span
                            className="standing-row-shimmer portfolio-boost-shimmer-value"
                            aria-hidden
                          />
                        )}
                      </div>
                      {summaryBonusOption ? (
                        <div className="portfolio-boost-summary-row">
                          <span className="portfolio-boost-summary-label">
                            Bonus
                          </span>
                          <span className="portfolio-boost-summary-value">
                            +{summaryBonusOption.bonusPercent}%
                          </span>
                        </div>
                      ) : null}
                      <div className="portfolio-boost-summary-row">
                        <span className="portfolio-boost-summary-label">
                          Unlocks
                        </span>
                        <span className="portfolio-boost-summary-value">
                          {summaryUnlockPreviewMonths != null ? (
                            previewUnlockDateLabel(summaryUnlockPreviewMonths)
                          ) : (
                            <>
                              {formatUnlockDateLabel(account.unlock_at)} ·{' '}
                              {formatTimeRemainingLabel(account.unlock_at)}
                            </>
                          )}
                        </span>
                      </div>
                      <div className="portfolio-boost-summary-row">
                        <span className="portfolio-boost-summary-label">
                          Collected
                        </span>
                        <span className="portfolio-boost-summary-value">
                          {formatSocialCompact(account.rewards_claimed)}
                        </span>
                      </div>
                    </section>
                  </div>
                ) : (
                  <div className="portfolio-boost-view">
                    <p className="portfolio-boost-intro">
                      Longer commitments — more of the activity that drips
                      back. Locks from the DAO treasury — live after approval.
                    </p>

                    <div
                      className="portfolio-boost-periods"
                      role="group"
                      aria-label="Lock period"
                      style={
                        {
                          '--boost-period-cols': String(
                            BOOST_LOCK_PERIOD_OPTIONS.length
                          ),
                        } as CSSProperties
                      }
                    >
                      {BOOST_LOCK_PERIOD_OPTIONS.map((option) => (
                        <button
                          key={option.months}
                          type="button"
                          className={`os-surface-chip${
                            months === option.months ? ' is-selected' : ''
                          }`}
                          disabled={pending}
                          onClick={() => setMonths(option.months)}
                        >
                          {option.short}
                          <span className="portfolio-boost-period-bonus">
                            +{option.bonusPercent}%
                          </span>
                        </button>
                      ))}
                    </div>

                    <BoostAmountField
                      amountInput={amountInput}
                      onAmountInput={applyAmountInput}
                      onMax={applyMaxAmount}
                      balanceYocto={treasuryYocto}
                      tokenIconSrc={socialIcon}
                      disabled={pending}
                      availableLabel={treasuryAvailableLabel}
                    />

                    {amountReady ? (
                      <p className="portfolio-boost-note">
                        Influence{' '}
                        {formatSocialCompact(
                          applyLockBonus(
                            amountYocto,
                            commitOption.bonusPercent
                          )
                        )}{' '}
                        · Unlocks {previewUnlockDateLabel(commitOption.months)}
                      </p>
                    ) : null}

                    {error ? (
                      <p className="profile-support-error" role="alert">
                        {error}
                      </p>
                    ) : null}
                  </div>
                )}
              </OsPageBodyAppear>
            )}
          </form>
          {networkPulse}
        </div>
      </GlassSheet>

      <DaoProposeConfirmSheet
        open={confirm != null}
        title={confirm?.title ?? 'Propose?'}
        body={confirm?.body ?? ''}
        eligibility={eligibility}
        eligibilityLoading={eligibilityLoading}
        pending={pending}
        proposeLabel="Propose"
        zIndex={SHEET_Z.confirm}
        onDiscard={() => setConfirm(null)}
        onPropose={() => {
          void submitConfirm();
        }}
        onStake={() => {
          setConfirm(null);
          if (onRequestStake) {
            onRequestStake();
            return;
          }
          moodPreview?.requestDaoStake();
        }}
      />
    </>
  );
}
