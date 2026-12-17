import { parseWalletAccountHint } from '@/lib/wallet-account-hint';
import { APP_WALLET_ACCOUNT_KEY } from '@/lib/gate-return';
import { accountIdsEqual } from '@/lib/account-match';

export const PORTFOLIO_OWNER_GETTING_STARTED_STEPS = [
  'session',
  'name',
  'post',
  'stand',
] as const;

export type PortfolioOwnerGettingStartedStepId =
  (typeof PORTFOLIO_OWNER_GETTING_STARTED_STEPS)[number];

const DISMISS_KEY_PREFIX = 'onsocial.portfolio.gettingStarted.dismissed';

export interface PortfolioOwnerGettingStartedProgress {
  session: boolean;
  name: boolean;
  post: boolean;
  stand: boolean;
}

export function resolvePortfolioOwnerGettingStartedProgress(input: {
  hasSocialSession: boolean;
  pageActivated: boolean;
  postCount: number;
  outgoingStandingCount: number;
}): PortfolioOwnerGettingStartedProgress {
  return {
    session: input.hasSocialSession,
    name: input.pageActivated,
    post: input.postCount > 0,
    stand: input.outgoingStandingCount > 0,
  };
}

export function portfolioOwnerGettingStartedComplete(
  progress: PortfolioOwnerGettingStartedProgress
): boolean {
  return (
    progress.session &&
    progress.name &&
    progress.post &&
    progress.stand
  );
}

export function nextPortfolioOwnerGettingStartedStep(
  progress: PortfolioOwnerGettingStartedProgress
): PortfolioOwnerGettingStartedStepId | null {
  for (const step of PORTFOLIO_OWNER_GETTING_STARTED_STEPS) {
    if (!progress[step]) {
      return step;
    }
  }
  return null;
}

/**
 * The sequential next step is the primary control. Naming stays pressable
 * until the page is claimed, even while Allow access is still first —
 * the face status is "name your page", and that action must be a button.
 */
export function portfolioOwnerGettingStartedStepPressable(input: {
  step: PortfolioOwnerGettingStartedStepId;
  progress: PortfolioOwnerGettingStartedProgress;
  pageActivated: boolean;
}): boolean {
  if (input.progress[input.step]) return false;
  if (nextPortfolioOwnerGettingStartedStep(input.progress) === input.step) {
    return true;
  }
  return input.step === 'name' && !input.pageActivated;
}

export function portfolioOwnerGettingStartedFaceVisible(input: {
  dismissed: boolean;
  progress: PortfolioOwnerGettingStartedProgress;
}): boolean {
  if (input.dismissed) {
    return false;
  }
  return !portfolioOwnerGettingStartedComplete(input.progress);
}

export function portfolioOwnerGettingStartedDismissKey(
  accountId: string
): string {
  return `${DISMISS_KEY_PREFIX}:${accountId.trim().toLowerCase()}`;
}

export function readPortfolioOwnerGettingStartedDismissed(
  accountId: string
): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return (
      window.localStorage.getItem(
        portfolioOwnerGettingStartedDismissKey(accountId)
      ) === '1'
    );
  } catch {
    return false;
  }
}

export function writePortfolioOwnerGettingStartedDismissed(
  accountId: string
): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(
      portfolioOwnerGettingStartedDismissKey(accountId),
      '1'
    );
  } catch {
    // quota / privacy mode
  }
}

/** Last painted wallet on this device — not auth. */
export function readPaintedWalletAccountHint(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return parseWalletAccountHint(
      window.localStorage.getItem(APP_WALLET_ACCOUNT_KEY)
    );
  } catch {
    return null;
  }
}

export function paintedWalletOwnsPage(
  pageAccountId: string,
  paintedAccountId: string | null
): boolean {
  return Boolean(
    paintedAccountId && accountIdsEqual(paintedAccountId, pageAccountId)
  );
}