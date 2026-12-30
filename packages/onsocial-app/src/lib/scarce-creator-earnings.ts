import type { ScarcesEventRow } from '@onsocial/sdk';
import { yoctoToNear } from '@/lib/app-near-rpc';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  personalPostPath,
  resolvePostThreadHrefsFromSourcePaths,
} from '@/lib/post-routes';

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

function faceFromEventExtra(extraData: string | null | undefined): EarningFace {
  const parsed = parseEventExtraRecord(extraData);
  const meta = asRecord(parsed?.metadata ?? null);
  const title =
    stringField(parsed, 'title') ?? stringField(meta, 'title') ?? null;
  const extra =
    extraRecord(parsed?.extra) ?? extraRecord(meta?.extra) ?? parsed;
  return {
    title,
    sourcePath: sourcePostPathFromExtra(extra) ?? null,
  };
}

function faceFromTokenMetadata(
  title: string | null | undefined,
  sourcePostPath: string | null | undefined,
  metadata: string | null | undefined
): EarningFace {
  const parsed = extraRecord(metadata);
  const extra = extraRecord(parsed?.extra) ?? parsed;
  return {
    title: title?.trim() || stringField(parsed, 'title'),
    sourcePath:
      sourcePostPath?.trim() || sourcePostPathFromExtra(extra) || null,
  };
}

function rememberFace(
  faces: Map<string, EarningFace>,
  id: string,
  face: EarningFace
) {
  const current = faces.get(id);
  if (!current) {
    faces.set(id, face);
    return;
  }
  faces.set(id, {
    title: current.title || face.title,
    sourcePath: current.sourcePath || face.sourcePath,
  });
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

  const client = createReadOnlyOnSocialClient();
  const tokenIds = [...needToken.keys()];
  const listingIds = [...needListing.keys()];
  const collectionIds = [...needCollection.keys()];

  const [tokenRows, listingRows, collectionRows, tokenEvents] =
    await Promise.all([
      tokenIds.length
        ? client.query.scarces.tokensCurrentByIds(tokenIds)
        : Promise.resolve([]),
      listingIds.length
        ? client.query.scarces.lazyListingCreatedByIds(listingIds)
        : Promise.resolve([]),
      collectionIds.length
        ? client.query.scarces.collectionsCurrentByIds(collectionIds)
        : Promise.resolve([]),
      tokenIds.length
        ? client.query.scarces.tokenFaceEventsByIds(tokenIds)
        : Promise.resolve([]),
    ]);

  const tokenFaces = new Map<string, EarningFace>();
  for (const row of tokenRows) {
    rememberFace(
      tokenFaces,
      row.tokenId,
      faceFromTokenMetadata(row.title, row.sourcePostPath, row.metadata)
    );
  }
  // Quick-mint table misses lazy and collection tokens. The event log still
  // has the mint or purchase extra, including a sold-out listing's token.
  for (const row of tokenEvents) {
    const tokenId = row.tokenId?.trim();
    if (!tokenId) continue;
    rememberFace(tokenFaces, tokenId, faceFromEventExtra(row.extraData));
  }

  const listingFaces = new Map<string, EarningFace>();
  for (const row of listingRows) {
    const listingId = row.listingId?.trim();
    if (!listingId) continue;
    rememberFace(listingFaces, listingId, faceFromEventExtra(row.extraData));
  }

  const collectionFaces = new Map<string, EarningFace>();
  for (const row of collectionRows) {
    if (row.banned) continue;
    collectionFaces.set(row.collectionId, {
      title: row.title?.trim() || null,
      sourcePath: row.sourcePostPath?.trim() || null,
    });
  }

  const paths = [
    ...tokenFaces.values(),
    ...listingFaces.values(),
    ...collectionFaces.values(),
  ].map((face) => face.sourcePath ?? undefined);
  const hrefs = await resolvePostThreadHrefsFromSourcePaths(paths);

  const next = items.slice();

  function applyMeta(
    indexes: number[],
    face: EarningFace | undefined,
    tokenId?: string
  ) {
    if (!face) return;
    const postHref = face.sourcePath ? hrefs.get(face.sourcePath) : undefined;
    for (const index of indexes) {
      const cur = next[index]!;
      next[index] = {
        ...cur,
        ...(face.title &&
        isFallbackEarningTitle(cur.title, tokenId ?? cur.tokenId)
          ? { title: face.title }
          : {}),
        ...(postHref && !cur.postHref ? { postHref } : {}),
      };
    }
  }

  for (const [tokenId, indexes] of needToken) {
    applyMeta(indexes, tokenFaces.get(tokenId), tokenId);
  }
  for (const [listingId, indexes] of needListing) {
    applyMeta(indexes, listingFaces.get(listingId));
  }
  for (const [collectionId, indexes] of needCollection) {
    applyMeta(indexes, collectionFaces.get(collectionId));
  }

  // Second pass: rows still placeholder after token/listing — try collection.
  const stillNeedCollection = new Map<string, number[]>();
  next.forEach((item, index) => {
    if (!isFallbackEarningTitle(item.title, item.tokenId)) return;
    const collectionId = item.collectionId?.trim();
    if (!collectionId || needCollection.has(collectionId)) return;
    const idxs = stillNeedCollection.get(collectionId) ?? [];
    idxs.push(index);
    stillNeedCollection.set(collectionId, idxs);
  });
  if (stillNeedCollection.size > 0) {
    const more = await client.query.scarces.collectionsCurrentByIds([
      ...stillNeedCollection.keys(),
    ]);
    const morePaths = more
      .filter((row) => !row.banned)
      .map((row) => row.sourcePostPath ?? undefined);
    const moreHrefs = await resolvePostThreadHrefsFromSourcePaths(morePaths);
    for (const row of more) {
      if (row.banned) continue;
      const sourcePath = row.sourcePostPath?.trim() || null;
      applyMeta(stillNeedCollection.get(row.collectionId) ?? [], {
        title: row.title?.trim() || null,
        sourcePath,
      });
      if (sourcePath) {
        const href = moreHrefs.get(sourcePath);
        if (href) {
          for (const index of stillNeedCollection.get(row.collectionId) ?? []) {
            const cur = next[index]!;
            if (!cur.postHref) next[index] = { ...cur, postHref: href };
          }
        }
      }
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
  creatorId: string
): Promise<ScarceCreatorEarningsTotal> {
  const client = createReadOnlyOnSocialClient();
  return client.query.scarces.creatorEarningsTotal(creatorId);
}

export async function fetchScarceCreatorEarnings(
  creatorId: string,
  opts: { limit?: number; offset?: number } = {}
): Promise<ScarceCreatorEarnings> {
  const client = createReadOnlyOnSocialClient();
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

  const enriched = await enrichEarningRows(items);
  return { items: enriched, hasMore: rows.length >= limit };
}
