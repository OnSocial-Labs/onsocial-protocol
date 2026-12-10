import { DEFAULT_ROYALTY_BPS } from '@/features/scarces/scarce-royalty';
import {
  dropTemplateFromQuery,
  DROP_TEMPLATES,
  type DropTemplateId,
} from '@/features/scarces/drop-templates';
import { isPassMediumKind } from '@/features/scarces/ticket-pass-payload';

/** Maker-page field order: the work, then the name, then the deal, then description. */
export const DROP_CREATE_SECTION_ORDER = [
  'work',
  'title',
  'deal',
  'description',
] as const;

export type DropCreateSection = (typeof DROP_CREATE_SECTION_ORDER)[number];

export function dropCreateScreenTitle(studioOpen: boolean): string {
  return studioOpen ? 'Design your set' : 'New drop';
}

/** Description waits — open only when the maker asks, or when a draft already has one. */
export function dropCreateDescriptionOpen(
  description: string,
  forcedOpen = false
): boolean {
  return forcedOpen || Boolean(description.trim());
}

/** Disclosure stays Description. The chevron is the open and close. */
export function dropCreateDescriptionToggle(): 'Description' {
  return 'Description';
}

/** Placeholder in the open field. Writing adds where the manuscript goes. */
export function dropCreateDescriptionPlaceholder(isWriting: boolean): string {
  return isWriting
    ? 'Shown on the drop page. The manuscript uploads separately.'
    : 'Shown on the drop page.';
}

/** Empty artwork/cover sits on the piece. Studio stay a launch card. */
export function dropCreatePiecePickerClass(
  kind: 'piece' | 'studio' = 'piece'
): string {
  return kind === 'studio'
    ? 'drop-cover-picker drop-studio-launch'
    : 'drop-cover-picker drop-create-piece';
}

/** Supply is a typed field on the deal line — not a studio/set note. */
export function dropCreateDealShowsSupplyField({
  isGeneratedSet,
  isVariations,
}: {
  isGeneratedSet: boolean;
  isVariations: boolean;
}): boolean {
  return !isGeneratedSet && !isVariations;
}

/** Piece count already fixed by the set. Null until that set exists. */
export function dropCreateSetDealCount({
  isVariations,
  fileCount,
  pinnedPieceCount,
  generatedCount,
}: {
  isVariations: boolean;
  fileCount: number;
  pinnedPieceCount: number;
  generatedCount: number;
}): number | null {
  if (!isVariations) return null;
  const known = [fileCount, pinnedPieceCount, generatedCount].find(
    (count) => Number.isSafeInteger(count) && count > 0
  );
  return known ?? null;
}

/** Read-only half of a set deal line: "5" + "pieces". */
export function dropCreateSetDealLabel(count: number): {
  value: string;
  unit: string;
} {
  return {
    value: count.toLocaleString(),
    unit: count === 1 ? 'piece' : 'pieces',
  };
}

/** Empty track / writing files sit on the piece — same voice as Add a description. */
export type DropCreateAttachAction =
  | 'track'
  | 'tracks'
  | 'episode'
  | 'episodes'
  | 'chapter'
  | 'chapters'
  | 'file'
  | 'files'
  | 'pdf';

export function dropCreateAttachAction(kind: DropCreateAttachAction): string {
  switch (kind) {
    case 'track':
      return 'Add track';
    case 'tracks':
      return 'Add tracks';
    case 'episode':
      return 'Add episode';
    case 'episodes':
      return 'Add episodes';
    case 'chapter':
      return 'Add chapter';
    case 'chapters':
      return 'Add chapters';
    case 'file':
      return 'Add file';
    case 'files':
      return 'Add files';
    case 'pdf':
      return 'Add PDF';
  }
}

/** Empty attach line — the file you are about to add. Preview and reorder live on the list. */
export type DropCreateAttachHintKind =
  | 'single'
  | 'album'
  | 'podcast'
  | 'audiobook'
  | 'issue'
  | 'book';

export function dropCreateAttachHint(
  kind: DropCreateAttachHintKind,
  limits: { maxTracks?: number; maxChapters?: number } = {}
): string {
  switch (kind) {
    case 'single':
      return 'MP3, M4A, WAV, or similar · ≤20 MB';
    case 'album':
      return `2–${limits.maxTracks ?? 30} tracks · MP3, M4A, WAV, or similar · ≤20 MB each`;
    case 'podcast':
      return `Split long shows into episodes · 1–${limits.maxTracks ?? 30} · ≤20 MB each (~20–25 min)`;
    case 'audiobook':
      return `Split by chapter · 1–${limits.maxTracks ?? 30} · ≤20 MB each (~20–25 min)`;
    case 'issue':
      return '.md for the reader · PDF ok · ≤500 KB text / 20 MB PDF';
    case 'book':
      return `2–${limits.maxChapters ?? 100} chapters · .md for reading`;
  }
}

/** Optional whole-book PDF waits in More. Chapters stay on the piece. */
export function dropCreateBookPdfPlacement(): 'more' {
  return 'more';
}

/** Collapsed extras. Royalty, sale, and transfer stay on the page. */
export function dropCreateMoreToggle(open: boolean): string {
  return open ? 'Hide more' : 'More';
}

export type DropPriceUnit = 'near' | 'usd';

/** NEAR keeps five decimals. A dollar sticker is cents. */
export function dropCreatePriceDecimals(unit: DropPriceUnit): number {
  return unit === 'usd' ? 2 : 5;
}

/** Review line. Empty is free in either unit. */
export function dropCreatePriceSummary(
  price: string,
  unit: DropPriceUnit
): string {
  if (!price) return 'Free';
  return unit === 'usd' ? `$${price}` : `${price} NEAR`;
}

/** Fields for `collections.create`. A dollar sticker is not a NEAR ask. */
export function dropCreatePriceFields(
  price: string,
  unit: DropPriceUnit
): { priceNear?: string; priceUsd?: string } {
  if (!price) return {};
  return unit === 'usd' ? { priceUsd: price } : { priceNear: price };
}

/** A typed supply or price is a draft. Choosing dollars is a draft too. */
export function dropCreateDealDraftDirty(
  supply: string,
  price: string,
  priceUnit: DropPriceUnit = 'near'
): boolean {
  return Boolean(supply.trim() || price.trim() || priceUnit === 'usd');
}

/** Default 10% with no split is not a draft. A change or a split is. */
export function dropCreateRoyaltyDraftDirty(opts: {
  royaltyBps: number;
  isCustomRoyalty: boolean;
  shareCount: number;
}): boolean {
  return dropCreateRoyaltyOpen({
    royaltyBps: opts.royaltyBps,
    isCustomRoyalty: opts.isCustomRoyalty,
    isSplit: opts.shareCount > 0,
  });
}

/** Layers, trait images, or a generate in progress. Opening the studio is not. */
export function dropCreateDesignDraftDirty(
  design: { layers: number; traits: number; working: boolean } | null
): boolean {
  if (!design) return false;
  return design.working || design.layers > 0 || design.traits > 0;
}

/** Optional Advanced extras wait — open when the maker asks, or a draft already has one. */
export function dropCreateAdvancedExtraOpen(
  value: string,
  forcedOpen = false
): boolean {
  return forcedOpen || Boolean(value.trim());
}

export type DropCreateAdvancedExtra =
  | 'dropId'
  | 'series'
  | 'royalty'
  | 'saleRules'
  | 'renewals'
  | 'allowlist'
  | 'place'
  | 'burnable';

export function dropCreateAdvancedExtraAction(
  kind: DropCreateAdvancedExtra,
  opts: { isTicket?: boolean } = {}
): string {
  switch (kind) {
    case 'dropId':
      return 'Set a drop ID';
    case 'series':
      return 'Add to a series';
    case 'royalty':
      return 'Set a royalty';
    case 'saleRules':
      return 'Set sale rules';
    case 'renewals':
      return opts.isTicket ? 'Allow postpone' : 'Set renewable';
    case 'allowlist':
      return 'Add an allowlist';
    case 'place':
      return opts.isTicket ? 'Add a location' : 'Add a place';
    case 'burnable':
      return 'Set burnable';
  }
}

/** Postpone / renewals — Yes means you can push the end later. */
export function dropCreateRenewalsChoice(on: boolean): string {
  return on ? 'Yes' : 'No';
}

export type DropCreateExtraSheetId =
  | 'dropId'
  | 'series'
  | 'facets'
  | 'royalty'
  | 'saleRules'
  | 'perWallet'
  | 'transferable'
  | 'renewals'
  | 'place'
  | 'burnable'
  | 'setSource';

/** Short row label — the value on the right is what they picked. */
export function dropCreateExtraRowLabel(
  kind: DropCreateExtraSheetId | 'allowlist' | 'perWallet' | 'transferable',
  opts: { isTicket?: boolean; facetLabel?: string } = {}
): string {
  switch (kind) {
    case 'dropId':
      return 'Drop ID';
    case 'series':
      return 'Series';
    case 'facets':
      return opts.facetLabel?.trim() || 'Style';
    case 'royalty':
      return 'Royalty';
    case 'saleRules':
      return 'Sale';
    case 'perWallet':
      return 'Per wallet';
    case 'transferable':
      return 'Transferable';
    case 'renewals':
      return opts.isTicket ? 'Postpone' : 'Renewable';
    case 'allowlist':
      return 'Allowlist';
    case 'place':
      return opts.isTicket ? 'Location' : 'Place';
    case 'burnable':
      return 'Burnable';
    case 'setSource':
      return 'Images';
  }
}

/** One quiet line in the extra drawer — not a second InfoDrawer. */
export function dropCreateExtraHint(
  kind: DropCreateExtraSheetId | 'event' | 'access' | 'allowlist',
  opts: { isTicket?: boolean; accessAnchored?: boolean } = {}
): string {
  switch (kind) {
    case 'dropId':
      return 'Filled from your title — edit only for a custom link.';
    case 'series':
      return 'Optional — group later drops under one name.';
    case 'facets':
      return 'Optional tags for discovery.';
    case 'royalty':
      return 'Creator cut on resales.';
    case 'saleRules':
      if (opts.isTicket) {
        return 'Opens now. Closes at the event end unless you set an earlier close.';
      }
      if (opts.accessAnchored) {
        return 'Opens now. Closes when access ends unless you set an earlier close.';
      }
      return 'When collectors can mint.';
    case 'perWallet':
      return 'Cap how many one wallet can collect, up to the edition count.';
    case 'transferable':
      return 'Yes lets them transfer and resell. No keeps the edition with them.';
    case 'renewals':
      return opts.isTicket
        ? 'Pushes the event end later so entry stays open. It does not add scans.'
        : 'Lets you extend the expiry later. It does not add scans.';
    case 'place':
      return opts.isTicket
        ? 'Where it happens — city, venue, or room.'
        : 'Optional venue — city, festival, or room.';
    case 'allowlist':
      return 'Early mint. Needs Opens in Sale.';
    case 'event':
      return '';
    case 'access':
      return 'When the offer ends — not the sale.';
    case 'burnable':
      return 'Yes lets the holder destroy their edition. Gone for good, no refund.';
    case 'setSource':
      return 'Upload finished images, or generate a set from stacked layers.';
  }
}

/** Closed set-source line. A pinned set stays on Generate layers. */
export function dropCreateSetSourceSummary(
  source: 'upload' | 'generate' | 'cid'
): 'Upload images' | 'Generate layers' {
  return source === 'upload' ? 'Upload images' : 'Generate layers';
}

/** Radio choice — pinned CID counts as the Generate path. */
export type DropSetSourceChoice = 'upload' | 'generate';

export function dropSetSourcePath(
  source: 'upload' | 'generate' | 'cid'
): DropSetSourceChoice {
  return source === 'upload' ? 'upload' : 'generate';
}

/** True when the set-source radio already matches the live source. */
export function dropSetSourceSwitchIsNoop(
  current: 'upload' | 'generate' | 'cid',
  next: DropSetSourceChoice
): boolean {
  return dropSetSourcePath(current) === next;
}

export function dropCreateRenewalsHint(isTicket: boolean): string {
  return dropCreateExtraHint('renewals', { isTicket });
}

export function dropCreateDropIdSummary(slug: string): string {
  return slug.trim() || 'From title';
}

export function dropCreateOptionalSummary(value: string): string {
  return value.trim() || 'None';
}

/** Ticket location is required. Other places stay optional. */
export function dropCreatePlaceSummary(
  value: string,
  isTicket = false
): string {
  const trimmed = value.trim();
  if (trimmed) return trimmed;
  return isTicket ? 'Required' : 'None';
}

export function dropCreateFacetsSummary(
  facets: readonly string[],
  labelFor?: (slug: string) => string | null
): string {
  if (facets.length === 0) return 'None';
  return facets.map((slug) => labelFor?.(slug)?.trim() || slug).join(' · ');
}

export function dropCreateAllowlistSummary(
  count: number,
  connected = true
): string {
  if (!connected) return 'Connect';
  if (count <= 0) return 'None';
  return count === 1 ? '1 account' : `${count} accounts`;
}

/** Contract `max_redeems` is `Option<u32>`. There is no unlimited value. */
export const DROP_CREATE_MAX_REDEEMS = 4_294_967_295;

export const DROP_CREATE_CHECK_INS_LABEL = 'Check-ins';

/** Blank and 0 are not “no limit” — the contract rejects every scan. */
export const DROP_CREATE_CHECK_INS_HINT =
  'How many scans each one allows. Blank or 0 blocks every scan.';

/** Digits only. Leading zeros drop, so a typed 0 becomes blank. */
export function dropCreateMaxRedeemsDraft(raw: string): string {
  return raw.replace(/\D/g, '').replace(/^0+/, '');
}

/** Pass kinds commit at least 1. Blank or 0 snaps back to 1. */
export function dropCreatePassMaxRedeemsCommit(raw: string): string {
  const digits = dropCreateMaxRedeemsDraft(raw);
  const count = Number.parseInt(digits, 10);
  if (!Number.isSafeInteger(count) || count < 1) return '1';
  if (count > DROP_CREATE_MAX_REDEEMS) return String(DROP_CREATE_MAX_REDEEMS);
  return String(count);
}

export function dropCreateMaxRedeemsValid(raw: string, pass: boolean): boolean {
  if (pass) return true;
  const digits = dropCreateMaxRedeemsDraft(raw);
  if (!digits) return true;
  const count = Number.parseInt(digits, 10);
  return (
    Number.isSafeInteger(count) &&
    count >= 1 &&
    count <= DROP_CREATE_MAX_REDEEMS
  );
}

/** `null` omits the field, so the drop cannot be scanned. Pass kinds never omit. */
export function dropCreateMaxRedeemsPayload(
  raw: string,
  pass: boolean
): number | null {
  if (pass) return Number.parseInt(dropCreatePassMaxRedeemsCommit(raw), 10);
  const digits = dropCreateMaxRedeemsDraft(raw);
  if (!digits) return null;
  const count = Number.parseInt(digits, 10);
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > DROP_CREATE_MAX_REDEEMS
  ) {
    return null;
  }
  return count;
}

/** Closed-row scan count. Blank and 0 stay unnamed. */
export function dropCreateCheckInsCount(raw: string): string | null {
  const count = dropCreateMaxRedeemsPayload(raw, false);
  if (count == null) return null;
  return count === 1 ? '1 scan' : `${count} scans`;
}

/**
 * A restored draft wins. A ticket, coupon, or membership draft that is
 * blank or 0 still commits 1. Other kinds keep a blank.
 */
export function dropCreateDraftMaxRedeems(
  templateId: string,
  raw: string
): string {
  if (isPassMediumKind(templateId)) return dropCreatePassMaxRedeemsCommit(raw);
  return dropCreateMaxRedeemsDraft(raw);
}

/**
 * Rights a kind change writes.
 * Custom (`presets: null`) is a blank slate, so a previous scan count,
 * transfer flag, or renewable flag does not carry over.
 */
export function dropCreateRightsFromTemplate(template: {
  id: string;
  kind: string | null;
  presets: {
    transferable: boolean;
    renewable: boolean;
    maxRedeems: string;
  } | null;
}): { transferable: boolean; renewable: boolean; maxRedeems: string } {
  const pass = isPassMediumKind(template.kind ?? template.id);
  if (!template.presets) {
    return { transferable: true, renewable: false, maxRedeems: '' };
  }
  return {
    transferable: template.presets.transferable,
    renewable: template.presets.renewable,
    maxRedeems: pass
      ? dropCreatePassMaxRedeemsCommit(template.presets.maxRedeems)
      : template.presets.maxRedeems,
  };
}

/**
 * Scan count after a kind change.
 * Custom has no presets, so the previous count is cleared.
 * Kinds with presets replace it, and pass presets commit at least 1.
 * The previous count is an input only so a caller cannot merge it back in.
 */
export function dropCreateMaxRedeemsAfterKind(
  _current: string,
  next: {
    id: string;
    kind: string | null;
    presets: {
      transferable: boolean;
      renewable: boolean;
      maxRedeems: string;
    } | null;
  }
): string {
  return dropCreateRightsFromTemplate(next).maxRedeems;
}

/** First paint for `/drops/create`, including `?template=`. */
export function dropCreateSeed(templateQuery: string): {
  templateId: DropTemplateId;
  transferable: boolean;
  renewable: boolean;
  maxRedeems: string;
} {
  const template = dropTemplateFromQuery(templateQuery) ?? DROP_TEMPLATES[0]!;
  return {
    templateId: template.id,
    ...dropCreateRightsFromTemplate(template),
  };
}

/**
 * Non-pass renewals row. Yes or No, a scan count when one is set, and an
 * optional access end. Pass kinds do not use this row.
 */
export function dropCreateRenewalsSummary({
  on,
  isTicket = false,
  accessEndsLabel = '',
  requiresAccessEnd = false,
  maxRedeems = '',
}: {
  on: boolean;
  isTicket?: boolean;
  accessEndsLabel?: string;
  requiresAccessEnd?: boolean;
  /** Carried scan cap. Blank stays off the row. */
  maxRedeems?: string;
}): string {
  const choice = dropCreateRenewalsChoice(on);
  if (isTicket || requiresAccessEnd) return choice;
  const end = accessEndsLabel.trim();
  return [choice, dropCreateCheckInsCount(maxRedeems), end || null]
    .filter((part): part is string => Boolean(part))
    .join(' · ');
}

export function dropCreateSaleWindowSummary(
  opensLabel: string,
  closesLabel: string
): string {
  return `${opensLabel} · ${closesLabel}`;
}

/** An allowlist can mint early only after Sale has an open time. */
export function dropCreateAllowlistNeedsSaleOpen(
  allowlistCount: number,
  startTime: string
): boolean {
  return allowlistCount > 0 && !startTime.trim();
}

export const DROP_CREATE_OPENS_REQUIRED = 'Opens required';
export const DROP_CREATE_ALLOWLIST_OPEN_HINT =
  'The allowlist needs an open time.';

/**
 * A ticket sale has to be open while the event is still ahead.
 * No scheduled close means the sale ends when the event ends.
 * Times are milliseconds. A null open means Now.
 */
export function dropCreateTicketSaleWindow(input: {
  saleOpensMs: number | null;
  saleClosesMs: number | null;
  eventEndsMs: number | null;
}): { error: string | null; closesMs: number | null } {
  const { saleOpensMs, saleClosesMs, eventEndsMs } = input;
  if (eventEndsMs == null) {
    return { error: null, closesMs: saleClosesMs };
  }
  if (saleOpensMs != null && saleOpensMs >= eventEndsMs) {
    return {
      error: 'The open time must be before the event ends.',
      closesMs: saleClosesMs,
    };
  }
  if (saleClosesMs != null && saleClosesMs > eventEndsMs) {
    return {
      error: 'The close time must be on or before the event end.',
      closesMs: saleClosesMs,
    };
  }
  return { error: null, closesMs: saleClosesMs ?? eventEndsMs };
}

/**
 * A coupon or membership sale cannot outlast its access end.
 * An empty close stays empty — the door already stops mint at that end.
 * Times are milliseconds. A null open means Now.
 */
export function dropCreateAccessSaleWindow(input: {
  saleOpensMs: number | null;
  saleClosesMs: number | null;
  accessEndsMs: number | null;
}): { error: string | null } {
  const { saleOpensMs, saleClosesMs, accessEndsMs } = input;
  if (accessEndsMs == null) return { error: null };
  if (saleOpensMs != null && saleOpensMs >= accessEndsMs) {
    return { error: 'The open time must be before access ends.' };
  }
  if (saleClosesMs != null && saleClosesMs > accessEndsMs) {
    return { error: 'The close time must be on or before the access end.' };
  }
  return { error: null };
}

const SALE_CLOSE_MINUTE_MS = 60_000;

export const DROP_CREATE_EARLIER_SALE_CLOSE_HINT =
  'This close stays if the event is postponed. Selling stops here.';

export const DROP_CREATE_COUPON_EARLIER_CLOSE_HINT =
  'Selling stops here. Coupons already sold stay valid until access ends.';

export const DROP_CREATE_MEMBERSHIP_EARLIER_CLOSE_HINT =
  'Selling stops here. Passes already sold stay valid until access ends.';

/**
 * A ticket close on an earlier minute does not move when the event is postponed.
 * The same minute, or an empty close, stays with the event end.
 */
export function dropCreateEarlierSaleCloseStays(
  saleClosesMs: number | null | undefined,
  eventEndsMs: number | null | undefined
): boolean {
  if (
    saleClosesMs == null ||
    eventEndsMs == null ||
    !Number.isFinite(saleClosesMs) ||
    !Number.isFinite(eventEndsMs) ||
    saleClosesMs <= 0 ||
    eventEndsMs <= 0
  ) {
    return false;
  }
  return (
    Math.floor(saleClosesMs / SALE_CLOSE_MINUTE_MS) <
    Math.floor(eventEndsMs / SALE_CLOSE_MINUTE_MS)
  );
}

/**
 * Empty Closes cell.
 * A ticket sale ends with the event. A coupon, or a membership that
 * already has an access end, ends with that access end.
 */
export function dropCreateSaleCloseEmptyLabel(
  anchor: boolean | 'event' | 'access' | 'none'
): 'Event end' | 'Access end' | 'No end' {
  if (anchor === true || anchor === 'event') return 'Event end';
  if (anchor === 'access') return 'Access end';
  return 'No end';
}

/**
 * Shown close. An empty ticket close uses the event end.
 * An empty coupon or membership close uses the access end once that date exists.
 * The field itself stays empty.
 */
export function dropCreateSaleCloseDisplay(input: {
  isTicket: boolean;
  endTimeLabel: string;
  eventEndsLabel: string;
  emptyLabel: string;
  accessAnchored?: boolean;
  accessEndsLabel?: string;
}): string {
  if (input.endTimeLabel.trim()) return input.endTimeLabel.trim();
  if (input.isTicket && input.eventEndsLabel.trim()) {
    return input.eventEndsLabel.trim();
  }
  if (input.accessAnchored && input.accessEndsLabel?.trim()) {
    return input.accessEndsLabel.trim();
  }
  return input.emptyLabel;
}

/**
 * Stored per-wallet cap. Empty and 0 mean no limit.
 * When the edition count is known, the cap cannot rise above it.
 */
export function dropCreatePerWalletInput(
  raw: string,
  supply: number | null
): string {
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return '';
  const count = Number.parseInt(digits, 10);
  const knownSupply =
    supply != null && Number.isSafeInteger(supply) && supply >= 1
      ? supply
      : null;
  if (!Number.isSafeInteger(count)) {
    return knownSupply == null ? '' : String(knownSupply);
  }
  if (knownSupply != null && count > knownSupply) return String(knownSupply);
  return String(count);
}

/** How far a finger moves before the piece lifts. A shorter move stays a tap. */
export const DROP_SET_REORDER_SLOP_PX = 8;
/** Still press lifts the piece in place, then a move reorders it. */
export const DROP_SET_REORDER_HOLD_MS = 180;

/**
 * A short move lifts the piece. Mouse is a few pixels; a finger needs
 * a little more so a tap still opens the piece. Holding still also lifts.
 */
export function dropSetReorderIntent(
  pointerType: string,
  dx: number,
  dy: number,
  held: boolean
): 'arm' | 'cancel' | 'wait' {
  const distance = Math.hypot(dx, dy);
  if (held && distance < DROP_SET_REORDER_SLOP_PX) return 'arm';
  if (pointerType === 'mouse') return distance >= 4 ? 'arm' : 'wait';
  if (distance >= DROP_SET_REORDER_SLOP_PX) return 'arm';
  return 'wait';
}

export function dropCreatePerWalletSummary(
  maxPerWallet: string,
  unit: string
): string {
  const count = dropCreatePerWalletInput(maxPerWallet, null);
  return count ? `${count} ${unit}` : 'No limit';
}

export function dropCreateTransferableSummary(transferable: boolean): string {
  return transferable ? 'Yes' : 'No';
}

/** Burnable row — No is the product default (editions stay). */
export function dropCreateBurnableSummary(burnable: boolean): string {
  return burnable ? 'Yes' : 'No';
}

/** Drop-page rights line. Same words as the create rows. */
export function dropRightsFacts({
  transferable,
  burnable,
  renewable,
  isTicket = false,
}: {
  transferable: boolean;
  burnable?: boolean | null;
  renewable: boolean;
  isTicket?: boolean;
}): string[] {
  return [
    transferable ? 'Transferable' : 'Not transferable',
    burnable === true ? 'Burnable' : burnable === false ? 'Not burnable' : null,
    renewable ? (isTicket ? 'Postpone' : 'Renewable') : null,
  ].filter((part): part is string => part != null);
}

export const DROP_CREATE_DEFAULT_BURNABLE = false;

export function dropCreateSaleRulesSummary({
  opensLabel,
  closesLabel,
  maxPerWallet,
  transferable,
}: {
  opensLabel: string;
  closesLabel: string;
  maxPerWallet: string;
  transferable: boolean;
}): string {
  const parts = [dropCreateSaleWindowSummary(opensLabel, closesLabel)];
  const perWallet = dropCreatePerWalletInput(maxPerWallet, null);
  if (perWallet) {
    parts.push(dropCreatePerWalletSummary(perWallet, 'each'));
  }
  if (!transferable) parts.push(dropCreateTransferableSummary(false));
  return parts.join(' · ');
}

export function dropCreateRoyaltySummary({
  percentLabel,
  isNone,
  splitCount,
}: {
  percentLabel: string;
  isNone: boolean;
  splitCount: number;
}): string {
  if (isNone) return 'None';
  if (splitCount > 1) return `${percentLabel} · ${splitCount} recipients`;
  return percentLabel;
}

/** Sale window waits — default is now / no end until the maker asks or sets one. */
export function dropCreateSaleWindowOpen(
  startTime: string,
  endTime: string,
  forcedOpen = false
): boolean {
  return forcedOpen || Boolean(startTime.trim() || endTime.trim());
}

/** Sale rules wait — window, wallet cap, and transfer stay default until asked. */
export function dropCreateSaleRulesOpen({
  startTime,
  endTime,
  maxPerWallet,
  transferable,
  defaultTransferable = true,
  forcedOpen = false,
}: {
  startTime: string;
  endTime: string;
  maxPerWallet: string;
  transferable: boolean;
  defaultTransferable?: boolean;
  forcedOpen?: boolean;
}): boolean {
  return (
    dropCreateSaleWindowOpen(startTime, endTime, forcedOpen) ||
    Boolean(maxPerWallet.trim()) ||
    transferable !== defaultTransferable
  );
}

/** Renewals wait — default off / no cap until the maker asks or a kind needs them. */
export function dropCreateRenewalsOpen({
  renewable,
  defaultRenewable = false,
  maxRedeems,
  accessEnds,
  requiresAccessEnd = false,
  forcedOpen = false,
}: {
  renewable: boolean;
  defaultRenewable?: boolean;
  maxRedeems: string;
  accessEnds: string;
  requiresAccessEnd?: boolean;
  forcedOpen?: boolean;
}): boolean {
  return (
    forcedOpen ||
    requiresAccessEnd ||
    renewable !== defaultRenewable ||
    Boolean(maxRedeems.trim() || accessEnds.trim())
  );
}

/** Allowlist waits — open when the maker asks, or a draft already has accounts. */
export function dropCreateAllowlistOpen(
  accountCount: number,
  forcedOpen = false
): boolean {
  return forcedOpen || accountCount > 0;
}

/** Royalty pills wait — default 10% stays unless the maker asks or changed it. */
export function dropCreateRoyaltyOpen({
  royaltyBps,
  isCustomRoyalty,
  isSplit = false,
  forcedOpen = false,
}: {
  royaltyBps: number;
  isCustomRoyalty: boolean;
  isSplit?: boolean;
  forcedOpen?: boolean;
}): boolean {
  return (
    forcedOpen ||
    isCustomRoyalty ||
    isSplit ||
    royaltyBps !== DEFAULT_ROYALTY_BPS
  );
}

/** Facet chips wait — open when the maker asks, or a draft already picked some. */
export function dropCreateFacetsOpen(
  facets: readonly string[],
  forcedOpen = false
): boolean {
  return forcedOpen || facets.length > 0;
}

/** Add-toggle copy from the field label (Style → Add a style). */
export function dropCreateFacetsAction(fieldLabel: string): string {
  const word = fieldLabel.trim().toLowerCase();
  if (!word) return 'Add a category';
  if (word === 'occasion' || word === 'offer') return `Add an ${word}`;
  return `Add a ${word}`;
}
