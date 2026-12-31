import type { OnSocial, ScarcesEventRow } from '@onsocial/sdk';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { viewNearContract, yoctoToNear } from '@/lib/app-near-rpc';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  personalPostPath,
  resolvePostThreadHrefsFromSourcePaths,
} from '@/lib/post-routes';

const SCARCES_CONTRACT =
  ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'scarces.onsocial.near'
    : 'scarces.onsocial.testnet';

export type ScarceEarningKind = 'sale' | 'royalty';

export interface ScarceCreatorEarningRow {
  key: string;
  buyerId: string;
  paymentYocto: string;
  title: string;
  /** Primary sale vs secondary `royalty_paid`. */
  kind: ScarceEarningKind;
  /** Gross sale price (yocto) when the event carries it — used for royalty context. */
  salePriceYocto?: string;
  /** Dollar sticker (millionths) when the sale settled against one. */
  usdE6?: string;
  sellerId?: string;
  /** App route to the source post when metadata carries `sourcePost`. */
  postHref?: string;
  blockTimestamp: string | number;
  blockHeight: number;
  tokenId?: string;
  listingId?: string;
  collectionId?: string;
}

export interface ScarceCreatorEarnings {
  items: ScarceCreatorEarningRow[];
  /** True when the indexer page was full. Offset is the paying-row count. */
  hasMore: boolean;
}

export interface ScarceCreatorEarningsTotal {
  totalYocto: string;
  salesYocto: string;
  royaltiesYocto: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringField(
  record: Record<string, unknown> | null | undefined,
  key: string
): string | null {
  const value = record?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Prefer explicit `creatorPayment`. When present (including `"0"`), never fall
 * back to full sale `price` — that would mis-attribute secondary sales.
 */
function paymentYocto(row: ScarcesEventRow): string | null {
  const payment = row.creatorPayment?.trim();
  if (payment != null && payment !== '' && /^\d+$/.test(payment)) {
    if (payment === '0') return null;
    return payment;
  }
  const raw = row.price?.trim() || null;
  if (!raw || !/^\d+$/.test(raw) || raw === '0') return null;
  return raw;
}

function salePriceYocto(row: ScarcesEventRow): string | undefined {
  const raw = row.price?.trim();
  if (!raw || !/^\d+$/.test(raw) || raw === '0') return undefined;
  return raw;
}

/** Dollar sticker from the typed column, else the event JSON. */
export function saleUsdE6(row: ScarcesEventRow): string | undefined {
  const typed = row.usdE6?.trim();
  if (typed && /^\d+$/.test(typed) && typed !== '0') return typed;
  const fromExtra = stringField(parseEventExtraRecord(row.extraData), 'usd_e6');
  if (fromExtra && /^\d+$/.test(fromExtra) && fromExtra !== '0') {
    return fromExtra;
  }
  return undefined;
}

/** Secondary royalty events vs primary creator sales. */
export function earningKindFromRow(row: ScarcesEventRow): ScarceEarningKind {
  if (row.operation === 'royalty_paid') return 'royalty';
  return 'sale';
}

export function sourcePostPathFromExtra(
  extra: Record<string, unknown> | null
): string | undefined {
  const nested = asRecord(extra?.sourcePost);
  if (nested) {
    const path = stringField(nested, 'path');
    if (path) return path;
    const author = stringField(nested, 'author');
    const postId = stringField(nested, 'postId');
    if (author && postId) return `${author}/post/${postId}`;
  }
  return (
    stringField(extra, 'postPath') ??
    stringField(extra, 'sourcePostPath') ??
    undefined
  );
}

/** Sync personal-only href — prefer `resolvePostThreadHrefFromSourcePath`. */
export function postHrefFromSourcePath(
  path: string | undefined
): string | null {
  if (!path?.trim()) return null;
  const match = path.trim().match(/^(.+)\/post\/(.+)$/);
  if (!match?.[1] || !match[2]) return null;
  return personalPostPath(match[1], match[2]);
}

export function parseEventExtraRecord(
  extraData: string | null | undefined
): Record<string, unknown> | null {
  if (!extraData?.trim()) return null;
  try {
    return asRecord(JSON.parse(extraData));
  } catch {
    return null;
  }
}

/** Pull sparse identity from event JSON when typed columns are empty. */
export function identityFromEventExtra(extraData: string | null | undefined): {
  title?: string;
  tokenId?: string;
  listingId?: string;
  collectionId?: string;
  sourcePostPath?: string;
} {
  const parsed = parseEventExtraRecord(extraData);
  if (!parsed) return {};
  const meta = asRecord(parsed.metadata ?? null);
  const title =
    stringField(parsed, 'title') ?? stringField(meta, 'title') ?? undefined;
  const tokenId =
    stringField(parsed, 'token_id') ??
    stringField(parsed, 'tokenId') ??
    undefined;
  const listingId =
    stringField(parsed, 'listing_id') ??
    stringField(parsed, 'listingId') ??
    undefined;
  const collectionId =
    stringField(parsed, 'collection_id') ??
    stringField(parsed, 'collectionId') ??
    undefined;
  const sourcePostPath = sourcePostPathFromExtra(parsed);
  return {
    ...(title ? { title } : {}),
    ...(tokenId ? { tokenId } : {}),
    ...(listingId ? { listingId } : {}),
    ...(collectionId ? { collectionId } : {}),
    ...(sourcePostPath ? { sourcePostPath } : {}),
  };
}

export function saleTitleFromRow(row: ScarcesEventRow): string {
  const fromExtra = identityFromEventExtra(row.extraData);
  if (fromExtra.title) return fromExtra.title;
  const tokenId = row.tokenId?.trim() || fromExtra.tokenId;
  const listingId = row.listingId?.trim() || fromExtra.listingId;
  if (tokenId) return `Scarce · ${tokenId}`;
  if (listingId) return `Listing · ${listingId}`;
  return 'Scarce sale';
}

/** True when the title is still a placeholder and should be hydrated. */
export function isFallbackEarningTitle(
  title: string,
  tokenId?: string
): boolean {
  const t = title.trim();
  if (!t || t === 'Scarce sale' || t === 'Scarce') return true;
  if (t.startsWith('Listing · ')) return true;
  if (t.startsWith('Scarce · ')) return true;
  if (tokenId && t === `Scarce · ${tokenId}`) return true;
  return false;
}

type EarningFace = {
  title: string | null;
  sourcePath: string | null;
};

function extraRecord(raw: unknown): Record<string, unknown> | null {
  if (typeof raw === 'string' && raw.trim()) {
    try {
      return asRecord(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  return asRecord(raw);
}

async function fetchTokenFace(tokenId: string): Promise<EarningFace> {
  try {
    const token = await viewNearContract<{
      metadata?: { title?: string | null; extra?: string | null };
    } | null>(SCARCES_CONTRACT, 'nft_token', { token_id: tokenId });
    return {
      title: token?.metadata?.title?.trim() || null,
      sourcePath:
        sourcePostPathFromExtra(extraRecord(token?.metadata?.extra)) ?? null,
    };
  } catch {
    return { title: null, sourcePath: null };
  }
}

async function fetchListingFace(listingId: string): Promise<EarningFace> {
  try {
    const listing = await viewNearContract<{
      title?: string | null;
      metadata?: { title?: string | null; extra?: string | null };
      extra?: string | null;
    } | null>(SCARCES_CONTRACT, 'get_lazy_listing', {
      listing_id: listingId,
    });
    if (!listing) return { title: null, sourcePath: null };
    const extra =
      extraRecord(listing.extra) ?? extraRecord(listing.metadata?.extra);
    return {
      title: listing.title?.trim() || listing.metadata?.title?.trim() || null,
      sourcePath: sourcePostPathFromExtra(extra) ?? null,
    };
  } catch {
    return { title: null, sourcePath: null };
  }
}

async function fetchCollectionFace(collectionId: string): Promise<EarningFace> {
  try {
    const client = createReadOnlyOnSocialClient();
    const row = await client.query.scarces.collectionCurrent(collectionId);
    if (!row || row.banned) return { title: null, sourcePath: null };
    return {
      title: row.title?.trim() || null,
      sourcePath: row.sourcePostPath?.trim() || null,
    };
  } catch {
    return { title: null, sourcePath: null };
  }
}

/**
 * Resolve placeholder titles + source-post links via token / listing / drop.
 */
export async function enrichEarningRows(
  items: ScarceCreatorEarningRow[]
): Promise<ScarceCreatorEarningRow[]> {
  const needToken = new Map<string, number[]>();
  const needListing = new Map<string, number[]>();
  const needCollection = new Map<string, number[]>();

  items.forEach((item, index) => {
    const needsTitle = isFallbackEarningTitle(item.title, item.tokenId);
    const needsHref = !item.postHref;
    if (!needsTitle && !needsHref) return;

    const tokenId = item.tokenId?.trim();
    const listingId = item.listingId?.trim();
    const collectionId = item.collectionId?.trim();

    if (tokenId && (needsTitle || needsHref)) {
      const idxs = needToken.get(tokenId) ?? [];
      idxs.push(index);
      needToken.set(tokenId, idxs);
      return;
    }
    if (listingId && (needsTitle || needsHref)) {
      const idxs = needListing.get(listingId) ?? [];
      idxs.push(index);
      needListing.set(listingId, idxs);
      return;
    }
    if (collectionId && needsTitle) {
      const idxs = needCollection.get(collectionId) ?? [];
      idxs.push(index);
      needCollection.set(collectionId, idxs);
    }
  });

  if (
    needToken.size === 0 &&
    needListing.size === 0 &&
    needCollection.size === 0
  ) {
    return items;
  }

  const [tokenFaces, listingFaces, collectionFaces] = await Promise.all([
    Promise.all(
      [...needToken.keys()].map(
        async (id) => [id, await fetchTokenFace(id)] as const
      )
    ),
    Promise.all(
      [...needListing.keys()].map(
        async (id) => [id, await fetchListingFace(id)] as const
      )
    ),
    Promise.all(
      [...needCollection.keys()].map(
        async (id) => [id, await fetchCollectionFace(id)] as const
      )
    ),
  ]);

  const next = items.slice();
  const pending: Array<{
    indexes: number[];
    face: EarningFace;
    tokenId?: string;
  }> = [];

  for (const [tokenId, face] of tokenFaces) {
    pending.push({
      indexes: needToken.get(tokenId) ?? [],
      face,
      tokenId,
    });
  }
  for (const [listingId, face] of listingFaces) {
    pending.push({ indexes: needListing.get(listingId) ?? [], face });
  }
  for (const [collectionId, face] of collectionFaces) {
    pending.push({ indexes: needCollection.get(collectionId) ?? [], face });
  }

  // Second pass: rows still placeholder after token/listing — try collection.
  const stillNeedCollection = new Map<string, number[]>();
  const preview = items.slice();
  function previewTitle(
    indexes: number[],
    face: EarningFace,
    tokenId?: string
  ) {
    if (!face.title) return;
    for (const index of indexes) {
      const cur = preview[index]!;
      if (isFallbackEarningTitle(cur.title, tokenId ?? cur.tokenId)) {
        preview[index] = { ...cur, title: face.title };
      }
    }
  }
  for (const [tokenId, face] of tokenFaces) {
    previewTitle(needToken.get(tokenId) ?? [], face, tokenId);
  }
  for (const [listingId, face] of listingFaces) {
    previewTitle(needListing.get(listingId) ?? [], face);
  }
  for (const [collectionId, face] of collectionFaces) {
    previewTitle(needCollection.get(collectionId) ?? [], face);
  }
  preview.forEach((item, index) => {
    if (!isFallbackEarningTitle(item.title, item.tokenId)) return;
    const collectionId = item.collectionId?.trim();
    if (!collectionId || needCollection.has(collectionId)) return;
    const idxs = stillNeedCollection.get(collectionId) ?? [];
    idxs.push(index);
    stillNeedCollection.set(collectionId, idxs);
  });
  if (stillNeedCollection.size > 0) {
    const more = await Promise.all(
      [...stillNeedCollection.keys()].map(
        async (id) => [id, await fetchCollectionFace(id)] as const
      )
    );
    for (const [collectionId, face] of more) {
      pending.push({
        indexes: stillNeedCollection.get(collectionId) ?? [],
        face,
      });
    }
  }

  let hrefs = new Map<string, string>();
  try {
    hrefs = await resolvePostThreadHrefsFromSourcePaths(
      pending.map((entry) => entry.face.sourcePath ?? undefined)
    );
  } catch {
    hrefs = new Map();
  }

  for (const entry of pending) {
    const postHref = entry.face.sourcePath
      ? hrefs.get(entry.face.sourcePath)
      : undefined;
    for (const index of entry.indexes) {
      const cur = next[index]!;
      next[index] = {
        ...cur,
        ...(entry.face.title &&
        isFallbackEarningTitle(cur.title, entry.tokenId ?? cur.tokenId)
          ? { title: entry.face.title }
          : {}),
        ...(postHref && !cur.postHref ? { postHref } : {}),
      };
    }
  }

  return next;
}

export const EARNINGS_KIND_LEGEND: ReadonlyArray<{
  kind: ScarceEarningKind;
  label: string;
}> = [
  { kind: 'sale', label: 'Sales' },
  { kind: 'royalty', label: 'Royalties' },
];

export type ScarceEarningsKindTotal = {
  kind: ScarceEarningKind;
  label: string;
  amountLabel: string;
};

function positiveYocto(value: string): bigint {
  try {
    const amount = BigInt(value || '0');
    return amount > 0n ? amount : 0n;
  } catch {
    return 0n;
  }
}

/**
 * Compact kind totals — same rhythm as Support
 * (`Profile support 113.85 · Boost share 30.60`).
 * Amounts are lifetime yocto strings from `scarces_creator_earnings`.
 */
export function scarceEarningsKindTotals(
  totals: { salesYocto: string; royaltiesYocto: string },
  formatAmount: (yocto: string) => string = formatEarningsNearCompact
): ScarceEarningsKindTotal[] {
  const byKind: Record<ScarceEarningKind, bigint> = {
    sale: positiveYocto(totals.salesYocto),
    royalty: positiveYocto(totals.royaltiesYocto),
  };

  return EARNINGS_KIND_LEGEND.filter((entry) => byKind[entry.kind] > 0n).map(
    (entry) => ({
      kind: entry.kind,
      label: entry.label,
      amountLabel: formatAmount(byKind[entry.kind].toString()),
    })
  );
}

export function scarceEarningsKindSubtotals(
  totals: { salesYocto: string; royaltiesYocto: string },
  formatAmount: (yocto: string) => string = formatEarningsNearCompact
): string {
  return scarceEarningsKindTotals(totals, formatAmount)
    .map((entry) => `${entry.label} ${entry.amountLabel}`)
    .join(' · ');
}

/** Compact NEAR — same 2dp rhythm as SOCIAL face amounts (`9.00` / `0.99`). */
export function formatEarningsNearCompact(yocto: string): string {
  const near = yoctoToNear(yocto);
  const n = Number.parseFloat(near);
  if (!Number.isFinite(n)) return near;
  if (n >= 1000) {
    return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatEarningsNear(yocto: string): string {
  return `${formatEarningsNearCompact(yocto)} NEAR`;
}

/**
 * Trailing context after the title (no date — drawers put date above amount).
 * Royalty: ` · of 1.00 NEAR`.
 */
export function formatEarningKindSuffix(
  row: ScarceCreatorEarningRow,
  when: string = ''
): string {
  const parts: string[] = [];
  if (row.kind === 'royalty' && row.salePriceYocto) {
    parts.push(`of ${formatEarningsNearCompact(row.salePriceYocto)} NEAR`);
  }
  if (when) parts.push(when);
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

/** One-line kind copy (no link). Pass `when` only for non-drawer surfaces. */
export function formatEarningKindLine(
  row: ScarceCreatorEarningRow,
  when: string = ''
): string {
  const kind = row.kind === 'royalty' ? 'Royalty' : 'Sale';
  const title = row.title.trim();
  return `${kind}${title ? ` · ${title}` : ''}${formatEarningKindSuffix(row, when)}`;
}

export async function fetchScarceCreatorEarningsTotal(
  creatorId: string,
  client: OnSocial = createReadOnlyOnSocialClient()
): Promise<ScarceCreatorEarningsTotal> {
  return client.query.scarces.creatorEarningsTotal(creatorId);
}

export async function fetchScarceCreatorEarnings(
  creatorId: string,
  opts: {
    limit?: number;
    offset?: number;
    client?: OnSocial;
    /** SSR first paint uses indexer titles. Sheet open still enriches. */
    enrich?: boolean;
  } = {}
): Promise<ScarceCreatorEarnings> {
  const client = opts.client ?? createReadOnlyOnSocialClient();
  const limit = opts.limit ?? 40;
  const rows = await client.query.scarces.creatorEarnings(creatorId, {
    limit,
    offset: opts.offset ?? 0,
  });

  const items: ScarceCreatorEarningRow[] = [];
  for (const row of rows) {
    const fromView = row.paymentYocto?.trim();
    const pay =
      fromView && /^\d+$/.test(fromView) && fromView !== '0'
        ? fromView
        : paymentYocto(row);
    if (!pay) continue;
    const buyerId = row.buyerId?.trim() || row.author?.trim() || 'unknown';
    const price = salePriceYocto(row);
    const usdE6 = saleUsdE6(row);
    const sellerId = row.sellerId?.trim();
    const fromExtra = identityFromEventExtra(row.extraData);
    const tokenId = row.tokenId?.trim() || fromExtra.tokenId;
    const listingId = row.listingId?.trim() || fromExtra.listingId;
    const collectionId = row.collectionId?.trim() || fromExtra.collectionId;
    const postHref = fromExtra.sourcePostPath
      ? postHrefFromSourcePath(fromExtra.sourcePostPath)
      : null;
    items.push({
      key:
        row.id?.trim() ||
        `${row.blockHeight}:${listingId ?? ''}:${tokenId ?? ''}:${pay}:${buyerId}`,
      buyerId,
      paymentYocto: pay,
      title: saleTitleFromRow(row),
      kind: earningKindFromRow(row),
      ...(price ? { salePriceYocto: price } : {}),
      ...(usdE6 ? { usdE6 } : {}),
      ...(sellerId ? { sellerId } : {}),
      ...(postHref ? { postHref } : {}),
      blockTimestamp: row.blockTimestamp,
      blockHeight: row.blockHeight,
      ...(tokenId ? { tokenId } : {}),
      ...(listingId ? { listingId } : {}),
      ...(collectionId ? { collectionId } : {}),
    });
  }

  const itemsOut =
    opts.enrich === false ? items : await enrichEarningRows(items);
  return { items: itemsOut, hasMore: rows.length >= limit };
}
