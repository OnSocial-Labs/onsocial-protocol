import type { TransactionFeedback } from '@/components/ui/transaction-feedback-toast';
import { postTxExplorerHref, rememberPostTxHash } from '@/lib/post-tx-hash';
import { txToastSuccess } from '@/lib/transaction-toast-copy';
import type { PostRow } from '@onsocial/sdk';

const LAND_MS = 1600;

type SetTx = (result: TransactionFeedback | null) => void;

let announce: ((message: string) => void) | null = null;

export function setReplyPostedAnnouncer(
  next: ((message: string) => void) | null
): void {
  announce = next;
}

function replyIsShown(postId: string): boolean {
  if (typeof document === 'undefined') return false;
  const id = CSS.escape(postId);
  return Boolean(
    document.querySelector(
      `[data-thread-focus-reply="${id}"], [data-thread-opened-post="${id}"]`
    )
  );
}

/**
 * A confirmed reply. The landed reply is the confirmation. The toast, with
 * the chain link, shows only when that reply is not on screen.
 */
export function settleReplyConfirmation(
  reply: PostRow,
  txHashes: readonly string[],
  setTxResult: SetTx
): void {
  rememberPostTxHash(reply, txHashes);
  announce?.(txToastSuccess.replyPublished);
  if (typeof window === 'undefined') return;
  window.setTimeout(() => {
    if (replyIsShown(reply.postId)) return;
    setTxResult({
      type: 'success',
      msg: txToastSuccess.replyPublished,
      explorerHref: postTxExplorerHref(reply),
    });
  }, LAND_MS);
}
