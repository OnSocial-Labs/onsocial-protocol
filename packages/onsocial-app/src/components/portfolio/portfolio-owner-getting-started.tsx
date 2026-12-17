'use client';

import { Fragment, useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppAccountSheet } from '@/contexts/app-account-sheet-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { usePageContentDrawer } from '@/contexts/page-content-drawer-context';
import { accountIdsEqual } from '@/lib/account-match';
import { discoverPath } from '@/lib/overlay-routes';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { usePortfolioProfileActivated } from '@/contexts/portfolio-profile-save-commit-context';
import { PORTFOLIO_OWNER_CLAIM_STATUS } from '@/lib/portfolio-owner-profile-copy';
import {
  PORTFOLIO_OWNER_DISCONNECTED_CONNECT_CTA,
  PORTFOLIO_OWNER_DISCONNECTED_STATUS,
  PORTFOLIO_OWNER_GETTING_STARTED_DISMISS,
  PORTFOLIO_OWNER_GETTING_STARTED_SESSION_HINT,
  PORTFOLIO_OWNER_GETTING_STARTED_STEP_SHORT,
} from '@/lib/portfolio-owner-getting-started-copy';
import {
  nextPortfolioOwnerGettingStartedStep,
  paintedWalletOwnsPage,
  portfolioOwnerGettingStartedStepPressable,
  portfolioOwnerGettingStartedFaceVisible,
  readPaintedWalletAccountHint,
  readPortfolioOwnerGettingStartedDismissed,
  resolvePortfolioOwnerGettingStartedProgress,
  writePortfolioOwnerGettingStartedDismissed,
  PORTFOLIO_OWNER_GETTING_STARTED_STEPS,
  type PortfolioOwnerGettingStartedStepId,
} from '@/lib/portfolio-owner-getting-started';

interface PortfolioOwnerGettingStartedProps {
  pageAccountId: string;
  activated: boolean;
  postCount: number;
  outgoingStandingCount: number;
}

export function PortfolioOwnerGettingStarted({
  pageAccountId,
  activated,
  postCount,
  outgoingStandingCount,
}: PortfolioOwnerGettingStartedProps) {
  const router = useRouter();
  const {
    accountId,
    isConnected,
    connect,
    hasSocialSession,
  } = useAppWallet();
  const { openProfileEditor, openAppAccess } = useAppAccountSheet();
  const { open: openPageDrawer } = usePageContentDrawer();
  const pageActivated = usePortfolioProfileActivated(
    pageAccountId,
    activated
  );

  const dismissKey = accountId ?? pageAccountId;
  const [dismissed, setDismissed] = useState(() =>
    readPortfolioOwnerGettingStartedDismissed(pageAccountId)
  );
  const [paintedHint, setPaintedHint] = useState<string | null>(() =>
    readPaintedWalletAccountHint()
  );

  useLayoutEffect(() => {
    setDismissed(readPortfolioOwnerGettingStartedDismissed(dismissKey));
    setPaintedHint(readPaintedWalletAccountHint());
  }, [dismissKey]);

  const progress = useMemo(
    () =>
      resolvePortfolioOwnerGettingStartedProgress({
        hasSocialSession,
        pageActivated,
        postCount,
        outgoingStandingCount,
      }),
    [
      hasSocialSession,
      outgoingStandingCount,
      pageActivated,
      postCount,
    ]
  );

  const showOnFace = portfolioOwnerGettingStartedFaceVisible({
    dismissed,
    progress,
  });
  const nextStep = nextPortfolioOwnerGettingStartedStep(progress);

  const dismiss = useCallback(() => {
    writePortfolioOwnerGettingStartedDismissed(dismissKey);
    setDismissed(true);
  }, [dismissKey]);

  const runStep = useCallback(
    (step: PortfolioOwnerGettingStartedStepId) => {
      switch (step) {
        case 'session':
          openAppAccess({ pageAccountId });
          return;
        case 'name':
          openProfileEditor({ pageAccountId });
          return;
        case 'post':
          openPageDrawer();
          return;
        case 'stand':
          router.push(
            discoverPath(pageAccountId, { tab: 'profiles' }),
            { scroll: false }
          );
          return;
        default:
          return;
      }
    },
    [openAppAccess, openPageDrawer, openProfileEditor, pageAccountId, router]
  );

  const isConnectedOwner =
    isConnected &&
    Boolean(accountId) &&
    accountIdsEqual(accountId!, pageAccountId);

  if (!isConnectedOwner) {
    const ownsPageHint = paintedWalletOwnsPage(pageAccountId, paintedHint);
    if (!ownsPageHint || pageActivated || dismissed) {
      return null;
    }
    return (
      <div
        className="portfolio-owner-getting-started"
        data-phase="disconnected"
      >
        <p className="portfolio-owner-getting-started-status">
          {PORTFOLIO_OWNER_DISCONNECTED_STATUS}
        </p>
        <OsEmptyAction onClick={() => void connect()}>
          {PORTFOLIO_OWNER_DISCONNECTED_CONNECT_CTA}
        </OsEmptyAction>
      </div>
    );
  }

  if (!showOnFace || !nextStep) {
    return null;
  }

  const statusLine = !pageActivated
    ? PORTFOLIO_OWNER_CLAIM_STATUS
    : nextStep === 'session'
      ? PORTFOLIO_OWNER_GETTING_STARTED_SESSION_HINT
      : null;

  return (
    <div className="portfolio-owner-getting-started" data-phase="owner">
      {statusLine ? (
        <p className="portfolio-owner-getting-started-status">{statusLine}</p>
      ) : null}
      <p className="portfolio-owner-getting-started-track">
        {PORTFOLIO_OWNER_GETTING_STARTED_STEPS.map((step, index) => {
          const label = PORTFOLIO_OWNER_GETTING_STARTED_STEP_SHORT[step];
          const done = progress[step];
          const isNext = !done && nextStep === step;
          const pressable = portfolioOwnerGettingStartedStepPressable({
            step,
            progress,
            pageActivated,
          });
          return (
            <Fragment key={step}>
              {index > 0 ? (
                <span className="portfolio-owner-getting-started-sep" aria-hidden>
                  {' '}
                  ·{' '}
                </span>
              ) : null}
              {done ? (
                <span className="portfolio-owner-getting-started-step is-done">
                  {label}
                </span>
              ) : pressable ? (
                <button
                  type="button"
                  className={
                    isNext
                      ? 'portfolio-owner-getting-started-step is-next'
                      : 'portfolio-owner-getting-started-step'
                  }
                  onClick={() => runStep(step)}
                >
                  {label}
                </button>
              ) : (
                <span className="portfolio-owner-getting-started-step is-later">
                  {label}
                </span>
              )}
            </Fragment>
          );
        })}
      </p>
      <button
        type="button"
        className="portfolio-owner-getting-started-skip"
        onClick={dismiss}
      >
        {PORTFOLIO_OWNER_GETTING_STARTED_DISMISS}
      </button>
    </div>
  );
}