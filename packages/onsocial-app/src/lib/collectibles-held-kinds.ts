import {
  MARKET_MEDIUM_FILTERS,
  parseMarketMediumFilter,
  type MarketMediumFilter,
} from '@/features/market/market-medium';

type HeldKindItem = {
  mediumKind?: string | null;
  tokenId?: string | null;
  creatorId?: string | null;
};

function vaultCreatorCount(items: ReadonlyArray<HeldKindItem>): number {
  return new Set(items.map((item) => item.creatorId?.trim() || 'other')).size;
}

/** Post-mint scarces often omit mediumKind; the vault still labels them Thought. */
function heldKindMedium(item: HeldKindItem): string | null {
  const kind = item.mediumKind?.trim();
  if (kind) return kind;
  if (item.tokenId?.trim().startsWith('s:')) return 'thought';
  return null;
}

/** Edge-safe copy of `vaultHeldKindFilters` — middleware must not import SDK. */
function heldKindFilters(
  items: ReadonlyArray<HeldKindItem>,
  selected: MarketMediumFilter = 'all'
): MarketMediumFilter[] {
  const held = new Set<MarketMediumFilter>();
  for (const item of items) {
    const kind = parseMarketMediumFilter(heldKindMedium(item));
    if (kind !== 'all') held.add(kind);
  }
  if (selected !== 'all') held.add(selected);
  return MARKET_MEDIUM_FILTERS.map((entry) => entry.id).filter(
    (id) => id === 'all' || held.has(id)
  );
}

/** Per-vault held kinds — middleware copies this onto the loading shell. */
export const COLLECTIBLES_HELD_KINDS_COOKIE = 'onsocial-collectibles-held';

/** Newest vaults kept in the cookie so one visit does not wipe another. */
const HELD_KINDS_COOKIE_VAULT_CAP = 8;
const HELD_KINDS_COOKIE_MAP_PREFIX = 'v2';
const HELD_KINDS_COOKIE_VAULT_SEP = '~';

export const COLLECTIBLES_SEARCH_HEADER = 'x-collectibles-search';
export const COLLECTIBLES_ACCOUNT_HEADER = 'x-collectibles-account';
export const COLLECTIBLES_HELD_KINDS_HEADER = 'x-collectibles-held-kinds';

export function serializeCollectiblesHeldKinds(
  accountId: string,
  kinds: readonly MarketMediumFilter[],
  creatorCount?: number | null
): string {
  const owner = accountId.trim().toLowerCase();
  const held = kinds.filter((id) => id !== 'all');
  const base = `${owner}|${held.join(',')}`;
  if (creatorCount == null || !Number.isFinite(creatorCount)) return base;
  return `${base}|${Math.max(0, Math.floor(creatorCount))}`;
}

function decodeHeldKindsCookie(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function heldKindsEntryParts(
  entry: string
): { owner: string; list: string; creatorCount: number | null } | null {
  const sep = entry.indexOf('|');
  if (sep < 0) return null;
  const owner = entry.slice(0, sep).trim().toLowerCase();
  if (!owner) return null;
  const rest = entry.slice(sep + 1);
  const countSep = rest.lastIndexOf('|');
  if (countSep >= 0 && /^\d+$/.test(rest.slice(countSep + 1))) {
    return {
      owner,
      list: rest.slice(0, countSep),
      creatorCount: Number(rest.slice(countSep + 1)),
    };
  }
  return { owner, list: rest, creatorCount: null };
}

function heldKindsCookieEntries(
  raw: string | null | undefined
): Array<{ owner: string; list: string; creatorCount: number | null }> {
  const decoded = decodeHeldKindsCookie(raw);
  if (!decoded) return [];
  const chunks = decoded.startsWith(
    `${HELD_KINDS_COOKIE_MAP_PREFIX}${HELD_KINDS_COOKIE_VAULT_SEP}`
  )
    ? decoded.split(HELD_KINDS_COOKIE_VAULT_SEP).slice(1)
    : [decoded];
  const entries: Array<{
    owner: string;
    list: string;
    creatorCount: number | null;
  }> = [];
  for (const chunk of chunks) {
    const parts = heldKindsEntryParts(chunk);
    if (parts) entries.push(parts);
  }
  return entries;
}

function heldKindsCookieParts(
  raw: string | null | undefined,
  accountId: string
): { list: string; creatorCount: number | null } | null {
  const owner = accountId.trim().toLowerCase();
  if (!owner) return null;
  const hit = heldKindsCookieEntries(raw).find(
    (entry) => entry.owner === owner
  );
  if (!hit) return null;
  return { list: hit.list, creatorCount: hit.creatorCount };
}

function serializeCollectiblesHeldKindsCookie(
  entries: ReadonlyArray<{
    owner: string;
    kinds: readonly MarketMediumFilter[];
    creatorCount?: number | null;
  }>
): string {
  const vaults = entries
    .slice(0, HELD_KINDS_COOKIE_VAULT_CAP)
    .map((entry) =>
      serializeCollectiblesHeldKinds(
        entry.owner,
        entry.kinds,
        entry.creatorCount
      )
    )
    .filter(Boolean);
  if (vaults.length === 0) return '';
  if (vaults.length === 1) return vaults[0]!;
  return [HELD_KINDS_COOKIE_MAP_PREFIX, ...vaults].join(
    HELD_KINDS_COOKIE_VAULT_SEP
  );
}

/** Held kinds + creator count from a holdings page the server already started. */
export function collectiblesHeldChromeFromItems(
  items: ReadonlyArray<HeldKindItem>
): { heldKinds: MarketMediumFilter[]; creatorCount: number } {
  return {
    heldKinds: heldKindFilters(items, 'all'),
    creatorCount: vaultCreatorCount(items),
  };
}

export function parseCollectiblesHeldKindsCookie(
  raw: string | null | undefined,
  accountId: string
): MarketMediumFilter[] | null {
  const parts = heldKindsCookieParts(raw, accountId);
  if (!parts) return null;
  const mediums = parts.list
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((mediumKind) => ({ mediumKind }));
  return heldKindFilters(mediums, 'all');
}

/** Last vault creator count, so a cold skeleton can reserve the jump rail. */
export function parseCollectiblesCreatorCountCookie(
  raw: string | null | undefined,
  accountId: string
): number | null {
  return heldKindsCookieParts(raw, accountId)?.creatorCount ?? null;
}

export function collectiblesVaultShowJump({
  items,
  seedCreatorCount,
  accountId,
  cookieSource,
  minCreators,
}: {
  items: ReadonlyArray<HeldKindItem>;
  seedCreatorCount?: number | null;
  accountId?: string | null;
  cookieSource?: string | null;
  minCreators: number;
}): boolean {
  if (items.length > 0 && vaultCreatorCount(items) >= minCreators) return true;
  const remembered =
    seedCreatorCount ??
    parseCollectiblesCreatorCountCookie(
      cookieValueFromCookieSource(
        cookieSource ??
          (typeof document === 'undefined' ? '' : document.cookie),
        COLLECTIBLES_HELD_KINDS_COOKIE
      ),
      accountId ?? ''
    );
  return (remembered ?? 0) >= minCreators;
}

/** Cookie value for `name` from a `document.cookie` (or Cookie header) string. */
export function cookieValueFromCookieSource(
  cookieSource: string | null | undefined,
  name: string
): string | null {
  if (!cookieSource) return null;
  for (const part of cookieSource.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return trimmed.slice(name.length + 1);
    }
  }
  return null;
}

/** Vault account on `/@id/collectibles` — not OS `/collectibles` or play/read. */
export function collectiblesVaultAccountFromPathname(
  pathname: string
): string | null {
  if (pathname === '/collectibles' || pathname === '/collectibles/') {
    return null;
  }
  const match = pathname.match(/^\/(@[^/]+)\/collectibles\/?$/);
  if (!match?.[1]) return null;
  try {
    return (
      decodeURIComponent(match[1]).replace(/^@/, '').trim().toLowerCase() ||
      null
    );
  } catch {
    return match[1].replace(/^@/, '').trim().toLowerCase() || null;
  }
}

/** Rail while inventory is empty — seed / cookie, then URL kind only. */
export function resolveCollectiblesHeldKinds({
  items,
  selected,
  accountId,
  seedHeldKinds,
  cookieSource,
}: {
  items: ReadonlyArray<HeldKindItem>;
  selected: MarketMediumFilter;
  accountId?: string | null;
  seedHeldKinds?: readonly MarketMediumFilter[] | null;
  cookieSource?: string | null;
}): MarketMediumFilter[] {
  const fromSeed = heldKindsFromRemembered(seedHeldKinds, selected);
  const fromCookie =
    fromSeed ??
    parseCollectiblesHeldKindsCookie(
      cookieValueFromCookieSource(
        cookieSource ??
          (typeof document === 'undefined' ? '' : document.cookie),
        COLLECTIBLES_HELD_KINDS_COOKIE
      ),
      accountId ?? ''
    );
  const remembered = heldKindsFromRemembered(fromCookie, selected);
  if (items.length === 0) {
    return remembered ?? heldKindFilters(items, selected);
  }
  if (!remembered) return heldKindFilters(items, selected);
  return heldKindFilters(
    [
      ...remembered
        .filter((id) => id !== 'all')
        .map((mediumKind) => ({ mediumKind })),
      ...items,
    ],
    selected
  );
}

function heldKindsFromRemembered(
  remembered: readonly MarketMediumFilter[] | null | undefined,
  selected: MarketMediumFilter
): MarketMediumFilter[] | null {
  if (!remembered || remembered.length === 0) return null;
  return heldKindFilters(
    remembered
      .filter((id) => id !== 'all')
      .map((mediumKind) => ({ mediumKind })),
    selected
  );
}

/** Cookie or seed already recorded an empty vault for this account. */
export function collectiblesVaultKnownEmpty({
  items,
  seedHeldKinds,
  accountId,
  cookieSource,
  discoveryActive = false,
}: {
  items: ReadonlyArray<unknown>;
  seedHeldKinds?: readonly MarketMediumFilter[] | null;
  accountId?: string | null;
  cookieSource?: string | null;
  discoveryActive?: boolean;
}): boolean {
  if (discoveryActive || items.length > 0) return false;
  const remembered =
    seedHeldKinds ??
    parseCollectiblesHeldKindsCookie(
      cookieValueFromCookieSource(
        cookieSource ??
          (typeof document === 'undefined' ? '' : document.cookie),
        COLLECTIBLES_HELD_KINDS_COOKIE
      ),
      accountId ?? ''
    );
  return Boolean(remembered && remembered.every((id) => id === 'all'));
}

/** Persist held kinds so the next hard refresh paints the same one-row rail. */
export function rememberCollectiblesHeldKinds(
  accountId: string,
  items: ReadonlyArray<HeldKindItem>,
  complete = false
): void {
  const owner = accountId.trim();
  if (!owner || typeof document === 'undefined') return;
  const previousRaw = cookieValueFromCookieSource(
    document.cookie,
    COLLECTIBLES_HELD_KINDS_COOKIE
  );
  const previous = complete
    ? []
    : (parseCollectiblesHeldKindsCookie(previousRaw, owner) ?? []);
  const kinds = heldKindFilters(
    [
      ...previous
        .filter((id) => id !== 'all')
        .map((mediumKind) => ({ mediumKind })),
      ...items,
    ],
    'all'
  );
  const previousCount = complete
    ? 0
    : (parseCollectiblesCreatorCountCookie(previousRaw, owner) ?? 0);
  const creatorCount = Math.max(previousCount, vaultCreatorCount(items));
  const ownerKey = owner.toLowerCase();
  const others = heldKindsCookieEntries(previousRaw)
    .filter((entry) => entry.owner !== ownerKey)
    .map((entry) => ({
      owner: entry.owner,
      kinds: heldKindFilters(
        entry.list
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
          .map((mediumKind) => ({ mediumKind })),
        'all'
      ),
      creatorCount: entry.creatorCount,
    }));
  const value = encodeURIComponent(
    serializeCollectiblesHeldKindsCookie([
      { owner, kinds, creatorCount },
      ...others,
    ])
  );
  try {
    document.cookie = `${COLLECTIBLES_HELD_KINDS_COOKIE}=${value}; path=/; max-age=2592000; samesite=lax`;
  } catch {
    /* private mode */
  }
}
