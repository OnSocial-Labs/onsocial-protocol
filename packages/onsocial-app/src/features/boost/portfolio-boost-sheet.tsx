'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  GiftFillIcon,
  GlassSheet,
  osGestureSheetBodyClassName,
  useScrollLock,
} from '@onsocial/ui';
import {
  buildBoostLockMsg,
  encodeBoostFtMsg,
  type BoostLockPeriod,
} from '@onsocial/sdk/advanced';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { usePortfolioMoodPreviewOptional } from '@/contexts/portfolio-mood-preview-context';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { ListLoadError } from '@/components/panels/list-load-error';
import { SheetChromeHeader } from '@/components/panels/sheet-chrome-header';
import { BoostNetworkPulse } from '@/features/boost/boost-network-pulse';
import {
  applyLockBonus,
  BOOST_ADJUST_GAS,
  BOOST_CLAIM_DUST_YOCTO,
  BOOST_CLAIM_GAS,
  BOOST_DEFAULT_LOCK_MONTHS,
  BOOST_LOCK_GAS,
  BOOST_LOCK_PERIOD_OPTIONS,
  formatBoostSharePercent,
  isLongerLockPeriod,
  longerLockPeriodOptions,
  parseYoctoOrZero,
  previewBoostSharePercent,
  resolveCurrentLockMonths,
  BOOST_MIN_LOCK_SOCIAL_LABEL,
  BOOST_MIN_LOCK_YOCTO,
  BOOST_UNLOCK_GAS,
  fetchWalletSocialBalanceYocto,
  formatTimeRemainingLabel,
  formatUnlockDateLabel,
  formatYoctoSocialFixed,
  lockPeriodOption,
  previewUnlockDateLabel,
} from '@/features/boost/boost-position';
import { useBoostNetworkPulse } from '@/features/boost/use-boost-network';
import {
  BOOST_LIVE_COUNTER_FRACTION_DIGITS,
  BoostAmountField,
  BoostLiveClaimableAmount,
  BoostModeSlot,
  BoostSheetLoadingSkeleton,
} from '@/features/boost/boost-sheet-ui';
import type { BoostPosition } from '@/features/boost/use-boost-position';
import {
  CommerceSheetFooter,
  type CommerceSheetFooterState,
} from '@/features/scarces/commerce-sheet-footer';
import { useCommerceSheetKeyboard } from '@/features/scarces/commerce-sheet-keyboard';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { useSocialTokenIcon } from '@/hooks/use-social-token-icon';
import { finalizeAmountInput, normalizeAmountInput } from '@/lib/amount-input';
import {
  ACTIVE_NEAR_NETWORK,
  BOOST_CONTRACT,
  SOCIAL_TOKEN_CONTRACT,
} from '@/lib/app-config';
import { extractNearTransactionHashes } from '@/lib/app-near-rpc';
import { LeaderboardChartAction } from '@/features/leaderboard/leaderboard-chart-action';
import { refreshAppSocialBalanceAfterClaim } from '@/lib/app-social-balance-sync';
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
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

type BoostSheetMode = 'collect' | 'increase' | 'renew' | 'extend';
type BoostTxAction = 'commit' | 'collect' | 'unlock' | 'renew' | 'extend';

/**
 * Max time the +amount chip can stay up if chain state never lands. Chip
 * motion is 1.75s / 1.15s in CSS; the normal path clears on the applied
 * post-claim snapshot, not this fallback.
 */
const BOOST_COLLECT_CELEBRATION_MAX_MS = 4500;
const BOOST_COLLECT_CELEBRATION_MAX_REDUCED_MS = 3200;

type BoostClaimCelebration = { id: number; amountYocto: bigint };

/** One wallet read. A balance with a different accountId is not spendable. */
type WalletSocialBalance = {
  accountId: string;
  yocto: bigint;
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface PortfolioBoostSheetProps {
  open: boolean;
  accountId: string;
  position: BoostPosition;
  onOpenChange: (open: boolean) => void;
  /** Default 56 — pass higher when stacking over another sheet (e.g. leaderboard). */
  zIndex?: number;
  /** Dummy Back seat. URL-owned boost sheets pass false. */
  history?: boolean;
}

/**
 * Owner boost drawer — commit SOCIAL into a lock, or manage an existing
 * position (collect / increase / renew / extend / unlock). Money-sheet
 * family, same chrome as profile Support and post Amplify.
 */
export function PortfolioBoostSheet({
  open,
  accountId,
  position,
  onOpenChange,
  zIndex = SHEET_Z.overShell,
  history = true,
}: PortfolioBoostSheetProps) {
  const titleId = useId();
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const sheetOpen = open && !closing;
  const moodPreview = usePortfolioMoodPreviewOptional();
  const mood = moodPreview?.effectiveMood ?? null;
  const { keyboardStyle, keyboardOpen } = useCommerceSheetKeyboard(sheetOpen);
  const panelStyle = useMemo((): CSSProperties | undefined => {
    const moodStyle = mood
      ? (supportSheetPanelStyle(mood.cssVars) as CSSProperties)
      : undefined;
    if (!moodStyle && !keyboardStyle) return undefined;
    return { ...moodStyle, ...keyboardStyle };
  }, [keyboardStyle, mood]);

  const { getClient } = useAppOnSocialClient();
  const { accountId: walletAccountId, connect } = useAppWallet();
  const needsConnect = !walletAccountId;
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const socialIcon = useSocialTokenIcon();

  const [mode, setMode] = useState<BoostSheetMode>('collect');
  /** Button pulsing dots — wallet signing only; toast owns chain confirm. */
  const [signingAction, setSigningAction] = useState<BoostTxAction | null>(
    null
  );
  /** Disables sibling controls while any boost tx is in flight. */
  const [txBusy, setTxBusy] = useState(false);
  /** Same-turn lock — state is still the previous render on a second click. */
  const txLockRef = useRef(false);
  /** Portal-style +amount chip after a confirmed collect. */
  const [claimCelebration, setClaimCelebration] =
    useState<BoostClaimCelebration | null>(null);
  const claimCelebrationTimeoutRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const claimCelebrationIdRef = useRef(0);
  const [amountInput, setAmountInput] = useState('');
  const [selectedMonths, setSelectedMonths] = useState<BoostLockPeriod>(
    BOOST_DEFAULT_LOCK_MONTHS
  );
  const [extendMonths, setExtendMonths] = useState<BoostLockPeriod | null>(
    null
  );
  const [walletBalance, setWalletBalance] =
    useState<WalletSocialBalance | null>(null);
  const balanceRequestRef = useRef(0);
  const accountIdRef = useRef(accountId);
  accountIdRef.current = accountId;
  const [balanceAccountId, setBalanceAccountId] = useState(accountId);
  // Drop the previous wallet on the same render the account changes, open or
  // closed, and retire any read that is still in flight.
  if (balanceAccountId !== accountId) {
    setBalanceAccountId(accountId);
    balanceRequestRef.current += 1;
    setWalletBalance(null);
  }
  const balanceYocto =
    balanceAccountId === accountId &&
    walletBalance != null &&
    walletBalance.accountId === accountId
      ? walletBalance.yocto
      : null;
  const [fieldError, setFieldError] = useState<string | null>(null);
  const claimableYoctoRef = useRef(0n);

  const {
    account,
    lockStatus,
    status,
    loaded,
    hasPosition,
    lockedYocto,
    claimableYocto,
    ratePerSecondYocto,
    canUnlock,
    refresh,
    resetLiveCounterAfterClaim,
    beginPostClaimHold,
    endPostClaimHold,
    onPostClaimSnapshotApplied,
  } = position;
  const network = useBoostNetworkPulse(sheetOpen);

  claimableYoctoRef.current = claimableYocto;

  const clearClaimCelebration = useCallback(() => {
    if (claimCelebrationTimeoutRef.current) {
      clearTimeout(claimCelebrationTimeoutRef.current);
      claimCelebrationTimeoutRef.current = null;
    }
    endPostClaimHold();
    setClaimCelebration(null);
  }, [endPostClaimHold]);

  const revealAfterCollectCelebration = useCallback(() => {
    // Same turn as chip clear — React batches so reveal never paints stale.
    endPostClaimHold();
    setClaimCelebration(null);
    claimCelebrationTimeoutRef.current = null;
  }, [endPostClaimHold]);

  const triggerClaimCelebration = useCallback(
    (amountYocto: bigint) => {
      if (amountYocto <= 0n) return;
      if (claimCelebrationTimeoutRef.current) {
        clearTimeout(claimCelebrationTimeoutRef.current);
      }
      const id = ++claimCelebrationIdRef.current;
      setClaimCelebration({ id, amountYocto });
      // Fallback only — normal clear happens when the post-claim snapshot
      // applies and the counter reveals the new baseline in the same paint.
      const maxMs = prefersReducedMotion()
        ? BOOST_COLLECT_CELEBRATION_MAX_REDUCED_MS
        : BOOST_COLLECT_CELEBRATION_MAX_MS;
      claimCelebrationTimeoutRef.current = setTimeout(() => {
        if (claimCelebrationIdRef.current !== id) return;
        revealAfterCollectCelebration();
      }, maxMs);
    },
    [revealAfterCollectCelebration]
  );

  /** Snapshot applied while the chip is up — clear it in the same paint. */
  const handlePostClaimSnapshotApplied = useCallback(() => {
    if (claimCelebrationIdRef.current === 0) return;
    revealAfterCollectCelebration();
  }, [revealAfterCollectCelebration]);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setMode('collect');
      setAmountInput('');
      setExtendMonths(null);
      setFieldError(null);
      setClaimCelebration(null);
      setSigningAction(null);
      setTxBusy(false);
      if (claimCelebrationTimeoutRef.current) {
        clearTimeout(claimCelebrationTimeoutRef.current);
        claimCelebrationTimeoutRef.current = null;
      }
    }
  }

  useEffect(() => {
    if (!open) return;
    endPostClaimHold();
  }, [open, endPostClaimHold]);

  useEffect(() => {
    return onPostClaimSnapshotApplied(handlePostClaimSnapshotApplied);
  }, [onPostClaimSnapshotApplied, handlePostClaimSnapshotApplied]);

  useEffect(() => {
    return () => {
      if (claimCelebrationTimeoutRef.current) {
        clearTimeout(claimCelebrationTimeoutRef.current);
      }
    };
  }, []);

  useScrollLock(open || closing);

  const refreshWalletBalance = useCallback(async () => {
    const requestedAccountId = accountId;
    const requestId = ++balanceRequestRef.current;
    if (!requestedAccountId.trim()) {
      setWalletBalance(null);
      return;
    }
    try {
      const yocto = await fetchWalletSocialBalanceYocto(requestedAccountId);
      if (
        requestId !== balanceRequestRef.current ||
        requestedAccountId !== accountIdRef.current
      ) {
        return;
      }
      setWalletBalance({ accountId: requestedAccountId, yocto });
    } catch {
      if (
        requestId !== balanceRequestRef.current ||
        requestedAccountId !== accountIdRef.current
      ) {
        return;
      }
      setWalletBalance(null);
    }
  }, [accountId]);

  useEffect(() => {
    if (!open) return;
    void refreshWalletBalance();
  }, [open, refreshWalletBalance]);

  const requestClose = useCallback(() => {
    setClosing(true);
  }, []);

  const handleSheetClosed = useCallback(() => {
    setClosing(false);
    onOpenChange(false);
  }, [onOpenChange]);

  const currentLockMonths = resolveCurrentLockMonths(account, lockStatus);
  const currentOption = lockPeriodOption(currentLockMonths);
  const canIncrease = hasPosition && currentOption != null;
  const extendOptions = hasPosition
    ? longerLockPeriodOptions(currentLockMonths)
    : [];
  const extendOption =
    extendMonths != null ? lockPeriodOption(extendMonths) : null;
  const extendInfluenceYocto =
    extendOption != null
      ? applyLockBonus(lockedYocto, extendOption.bonusPercent)
      : null;
  const summaryBonusOption =
    mode === 'extend' && extendOption ? extendOption : currentOption;

  // Drop a stale Extend selection if the position caught up to that period.
  if (
    extendMonths != null &&
    currentLockMonths > 0 &&
    !isLongerLockPeriod(extendMonths, currentLockMonths)
  ) {
    setExtendMonths(null);
  }
  const commitOption =
    lockPeriodOption(selectedMonths) ??
    lockPeriodOption(BOOST_DEFAULT_LOCK_MONTHS)!;

  const normalizedAmount = finalizeAmountInput(
    amountInput,
    SOCIAL_SPEND_AMOUNT_INPUT_DECIMALS
  );
  const amountYocto = normalizedAmount
    ? BigInt(socialToYocto(normalizedAmount))
    : 0n;
  const belowMinimum = amountYocto > 0n && amountYocto < BOOST_MIN_LOCK_YOCTO;
  const insufficient = balanceYocto != null && amountYocto > balanceYocto;
  const amountError = belowMinimum
    ? `Minimum is ${BOOST_MIN_LOCK_SOCIAL_LABEL} SOCIAL.`
    : insufficient
      ? 'Not enough SOCIAL in your wallet.'
      : null;
  const amountReady =
    balanceYocto != null &&
    amountYocto >= BOOST_MIN_LOCK_YOCTO &&
    !insufficient;
  const increaseInfluenceYocto =
    mode === 'increase' && amountReady && currentOption
      ? applyLockBonus(lockedYocto + amountYocto, currentOption.bonusPercent)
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

  const applyAmountInput = useCallback((raw: string) => {
    setAmountInput(
      normalizeAmountInput(raw, SOCIAL_SPEND_AMOUNT_INPUT_DECIMALS)
    );
  }, []);

  const applyMaxAmount = useCallback(() => {
    if (balanceYocto == null) return;
    setAmountInput(
      finalizeAmountInput(
        yoctoToSocial(balanceYocto),
        SOCIAL_SPEND_AMOUNT_INPUT_DECIMALS
      )
    );
  }, [balanceYocto]);

  async function runBoostTransaction(input: {
    action: BoostTxAction;
    receiverId: string;
    functionCall: {
      methodName: string;
      args: Record<string, unknown>;
      gas: string;
      deposit: string;
    };
    confirmingMessage: string;
    successMessage: string;
    failureMessage: string;
    /** Post-claim counter reset / collect celebration (collect / unlock). */
    freezeClaimable?: boolean;
    onConfirmed?: () => void | Promise<void>;
  }) {
    if (txLockRef.current || signingAction || txBusy) return;
    txLockRef.current = true;
    setFieldError(null);
    setSigningAction(input.action);
    setTxBusy(true);
    const freezeClaimable = Boolean(input.freezeClaimable);
    try {
      const { accountId: signingAccountId, wallet } = await getClient();
      const payment = await wallet.signAndSendTransaction({
        network: ACTIVE_NEAR_NETWORK,
        signerId: signingAccountId,
        receiverId: input.receiverId,
        actions: [
          { type: 'FunctionCall' as const, params: input.functionCall },
        ],
      });
      // Wallet returned — clear button dots so toast owns confirming.
      setSigningAction(null);
      const txHashes = extractNearTransactionHashes(payment);
      const confirmed = await trackTransaction({
        txHashes,
        submittedMessage: input.confirmingMessage,
        successMessage: input.successMessage,
        failureMessage: input.failureMessage,
      });
      // Counter keeps dripping until celebration / post-claim reset.
      if (confirmed) {
        const celebrateAmount = claimableYoctoRef.current;
        const celebrateCollect =
          input.action === 'collect' && celebrateAmount > 0n;
        if (celebrateCollect) {
          // Freeze + zero under the chip only when the animation starts.
          beginPostClaimHold();
          triggerClaimCelebration(celebrateAmount);
        } else if (freezeClaimable) {
          resetLiveCounterAfterClaim();
        }
        await input.onConfirmed?.();
        // A failed confirm must not restore the pre-tx read.
        await refresh({ discardLastGood: true });
        void network.refresh();
        if (celebrateCollect) {
          // RPC can lag — portal retries while the chip is up.
          window.setTimeout(() => {
            void refresh();
          }, 1500);
          window.setTimeout(() => {
            void refresh();
          }, 4000);
        }
      } else if (freezeClaimable) {
        clearClaimCelebration();
      }
    } catch (cause) {
      if (freezeClaimable) {
        clearClaimCelebration();
      }
      if (!isWalletUserCancellation(cause)) {
        setTxResult({
          type: 'error',
          msg: plainCaughtFailure(input.failureMessage),
        });
      }
    } finally {
      txLockRef.current = false;
      setSigningAction(null);
      setTxBusy(false);
    }
  }

  function handleCommit() {
    const months = hasPosition
      ? (currentOption?.months ?? null)
      : commitOption.months;
    if (months == null || balanceYocto == null) return;
    if (amountYocto < BOOST_MIN_LOCK_YOCTO || insufficient) {
      setFieldError(
        amountError ?? `Minimum is ${BOOST_MIN_LOCK_SOCIAL_LABEL} SOCIAL.`
      );
      return;
    }
    void runBoostTransaction({
      action: 'commit',
      receiverId: SOCIAL_TOKEN_CONTRACT,
      functionCall: {
        methodName: 'ft_transfer_call',
        args: {
          receiver_id: BOOST_CONTRACT,
          amount: amountYocto.toString(),
          msg: encodeBoostFtMsg(buildBoostLockMsg(months)),
        },
        gas: BOOST_LOCK_GAS,
        deposit: '1',
      },
      confirmingMessage: txToastConfirming.committingBoost,
      successMessage: txToastSuccess.boostCommitted(normalizedAmount),
      failureMessage: txToastError.commitBoostFailed,
      onConfirmed: async () => {
        setAmountInput('');
        setMode('collect');
        await Promise.all([
          refreshAppSocialBalanceAfterClaim(),
          refreshWalletBalance(),
        ]);
      },
    });
  }

  function handleCollect() {
    if (claimableYocto < BOOST_CLAIM_DUST_YOCTO) return;
    void runBoostTransaction({
      action: 'collect',
      receiverId: BOOST_CONTRACT,
      functionCall: {
        methodName: 'claim_rewards',
        args: {},
        gas: BOOST_CLAIM_GAS,
        deposit: '0',
      },
      confirmingMessage: txToastConfirming.collectingBoost,
      successMessage: txToastSuccess.boostCollected,
      failureMessage: txToastError.collectBoostFailed,
      freezeClaimable: true,
      onConfirmed: async () => {
        await Promise.all([
          refreshAppSocialBalanceAfterClaim(),
          refreshWalletBalance(),
        ]);
      },
    });
  }

  function handleUnlock() {
    void runBoostTransaction({
      action: 'unlock',
      receiverId: BOOST_CONTRACT,
      functionCall: {
        methodName: 'unlock',
        args: {},
        gas: BOOST_UNLOCK_GAS,
        deposit: '0',
      },
      confirmingMessage: txToastConfirming.releasingBoost,
      successMessage: txToastSuccess.boostReleased,
      failureMessage: txToastError.releaseBoostFailed,
      freezeClaimable: true,
      onConfirmed: async () => {
        await Promise.all([
          refreshAppSocialBalanceAfterClaim(),
          refreshWalletBalance(),
        ]);
      },
    });
  }

  function handleRenew() {
    void runBoostTransaction({
      action: 'renew',
      receiverId: BOOST_CONTRACT,
      functionCall: {
        methodName: 'renew_lock',
        args: {},
        gas: BOOST_ADJUST_GAS,
        deposit: '0',
      },
      confirmingMessage: txToastConfirming.renewingBoost,
      successMessage: txToastSuccess.boostRenewed,
      failureMessage: txToastError.renewBoostFailed,
      onConfirmed: () => {
        setMode('collect');
      },
    });
  }

  function handleExtend() {
    const option = extendMonths ? lockPeriodOption(extendMonths) : null;
    if (!option) return;
    if (!isLongerLockPeriod(option.months, currentLockMonths)) {
      setFieldError('Pick a longer period than your current commitment.');
      return;
    }
    void runBoostTransaction({
      action: 'extend',
      receiverId: BOOST_CONTRACT,
      functionCall: {
        methodName: 'extend_lock',
        args: { months: option.months },
        gas: BOOST_ADJUST_GAS,
        deposit: '0',
      },
      confirmingMessage: txToastConfirming.extendingBoost,
      successMessage: txToastSuccess.boostExtended(option.label),
      failureMessage: txToastError.extendBoostFailed,
      onConfirmed: () => {
        setMode('collect');
        setExtendMonths(null);
      },
    });
  }

  function switchMode(next: BoostSheetMode) {
    if (txBusy || next === mode) return;
    setFieldError(null);
    setAmountInput('');
    setExtendMonths(null);
    setMode(next);
  }

  const collectCelebrating = claimCelebration != null;
  const displayClaimableYocto = claimCelebration?.amountYocto ?? claimableYocto;

  const modeChips: { id: BoostSheetMode; label: string }[] = [
    { id: 'collect', label: 'Collect' },
    ...(canIncrease ? [{ id: 'increase' as const, label: 'Increase' }] : []),
    { id: 'renew', label: 'Renew' },
    ...(extendOptions.length > 0
      ? [{ id: 'extend' as const, label: 'Extend' }]
      : []),
  ];

  /**
   * Completed lock — unlock is the default; renew keeps the same period;
   * extend (when available) upgrades without an unlock gap.
   */
  const completeChips: typeof modeChips = [
    { id: 'collect', label: 'Unlock' },
    { id: 'renew', label: 'Renew' },
    ...(extendOptions.length > 0
      ? [{ id: 'extend' as const, label: 'Extend' }]
      : []),
  ];

  const readFailed = status === 'error';

  const footerState = ((): CommerceSheetFooterState | null => {
    if (!loaded || readFailed) return null;

    if (needsConnect) {
      return {
        visible: true,
        primaryLabel: 'Connect',
        primaryPendingLabel: 'Connecting…',
        canSubmit: true,
        pending: false,
        primaryType: 'button',
        onPrimaryClick: () => {
          void connect();
        },
      };
    }

    if (!hasPosition) {
      return {
        visible: true,
        primaryLabel: 'Commit',
        primaryPendingLabel: 'Committing…',
        canSubmit: amountReady && (signingAction === 'commit' || !txBusy),
        pending: signingAction === 'commit',
        disabled: (txBusy && signingAction !== 'commit') || !amountReady,
        primaryType: 'button',
        onPrimaryClick: handleCommit,
      };
    }

    if (mode === 'renew') {
      return {
        visible: true,
        primaryLabel: 'Renew',
        primaryPendingLabel: 'Renewing…',
        canSubmit: signingAction === 'renew' || !txBusy,
        pending: signingAction === 'renew',
        disabled: txBusy && signingAction !== 'renew',
        primaryType: 'button',
        onPrimaryClick: handleRenew,
      };
    }

    if (mode === 'extend') {
      const canExtend =
        extendMonths != null &&
        isLongerLockPeriod(extendMonths, currentLockMonths);
      const extendLabel = canExtend
        ? `Extend to ${lockPeriodOption(extendMonths)?.short}`
        : 'Pick a period';
      return {
        visible: true,
        primaryLabel: extendLabel,
        primaryPendingLabel: 'Extending…',
        canSubmit: canExtend && (signingAction === 'extend' || !txBusy),
        pending: signingAction === 'extend',
        disabled: (txBusy && signingAction !== 'extend') || !canExtend,
        primaryType: 'button',
        onPrimaryClick: handleExtend,
      };
    }

    if (canUnlock) {
      return {
        visible: true,
        primaryLabel: 'Unlock + collect',
        primaryPendingLabel: 'Releasing…',
        canSubmit: signingAction === 'unlock' || !txBusy,
        pending: signingAction === 'unlock',
        disabled: txBusy && signingAction !== 'unlock',
        primaryType: 'button',
        onPrimaryClick: handleUnlock,
      };
    }

    if (mode === 'increase') {
      return {
        visible: true,
        primaryLabel: 'Increase',
        primaryPendingLabel: 'Committing…',
        canSubmit: amountReady && (signingAction === 'commit' || !txBusy),
        pending: signingAction === 'commit',
        disabled: (txBusy && signingAction !== 'commit') || !amountReady,
        primaryType: 'button',
        onPrimaryClick: handleCommit,
      };
    }

    return {
      visible: true,
      primaryLabel: 'Collect',
      primaryPendingLabel: 'Collecting…',
      canSubmit:
        claimableYocto >= BOOST_CLAIM_DUST_YOCTO &&
        !collectCelebrating &&
        (signingAction === 'collect' || !txBusy),
      pending: signingAction === 'collect',
      disabled:
        collectCelebrating ||
        (txBusy && signingAction !== 'collect') ||
        claimableYocto < BOOST_CLAIM_DUST_YOCTO,
      primaryType: 'button',
      onPrimaryClick: handleCollect,
    };
  })();

  return (
    <GlassSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleSheetClosed}
      tone="os"
      sizing="hug"
      history={history}
      moodId={mood?.id}
      panelStyle={panelStyle}
      panelClassName={`os-gesture-sheet-panel os-gesture-sheet-panel--tall profile-support-sheet-panel${
        keyboardOpen ? ' is-keyboard-open' : ''
      }`}
      initialDetent="full"
      peekRatio={1}
      zIndex={zIndex}
      ariaLabelledBy={titleId}
      backdropLabel="Close boost"
      bodyClassName={`profile-support-sheet-body ${osGestureSheetBodyClassName}`}
      header={
        <SheetChromeHeader
          variant="title"
          actionsClassName="standing-sheet-actions--payout"
          actions={
            <span data-sheet-initial-focus-skip="">
              <LeaderboardChartAction
                track="influence"
                ariaLabel="Open influence leaderboard"
                zIndex={zIndex + 2}
              />
            </span>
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
                    : readFailed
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
                ) : readFailed ? (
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
            formId="portfolio-boost-sheet"
            keyboardOpen={keyboardOpen}
            state={footerState}
          />
        ) : undefined
      }
    >
      <div className="portfolio-boost-sheet-body">
        {!loaded ? (
          <BoostSheetLoadingSkeleton />
        ) : readFailed ? (
          <ListLoadError
            message="Couldn’t load your lock."
            onRetry={() => {
              void refresh();
            }}
          />
        ) : (
          <OsPageBodyAppear>
            {hasPosition && account ? (
              <div className="portfolio-boost-view">
                <section className="portfolio-boost-collect" aria-live="off">
                  {claimCelebration ? (
                    <div
                      key={claimCelebration.id}
                      className="portfolio-boost-collect-celebration"
                      aria-live="polite"
                    >
                      <span
                        className="portfolio-boost-collect-celebration-sweep"
                        aria-hidden
                      />
                      <span className="portfolio-boost-collect-celebration-chip">
                        <GiftFillIcon
                          className="portfolio-boost-collect-celebration-icon"
                          aria-hidden
                        />
                        +
                        {formatYoctoSocialFixed(
                          claimCelebration.amountYocto,
                          BOOST_LIVE_COUNTER_FRACTION_DIGITS
                        )}
                      </span>
                    </div>
                  ) : null}
                  <div
                    className={`portfolio-boost-collect-body${
                      collectCelebrating ? ' is-celebrating' : ''
                    }`}
                    aria-hidden={collectCelebrating || undefined}
                  >
                    <p className="portfolio-payout-sheet-eyebrow">
                      Ready to collect
                    </p>
                    <BoostLiveClaimableAmount
                      valueYocto={displayClaimableYocto}
                      celebrating={collectCelebrating}
                    />
                    {ratePerSecondYocto > 0n || collectCelebrating ? (
                      <p
                        className={`portfolio-boost-collect-rate${
                          collectCelebrating ? ' is-celebrating' : ''
                        }`}
                        aria-hidden={collectCelebrating || undefined}
                      >
                        +
                        {formatYoctoSocialFixed(
                          ratePerSecondYocto,
                          BOOST_LIVE_COUNTER_FRACTION_DIGITS
                        )}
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
                  {(canUnlock ? completeChips : modeChips).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      className={`os-surface-chip${
                        mode === chip.id ? ' is-selected' : ''
                      }`}
                      aria-pressed={mode === chip.id}
                      disabled={txBusy}
                      onClick={() => switchMode(chip.id)}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                <BoostModeSlot mode={mode}>
                  {canUnlock && mode === 'collect' ? (
                    <p className="portfolio-boost-note portfolio-boost-note--center">
                      Release your lock and collect everything.
                    </p>
                  ) : null}

                  {!canUnlock && mode === 'increase' ? (
                    <BoostAmountField
                      amountInput={amountInput}
                      onAmountInput={applyAmountInput}
                      onMax={applyMaxAmount}
                      balanceYocto={balanceYocto}
                      tokenIconSrc={socialIcon}
                      disabled={txBusy}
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
                                (currentOption ? 1 : 0) + extendOptions.length,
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
                            disabled={txBusy}
                            onClick={() =>
                              setExtendMonths((current) =>
                                current === option.months ? null : option.months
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

                  {fieldError || amountError ? (
                    <p className="profile-support-error" role="alert">
                      {fieldError ?? amountError}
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
                    <span className="portfolio-boost-summary-label">Share</span>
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
                  Longer commitments — more of the activity that drips back.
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
                        selectedMonths === option.months ? ' is-selected' : ''
                      }`}
                      disabled={txBusy || needsConnect}
                      onClick={() => setSelectedMonths(option.months)}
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
                  balanceYocto={balanceYocto}
                  tokenIconSrc={socialIcon}
                  disabled={txBusy || needsConnect}
                />

                {amountReady ? (
                  <p className="portfolio-boost-note">
                    Influence{' '}
                    {formatSocialCompact(
                      applyLockBonus(amountYocto, commitOption.bonusPercent)
                    )}{' '}
                    · Unlocks {previewUnlockDateLabel(commitOption.months)}
                  </p>
                ) : null}

                {fieldError || amountError ? (
                  <p className="profile-support-error" role="alert">
                    {fieldError ?? amountError}
                  </p>
                ) : null}
              </div>
            )}
          </OsPageBodyAppear>
        )}
        {networkPulse}
      </div>
    </GlassSheet>
  );
}
