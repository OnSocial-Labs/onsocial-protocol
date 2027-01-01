'use client';

import { useEffect, useRef, useState } from 'react';
import type { PageMoodId } from '@onsocial/sdk';
import {
  OsSheetAction,
  OsSheetActions,
  osFloatingPanelClassName,
  osSheetFloatingPanelClassName,
} from '@onsocial/ui';
import { useApplyMood } from '@/hooks/use-apply-mood';
import { useApplyPageMoodTint } from '@/hooks/use-apply-page-mood-tint';
import { useDaoTreasurySocialBalance } from '@/hooks/use-dao-treasury-social-balance';
import { useUnlockPremiumMood } from '@/hooks/use-unlock-premium-mood';
import { useAppAccountSheet } from '@/contexts/app-account-sheet-context';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { usePortfolioCustomize } from '@/contexts/portfolio-customize-context';
import { usePortfolioFacePreview } from '@/contexts/portfolio-face-preview-context';
import { usePortfolioMoodPreview } from '@/contexts/portfolio-mood-preview-context';
import { DaoProposeConfirmSheet } from '@/features/protocol/dao-propose-confirm-sheet';
import {
  daoPageMoodNeedsUnlock,
  daoPageMoodUnlockPriceYocto,
} from '@/features/protocol/dao-page-mood';
import { moodPreviewFailMessage } from '@/lib/mood-preview-fail';
import { revalidateProfileEdgeCache } from '@/lib/public-edge-cache';
import { PAGE_MOOD_CATALOG as APP_MOOD_CATALOG } from '@/lib/moods/presets';
import { txToastSuccess } from '@/lib/transaction-toast-copy';
import { nearExplorerTxHref } from '@/lib/app-config';
import type { PublicPageConfig } from '@/lib/page-data';

const SAVED_DISMISS_MS = 280;

interface PortfolioMoodPreviewBarProps {
  pageAccountId: string;
  config: PublicPageConfig;
  /** DAO face — council can propose mood (not instant owner write). */
  isDao?: boolean;
  /** Open stake sheet when confirm hug says stake to propose. */
  onRequestStake?: () => void;
}

interface MoodPreviewBarSnapshot {
  previewLabel: string;
  kind: 'mood' | 'ink';
}

export function PortfolioMoodPreviewBar({
  pageAccountId,
  config,
  isDao = false,
  onRequestStake,
}: PortfolioMoodPreviewBarProps) {
  const {
    previewMoodId,
    previewTint,
    effectiveMood,
    isPreviewingMood,
    discardMoodPreview,
    commitMoodPreview,
    commitTintPreview,
    requestCloseMoodSheet,
    requestOpenMoodSheet,
    requestDaoStake,
  } = usePortfolioMoodPreview();
  const openCustomize = usePortfolioCustomize()?.openCustomize;
  const { restoreAccountSheetAfterPreview, clearAccountSheetPreviewRestore } =
    useAppAccountSheet();
  const openStake = onRequestStake ?? requestDaoStake;
  const { isPreviewing: isPreviewingFace } = usePortfolioFacePreview();
  const {
    applyMood,
    isApplying,
    isOwner,
    isAccountOwner,
    canProposeCall,
    error: applyError,
    eligibility,
    eligibilityLoading,
  } = useApplyMood(pageAccountId, { isDao });
  const {
    unlockMood,
    isUnlocking,
    error: unlockError,
  } = useUnlockPremiumMood(pageAccountId);
  const {
    applyMoodTint,
    isApplying: isApplyingTint,
    error: tintError,
  } = useApplyPageMoodTint(pageAccountId);
  const { setTxResult } = useAppTransactionFeedback();
  const [farewellSnapshot, setFarewellSnapshot] =
    useState<MoodPreviewBarSnapshot | null>(null);
  const [proposeConfirmOpen, setProposeConfirmOpen] = useState(false);
  const [unlockedMoodId, setUnlockedMoodId] = useState<PageMoodId | null>(null);
  const [unlockedNeedsSave, setUnlockedNeedsSave] = useState(false);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const proposeOnly = isDao && isOwner && !isAccountOwner;
  const inkPreview = previewTint !== null && previewMoodId === null;
  const isOpen = isPreviewingMood || farewellSnapshot !== null;
  const error = applyError ?? unlockError ?? tintError;
  const isBusy = isApplying || isUnlocking || isApplyingTint;

  const activePreviewId = previewMoodId;
  const priceSocial = activePreviewId
    ? APP_MOOD_CATALOG[activePreviewId]?.priceSocial
    : undefined;
  const catalogNeedsUnlock =
    activePreviewId != null &&
    daoPageMoodNeedsUnlock(
      { moodUnlocks: config.moodUnlocks },
      activePreviewId
    );
  const needsUnlock = catalogNeedsUnlock && unlockedMoodId !== activePreviewId;

  const { treasuryYocto, loading: treasuryLoading } =
    useDaoTreasurySocialBalance(
      pageAccountId,
      proposeOnly && needsUnlock && isOpen
    );

  let treasuryShort = false;
  let treasuryReady = !needsUnlock || !proposeOnly;
  if (proposeOnly && needsUnlock && activePreviewId) {
    try {
      const amountYocto = BigInt(daoPageMoodUnlockPriceYocto(activePreviewId));
      if (treasuryLoading || treasuryYocto == null) {
        treasuryReady = false;
      } else {
        treasuryShort = treasuryYocto < amountYocto;
        treasuryReady = !treasuryShort;
      }
    } catch {
      treasuryReady = false;
    }
  }

  useEffect(
    () => () => {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
      }
    },
    []
  );

  useEffect(() => {
    if (!error && !unlockedNeedsSave) return;
    setTxResult({
      type: 'error',
      msg: moodPreviewFailMessage({
        error,
        ink: inkPreview,
        unlockedNeedsSave,
      }),
    });
  }, [error, inkPreview, setTxResult, unlockedNeedsSave]);

  if (
    !isOwner ||
    !isOpen ||
    (!farewellSnapshot && !previewMoodId && !previewTint)
  ) {
    return null;
  }

  const snapshot: MoodPreviewBarSnapshot =
    farewellSnapshot ??
    (inkPreview && previewTint
      ? {
          previewLabel: 'Ink',
          kind: 'ink',
        }
      : {
          previewLabel: effectiveMood.label,
          kind: 'mood',
        });
  const savingInk = snapshot.kind === 'ink';

  async function commitInk() {
    if (!previewTint) {
      return;
    }

    const { moodId, hue } = previewTint;
    const applyTxHash = await applyMoodTint(moodId, hue);
    if (applyTxHash === null) {
      return;
    }

    setTxResult({
      type: 'success',
      msg: txToastSuccess.inkSaved,
      explorerHref: nearExplorerTxHref(applyTxHash) ?? null,
    });
    clearAccountSheetPreviewRestore();
    setFarewellSnapshot({
      previewLabel: 'Ink',
      kind: 'ink',
    });
    dismissTimerRef.current = setTimeout(() => {
      commitTintPreview(moodId, hue);
      setFarewellSnapshot(null);
    }, SAVED_DISMISS_MS);
    revalidateProfileEdgeCache(pageAccountId);
  }

  async function commitMood() {
    if (!activePreviewId) {
      return;
    }

    let explorerHref: string | null = null;
    let paidUnlock = unlockedMoodId === activePreviewId;

    if (needsUnlock && isAccountOwner) {
      const unlockTxHash = await unlockMood(activePreviewId);
      if (unlockTxHash === null) {
        return;
      }
      paidUnlock = true;
      setUnlockedMoodId(activePreviewId);
      explorerHref = nearExplorerTxHref(unlockTxHash) ?? explorerHref;
    }

    const applyTxHash = await applyMood(activePreviewId);
    if (applyTxHash === null) {
      if (isAccountOwner && paidUnlock) {
        setUnlockedNeedsSave(true);
      }
      return;
    }
    setUnlockedNeedsSave(false);
    setUnlockedMoodId(null);
    explorerHref = nearExplorerTxHref(applyTxHash) ?? explorerHref;

    if (!isAccountOwner) {
      discardMoodPreview();
      requestCloseMoodSheet();
      return;
    }

    setTxResult({
      type: 'success',
      msg: txToastSuccess.moodSaved,
      explorerHref,
    });
    clearAccountSheetPreviewRestore();
    revalidateProfileEdgeCache(pageAccountId);
    setFarewellSnapshot(snapshot);
    dismissTimerRef.current = setTimeout(() => {
      commitMoodPreview(activePreviewId);
      setFarewellSnapshot(null);
      requestCloseMoodSheet();
    }, SAVED_DISMISS_MS);
  }

  function handlePrimary() {
    if (savingInk) {
      void commitInk();
      return;
    }
    if (proposeOnly) {
      if (needsUnlock && !treasuryReady) {
        setTxResult({
          type: 'error',
          msg: priceSocial
            ? `DAO treasury needs ${priceSocial} SOCIAL to unlock this mood.`
            : 'DAO treasury does not hold enough SOCIAL to unlock this mood.',
        });
        return;
      }
      setProposeConfirmOpen(true);
      return;
    }
    void commitMood();
  }

  function handleCancel() {
    setProposeConfirmOpen(false);
    setUnlockedNeedsSave(false);
    discardMoodPreview();
    // Owners: return to Customize hub (matches layout / ink cancel). Council: Moods.
    const returnToCustomize =
      savingInk || (!proposeOnly && Boolean(openCustomize));
    window.setTimeout(() => {
      if (returnToCustomize) {
        restoreAccountSheetAfterPreview();
        // Wallet remounts on the stack; open Customize after it so the hub stays on top.
        window.setTimeout(() => {
          openCustomize?.();
        }, 0);
        return;
      }
      requestOpenMoodSheet();
    }, 0);
  }

  const primaryLabel = savingInk
    ? 'Save'
    : needsUnlock && priceSocial && isAccountOwner
      ? `Unlock · ${priceSocial}`
      : needsUnlock && priceSocial && proposeOnly
        ? treasuryShort
          ? `Need ${priceSocial} SOCIAL`
          : treasuryLoading
            ? 'Checking treasury…'
            : `Propose unlock · ${priceSocial}`
        : isAccountOwner
          ? 'Save'
          : 'Propose mood';

  const primaryReady =
    !isBusy &&
    (!proposeOnly || !needsUnlock || treasuryReady) &&
    !(proposeOnly && needsUnlock && treasuryLoading);

  return (
    <>
      <div
        className={`${osFloatingPanelClassName} ${osSheetFloatingPanelClassName} portfolio-face-preview-bar portfolio-mood-preview-bar portfolio-face-preview-bar--enter${isPreviewingFace ? ' is-stacked' : ''}`}
        role="status"
      >
        <p className="portfolio-face-preview-bar-label">
          <strong>{snapshot.previewLabel}</strong>
        </p>
        <div className="os-commit-actions">
          {!isBusy ? (
            <button
              type="button"
              className="os-commit-cancel"
              onClick={handleCancel}
            >
              Cancel
            </button>
          ) : null}
          <OsSheetActions
            layout="row-compact"
            tone="frosted-primary"
            borderless
          >
            <OsSheetAction
              type="button"
              variant="primary"
              ready={primaryReady}
              pending={
                isBusy || (proposeOnly && needsUnlock && treasuryLoading)
              }
              pendingLabel={
                savingInk
                  ? 'Saving…'
                  : needsUnlock
                    ? proposeOnly
                      ? 'Submitting…'
                      : 'Unlocking…'
                    : isAccountOwner
                      ? 'Saving…'
                      : 'Submitting…'
              }
              disabled={!primaryReady}
              onClick={handlePrimary}
            >
              {primaryLabel}
            </OsSheetAction>
          </OsSheetActions>
        </div>
      </div>

      {proposeOnly ? (
        <DaoProposeConfirmSheet
          open={proposeConfirmOpen}
          title={needsUnlock ? 'Propose unlock & mood?' : 'Propose mood?'}
          body={
            needsUnlock && priceSocial
              ? `Spend ${priceSocial} SOCIAL from the DAO treasury to unlock ${snapshot.previewLabel}, then set it as the page mood. Two proposals.`
              : `Submit a proposal to set this DAO’s mood to ${snapshot.previewLabel}.`
          }
          eligibility={eligibility}
          eligibilityLoading={eligibilityLoading}
          pending={isApplying}
          proposeLabel="Propose"
          canPropose={canProposeCall}
          bondCount={needsUnlock ? 2 : 1}
          onDiscard={() => setProposeConfirmOpen(false)}
          onPropose={() => {
            setProposeConfirmOpen(false);
            void commitMood();
          }}
          onStake={() => {
            setProposeConfirmOpen(false);
            openStake();
          }}
        />
      ) : null}
    </>
  );
}
