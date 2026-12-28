'use client';

import { useCallback, useState } from 'react';
import type { TransactionFeedback } from '@/components/ui/transaction-feedback-toast';
import { waitForNearTransactionBatchConfirmation } from '@/lib/app-near-rpc';
import { nearExplorerTxHref } from '@/lib/app-config';
import { CONNECT_CONTINUE } from '@/lib/connect-continue-voice';
import { txToastError } from '@/lib/transaction-toast-copy';

function plainTxFailure(
  raw: string,
  failureMessage: string | undefined,
  unconfirmed: boolean
): string {
  if (unconfirmed || /timed out waiting/i.test(raw)) {
    return txToastError.txUnconfirmed;
  }
  return failureMessage ?? txToastError.txFailed;
}

type TrackNearTransactionParams = {
  txHashes: string[];
  /**
   * Kept for call-site readability / future copy. App toasts are success/error
   * only — the action button owns the wait (pulsing dots).
   */
  submittedMessage?: string;
  successMessage: string;
  failureMessage?: string;
  onFailure?: (message: string) => void;
  /**
   * Viewer copy for a chain failure. `unconfirmed` means the outcome is
   * unknown, so the transaction may still land.
   */
  describeFailure?: (cause: unknown, unconfirmed: boolean) => string;
  /**
   * Wait for chain without painting a toast. Used for middle beats in a
   * compose thread so only the last (or partial) result speaks.
   */
  silent?: boolean;
  /**
   * Paint a failure, but leave a success to the screen that shows the result.
   * A reply that lands in the thread uses this.
   */
  silentSuccess?: boolean;
  /** When there are no hashes, `success` paints a result already settled. */
  toastKind?: 'success' | 'error';
  /**
   * Explorer link when `txHashes` is empty (already waited, or a result
   * toast after a silent thread flush).
   */
  explorerHash?: string | null;
  /** Everyday social successes keep the chain link on the post menu. */
  explorer?: boolean;
};

function resolveExplorerTxHash(hashes: string[]): string | null {
  if (hashes.length === 0) return null;
  return hashes.length > 1 ? hashes[hashes.length - 1]! : hashes[0]!;
}

export function useNearTransactionFeedback(
  accountId: string | null | undefined
) {
  const [txResult, setTxResult] = useState<TransactionFeedback | null>(null);

  const clearTxResult = useCallback(() => {
    setTxResult(null);
  }, []);

  const trackTransaction = useCallback(
    async ({
      txHashes,
      successMessage,
      failureMessage,
      onFailure,
      describeFailure,
      silent = false,
      silentSuccess = false,
      toastKind,
      explorerHash = null,
      explorer = true,
    }: TrackNearTransactionParams): Promise<boolean> => {
      const uniqueHashes = [...new Set(txHashes.filter(Boolean))];
      const explorerHref = nearExplorerTxHref(
        resolveExplorerTxHash(uniqueHashes) ?? explorerHash
      );

      if (!accountId) {
        const msg = CONNECT_CONTINUE;
        if (!silent) {
          setTxResult({ type: 'error', msg });
        }
        onFailure?.(msg);
        return false;
      }

      if (uniqueHashes.length === 0) {
        if (toastKind === 'success') {
          if (!silent) {
            setTxResult({
              type: 'success',
              msg: successMessage,
              explorerHref: explorer ? explorerHref : null,
            });
          }
          return true;
        }
        const msg =
          toastKind === 'error'
            ? (failureMessage ?? successMessage)
            : (failureMessage ?? txToastError.txFailed);
        if (!silent) {
          setTxResult({ type: 'error', msg, explorerHref });
        }
        onFailure?.(msg);
        return false;
      }

      // No pending/blue toast — button stays pulsing until settle.
      try {
        const result = await waitForNearTransactionBatchConfirmation({
          txHashes: uniqueHashes,
          accountId,
        });

        if (!result.ok) {
          const raw = result.errorMessage ?? '';
          const msg = describeFailure
            ? describeFailure(raw, false)
            : plainTxFailure(raw, failureMessage, false);
          if (!silent) {
            setTxResult({ type: 'error', msg, explorerHref });
          }
          onFailure?.(raw || msg);
          return false;
        }

        if (!silent && !silentSuccess) {
          setTxResult({
            type: 'success',
            msg: successMessage,
            explorerHref: explorer ? explorerHref : null,
          });
        }
        return true;
      } catch (error) {
        const raw = error instanceof Error ? error.message : '';
        const msg = describeFailure
          ? describeFailure(error, true)
          : plainTxFailure(raw, failureMessage, true);
        if (!silent) {
          setTxResult({ type: 'error', msg, explorerHref });
        }
        onFailure?.(raw || msg);
        return false;
      }
    },
    [accountId]
  );

  return {
    txResult,
    setTxResult,
    clearTxResult,
    trackTransaction,
  };
}
