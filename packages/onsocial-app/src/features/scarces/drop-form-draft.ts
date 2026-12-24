/**
 * Persist non-file create-drop fields across refresh so creators don’t lose
 * title, pricing, and Advanced settings. Files stay out of storage — pin
 * drafts (`drop-pin-draft`) hold CIDs after prepare.
 */

import type { AllowlistEntry } from '@onsocial/sdk';
import type { DropTemplateId } from '@/features/scarces/drop-templates';
import {
  isMusicReleaseFormat,
  type MusicReleaseFormat,
} from '@/features/scarces/drop-audio';
import type { WritingReleaseFormat } from '@/features/scarces/drop-writing';
import type { RoyaltySplitShare } from '@/features/scarces/scarce-royalty';
import { DEFAULT_ROYALTY_BPS } from '@/features/scarces/scarce-royalty';
import {
  parseGenerativeRarity,
  type GenerativeRarity,
} from '@/features/scarces/generative-set';
import type { DropPriceUnit } from '@/features/scarces/drop-create-layout';

export type DropArtMode = 'single' | 'variations';
export type DropVariationSource = 'upload' | 'generate';
export type DropVariationExt = 'png' | 'jpg' | 'webp' | 'gif';

export type DropFormDraft = {
  accountId: string;
  savedAt: number;
  templateId: DropTemplateId;
  title: string;
  idSuffix: string;
  description: string;
  seriesName: string;
  supplyInput: string;
  priceInput: string;
  /** Missing on older drafts — those stay priced in NEAR. */
  priceUnit?: DropPriceUnit;
  startTime: string;
  endTime: string;
  eventStarts: string;
  eventEnds: string;
  placeDraft: string;
  accessEnds: string;
  maxPerWallet: string;
  royaltyBps: number;
  isCustomRoyalty: boolean;
  customRoyaltyInput: string;
  royaltyShares: RoyaltySplitShare[];
  transferable: boolean;
  /** Holder can destroy. Product default is false; missing drafts stay false. */
  burnable: boolean;
  /** Creator cannot cancel. Product default is false; missing drafts stay false. */
  uncancellable: boolean;
  renewable: boolean;
  maxRedeemsInput: string;
  draftAllowlist: AllowlistEntry[];
  artMode: DropArtMode;
  musicFormat: MusicReleaseFormat;
  writingFormat: WritingReleaseFormat;
  facets: string[];
  variationSource: DropVariationSource;
  variationsCid: string;
  variationsExt: DropVariationExt;
  coverSeatInput: string;
  traitsCid: string;
  randomAssign: boolean;
  showAdvanced: boolean;
  /** Sealed-set frequencies after generate — optional so older drafts still load. */
  generativeRarity?: GenerativeRarity;
};

/** One draft per account, so switching accounts never overwrites another's work. */
const STORAGE_KEY_PREFIX = 'onsocial.drop-form-draft.v2:';
/** Single-slot drafts written before per-account keys. Read for their owner only. */
const LEGACY_STORAGE_KEY = 'onsocial.drop-form-draft.v1';

function storageKey(accountId: string): string {
  return `${STORAGE_KEY_PREFIX}${accountId}`;
}
/** Same day as pin drafts — survive close-and-come-back. */
export const DROP_FORM_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Last saved draft, mirrored for the server's first frame. Scoped to the
 * create route so it never rides on other requests.
 */
export const DROP_FORM_DRAFT_COOKIE = 'os-drop-form-draft';
const DROP_FORM_DRAFT_COOKIE_PATH = '/drops/create';
/** Browsers cap a cookie near 4 KB. Bigger drafts restore from storage only. */
const DROP_FORM_DRAFT_COOKIE_MAX_CHARS = 3800;

const TEMPLATE_IDS = new Set<DropTemplateId>([
  'art',
  'postcard',
  'writing',
  'audio',
  'ticket',
  'coupon',
  'membership',
  'custom',
]);

function isRoyaltyShare(value: unknown): value is RoyaltySplitShare {
  if (!value || typeof value !== 'object') return false;
  const row = value as RoyaltySplitShare;
  return (
    typeof row.accountId === 'string' &&
    typeof row.percent === 'number' &&
    Number.isFinite(row.percent)
  );
}

function isAllowlistEntry(value: unknown): value is AllowlistEntry {
  if (!value || typeof value !== 'object') return false;
  const row = value as AllowlistEntry;
  return (
    typeof row.account_id === 'string' &&
    typeof row.allocation === 'number' &&
    Number.isFinite(row.allocation)
  );
}

function parseDraft(raw: string | null): DropFormDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DropFormDraft>;
    if (
      !parsed ||
      typeof parsed.accountId !== 'string' ||
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.templateId !== 'string' ||
      !TEMPLATE_IDS.has(parsed.templateId) ||
      typeof parsed.title !== 'string' ||
      typeof parsed.idSuffix !== 'string' ||
      typeof parsed.description !== 'string' ||
      typeof parsed.seriesName !== 'string' ||
      typeof parsed.supplyInput !== 'string' ||
      typeof parsed.priceInput !== 'string' ||
      typeof parsed.startTime !== 'string' ||
      typeof parsed.endTime !== 'string' ||
      typeof parsed.eventStarts !== 'string' ||
      typeof parsed.eventEnds !== 'string' ||
      typeof parsed.placeDraft !== 'string' ||
      typeof parsed.accessEnds !== 'string' ||
      typeof parsed.maxPerWallet !== 'string' ||
      typeof parsed.royaltyBps !== 'number' ||
      typeof parsed.isCustomRoyalty !== 'boolean' ||
      typeof parsed.customRoyaltyInput !== 'string' ||
      !Array.isArray(parsed.royaltyShares) ||
      !parsed.royaltyShares.every(isRoyaltyShare) ||
      typeof parsed.transferable !== 'boolean' ||
      (parsed.burnable != null && typeof parsed.burnable !== 'boolean') ||
      (parsed.uncancellable != null &&
        typeof parsed.uncancellable !== 'boolean') ||
      typeof parsed.renewable !== 'boolean' ||
      typeof parsed.maxRedeemsInput !== 'string' ||
      !Array.isArray(parsed.draftAllowlist) ||
      !parsed.draftAllowlist.every(isAllowlistEntry) ||
      (parsed.artMode !== 'single' && parsed.artMode !== 'variations') ||
      !isMusicReleaseFormat(parsed.musicFormat) ||
      (parsed.writingFormat !== 'issue' && parsed.writingFormat !== 'book') ||
      !Array.isArray(parsed.facets) ||
      !parsed.facets.every((f) => typeof f === 'string') ||
      (parsed.variationSource !== 'upload' &&
        parsed.variationSource !== 'generate' &&
        // Older drafts stored a pasted-CID source; it restores as Generate.
        (parsed.variationSource as unknown) !== 'cid') ||
      typeof parsed.variationsCid !== 'string' ||
      (parsed.variationsExt !== 'png' &&
        parsed.variationsExt !== 'jpg' &&
        parsed.variationsExt !== 'webp' &&
        parsed.variationsExt !== 'gif') ||
      typeof parsed.coverSeatInput !== 'string' ||
      typeof parsed.traitsCid !== 'string' ||
      typeof parsed.randomAssign !== 'boolean' ||
      typeof parsed.showAdvanced !== 'boolean'
    ) {
      return null;
    }
    if (
      parsed.priceUnit != null &&
      parsed.priceUnit !== 'near' &&
      parsed.priceUnit !== 'usd'
    ) {
      return null;
    }
    const generativeRarity = parseGenerativeRarity(parsed.generativeRarity);
    const draft = {
      ...(parsed as DropFormDraft),
      burnable: parsed.burnable === true,
      uncancellable: parsed.uncancellable === true,
      priceUnit: parsed.priceUnit === 'usd' ? 'usd' : 'near',
      variationSource:
        parsed.variationSource === 'upload' ? 'upload' : 'generate',
    } as DropFormDraft;
    // Older drafts carry an always-empty `slug`.
    delete (draft as { slug?: unknown }).slug;
    if (!generativeRarity) {
      delete draft.generativeRarity;
      return draft;
    }
    return { ...draft, generativeRarity };
  } catch {
    return null;
  }
}

function readRaw(
  accountId: string
): { draft: DropFormDraft; legacy: boolean } | null {
  if (typeof window === 'undefined') return null;
  try {
    const own = parseDraft(window.localStorage.getItem(storageKey(accountId)));
    if (own?.accountId === accountId) return { draft: own, legacy: false };
    const legacy = parseDraft(window.localStorage.getItem(LEGACY_STORAGE_KEY));
    return legacy?.accountId === accountId
      ? { draft: legacy, legacy: true }
      : null;
  } catch {
    return null;
  }
}

function encodeCookieDraft(draft: DropFormDraft): string | null {
  const encoded = encodeURIComponent(JSON.stringify(draft));
  return encoded.length <= DROP_FORM_DRAFT_COOKIE_MAX_CHARS ? encoded : null;
}

/**
 * Long allowlists, splits, and descriptions are what push a draft past the
 * cookie cap. Without them the rest still paints first; `paintedDraftRest`
 * fills them in.
 */
function dropFormDraftCookieValue(draft: DropFormDraft): string | null {
  const withoutLists = { ...draft, draftAllowlist: [], royaltyShares: [] };
  return (
    encodeCookieDraft(draft) ??
    encodeCookieDraft(withoutLists) ??
    encodeCookieDraft({ ...withoutLists, description: '' })
  );
}

function writeCookie(accountId: string, draft: DropFormDraft | null): void {
  if (typeof document === 'undefined') return;
  const encoded = draft ? dropFormDraftCookieValue(draft) : null;
  if (encoded) {
    const maxAge = Math.floor(DROP_FORM_DRAFT_TTL_MS / 1000);
    document.cookie = `${DROP_FORM_DRAFT_COOKIE}=${encoded}; Path=${DROP_FORM_DRAFT_COOKIE_PATH}; Max-Age=${maxAge}; SameSite=Lax`;
    return;
  }
  // Clearing another account's mirror would cost them their first frame.
  const current = readCookieDraft();
  if (current && current.accountId !== accountId) return;
  document.cookie = `${DROP_FORM_DRAFT_COOKIE}=; Path=${DROP_FORM_DRAFT_COOKIE_PATH}; Max-Age=0; SameSite=Lax`;
}

function readCookieDraft(): DropFormDraft | null {
  const prefix = `${DROP_FORM_DRAFT_COOKIE}=`;
  const entry = document.cookie
    .split('; ')
    .find((part) => part.startsWith(prefix));
  return entry ? parseCookieValue(entry.slice(prefix.length)) : null;
}

function parseCookieValue(value: string): DropFormDraft | null {
  if (!value) return null;
  const parsed = parseDraft(value);
  if (parsed) return parsed;
  try {
    return parseDraft(decodeURIComponent(value));
  } catch {
    return null;
  }
}

function writeRaw(accountId: string, draft: DropFormDraft | null): void {
  if (typeof window === 'undefined') return;
  try {
    writeCookie(accountId, draft);
    const legacy = parseDraft(window.localStorage.getItem(LEGACY_STORAGE_KEY));
    if (legacy?.accountId === accountId) {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    if (!draft) {
      window.localStorage.removeItem(storageKey(accountId));
      return;
    }
    window.localStorage.setItem(storageKey(accountId), JSON.stringify(draft));
  } catch {
    // Quota / private mode — form still works in-session without resume.
  }
}

/**
 * Server first frame: the mirrored draft, only for the hinted account and
 * only while it is fresh and worth restoring.
 */
export function dropFormDraftFromCookie(
  value: string | null | undefined,
  accountId: string | null,
  now = Date.now()
): DropFormDraft | null {
  if (!value || !accountId) return null;
  const draft = parseCookieValue(value);
  if (!draft || draft.accountId !== accountId) return null;
  if (now - draft.savedAt > DROP_FORM_DRAFT_TTL_MS) return null;
  return dropFormDraftHasContent(draft) ? draft : null;
}

/** True when the draft holds something worth restoring (not empty defaults). */
export function dropFormDraftHasContent(
  draft: Pick<
    DropFormDraft,
    | 'title'
    | 'description'
    | 'seriesName'
    | 'facets'
    | 'draftAllowlist'
    | 'variationsCid'
    | 'traitsCid'
    | 'startTime'
    | 'endTime'
    | 'eventStarts'
    | 'eventEnds'
    | 'placeDraft'
    | 'accessEnds'
    | 'maxPerWallet'
    | 'supplyInput'
    | 'priceInput'
    | 'priceUnit'
    | 'royaltyBps'
    | 'isCustomRoyalty'
    | 'templateId'
    | 'burnable'
    | 'uncancellable'
  >
): boolean {
  if (draft.title.trim()) return true;
  if (draft.description.trim()) return true;
  if (draft.seriesName.trim()) return true;
  if (draft.facets.length > 0) return true;
  if (draft.draftAllowlist.length > 0) return true;
  if (draft.variationsCid.trim()) return true;
  if (draft.traitsCid.trim()) return true;
  if (draft.startTime.trim()) return true;
  if (draft.endTime.trim()) return true;
  if (draft.eventStarts.trim()) return true;
  if (draft.eventEnds.trim()) return true;
  if (draft.placeDraft.trim()) return true;
  if (draft.accessEnds.trim()) return true;
  if (draft.maxPerWallet.trim()) return true;
  if (draft.supplyInput.trim()) return true;
  if (draft.priceInput.trim()) return true;
  if (draft.priceUnit === 'usd') return true;
  if (draft.isCustomRoyalty || draft.royaltyBps !== DEFAULT_ROYALTY_BPS)
    return true;
  if (draft.templateId !== 'art') return true;
  if (draft.burnable) return true;
  if (draft.uncancellable) return true;
  return false;
}

export function loadDropFormDraft(accountId: string): DropFormDraft | null {
  const stored = readRaw(accountId);
  if (!stored) return null;
  const { draft } = stored;
  if (Date.now() - draft.savedAt > DROP_FORM_DRAFT_TTL_MS) {
    writeRaw(accountId, null);
    return null;
  }
  if (!dropFormDraftHasContent(draft)) {
    writeRaw(accountId, null);
    return null;
  }
  // Move it to the per-account key and the cookie so the next load paints it.
  if (stored.legacy) writeRaw(accountId, draft);
  return draft;
}

/**
 * The stored allowlist, splits, and description for a draft the server
 * painted from a cookie that left them out. Null when nothing was left out
 * or storage holds a different save.
 */
export function paintedDraftRest(
  painted: DropFormDraft
): Pick<
  DropFormDraft,
  'draftAllowlist' | 'royaltyShares' | 'description'
> | null {
  if (painted.draftAllowlist.length > 0 || painted.royaltyShares.length > 0) {
    return null;
  }
  const stored = readRaw(painted.accountId)?.draft;
  if (!stored || stored.savedAt !== painted.savedAt) return null;
  if (
    stored.draftAllowlist.length === 0 &&
    stored.royaltyShares.length === 0 &&
    stored.description === painted.description
  ) {
    return null;
  }
  return {
    draftAllowlist: stored.draftAllowlist,
    royaltyShares: stored.royaltyShares,
    description: stored.description,
  };
}

export function saveDropFormDraft(
  draft: Omit<DropFormDraft, 'savedAt'> & { savedAt?: number }
): void {
  if (!dropFormDraftHasContent(draft)) {
    writeRaw(draft.accountId, null);
    return;
  }
  writeRaw(draft.accountId, {
    ...draft,
    savedAt: draft.savedAt ?? Date.now(),
  });
}

export function clearDropFormDraft(accountId: string): void {
  writeRaw(accountId, null);
}
