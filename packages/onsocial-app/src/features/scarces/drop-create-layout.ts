import { DEFAULT_ROYALTY_BPS } from '@/features/scarces/scarce-royalty';
import {
  dropTemplateFromQuery,
  DROP_TEMPLATES,
  type DropTemplateId,
} from '@/features/scarces/drop-templates';
import { isPassMediumKind } from '@/features/scarces/ticket-pass-payload';
import {
  ticketEventPlaceLabel,
  ticketEventPlaceName,
} from '@/features/scarces/ticket-event-meta';
import { normalizePlaceSlug } from '@/lib/post-place';
import { POST_IMAGE_MAX_BYTES } from '@/lib/post-media';
import {
  DROP_AUDIO_MAX_BYTES,
  DROP_AUDIO_MAX_TRACKS,
} from '@/features/scarces/drop-audio';
import {
  DROP_WRITING_MAX_BYTES,
  DROP_WRITING_MAX_CHAPTERS,
} from '@/features/scarces/drop-writing';

export function dropCreateScreenTitle(studioOpen: boolean): string {
  return studioOpen ? 'Design your set' : 'New drop';
}

/** Description waits — open only when the maker asks, or when a draft already has one. */
export function dropCreateDescriptionOpen(description: string): boolean {
  return Boolean(description.trim());
}

/** Empty artwork/cover sits on the piece. Studio stay a launch card. Postcard is 3:2. */
export function dropCreatePiecePickerClass(
  kind: 'piece' | 'studio' | 'postcard' = 'piece'
): string {
  if (kind === 'studio') return 'drop-cover-picker drop-studio-launch';
  return kind === 'postcard'
    ? 'drop-cover-picker drop-create-piece is-postcard'
    : 'drop-cover-picker drop-create-piece';
}

/** Digits only, no leading zero, capped at `max` — supply cannot be typed as 0 or past the limit. */
export function dropCreateSupplyInput(raw: string, max: number): string {
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return '';
  return Number(digits) > max ? String(max) : digits;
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
type DropCreateAttachAction =
  | 'track'
  | 'tracks'
  | 'episode'
  | 'episodes'
  | 'chapter'
  | 'chapters'
  | 'file'
  | 'files'
  | 'pdf'
  | 'audio';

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
    case 'audio':
      return 'Add audio';
  }
}

/** The empty attach action after Review, in its own words. */
export function dropCreateAttachMissing(
  kind: Exclude<DropCreateAttachAction, 'pdf' | 'audio'>
): string {
  const noun = dropCreateAttachAction(kind).slice('Add '.length);
  return `${noun[0]!.toUpperCase()}${noun.slice(1)} required`;
}

/** Audio attach noun for a release format. */
export function dropCreateAudioAttachKind(
  format: string
): 'track' | 'tracks' | 'episodes' | 'chapters' {
  if (format === 'single') return 'track';
  if (format === 'podcast') return 'episodes';
  if (format === 'audiobook') return 'chapters';
  return 'tracks';
}

/** Empty attach line — the file you are about to add. Preview and reorder live on the list. */
type DropCreateAttachHintKind =
  | 'single'
  | 'album'
  | 'podcast'
  | 'audiobook'
  | 'issue'
  | 'book';

/** Upload caps are binary (`20 * 1024 * 1024`): "20 MB", "500 KB". */
export function dropCreateFileCap(bytes: number): string {
  const mib = 1024 * 1024;
  return bytes >= mib
    ? `${Math.round(bytes / mib)} MB`
    : `${Math.round(bytes / 1024)} KB`;
}

/** Postcard photo before the 3:2 crop — the minted JPEG stays well under the post cap. */
export const DROP_POSTCARD_SOURCE_MAX_BYTES = 20 * 1024 * 1024;

/** Largest single artwork / cover file the picker accepts for this template. */
export function dropCreateImageCapBytes(templateId: string): number {
  return templateId === 'postcard'
    ? DROP_POSTCARD_SOURCE_MAX_BYTES
    : POST_IMAGE_MAX_BYTES;
}

export function dropCreateAttachHint(
  kind: DropCreateAttachHintKind,
  limits: { maxTracks?: number; maxChapters?: number } = {}
): string {
  const track = dropCreateFileCap(DROP_AUDIO_MAX_BYTES);
  const maxTracks = limits.maxTracks ?? DROP_AUDIO_MAX_TRACKS;
  switch (kind) {
    case 'single':
      return `MP3, M4A, WAV, or similar · ≤${track}`;
    case 'album':
      return `2–${maxTracks} tracks · MP3, M4A, WAV, or similar · ≤${track} each`;
    case 'podcast':
      return `1–${maxTracks} episodes · ≤${track} each`;
    case 'audiobook':
      return `1–${maxTracks} chapters · ≤${track} each`;
    case 'issue':
      return 'Markdown, text, or PDF.';
    case 'book':
      return `2–${limits.maxChapters ?? DROP_WRITING_MAX_CHAPTERS} chapters · .md for reading · ≤${dropCreateFileCap(DROP_WRITING_MAX_BYTES)} each`;
  }
}

/**
 * Picked files that a refresh would lose. Uploaded pins resume, so a file
 * already covered by its pin does not count.
 */
export function dropCreateHasUnsavedFiles(input: {
  /** A cover picked this session that no pin covers yet. */
  image: boolean;
  trackCount: number;
  chapterCount: number;
  bookPdf: boolean;
  variationCount: number;
  pinnedMusic: boolean;
  pinnedClip: boolean;
  pinnedWriting: boolean;
  pinnedLargeSet: boolean;
}): boolean {
  if (input.image) return true;
  if (input.trackCount > 0 && !input.pinnedMusic && !input.pinnedClip) {
    return true;
  }
  if ((input.chapterCount > 0 || input.bookPdf) && !input.pinnedWriting) {
    return true;
  }
  return input.variationCount > 0 && !input.pinnedLargeSet;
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

/** Whole-number digits a price may have — under a billion NEAR. */
export const DROP_CREATE_PRICE_MAX_WHOLE_DIGITS = 9;

/** Typed price with extra whole digits refused. Decimals are the field's job. */
export function dropCreatePriceInput(value: string): string {
  const [whole = '', ...rest] = value.split('.');
  const capped = whole.slice(0, DROP_CREATE_PRICE_MAX_WHOLE_DIGITS);
  return rest.length > 0 ? `${capped}.${rest.join('')}` : capped;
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

/**
 * Leave prompt for fields the saved draft already keeps.
 * The link’s series prefill and the current kind’s starting rights stay quiet.
 */
export function dropCreateLeaveFieldsDirty(opts: {
  seriesName: string;
  seriesQuery: string;
  startTime: string;
  endTime: string;
  eventStarts: string;
  eventEnds: string;
  placeDraft: string;
  accessEnds: string;
  maxPerWallet: string;
  transferable: boolean;
  burnable: boolean;
  uncancellable: boolean;
  renewable: boolean;
  maxRedeemsInput: string;
  template: {
    id: string;
    kind: string | null;
    presets: {
      transferable: boolean;
      renewable: boolean;
      maxRedeems: string;
    } | null;
  };
}): boolean {
  if (opts.seriesName.trim() !== opts.seriesQuery.trim().slice(0, 48).trim()) {
    return true;
  }
  if (
    opts.startTime.trim() ||
    opts.endTime.trim() ||
    opts.eventStarts.trim() ||
    opts.eventEnds.trim() ||
    opts.placeDraft.trim() ||
    opts.accessEnds.trim() ||
    opts.maxPerWallet.trim()
  ) {
    return true;
  }
  const rights = dropCreateRightsFromTemplate(opts.template);
  if (opts.transferable !== rights.transferable) return true;
  if (opts.renewable !== rights.renewable) return true;
  if (opts.burnable !== DROP_CREATE_DEFAULT_BURNABLE) return true;
  if (opts.uncancellable !== DROP_CREATE_DEFAULT_UNCANCELLABLE) return true;
  return opts.maxRedeemsInput.trim() !== rights.maxRedeems.trim();
}

/** Postpone / renewals — Yes means you can push the end later. */
export function dropCreateRenewalsChoice(on: boolean): string {
  return on ? 'Yes' : 'No';
}

export type DropCreateExtraSheetId =
  | 'series'
  | 'facets'
  | 'royalty'
  | 'saleRules'
  | 'perWallet'
  | 'transferable'
  | 'renewals'
  | 'checkIns'
  | 'place'
  | 'burnable'
  | 'uncancellable';

/** Short row label — the value on the right is what they picked. */
export function dropCreateExtraRowLabel(
  kind: DropCreateExtraSheetId | 'allowlist' | 'perWallet' | 'transferable',
  opts: { isTicket?: boolean; facetLabel?: string } = {}
): string {
  switch (kind) {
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
      return opts.isTicket ? 'Postponeable' : 'Renewable';
    case 'checkIns':
      return DROP_CREATE_CHECK_INS_LABEL;
    case 'allowlist':
      return 'Allowlist';
    case 'place':
      return opts.isTicket ? 'Location' : 'Place';
    case 'burnable':
      return 'Burnable';
    case 'uncancellable':
      return 'Uncancellable';
  }
}

/** Pass check-ins stay at least 1. Blank or 0 snaps back on blur. */
export const DROP_CREATE_PASS_CHECK_INS_HINT = 'At least 1.';

/** Closed pass row. Blank and 0 still read as the committed 1 check-in. */
export function dropCreatePassCheckInsSummary(raw: string): string {
  return (
    dropCreateCheckInsCount(dropCreatePassMaxRedeemsCommit(raw)) ?? '1 check-in'
  );
}

/** Check-in field suffix — names what one count belongs to. */
export function dropCreateCheckInsSuffix(unitSingular: string): string {
  return `per ${unitSingular.trim() || 'edition'}`;
}

/**
 * Renewable only means something once there is an end to move: the event
 * end, a required access end, or an access end the creator set.
 */
export function dropCreateRenewalsApply(opts: {
  isTicket: boolean;
  requiresAccessEnd: boolean;
  accessEnds: string;
}): boolean {
  return (
    opts.isTicket || opts.requiresAccessEnd || opts.accessEnds.trim() !== ''
  );
}

/** One quiet line in the extra drawer — not a second InfoDrawer. Null when the controls already say it. */
export function dropCreateExtraHint(
  kind: Exclude<DropCreateExtraSheetId, 'facets' | 'royalty'> | 'access',
  opts: {
    isTicket?: boolean;
    /** Kind id — the Place hint names what a place means for it. */
    templateId?: string;
  } = {}
): string | null {
  switch (kind) {
    case 'series':
      return 'Group later drops under one name.';
    case 'saleRules':
    case 'perWallet':
      return null;
    case 'transferable':
      return 'No turns off resale and royalty.';
    case 'renewals':
      return opts.isTicket
        ? 'Yes lets you move the event end to a later time.'
        : 'Yes lets you move the access end later.';
    case 'checkIns':
      return DROP_CREATE_PASS_CHECK_INS_HINT;
    case 'place':
      if (opts.isTicket) return 'Where it happens — city, venue, or room.';
      if (opts.templateId === 'coupon') return 'Where to redeem.';
      if (opts.templateId === 'membership') return 'Where members use it.';
      if (opts.templateId === 'postcard') return "Where it's from.";
      return null;
    case 'access':
      return 'Access and sales end on this date.';
    case 'burnable':
      return 'Holders can destroy theirs, with no refund.';
    case 'uncancellable':
      return 'Yes means this drop can never be cancelled, so refunds never open.';
  }
}

export function dropCreateOptionalSummary(value: string): string {
  return value.trim() || 'None';
}

/** The place as the published drop names it. Null when it would not publish. */
export function dropCreatePlaceShown(value: string): string | null {
  const slug = normalizePlaceSlug(value);
  return ticketEventPlaceLabel(slug, ticketEventPlaceName(value, slug));
}

/**
 * Ticket location is required. Other places stay optional.
 * The row echoes what they typed; Review shows the published name.
 */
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
const DROP_CREATE_MAX_REDEEMS = 4_294_967_295;

export const DROP_CREATE_CHECK_INS_LABEL = 'Check-ins';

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

/** Closed-row check-in count. Blank and 0 stay unnamed. */
export function dropCreateCheckInsCount(raw: string): string | null {
  const count = dropCreateMaxRedeemsPayload(raw, false);
  if (count == null) return null;
  return count === 1 ? '1 check-in' : `${count} check-ins`;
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
 * A link to one kind opens that kind. Saved work of another kind waits behind
 * Resume, untouched until the creator types.
 */
export function dropCreateLinkSetsAside(
  templateQuery: string,
  savedTemplateId: string | null | undefined
): boolean {
  const linked = dropTemplateFromQuery(templateQuery);
  return Boolean(linked && savedTemplateId && savedTemplateId !== linked.id);
}

export function dropCreateSetAsideLabel(savedTemplateId: string): string {
  const saved =
    DROP_TEMPLATES.find((entry) => entry.id === savedTemplateId) ??
    DROP_TEMPLATES[0]!;
  return `You have an unfinished ${saved.helpTitle.toLowerCase()}.`;
}

/** Discard returns to the link’s kind, rights, and series. */
export function dropCreateDiscardSeed(
  templateQuery: string,
  seriesQuery = ''
): {
  templateId: DropTemplateId;
  transferable: boolean;
  renewable: boolean;
  maxRedeems: string;
  seriesName: string;
} {
  return {
    ...dropCreateSeed(templateQuery),
    seriesName: seriesQuery.trim().slice(0, 48),
  };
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

export const DROP_CREATE_HUB_MISSING = 'This hub no longer exists.';
export const DROP_CREATE_HUB_CLOSED =
  'This hub takes drops from approved creators only.';
export const DROP_CREATE_HUB_UNREACHABLE =
  'Could not reach this hub. Try Review again.';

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
  "Selling stops here; postponing won't move it.";

/** Earlier close on any drop whose sale is anchored to its access end. */
export function dropCreateAccessEarlierCloseHint(unit: string): string {
  return `Selling stops here; sold ${unit.trim() || 'editions'} last until access ends.`;
}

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

/** Close words shared by the Sale row and review. */
export function dropCreateSaleCloseShown(input: {
  isTicket: boolean;
  endTimeLabel: string;
  eventEndsLabel: string;
  accessAnchored?: boolean;
  accessEndsLabel?: string;
}): string {
  return dropCreateSaleCloseDisplay({
    isTicket: input.isTicket,
    endTimeLabel: input.endTimeLabel,
    eventEndsLabel: input.eventEndsLabel,
    accessAnchored: input.accessAnchored,
    accessEndsLabel: input.accessEndsLabel,
    emptyLabel: dropCreateSaleCloseEmptyLabel(
      input.isTicket ? 'event' : input.accessAnchored ? 'access' : 'none'
    ),
  });
}

/** Review sale line. Same close words as the Sale row. */
export function dropCreateSaleReviewSummary(input: {
  opensLabel: string;
  isTicket: boolean;
  endTimeLabel: string;
  eventEndsLabel: string;
  accessAnchored?: boolean;
  accessEndsLabel?: string;
}): string {
  return dropCreateSaleWindowSummary(
    input.opensLabel,
    dropCreateSaleCloseShown(input)
  );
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
const DROP_SET_REORDER_SLOP_PX = 8;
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

/** "1 edition", "3 editions". */
export function dropCreateUnitCount(
  count: number,
  unit: string,
  unitSingular: string
): string {
  return `${count.toLocaleString()} ${count === 1 ? unitSingular : unit}`;
}

export function dropCreatePerWalletSummary(
  maxPerWallet: string,
  unit: string,
  unitSingular: string
): string {
  const count = dropCreatePerWalletInput(maxPerWallet, null);
  return count
    ? dropCreateUnitCount(Number(count), unit, unitSingular)
    : 'No limit';
}

/** Scarces storage price: 10^19 yocto a byte, so 100,000 bytes a NEAR. */
const DROP_CREATE_BYTES_PER_NEAR = 100_000;
/**
 * Record fields, map keys, and indexes the metadata count leaves out.
 * Measured ~285 bytes plus the id again, ~510 on a creator's first drop;
 * the rest covers up to ten royalty recipients and a hub id.
 */
const DROP_CREATE_STORAGE_OVERHEAD_BYTES = 1_024;
/** One allowlist entry beyond its two ids (measured 49 with the key). */
const DROP_CREATE_ALLOWLIST_ENTRY_BYTES = 64;
const DROP_CREATE_MIN_STORAGE_CENTS = 5;

/**
 * NEAR to attach on create. Covers the bytes the drop writes, rounded up to
 * a cent; whatever the platform or a hub pays instead stays as storage credit.
 */
export function dropCreateStorageDepositNear(input: {
  metadataBytes: number;
  collectionId: string;
  allowlist: ReadonlyArray<{ account_id: string }>;
}): string {
  const allowlistBytes = input.allowlist.reduce(
    (sum, entry) =>
      sum +
      entry.account_id.length +
      input.collectionId.length +
      DROP_CREATE_ALLOWLIST_ENTRY_BYTES,
    0
  );
  const bytes =
    input.metadataBytes +
    input.collectionId.length +
    allowlistBytes +
    DROP_CREATE_STORAGE_OVERHEAD_BYTES;
  const cents = Math.ceil((bytes * 100) / DROP_CREATE_BYTES_PER_NEAR);
  return (Math.max(cents, DROP_CREATE_MIN_STORAGE_CENTS) / 100).toFixed(2);
}

export function dropCreateTransferableSummary(transferable: boolean): string {
  return transferable ? 'Yes' : 'No';
}

/** Burnable row — No is the product default (editions stay). */
export function dropCreateBurnableSummary(burnable: boolean): string {
  return burnable ? 'Yes' : 'No';
}

/** Uncancellable row — No keeps today's optional cancel and refund. */
export function dropCreateUncancellableSummary(uncancellable: boolean): string {
  return uncancellable ? 'Yes' : 'No';
}

/** Drop-page rights line. Same words as the create rows. */
export function dropRightsFacts({
  transferable,
  burnable,
  renewable,
  uncancellable = false,
  isTicket = false,
}: {
  transferable: boolean;
  burnable?: boolean | null;
  renewable: boolean;
  uncancellable?: boolean | null;
  isTicket?: boolean;
}): string[] {
  return [
    transferable ? 'Transferable' : 'Not transferable',
    burnable === true ? 'Burnable' : burnable === false ? 'Not burnable' : null,
    renewable ? (isTicket ? 'Postponeable' : 'Renewable') : null,
    uncancellable ? 'Uncancellable' : 'Cancellable',
  ].filter((part): part is string => part != null);
}

export const DROP_CREATE_DEFAULT_BURNABLE = false;
export const DROP_CREATE_DEFAULT_UNCANCELLABLE = false;

/**
 * `metadata_template.extra` medium stamp.
 * Audio writes `audioFormat`. An Art or Postcard clip writes `playable`
 * and keeps `kind` — never rewritten to `audio`.
 */
export function dropCreateMediumExtra(opts: {
  kind: string | null | undefined;
  audioFormat?: string | null;
  playable?: ReadonlyArray<{
    cid: string;
    mime: string;
    title?: string;
    lyricsCid?: string;
  }> | null;
}): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  const kind = opts.kind?.trim();
  if (kind) extra.kind = kind;
  const audioFormat = opts.audioFormat?.trim();
  if (audioFormat) extra.audioFormat = audioFormat;
  if (opts.playable && opts.playable.length > 0) {
    extra.playable = opts.playable;
  }
  return extra;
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

/** Royalty pills wait — default 10% stays unless the maker asks or changed it. */
export function dropCreateRoyaltyOpen({
  royaltyBps,
  isCustomRoyalty,
  isSplit = false,
}: {
  royaltyBps: number;
  isCustomRoyalty: boolean;
  isSplit?: boolean;
}): boolean {
  return isCustomRoyalty || isSplit || royaltyBps !== DEFAULT_ROYALTY_BPS;
}
