import { createAppCache } from '@/lib/app-cache';
import { nearExplorerReceiptHref, nearExplorerTxHref } from '@/lib/app-config';
import { postKey } from '@/lib/post-display';
import type { PostRow } from '@onsocial/sdk';

const STORE = 'os-post-tx:';
/** Recent writes this browser can still open on the explorer. */
export const POST_TX_HASH_MAX = 40;

const hashes = createAppCache<string>({
  name: 'post-tx-hash',
  max: POST_TX_HASH_MAX,
  idleMs: null,
});

function readStored(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(STORE + key)?.trim() ?? '';
    return stored || null;
  } catch {
    return null;
  }
}

function writeStored(key: string, hash: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORE + key, hash);
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const item = window.localStorage.key(i);
      if (item?.startsWith(STORE)) keys.push(item);
    }
    for (const old of keys.slice(0, Math.max(0, keys.length - POST_TX_HASH_MAX))) {
      window.localStorage.removeItem(old);
    }
  } catch {
    // Private mode — the memory cache still holds this visit.
  }
}

/** Remember the transaction that wrote this post. */
export function rememberPostTxHash(
  post: Pick<PostRow, 'accountId' | 'postId'>,
  hashesIn: readonly string[]
): void {
  const hash = [...hashesIn].reverse().find((item) => item.trim())?.trim();
  if (!hash) return;
  const key = postKey(post as PostRow);
  hashes.set(key, hash);
  writeStored(key, hash);
}

export function readPostTxHash(
  post: Pick<PostRow, 'accountId' | 'postId'>
): string | null {
  const key = postKey(post as PostRow);
  const cached = hashes.get(key);
  if (cached) return cached;
  const stored = readStored(key);
  if (stored) hashes.set(key, stored);
  return stored;
}

export function postTxExplorerHref(
  post: Pick<PostRow, 'accountId' | 'postId'>
): string | null {
  return nearExplorerTxHref(readPostTxHash(post));
}

/** Transaction when this browser wrote the post; otherwise the post receipt. */
export function postChainExplorerHref(
  post: Pick<PostRow, 'accountId' | 'postId'> & {
    receiptId?: string | null;
  }
): string | null {
  return postTxExplorerHref(post) ?? nearExplorerReceiptHref(post.receiptId);
}
