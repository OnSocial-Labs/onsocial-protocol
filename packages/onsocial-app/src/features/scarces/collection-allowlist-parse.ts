import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { isImplicitNearAccountId } from '@/lib/account-match';
import { isNearAccountInputReady } from '@/lib/app-near-account';

export { isImplicitNearAccountId };

export type AllowlistPasteEntry = {
  account_id: string;
  allocation: number;
};

export type AllowlistPasteParseResult = {
  /** Valid entries for the active network. */
  entries: AllowlistPasteEntry[];
  /** Blank / duplicate lines are skipped silently. */
  invalid: string[];
  /**
   * Plausible ids that look like the other NEAR network.
   * These are blocked — not included in `entries`.
   */
  wrongNetwork: string[];
};

const MAX_ALLOCATION = 10_000;

export function allowlistPastePlaceholder(): string {
  return 'Paste or type accounts…';
}

/** Quiet instruction under the paste field. */
export function allowlistPasteHint(): string {
  return 'Separate accounts with spaces. A number after an account sets its cap.';
}

/**
 * Why pasted text was left out, naming the first offender so the maker can
 * find it. Stray numbers have no account to cap.
 */
export function allowlistPasteSkipNotes({
  invalid,
  wrongNetwork,
  missing,
}: {
  invalid: readonly string[];
  wrongNetwork: readonly string[];
  missing: readonly string[];
}): string[] {
  const notes: string[] = [];
  if (wrongNetwork.length > 0) {
    const reason = `this app is on ${ACTIVE_NEAR_NETWORK}`;
    notes.push(
      wrongNetwork.length === 1
        ? `Blocked “${wrongNetwork[0]}” — ${reason}.`
        : `Blocked ${wrongNetwork.length} accounts like “${wrongNetwork[0]}” — ${reason}.`
    );
  }
  if (missing.length > 0) {
    notes.push(
      missing.length === 1
        ? `Skipped “${missing[0]}” — not found on NEAR.`
        : `Skipped ${missing.length} accounts not found on NEAR, like “${missing[0]}”.`
    );
  }
  const strayCaps = invalid.filter(isAllocationToken);
  const notAccounts = invalid.filter((token) => !isAllocationToken(token));
  if (notAccounts.length > 0) {
    notes.push(
      notAccounts.length === 1
        ? `Skipped “${notAccounts[0]}” — not a NEAR account.`
        : `Skipped ${notAccounts.length} entries that aren't NEAR accounts, like “${notAccounts[0]}”.`
    );
  }
  if (strayCaps.length > 0) {
    notes.push(
      strayCaps.length === 1
        ? `Skipped “${strayCaps[0]}” — a cap goes after an account.`
        : `Skipped ${strayCaps.length} caps with no account before them.`
    );
  }
  return notes;
}

/** Complete named account or full implicit id — safe to commit on a delimiter. */
export function isAllowlistTypeInTokenReady(token: string): boolean {
  const id = token.trim().toLowerCase();
  if (!id) return false;
  if (isImplicitNearAccountId(id)) return true;
  return isNearAccountInputReady(id);
}

/**
 * Split type-in text into finished tokens (space / comma / newline) and a
 * remainder still being typed. Incomplete accounts and open mint caps stay
 * in `remainder` until a delimiter follows.
 */
export function splitAllowlistTypeIn(text: string): {
  committed: string;
  remainder: string;
} {
  if (!text) return { committed: '', remainder: '' };

  const trailingDelim = /[\s,]$/.test(text);
  const tokens = text
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { committed: '', remainder: '' };
  }

  let end = tokens.length;
  if (!trailingDelim) {
    const last = tokens[tokens.length - 1]!;
    if (isAllocationToken(last)) {
      end = Math.max(0, tokens.length - 2);
    } else {
      end = tokens.length - 1;
    }
  }

  const ready: string[] = [];
  let i = 0;
  while (i < end) {
    const token = tokens[i]!.toLowerCase();
    if (isAllocationToken(token)) {
      break;
    }
    if (!isAllowlistTypeInTokenReady(token)) {
      break;
    }
    ready.push(token);
    i += 1;
    if (i < end && isAllocationToken(tokens[i]!)) {
      ready.push(tokens[i]!);
      i += 1;
    }
  }

  const rest = tokens.slice(i);
  return {
    committed: ready.join(' '),
    remainder: rest.join(' '),
  };
}

/** Upper bound for the allowlist mint-cap stepper. */
export function allowlistCapStepperMax(maxPerWallet?: number | null): number {
  if (maxPerWallet != null && maxPerWallet > 0) {
    return Math.min(MAX_ALLOCATION, Math.floor(maxPerWallet));
  }
  return 10;
}

/** NEAR account id shape (implicit hex or named). */
export function isPlausibleNearAccountId(id: string): boolean {
  if (id.length < 2 || id.length > 64) return false;
  return /^(([a-z\d]+[-_])*[a-z\d]+\.)*([a-z\d]+[-_])*[a-z\d]+$/.test(id);
}

/** Soft network mismatch — e.g. `.near` while the app is on testnet. */
export function looksWrongNetworkAccount(id: string): boolean {
  if (ACTIVE_NEAR_NETWORK === 'testnet') {
    return id.endsWith('.near') && !id.endsWith('.testnet');
  }
  return id.endsWith('.testnet');
}

export function clampAllowlistAllocation(
  value: number,
  maxCap?: number | null
): number {
  if (!Number.isFinite(value)) return 1;
  const hardMax =
    maxCap != null && maxCap > 0
      ? Math.min(MAX_ALLOCATION, Math.floor(maxCap))
      : MAX_ALLOCATION;
  return Math.max(0, Math.min(hardMax, Math.floor(value)));
}

function isAllocationToken(token: string): boolean {
  return /^\d+$/.test(token);
}

/**
 * Parse pasted accounts into contract allowlist entries.
 * Accepts newlines, commas, or spaces between accounts.
 * A number after an account is its mint cap (`0` removes).
 * Wrong-network ids are blocked.
 * When `maxCap` is set (drop max per wallet), allocations are clamped to it.
 */
export function parseAllowlistPaste(
  text: string,
  maxCap?: number | null
): AllowlistPasteParseResult {
  const seen = new Set<string>();
  const entries: AllowlistPasteEntry[] = [];
  const invalid: string[] = [];
  const wrongNetwork: string[] = [];

  const tokens = text
    .split(/[\s,]+/)
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);

  let current: AllowlistPasteEntry | null = null;

  for (const token of tokens) {
    if (isAllocationToken(token)) {
      if (!current) {
        invalid.push(token);
        continue;
      }
      current.allocation = clampAllowlistAllocation(
        Number.parseInt(token, 10),
        maxCap
      );
      current = null;
      continue;
    }

    if (!isPlausibleNearAccountId(token)) {
      invalid.push(token);
      current = null;
      continue;
    }

    if (looksWrongNetworkAccount(token)) {
      wrongNetwork.push(token);
      current = null;
      continue;
    }

    if (seen.has(token)) {
      current = null;
      continue;
    }

    seen.add(token);
    current = { account_id: token, allocation: 1 };
    entries.push(current);
  }

  return { entries, invalid, wrongNetwork };
}
