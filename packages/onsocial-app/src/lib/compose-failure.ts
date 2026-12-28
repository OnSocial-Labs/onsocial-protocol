import type { TransactionFeedback } from '@/components/ui/transaction-feedback-toast';
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';
import { emptyCopyWhenOffline } from '@/lib/empty-copy';
import { txToastError, txToastInfo } from '@/lib/transaction-toast-copy';
import {
  isWalletUserCancellation,
  walletMismatchInfoMessage,
} from '@/lib/wallet-errors';

export type ComposeAction =
  | 'post'
  | 'guildPost'
  | 'reply'
  | 'quote'
  | 'repost'
  | 'unrepost'
  | 'daoPost';

const FALLBACK: Record<ComposeAction, string> = {
  post: txToastError.postFailed,
  guildPost: txToastError.guildPostFailed,
  reply: txToastError.replyFailed,
  quote: txToastError.quoteFailed,
  repost: txToastError.repostFailed,
  unrepost: txToastError.unrepostFailed,
  daoPost: txToastError.daoPostFailed,
};

const ACTION_LABEL: Record<ComposeAction, string> = {
  post: 'Post',
  guildPost: 'Post',
  reply: 'Reply',
  quote: 'Quote',
  repost: 'Repost',
  unrepost: 'Undo repost',
  daoPost: 'Propose',
};

const WALLET_LINES = new Set<string>([
  'Select a wallet account and try again.',
  'Wallet is still loading. Try again in a moment.',
  APP_ACCESS_COPY.sessionRequired,
  APP_ACCESS_COPY.sessionKeyNotOnChainYet,
]);

type FailureShape = {
  name?: string;
  message?: unknown;
  details?: unknown;
  code?: unknown;
  status?: unknown;
  reason?: unknown;
  accountId?: unknown;
};

function shapeOf(cause: unknown): FailureShape {
  if (typeof cause === 'string') return { message: cause };
  return cause && typeof cause === 'object' ? (cause as FailureShape) : {};
}

/** Plain copy for a failed post, reply, quote, or repost. */
export function composeFailureCopy(
  cause: unknown,
  fallback: string,
  action?: ComposeAction
): string {
  const failure = shapeOf(cause);
  const line =
    typeof failure.message === 'string' ? failure.message.trim() : '';
  if (failure.name === 'GuildWriteAccessError') {
    return action === 'reply' && line === txToastInfo.guildJoinToEngage
      ? txToastInfo.guildJoinToReply
      : line;
  }
  if (WALLET_LINES.has(line)) return line;
  const message =
    typeof failure.details === 'string' ? `${line} ${failure.details}` : line;
  if (failure.code === 'SESSION_REQUIRED')
    return APP_ACCESS_COPY.sessionRequired;
  if (
    failure.name === 'MissingAccessKeyError' ||
    (failure.code === 'NEEDS_WALLET_CONFIRMATION' &&
      (failure.reason === 'session_expired' ||
        failure.reason === 'allowance_exceeded')) ||
    /access key .*does not exist/i.test(message)
  ) {
    return txToastError.composeAccessExpired;
  }
  if (failure.status === 429) return txToastError.composeRateLimited;
  if (
    failure.code === 'INSUFFICIENT_STORAGE_BALANCE' ||
    /Required: \d+, available: \d+/.test(message)
  ) {
    return txToastError.composeNoStorage;
  }
  if (/Contract is read-only/.test(message))
    return txToastError.composeReadOnly;
  if (
    failure.code === 'PERMISSION_DENIED' ||
    /Permission denied: /.test(message)
  ) {
    return txToastError.composeNoPermission;
  }
  return emptyCopyWhenOffline(fallback);
}

/** The toast for a compose write that threw, or null when the viewer cancelled. */
export function composeFailureFeedback(
  cause: unknown,
  action: ComposeAction
): TransactionFeedback | null {
  if (isWalletUserCancellation(cause)) return null;
  const failure = shapeOf(cause);
  if (
    failure.name === 'WalletConnectedReviewError' &&
    typeof failure.accountId === 'string'
  ) {
    return {
      type: 'info',
      ...walletMismatchInfoMessage(failure.accountId, ACTION_LABEL[action]),
    };
  }
  return {
    type: 'error',
    msg: composeFailureCopy(cause, FALLBACK[action], action),
  };
}

export type DescribeTxFailure = (
  cause: unknown,
  unconfirmed: boolean
) => string;

/** Chain-side failures of a compose write, in the same plain copy. */
export function withComposeFailures<
  T extends { failureMessage?: string; describeFailure?: DescribeTxFailure },
>(track: (input: T) => Promise<boolean>): (input: T) => Promise<boolean> {
  return (input) =>
    track({
      ...input,
      describeFailure:
        input.describeFailure ??
        ((cause, unconfirmed) =>
          unconfirmed
            ? txToastError.composeUnconfirmed
            : composeFailureCopy(
                cause,
                input.failureMessage ?? txToastError.postFailed
              )),
    });
}

/**
 * Remembers why a silent thread step failed, so the closing toast can say it.
 * `null` means the viewer cancelled.
 */
export function watchThreadFailures<
  T extends { failureMessage: string; describeFailure?: DescribeTxFailure },
>(track: (input: T) => Promise<boolean>, fallback: string) {
  let reason: string | null | undefined;
  return {
    track: (input: T) =>
      track({
        ...input,
        describeFailure: (cause, unconfirmed) => {
          reason = unconfirmed
            ? txToastError.composeUnconfirmed
            : composeFailureCopy(cause, fallback);
          return reason;
        },
      }),
    caught: (cause: unknown) => {
      reason = isWalletUserCancellation(cause)
        ? null
        : composeFailureCopy(cause, fallback);
    },
    reason: () => (reason === undefined ? fallback : reason),
  };
}
