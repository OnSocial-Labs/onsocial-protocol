import { editionTokenForCollection } from '@/features/scarces/collection-page-view';
import {
  APP_COLLECTION_PATH,
  COLLECTION_PASS_QUERY,
  COLLECTION_PASS_TOKEN_PARAM,
} from '@/lib/app-routes';

/**
 * Hydration / Strict remounts the panel before the next task.
 * A later visit is a new turn — this window must not outlive that.
 */
export const PASS_DEEP_LINK_REMOUNT_MS = 1000;

export type PassDeepLinkRecord = {
  tokenId: string;
  consumedAt: number;
};

export type PassDeepLinkDecision = {
  /** Null deletes the handoff. Unchanged when this panel must not touch it. */
  record: PassDeepLinkRecord | null;
  openTokenId: string | null;
  /**
   * Query string without `?` after stripping `pass`.
   * Null leaves the address bar alone.
   */
  nextSearch: string | null;
  /** True when this call consumed or reopened a handoff this panel owns. */
  owned: boolean;
};

const passDeepLinkIntent = new Map<string, PassDeepLinkRecord>();
const passDeepLinkDropTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function readPassDeepLinkIntent(
  collectionId: string
): PassDeepLinkRecord | null {
  return passDeepLinkIntent.get(collectionId) ?? null;
}

export function writePassDeepLinkIntent(
  collectionId: string,
  record: PassDeepLinkRecord | null
): void {
  if (record) {
    passDeepLinkIntent.set(collectionId, record);
    return;
  }
  passDeepLinkIntent.delete(collectionId);
}

/** Unmount arms a delete that a synchronous remount can still cancel. */
export function schedulePassDeepLinkDrop(
  collectionId: string,
  record: PassDeepLinkRecord
): void {
  cancelPassDeepLinkDrop(collectionId);
  const timer = setTimeout(() => {
    passDeepLinkDropTimers.delete(collectionId);
    const current = passDeepLinkIntent.get(collectionId);
    if (
      current &&
      current.tokenId === record.tokenId &&
      current.consumedAt === record.consumedAt
    ) {
      passDeepLinkIntent.delete(collectionId);
    }
  }, 0);
  passDeepLinkDropTimers.set(collectionId, timer);
}

export function cancelPassDeepLinkDrop(collectionId: string): void {
  const timer = passDeepLinkDropTimers.get(collectionId);
  if (timer == null) return;
  clearTimeout(timer);
  passDeepLinkDropTimers.delete(collectionId);
}

export function clearPassDeepLinkIntentForTests(): void {
  for (const timer of passDeepLinkDropTimers.values()) {
    clearTimeout(timer);
  }
  passDeepLinkDropTimers.clear();
  passDeepLinkIntent.clear();
}

function decodePathname(pathname: string): string {
  const path = pathname.split('?')[0]?.replace(/\/+$/, '') ?? '';
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** The drop document itself — not /door, not a parked sheet on another URL. */
export function collectionPassPageMatches(
  pathname: string,
  collectionId: string
): boolean {
  const id = collectionId.trim();
  if (!id) return false;
  const path = decodePathname(pathname);
  return path === `${APP_COLLECTION_PATH}/${id}`;
}

function idle(record: PassDeepLinkRecord | null): PassDeepLinkDecision {
  return { record, openTokenId: null, nextSearch: null, owned: false };
}

/**
 * Open Show pass from `?pass=1` only on this drop's own page.
 * A parked sheet must not read or strip the query. The token handoff
 * survives one hydration remount, then expires.
 */
export function resolvePassDeepLink(input: {
  suspendDock: boolean;
  isPassKind: boolean;
  collectionId: string;
  pathname: string;
  search: string;
  ownedPassTokenId: string | null;
  now: number;
  record: PassDeepLinkRecord | null;
  remountWindowMs?: number;
}): PassDeepLinkDecision {
  if (input.suspendDock) return idle(input.record);
  if (!input.isPassKind) return idle(input.record);
  if (!collectionPassPageMatches(input.pathname, input.collectionId)) {
    return idle(input.record);
  }

  const windowMs = input.remountWindowMs ?? PASS_DEEP_LINK_REMOUNT_MS;
  const params = new URLSearchParams(input.search.replace(/^\?/, ''));
  if (params.get(COLLECTION_PASS_QUERY) === '1') {
    const fromQuery = editionTokenForCollection(
      input.collectionId,
      params.get(COLLECTION_PASS_TOKEN_PARAM)
    );
    const tokenId = fromQuery || input.ownedPassTokenId?.trim() || '';
    if (!tokenId) return idle(input.record);
    params.delete(COLLECTION_PASS_QUERY);
    return {
      record: { tokenId, consumedAt: input.now },
      openTokenId: tokenId,
      nextSearch: params.toString(),
      owned: true,
    };
  }

  const record = input.record;
  if (!record) return idle(null);
  if (input.now - record.consumedAt > windowMs) {
    return { record: null, openTokenId: null, nextSearch: null, owned: true };
  }
  return {
    record,
    openTokenId: record.tokenId,
    nextSearch: null,
    owned: true,
  };
}
