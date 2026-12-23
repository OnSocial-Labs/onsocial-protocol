import { compareHasuraInt } from '@onsocial/sdk';
import { heldEditionMark } from '@/features/collectibles/held-editions';
import type { CollectionActivityRow } from '@/features/scarces/collection-activity-rows';
import { formatMarketRelativeTime } from '@/features/market/market-listings';
import { formatPostTimestamp } from '@/lib/post-display';

const NEAR_DECIMALS = 24;

function yoctoToNearDisplay(raw: string | null | undefined): string | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  // Free / zero asks stay off the aside — same as the drop face.
  if (/^0+$/.test(raw)) return null;
  const padded = raw.padStart(NEAR_DECIMALS + 1, '0');
  const whole = padded.slice(0, padded.length - NEAR_DECIMALS) || '0';
  const frac = padded.slice(padded.length - NEAR_DECIMALS).replace(/0+$/, '');
  const near = frac ? `${whole}.${frac}` : whole;
  const n = Number.parseFloat(near);
  if (!Number.isFinite(n) || n === 0) return null;
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

/** True when every copy in the batch carried the same unit price. */
export function activityBatchUniform(
  extraData: string | null | undefined,
  quantity: number | null,
  totalYocto: string | null | undefined
): boolean {
  if (quantity == null || quantity <= 1) return false;
  const extra = activityExtra(extraData);
  const unit = extra?.unit_price;
  if (typeof unit === 'string' && /^\d+$/.test(unit)) return true;
  const prices = extra?.prices;
  if (Array.isArray(prices) && prices.length > 1) {
    const list = prices.filter(
      (price): price is string =>
        typeof price === 'string' && /^\d+$/.test(price)
    );
    if (list.length > 1) return list.every((price) => price === list[0]);
  }
  return Boolean(totalYocto && /^\d+$/.test(totalYocto));
}

const OPERATION_LABEL: Record<string, string> = {
  create: 'Drop created',
  purchase: 'Minted',
  creator_mint: 'Minted',
  mint_from_collection: 'Minted',
  airdrop: 'Airdropped',
  cancel: 'Cancelled',
  refund: 'Refunded',
  set_allowlist: 'Allowlist updated',
  redeemer_added: 'Door staff added',
  redeemer_removed: 'Door staff removed',
  pause: 'Paused',
  resume: 'Resumed',
  quick_mint: 'Minted',
  transfer: 'Transferred',
  price_update: 'Price changed',
  update_price: 'Price changed',
  price_updated: 'Price changed',
};

/** A single mint, buy, or transfer can name its seat. A batch stays a count. */
const SEAT_LABELS = new Set(['Minted', 'Bought', 'Transferred']);

/** Map indexer scarces event rows → drop activity list rows. */
export function mapCollectionActivityRows(
  rows: Array<{
    operation?: string | null;
    eventType?: string | null;
    blockTimestamp?: string | number | null;
    tokenId?: string | null;
    buyerId?: string | null;
    ownerId?: string | null;
    author?: string | null;
    price?: string | null;
    amount?: string | null;
    quantity?: number | null;
    extraData?: string | null;
  }>
): CollectionActivityRow[] {
  return rows.map((row, index) => {
    const operation = row.operation?.trim() || 'unknown';
    const isCreate = operation === 'create';
    const quantity = isCreate ? null : activityBatchQuantity(row);
    const unitYocto = isCreate ? null : activityUnitYocto(row, quantity);
    const totalYocto = isCreate ? null : (row.price ?? row.amount ?? null);
    const label = activityLabel(row, operation, quantity);
    return {
      key: `${operation}:${row.blockTimestamp}:${index}`,
      operation,
      label,
      actor:
        row.buyerId?.trim() ||
        row.ownerId?.trim() ||
        row.author?.trim() ||
        null,
      time: formatMarketRelativeTime(row.blockTimestamp ?? 0) ?? '',
      timeTitle:
        row.blockTimestamp != null &&
        compareHasuraInt(row.blockTimestamp, 0) > 0
          ? formatPostTimestamp(row.blockTimestamp)
          : undefined,
      priceNear: yoctoToNearDisplay(unitYocto),
      quantity,
      uniformBatch: activityBatchUniform(row.extraData, quantity, totalYocto),
    };
  });
}

function activityExtra(
  extraData: string | null | undefined
): Record<string, unknown> | null {
  if (!extraData?.trim()) return null;
  try {
    const parsed = JSON.parse(extraData) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function activityBatchQuantity(row: {
  quantity?: number | null;
  extraData?: string | null;
}): number | null {
  if (
    row.quantity != null &&
    Number.isInteger(row.quantity) &&
    row.quantity > 0
  ) {
    return row.quantity;
  }
  const ids = activityExtra(row.extraData)?.token_ids;
  if (!Array.isArray(ids)) return null;
  const count = ids.filter(
    (id) => typeof id === 'string' && id.trim().length > 0
  ).length;
  return count > 1 ? count : null;
}

function activityVerb(
  operation: string,
  eventType: string | null | undefined
): string {
  if (operation === 'purchase' && eventType === 'SCARCE_UPDATE')
    return 'Bought';
  return OPERATION_LABEL[operation] ?? operation;
}

/** One id, and only when this row is not a batch. */
function activitySeatTokenId(
  row: {
    tokenId?: string | null;
    extraData?: string | null;
  },
  quantity: number | null
): string | null {
  if (quantity != null && quantity > 1) return null;
  const ids = new Set<string>();
  const direct = row.tokenId?.trim();
  if (direct) ids.add(direct);
  const listed = activityExtra(row.extraData)?.token_ids;
  if (Array.isArray(listed)) {
    for (const id of listed) {
      if (typeof id === 'string' && id.trim()) ids.add(id.trim());
    }
  }
  if (ids.size !== 1) return null;
  return [...ids][0] ?? null;
}

function activityLabel(
  row: {
    eventType?: string | null;
    tokenId?: string | null;
    extraData?: string | null;
  },
  operation: string,
  quantity: number | null
): string {
  const verb = activityVerb(operation, row.eventType);
  if (!SEAT_LABELS.has(verb)) return verb;
  const tokenId = activitySeatTokenId(row, quantity);
  const mark = tokenId ? heldEditionMark(tokenId) : null;
  return mark ? `${verb} ${mark}` : verb;
}

/** Unit yocto. A batch `price` is the total and is split before display. */
function activityUnitYocto(
  row: {
    price?: string | null;
    amount?: string | null;
    extraData?: string | null;
  },
  quantity: number | null
): string | null {
  const unit = activityExtra(row.extraData)?.unit_price;
  if (typeof unit === 'string' && /^\d+$/.test(unit)) return unit;
  const total = row.price ?? row.amount ?? null;
  if (quantity != null && quantity > 1 && total && /^\d+$/.test(total)) {
    return (BigInt(total) / BigInt(quantity)).toString();
  }
  return total;
}
