'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type FormEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import { useDropPlaceOpen } from '@/features/scarces/drop-place-open';
import { seedCollectionViewFromPeek } from '@/features/scarces/collection-page-view';
import './drop-create-spacing.css';
import {
  AmountField,
  DiscardConfirmSheet,
  Divider,
  InfoDrawer,
  OsSheetAction,
  OsSheetActions,
  OsIconAction,
  OsAppChromeToolbarRail,
  QuestionMarkCircleFillIcon,
  SuffixField,
  osFieldBorderedClassName,
  useUnloadGuard,
} from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsHeaderBack } from '@/components/app/os-header-back';
import { closeTopDrawer } from '@/lib/drawer-back';
import {
  CreateDisclosure,
  CreateRevealPanel,
} from '@/components/create/create-disclosure';
import { OsChipRail } from '@/components/os/os-chip-rail';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useRegisterImmersiveChromeQuiet } from '@/contexts/dock-chrome-context';
import {
  noteCreatePageLeave,
  useDirtyHistoryGuard,
} from '@/hooks/use-dirty-history-guard';
import { useDockAutoHide } from '@/hooks/use-dock-auto-hide';
import { scrollMobileFieldIntoView } from '@/hooks/use-mobile-field-focus-scroll';
import { markSheetInitialField } from '@/lib/hold-drawer-still';
import {
  keyboardLiftCssVars,
  useVisualViewportSheetMetrics,
} from '@/hooks/use-visual-viewport-sheet';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useWalletNearBalance } from '@/hooks/use-wallet-near-balance';
import { scarceBuyAfford } from '@/features/scarces/scarce-buy-afford';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import { createAppOnSocialClient } from '@/lib/create-app-onsocial-client';
import {
  CollectionAllowlistSheet,
  type AllowlistEntry,
} from '@/features/scarces/collection-allowlist-manager';
import { DropArtworkPreview } from '@/features/scarces/drop-artwork-preview';
import { DropVariationSetManager } from '@/features/scarces/drop-variation-set-manager';
import { reorderByInsert } from '@/features/scarces/drop-track-order';
import {
  DropCoverCollagePicker,
  emptyCollageSelection,
  type DropCoverCollageSelection,
} from '@/features/scarces/drop-cover-collage-picker';
import {
  buildCollectionId,
  dropIdStemFromTitle,
  isDropIdTakenError,
  randomDropIdSuffix,
  slugifyDropStem,
} from '@/features/scarces/drop-collection-id';
import { resolveScarceMediaUrl } from '@/features/market/market-listings';
import {
  collageFetchUrl,
  sampleCollageSeats,
  type CollageSeatImage,
} from '@/lib/variation-cover-collage';
import {
  DROP_AUDIO_MAX_BYTES,
  DROP_AUDIO_MAX_TRACKS,
  MUSIC_RELEASE_FORMATS,
  audioPartNoun,
  audioPartTitle,
  audioReleaseFormatLabel,
  isDropAudioMime,
  isMultiTrackAudioFormat,
  musicTracksInvalidMessage,
  musicTracksValid,
  normalizeTrackLyrics,
  playableFromPinnedFiles,
  sha256BlobBase64,
  type MusicReleaseFormat,
  type ScarcePlayableRef,
} from '@/features/scarces/drop-audio';
import { DropTrackPreviewList } from '@/features/scarces/drop-track-preview-list';
import { trackLyricsFiles } from '@/features/scarces/track-lyrics';
import {
  DROP_WRITING_MAX_BYTES,
  DROP_WRITING_MAX_CHAPTERS,
  DROP_WRITING_PDF_MAX_BYTES,
  bookPdfRefFromPinnedFile,
  buildWritingManifest,
  chaptersFromPinnedFiles,
  dropWritingMaxBytes,
  isDropWritingChapterMime,
  isWritingPdfMime,
  writingChaptersValid,
  type WritingReleaseFormat,
} from '@/features/scarces/drop-writing';
import { DropChapterPreviewList } from '@/features/scarces/drop-chapter-preview-list';
import { DropFacetsEditor } from '@/features/scarces/drop-facets-editor';
import {
  dropFacetFieldLabel,
  dropFacetLabel,
  dropFacetsExtraFields,
  dropFacetsLabel,
  ensureGenerativeFacet,
  normalizeDropFacetMedium,
  normalizeDropFacets,
  withoutGenerativeFacet,
} from '@/features/scarces/drop-facets';
import {
  DROP_TEMPLATES,
  dropTemplateAllowsAccessEnd,
  dropTemplateAllowsOptionalAudio,
  type DropTemplate,
  type DropTemplateId,
} from '@/features/scarces/drop-templates';
import { buildVariationSetZip } from '@/features/scarces/variation-set-zip';
import {
  collectionMetadataBytes,
  MAX_COLLECTION_METADATA_BYTES,
  withCollectionProvenance,
  type GenerativeLayerSpec,
} from '@onsocial/sdk';
import {
  GenerativeDropBuilder,
  GenerativePollPaused,
  type BuilderDesignSummary,
  type GeneratedSet,
  type GenerativeBuilderHandle,
} from '@/features/scarces/generative-drop-builder';
import {
  formatGenerativeRarityLines,
  type GenerativeRarity,
} from '@/features/scarces/generative-set';
import { GenerativeStudioHelpDrawer } from '@/features/scarces/generative-studio-help-drawer';
import { canCreateInApp, fetchAppOrThrow } from '@/features/scarces/apps-data';
import {
  clearDropPinDraft,
  clearDropPinDraftIfKind,
  clipPinFingerprint,
  dropPinDraftTemplateId,
  dropPinSyncStep,
  largeSetPinFingerprint,
  loadDropPinDraft,
  musicPinFingerprint,
  pinFileOnce,
  pinFilesOnce,
  pinOptionalFilesOnce,
  saveDropPinDraft,
  writingPinFingerprint,
  type DropFilePinCache,
  type DropPinDraft,
  type DropPinDraftKind,
  type PinnedClipDraft,
  type PinnedLargeSetDraft,
  type PinnedMusicDraft,
  type PinnedWritingDraft,
} from '@/features/scarces/drop-pin-draft';
import {
  clearDropFormDraft,
  loadDropFormDraft,
  paintedDraftRest,
  saveDropFormDraft,
  type DropArtMode,
  type DropFormDraft,
  type DropVariationExt,
  type DropVariationSource,
} from '@/features/scarces/drop-form-draft';
import {
  dropCreateAllowlistSummary,
  dropCreateAttachAction,
  dropCreateAttachHint,
  dropCreateAttachMissing,
  dropCreateAudioAttachKind,
  dropCreateDescriptionOpen,
  dropCreateDealDraftDirty,
  dropCreateHasUnsavedFiles,
  dropCreateDealShowsSupplyField,
  dropCreateSupplyInput,
  dropCreatePriceDecimals,
  dropCreatePriceFields,
  dropCreatePriceInput,
  dropCreatePriceSummary,
  type DropPriceUnit,
  dropCreateDesignDraftDirty,
  dropCreateLeaveFieldsDirty,
  dropCreateMoreToggle,
  dropCreateRoyaltyDraftDirty,
  dropCreateSetDealCount,
  dropCreateSetDealLabel,
  dropCreateExtraRowLabel,
  dropCreateFacetsSummary,
  dropCreateOptionalSummary,
  dropCreatePlaceShown,
  dropCreatePlaceSummary,
  dropCreateExtraHint,
  dropCreateFileCap,
  dropCreatePerWalletInput,
  dropCreatePerWalletSummary,
  dropCreateImageCapBytes,
  dropCreatePiecePickerClass,
  dropCreateStorageDepositNear,
  dropCreateUnitCount,
  dropCreateRenewalsApply,
  dropCreateRenewalsChoice,
  dropCreateRoyaltySummary,
  DROP_CREATE_ALLOWLIST_OPEN_HINT,
  DROP_CREATE_EARLIER_SALE_CLOSE_HINT,
  DROP_CREATE_HUB_CLOSED,
  DROP_CREATE_HUB_MISSING,
  DROP_CREATE_HUB_UNREACHABLE,
  DROP_CREATE_OPENS_REQUIRED,
  dropCreateAccessEarlierCloseHint,
  dropCreateAccessSaleWindow,
  dropCreateEarlierSaleCloseStays,
  dropCreateAllowlistNeedsSaleOpen,
  dropCreateSaleWindowSummary,
  dropCreateSaleCloseShown,
  dropCreateSaleReviewSummary,
  dropCreateSaleCloseEmptyLabel,
  dropCreateTicketSaleWindow,
  dropCreateMediumExtra,
  dropCreateScreenTitle,
  dropCreateTransferableSummary,
  dropCreateBurnableSummary,
  dropCreateCancellableSummary,
  DROP_CREATE_CHECK_INS_LABEL,
  DROP_CREATE_DEFAULT_BURNABLE,
  DROP_CREATE_DEFAULT_UNCANCELLABLE,
  dropCreateCheckInsCount,
  dropCreateCheckInsSuffix,
  dropCreatePassCheckInsSummary,
  dropCreateDraftMaxRedeems,
  dropCreateMaxRedeemsDraft,
  dropCreateMaxRedeemsPayload,
  dropCreatePassMaxRedeemsCommit,
  dropCreateRightsFromTemplate,
  dropCreateDiscardSeed,
  dropCreateLinkSetsAside,
  dropCreateSeed,
  dropCreateSetAsideLabel,
  type DropCreateExtraSheetId,
} from '@/features/scarces/drop-create-layout';
import {
  DropCreateChoice,
  DropCreateExtraList,
  DropCreateExtraRow,
  DropCreateOptions,
  DropScheduleCell,
} from '@/features/scarces/drop-create-extra-row';
import { DropCreateExtraSheet } from '@/features/scarces/drop-create-extra-sheet';
import {
  DropStartConfirmSheet,
  type DropStartConfirmPhase,
  type DropStartSummaryRow,
} from '@/features/scarces/drop-start-confirm-sheet';
import {
  DropSaleWindowSheet,
  formatScheduleLabel,
  localDateTimeToMs,
  localDateTimeToNs,
  saleWindowPastError,
  type SaleWindowField,
} from '@/features/scarces/drop-sale-window-sheet';
import { ticketEventExtraFields } from '@/features/scarces/ticket-event-meta';
import { eventScheduleLine } from '@/features/scarces/ticket-event-facts';
import { isPassMediumKind } from '@/features/scarces/ticket-pass-payload';
import { SHEET_Z } from '@/lib/sheet-z';
import { prefersReducedMotion } from '@/lib/app-smooth-scroll';
import { normalizePlaceSlug } from '@/lib/post-place';
import {
  buildRoyaltyMap,
  DEFAULT_ROYALTY_BPS,
  defaultRoyaltyShares,
  formatRoyaltyPercent,
  hubRoyaltyMergeError,
  parseCustomRoyaltyBps,
  totalRoyaltyBps,
  validateRoyaltyShares,
  type RoyaltySplitShare,
} from '@/features/scarces/scarce-royalty';
import { ScarceRoyaltyField } from '@/features/scarces/scarce-royalty-field';
import { finalizeAmountInput } from '@/lib/amount-input';
import { nearToYocto } from '@/lib/app-near-rpc';
import { collectionPath, dropCreateBackHref } from '@/lib/app-routes';
import { DROP_STUDIO_PAGE_CLASS } from '@/lib/os-chrome-page';
import { DROP_CREATE_FORM_CLASS } from '@/lib/os-create-page';
import { OsChipAction } from '@/lib/os-chip-action';
import { isPostImageMime, POST_IMAGE_MAX_BYTES } from '@/lib/post-media';
import {
  MEDIA_FRAME_PAN_CENTER,
  type MediaFramePan,
} from '@/lib/media-frame-pan';
import {
  COVER_JPEG_POSTCARD,
  prepareCoverJpeg,
} from '@/lib/prepare-cover-jpeg';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import {
  formatTxActionError,
  isWalletUserCancellation,
} from '@/lib/wallet-errors';

const MIN_SUPPLY = 1;
/** Below the contract's 100,000 on purpose — the same ceiling as a variation set. */
const MAX_SUPPLY = 10_000;
const MIN_VARIATIONS = 2;
/**
 * Direct-attach ceiling: sets up to this size ride along with the create
 * request and get the tap-to-pick cover grid. Bigger sets are zipped in the
 * browser, pinned via the gateway, and created by CID.
 */
const MAX_VARIATIONS = 50;
/** Client pinning path ceiling — matches the gateway archive cap. */
const MAX_SET_PIECES = 10_000;
/** Keep the in-browser zip from exhausting memory on huge selections. */
const MAX_SET_TOTAL_BYTES = 400 * 1024 * 1024;
/** Object URLs created for a large set — enough to preview, not the DOM. */
const LARGE_SET_PREVIEW_LIMIT = 24;
const DROP_TITLE_MIN = 2;
const MAX_TITLE = 80;
const MAX_DESCRIPTION = 1000;

const MUSIC_FORMAT_OPTIONS = MUSIC_RELEASE_FORMATS.map((value) => ({
  value,
  label: audioReleaseFormatLabel(value),
}));

const WRITING_FORMAT_OPTIONS: ReadonlyArray<{
  value: WritingReleaseFormat;
  label: string;
}> = [
  { value: 'issue', label: 'Issue' },
  { value: 'book', label: 'Book' },
];

const ART_MODE_OPTIONS: ReadonlyArray<{ value: DropArtMode; label: string }> = [
  { value: 'single', label: 'One artwork' },
  { value: 'variations', label: 'Set of variations' },
];

const SET_SOURCE_OPTIONS: ReadonlyArray<{
  value: DropVariationSource;
  label: string;
}> = [
  { value: 'upload', label: 'Upload images' },
  { value: 'generate', label: 'Generate layers' },
];

const MINT_ORDER_OPTIONS = [
  { value: 'random', label: 'Random' },
  { value: 'order', label: 'In order' },
] as const;

/** A form mistake, shown at the section that fixes it. */
type DropCreateFieldError = {
  field:
    | 'media'
    | 'bookPdf'
    | 'title'
    | 'description'
    | 'event'
    | 'access'
    | 'royalty'
    | 'sale';
  message: string;
};

/** Loose CID shape check — base58 / base32 CIDs are ≥32 alphanumerics. */
function looksLikeCid(value: string): boolean {
  return /^[A-Za-z0-9]{32,}$/.test(value);
}

/**
 * A finished upload and the files it was made from. `cover` is the picked
 * cover it carries; a resumed pin has none on screen.
 */
type HeldPin<T> = { pinned: T; fingerprint: string; cover?: File };

/** Hub link lookup. Unknown when the chain could not be read. */
type HubCheck =
  | { status: 'missing' }
  | { status: 'unknown' }
  | {
      status: 'found';
      allowed: boolean | null;
      royalty: Record<string, number> | null;
    };

/** Line that replaces the kind tagline when the hub refuses this creator. */
function hubBlockedLine(hub: HubCheck): string | null {
  if (hub.status === 'missing') return DROP_CREATE_HUB_MISSING;
  if (hub.status === 'found' && hub.allowed === false) {
    return DROP_CREATE_HUB_CLOSED;
  }
  return null;
}

/** A pin counts until the files on screen stop matching it. No files is a resumed pin. */
function heldPinFor<T>(
  held: HeldPin<T> | null,
  print: string | null
): T | null {
  if (!held) return null;
  return print == null || print === held.fingerprint ? held.pinned : null;
}

/** Saved draft as screen values — the server's first frame and the client restore. */
function draftScreen(draft: DropFormDraft, seriesQuery: string) {
  const storedCid = draft.variationsCid.trim();
  const setReady = looksLikeCid(storedCid);
  const dropsStaleCid = draft.variationSource === 'generate' && !setReady;
  return {
    ...draft,
    seriesName: draft.seriesName.trim()
      ? draft.seriesName
      : seriesQuery.slice(0, 48),
    priceInput: dropCreatePriceInput(draft.priceInput),
    priceUnit: draft.priceUnit === 'usd' ? 'usd' : ('near' as DropPriceUnit),
    descriptionOpen: dropCreateDescriptionOpen(draft.description),
    maxRedeemsInput: dropCreateDraftMaxRedeems(
      draft.templateId,
      draft.maxRedeemsInput
    ),
    variationsCid: dropsStaleCid ? '' : draft.variationsCid,
    traitsCid: dropsStaleCid ? '' : draft.traitsCid,
    generatedRarity: setReady ? (draft.generativeRarity ?? null) : null,
  };
}

/** Stand-ins at real CID / hash length, so a size check before upload counts the published bytes. */
const PLACEHOLDER_CID = `b${'a'.repeat(58)}`;
const PLACEHOLDER_HASH = `${'A'.repeat(43)}=`;

/** Token `extra` for create — the same object Review measures and publish sends. */
function dropCreateExtra(input: {
  kind: string | null;
  audioFormat: MusicReleaseFormat | null;
  playable: ReadonlyArray<ScarcePlayableRef> | null | undefined;
  writing: {
    writingFormat: WritingReleaseFormat;
    writingManifest: string;
    chapterCount: number;
  } | null;
  isTicket: boolean;
  eventStartsMs: number | undefined;
  eventEndsMs: number | undefined;
  place: string;
  facets: string[];
  facetMedium: ReturnType<typeof normalizeDropFacetMedium>;
}): Record<string, unknown> {
  return {
    ...dropCreateMediumExtra({
      kind: input.kind,
      audioFormat: input.audioFormat,
      playable: input.playable,
    }),
    ...(input.writing ?? {}),
    ...ticketEventExtraFields(
      input.isTicket
        ? {
            eventStartsAtMs: input.eventStartsMs,
            eventEndsAtMs: input.eventEndsMs,
            place: input.place,
          }
        : { place: input.place }
    ),
    ...dropFacetsExtraFields(input.facets, input.facetMedium),
  };
}

/** Collection `metadata` for create — the same object Review measures and publish sends. */
function dropCollectionMetadata(input: {
  seriesName: string;
  /** Set cover seat, or null when the drop is not a set. */
  coverSeat: number | null;
  coverUrl: string | null;
  collage: DropCoverCollageSelection;
}): Record<string, unknown> | null {
  const series = input.seriesName.trim();
  const cover =
    input.coverSeat != null
      ? {
          seat: input.coverSeat,
          ...(input.coverUrl ? { url: input.coverUrl } : {}),
          ...(input.collage.blob
            ? {
                style: input.collage.style,
                label: input.collage.showLabel,
                showTitle: input.collage.showTitle,
                paper: input.collage.paper,
                font: input.collage.font,
              }
            : {}),
        }
      : null;
  if (!series && !cover) return null;
  return {
    ...(series
      ? { series: { id: slugifyDropStem(series), title: series } }
      : {}),
    ...(cover ? { cover } : {}),
  };
}

function fieldId(name: string) {
  return `drop-create-${name}`;
}

function isFormFieldTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** Earlier datetime-local bound, when either side is set. */
function earlierScheduleBound(a: string, b: string): string | undefined {
  const left = a.trim();
  const right = b.trim();
  if (!left) return right || undefined;
  if (!right) return left;
  return left < right ? left : right;
}

export function CreateDropPanel({
  app = '',
  series = '',
  template: templateProp = '',
  initialDraft = null,
  signedInHint = true,
}: {
  app?: string;
  series?: string;
  template?: string;
  /** Saved draft the server already painted for the hinted account. */
  initialDraft?: DropFormDraft | null;
  /** The wallet hint cookie names an account, so the first frame says Review. */
  signedInHint?: boolean;
} = {}) {
  const router = useRouter();
  const openDrop = useDropPlaceOpen();
  const appId = app.trim();
  const seriesQuery = series.trim();
  const { accountId, isConnected, isLoading, connect, getSigningWallet } =
    useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const templateQuery = templateProp.trim();
  const [seed] = useState(() => dropCreateSeed(templateQuery));
  const linkSetsAsidePainted = dropCreateLinkSetsAside(
    templateQuery,
    initialDraft?.templateId
  );
  const [painted] = useState(() =>
    initialDraft && !linkSetsAsidePainted
      ? draftScreen(initialDraft, seriesQuery)
      : null
  );
  /** Cleared once the wallet confirms (or rejects) the painted account. */
  const paintedDraftRef = useRef(linkSetsAsidePainted ? null : initialDraft);
  /** Saved work a link to another kind held back; Resume brings it in. */
  const [setAside, setSetAside] = useState<{
    form: DropFormDraft | null;
    pin: DropPinDraft | null;
  } | null>(() =>
    linkSetsAsidePainted && initialDraft
      ? { form: initialDraft, pin: null }
      : null
  );
  const [templateId, setTemplateId] = useState<DropTemplateId>(
    painted?.templateId ?? seed.templateId
  );
  const [title, setTitle] = useState(painted?.title ?? '');
  /** Fixed for this form session — keeps the generated drop ID stable. */
  const [idSuffix, setIdSuffix] = useState(
    () => painted?.idSuffix ?? randomDropIdSuffix()
  );
  const [description, setDescription] = useState(painted?.description ?? '');
  const [supplyInput, setSupplyInput] = useState(painted?.supplyInput ?? '');
  const [priceInput, setPriceInput] = useState(painted?.priceInput ?? '');
  const [priceUnit, setPriceUnit] = useState<DropPriceUnit>(
    painted?.priceUnit ?? 'near'
  );
  const [startTime, setStartTime] = useState(painted?.startTime ?? '');
  const [endTime, setEndTime] = useState(painted?.endTime ?? '');
  const [eventStarts, setEventStarts] = useState(painted?.eventStarts ?? '');
  const [eventEnds, setEventEnds] = useState(painted?.eventEnds ?? '');
  const [placeDraft, setPlaceDraft] = useState(painted?.placeDraft ?? '');
  const [accessEndsInput, setAccessEnds] = useState(painted?.accessEnds ?? '');
  const [scheduleField, setScheduleField] = useState<SaleWindowField | null>(
    null
  );
  const [maxPerWallet, setMaxPerWallet] = useState(painted?.maxPerWallet ?? '');
  const [royaltyBps, setRoyaltyBps] = useState(
    painted?.royaltyBps ?? DEFAULT_ROYALTY_BPS
  );
  const [isCustomRoyalty, setIsCustomRoyalty] = useState(
    painted?.isCustomRoyalty ?? false
  );
  const [customRoyaltyInput, setCustomRoyaltyInput] = useState(
    painted?.customRoyaltyInput ?? ''
  );
  const [royaltyShares, setRoyaltyShares] = useState<RoyaltySplitShare[]>(
    painted?.royaltyShares ?? []
  );
  const [transferable, setTransferable] = useState(
    painted?.transferable ?? seed.transferable
  );
  const [burnable, setBurnable] = useState(
    painted?.burnable ?? DROP_CREATE_DEFAULT_BURNABLE
  );
  const [uncancellable, setUncancellable] = useState(
    painted?.uncancellable ?? DROP_CREATE_DEFAULT_UNCANCELLABLE
  );
  const [renewable, setRenewable] = useState(
    painted?.renewable ?? seed.renewable
  );
  const [maxRedeemsInput, setMaxRedeemsInput] = useState(
    painted?.maxRedeemsInput ?? seed.maxRedeems
  );
  const [draftAllowlist, setDraftAllowlist] = useState<AllowlistEntry[]>(
    painted?.draftAllowlist ?? []
  );
  const [allowlistSheetOpen, setAllowlistSheetOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(
    painted?.showAdvanced ?? false
  );
  const [descriptionOpen, setDescriptionOpen] = useState(
    painted?.descriptionOpen ?? false
  );
  const [extraSheet, setExtraSheet] = useState<DropCreateExtraSheetId | null>(
    null
  );
  /** Bumps on every open so the same sheet can reopen while it is still closing. */
  const [extraSheetOpenSeq, setExtraSheetOpenSeq] = useState(0);
  const openExtraSheet = useCallback((id: DropCreateExtraSheetId) => {
    setExtraSheetOpenSeq((seq) => seq + 1);
    setExtraSheet(id);
  }, []);
  /** Set on the DOM once the client owns the form — no render for a test hook. */
  const formRef = useRef<HTMLFormElement | null>(null);
  const markFormReady = useCallback((form: HTMLFormElement | null) => {
    formRef.current = form;
    form?.setAttribute('data-drop-create-ready', '');
  }, []);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const [discardDraftOpen, setDiscardDraftOpen] = useState(false);
  /** Hub default royalty the contract adds on publish. */
  const [hubRoyalty, setHubRoyalty] = useState<Record<string, number> | null>(
    null
  );
  /** The hub link refuses this drop before anything is filled in. */
  const [hubBlocked, setHubBlocked] = useState<string | null>(null);
  /** Storage NEAR Review sized for this drop. */
  const [depositNear, setDepositNear] = useState<string | null>(null);
  const [artMode, setArtMode] = useState<DropArtMode>(
    painted?.artMode ?? 'single'
  );
  const [musicFormat, setMusicFormat] = useState<MusicReleaseFormat>(
    painted?.musicFormat ?? 'single'
  );
  const [trackFiles, setTrackFiles] = useState<File[]>([]);
  /** Parallel to `trackFiles` — optional lyrics draft per track. */
  const [trackLyrics, setTrackLyrics] = useState<string[]>([]);
  const [writingFormat, setWritingFormat] = useState<WritingReleaseFormat>(
    painted?.writingFormat ?? 'issue'
  );
  const [facets, setFacets] = useState<string[]>(painted?.facets ?? []);
  const [chapterFiles, setChapterFiles] = useState<File[]>([]);
  const [bookPdfFile, setBookPdfFile] = useState<File | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [postcardPan, setPostcardPan] = useState<MediaFramePan>(
    MEDIA_FRAME_PAN_CENTER
  );
  /** 3:2 crop baked at review — the file the wallet step mints. */
  const postcardImageRef = useRef<File | null>(null);
  const [variationFiles, setVariationFiles] = useState<File[]>([]);
  const [variationPreviews, setVariationPreviews] = useState<string[]>([]);
  const [variationSource, setVariationSource] = useState<DropVariationSource>(
    painted?.variationSource ?? 'upload'
  );
  const [variationsCid, setVariationsCid] = useState(
    painted?.variationsCid ?? ''
  );
  const [variationsExt, setVariationsExt] = useState<DropVariationExt>(
    painted?.variationsExt ?? 'png'
  );
  /** 1-based piece number shown as the drop's cover in the market. */
  const [coverSeatInput, setCoverSeatInput] = useState(
    painted?.coverSeatInput ?? '1'
  );
  const [collage, setCollage] = useState<DropCoverCollageSelection>(() =>
    emptyCollageSelection()
  );
  const [traitsCid, setTraitsCid] = useState(painted?.traitsCid ?? '');
  const [randomAssign, setRandomAssign] = useState(
    painted?.randomAssign ?? true
  );
  const [generatedPreviews, setGeneratedPreviews] = useState<string[]>([]);
  const [generatedRarity, setGeneratedRarity] =
    useState<GenerativeRarity | null>(painted?.generatedRarity ?? null);
  /** Server generate job — persisted so a refresh can resume polling. */
  const [generateJobId, setGenerateJobId] = useState<string | null>(null);
  /** Full-screen layer studio step — the builder stays mounted underneath. */
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioHelpOpen, setStudioHelpOpen] = useState(false);
  const [design, setDesign] = useState<BuilderDesignSummary | null>(null);
  const builderRef = useRef<GenerativeBuilderHandle>(null);
  const studioPageRef = useRef<HTMLDivElement>(null);
  const studioOpenerRef = useRef<HTMLElement | null>(null);
  const studioWasOpenRef = useRef(studioOpen);
  const [seriesName, setSeriesName] = useState(
    () => painted?.seriesName ?? seriesQuery.slice(0, 48)
  );
  const [pending, setPending] = useState(false);
  /** What the busy Review button and the uploading sheet say right now. */
  const [progressLabel, setProgressLabel] = useState('');
  /**
   * Heavy pins finished — next submit only opens the wallet. A second click
   * keeps the user gesture so the approve sheet actually pops.
   */
  const [heldMusic, setHeldMusic] = useState<HeldPin<PinnedMusicDraft> | null>(
    null
  );
  /** Optional clip on Art / Postcard. Does not change `kind` or `audioFormat`. */
  const [heldClip, setHeldClip] = useState<HeldPin<
    PinnedClipDraft['playable']
  > | null>(null);
  const [heldWriting, setHeldWriting] =
    useState<HeldPin<PinnedWritingDraft> | null>(null);
  const [heldLargeSet, setHeldLargeSet] =
    useState<HeldPin<PinnedLargeSetDraft> | null>(null);
  const [error, setError] = useState<DropCreateFieldError | null>(null);
  /** Kind a Review tap was made on; missing fields mark red only then. */
  const [reviewTriedKind, setReviewTriedKind] = useState<string | null>(null);
  const [reviewAttempt, setReviewAttempt] = useState(0);
  const lastReviewAttemptRef = useRef(0);
  const clearErrorFor = useCallback(
    (...fields: DropCreateFieldError['field'][]) => {
      setError((prev) => (prev && fields.includes(prev.field) ? null : prev));
    },
    []
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmPhase, setConfirmPhase] =
    useState<DropStartConfirmPhase>('review');
  const pinHydratedRef = useRef(false);
  const formHydratedRef = useRef(false);
  const skipFormSaveRef = useRef(true);
  /** Debounced draft write still waiting; Keep draft runs it before leaving. */
  const pendingFormSaveRef = useRef<(() => void) | null>(null);
  /** Last committed `hasDiscardableDraft`, so the draft restore never overwrites typing. */
  const formDirtyRef = useRef(false);
  /** Signed-out reset runs once the wallet settles, not again on later renders. */
  const signedOutResetRef = useRef(false);
  const prevAccountIdRef = useRef<string | null | undefined>(undefined);
  const startInFlightRef = useRef(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const filePinCacheRef = useRef<DropFilePinCache>(new WeakMap());
  const imageInputRef = useRef<HTMLInputElement>(null);
  const tracksInputRef = useRef<HTMLInputElement>(null);
  const chaptersInputRef = useRef<HTMLInputElement>(null);
  const bookPdfInputRef = useRef<HTMLInputElement>(null);
  const variationsInputRef = useRef<HTMLInputElement>(null);
  /** Replace wipes the set; append adds to the end (same format). */
  const variationPickModeRef = useRef<'replace' | 'append'>('replace');
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const toolbarHidden = useDockAutoHide(false, scrollRootRef);
  useRegisterImmersiveChromeQuiet(true);
  const [formFieldFocused, setFormFieldFocused] = useState(false);
  const formKeyboardActive = formFieldFocused && !studioOpen;
  const formViewport = useVisualViewportSheetMetrics(formKeyboardActive);
  const formKeyboardOpen =
    formKeyboardActive && formViewport.isMobile && formViewport.lift > 0;

  const handleFormFocusCapture = useCallback(
    (event: FocusEvent<HTMLFormElement>) => {
      if (!isFormFieldTarget(event.target)) return;
      setFormFieldFocused(true);
      scrollMobileFieldIntoView(event.target);
    },
    []
  );

  const handleFormBlurCapture = useCallback(
    (event: FocusEvent<HTMLFormElement>) => {
      const next = event.relatedTarget;
      const form = event.currentTarget;
      if (
        next instanceof Node &&
        form.contains(next) &&
        isFormFieldTarget(next)
      ) {
        return;
      }
      setFormFieldFocused(false);
    },
    []
  );

  const screenStyle = useMemo(
    () => keyboardLiftCssVars(formKeyboardOpen, formViewport.lift),
    [formKeyboardOpen, formViewport.lift]
  );

  const clearPins = useCallback(() => {
    setHeldMusic(null);
    setHeldClip(null);
    setHeldWriting(null);
    setHeldLargeSet(null);
    setGenerateJobId(null);
    clearDropPinDraft();
  }, []);

  /** Drop upload media so collage / supply cannot leak onto Generate. */
  const clearUploadSetMedia = useCallback(() => {
    setVariationFiles([]);
    setVariationPreviews((prev) => {
      prev.forEach((url) => URL.revokeObjectURL(url));
      return [];
    });
    setHeldLargeSet(null);
    clearDropPinDraftIfKind(accountId, 'large-set');
    setCoverSeatInput('1');
    setCollage(emptyCollageSelection());
    setRandomAssign(true);
    setSupplyInput('');
  }, [accountId]);

  /** Drop generate / pin media so Upload starts empty. */
  const clearGenerateSetMedia = useCallback(() => {
    setVariationsCid('');
    setTraitsCid('');
    setVariationsExt('png');
    setGeneratedRarity(null);
    setGeneratedPreviews((prev) => {
      prev.forEach((url) => URL.revokeObjectURL(url));
      return [];
    });
    setGenerateJobId(null);
    clearDropPinDraftIfKind(accountId, 'generate-job');
    setStudioOpen(false);
    setDesign(null);
    builderRef.current?.reset();
    setCoverSeatInput('1');
    setCollage(emptyCollageSelection());
    setSupplyInput('');
    setFacets((prev) => withoutGenerativeFacet(prev));
  }, [accountId]);

  const clearSingleArtMedia = useCallback(() => {
    setImageFile(null);
    setImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPostcardPan(MEDIA_FRAME_PAN_CENTER);
  }, []);

  /**
   * Upload ↔ Generate radio — clear the inactive path. No-op when the
   * choice already matches.
   */
  const selectVariationSource = useCallback(
    (next: DropVariationSource) => {
      if (variationSource === next) return;
      clearErrorFor('media');
      if (next === 'generate') {
        clearUploadSetMedia();
        setVariationSource('generate');
        return;
      }
      clearGenerateSetMedia();
      setVariationSource('upload');
    },
    [variationSource, clearErrorFor, clearGenerateSetMedia, clearUploadSetMedia]
  );

  /** One artwork ↔ Set — silent clear of the inactive path. */
  const selectArtMode = useCallback(
    (next: DropArtMode) => {
      if (artMode === next) return;
      clearErrorFor('media');
      if (next === 'single') {
        clearUploadSetMedia();
        clearGenerateSetMedia();
        setVariationSource('upload');
        setArtMode('single');
        return;
      }
      clearSingleArtMedia();
      setSupplyInput('');
      setArtMode('variations');
    },
    [
      artMode,
      clearErrorFor,
      clearGenerateSetMedia,
      clearSingleArtMedia,
      clearUploadSetMedia,
    ]
  );

  /** Back to the link's seed on screen. Storage is the caller's call. */
  const resetFormFields = useCallback(() => {
    const seed = dropCreateDiscardSeed(templateQuery, seriesQuery);
    setTemplateId(seed.templateId);
    setReviewTriedKind(null);
    setTitle('');
    setIdSuffix(randomDropIdSuffix());
    setDescription('');
    setSupplyInput('');
    setPriceInput('');
    setPriceUnit('near');
    setStartTime('');
    setEndTime('');
    setEventStarts('');
    setEventEnds('');
    setPlaceDraft('');
    setAccessEnds('');
    setMaxPerWallet('');
    setRoyaltyBps(DEFAULT_ROYALTY_BPS);
    setIsCustomRoyalty(false);
    setCustomRoyaltyInput('');
    setRoyaltyShares([]);
    setTransferable(seed.transferable);
    setBurnable(DROP_CREATE_DEFAULT_BURNABLE);
    setUncancellable(DROP_CREATE_DEFAULT_UNCANCELLABLE);
    setRenewable(seed.renewable);
    setMaxRedeemsInput(seed.maxRedeems);
    setDraftAllowlist([]);
    setShowAdvanced(false);
    setDescriptionOpen(false);
    setExtraSheet(null);
    setArtMode('single');
    setMusicFormat('single');
    setTrackFiles([]);
    setTrackLyrics([]);
    setWritingFormat('issue');
    setFacets([]);
    setChapterFiles([]);
    setBookPdfFile(null);
    setImageFile(null);
    setImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPostcardPan(MEDIA_FRAME_PAN_CENTER);
    setVariationFiles([]);
    setVariationPreviews((prev) => {
      prev.forEach((url) => URL.revokeObjectURL(url));
      return [];
    });
    setVariationSource('upload');
    setVariationsCid('');
    setVariationsExt('png');
    setCoverSeatInput('1');
    setCollage(emptyCollageSelection());
    setTraitsCid('');
    setRandomAssign(true);
    setGeneratedPreviews((prev) => {
      prev.forEach((url) => URL.revokeObjectURL(url));
      return [];
    });
    setGeneratedRarity(null);
    setGenerateJobId(null);
    setStudioOpen(false);
    setDesign(null);
    builderRef.current?.reset();
    setSeriesName(seed.seriesName);
    setError(null);
    setDiscardDraftOpen(false);
    setSetAside(null);
  }, [seriesQuery, templateQuery]);

  const resetCreateForm = useCallback(() => {
    clearPins();
    if (accountId) clearDropFormDraft(accountId);
    skipFormSaveRef.current = true;
    resetFormFields();
    window.setTimeout(() => {
      skipFormSaveRef.current = false;
    }, 0);
  }, [accountId, clearPins, resetFormFields]);

  // A pin counts only while the files on screen are the files it was made from.
  const musicPrint = useMemo(
    () =>
      trackFiles.length > 0 && imageFile
        ? musicPinFingerprint({
            format: musicFormat,
            tracks: trackFiles,
            lyrics: trackLyrics,
            cover: imageFile,
          })
        : null,
    [trackFiles, trackLyrics, imageFile, musicFormat]
  );
  const clipPrint = useMemo(
    () =>
      dropTemplateAllowsOptionalAudio(templateId) && trackFiles[0]
        ? clipPinFingerprint(trackFiles[0])
        : null,
    [templateId, trackFiles]
  );
  const writingPrint = useMemo(
    () =>
      chapterFiles.length > 0 && imageFile
        ? writingPinFingerprint({
            format: writingFormat,
            chapters: chapterFiles,
            cover: imageFile,
            bookPdf: bookPdfFile,
          })
        : null,
    [chapterFiles, bookPdfFile, imageFile, writingFormat]
  );
  const largeSetPrint = useMemo(
    () =>
      variationFiles.length > 0 ? largeSetPinFingerprint(variationFiles) : null,
    [variationFiles]
  );
  const pinnedMusic = heldPinFor(heldMusic, musicPrint);
  const pinnedClip = heldPinFor(heldClip, clipPrint);
  const pinnedWriting = heldPinFor(heldWriting, writingPrint);
  const pinnedLargeSet = heldPinFor(heldLargeSet, largeSetPrint);

  // The stored pin follows the files on screen: a live pin is written back
  // when the slot is empty, a matching stored pin resumes, a stale one goes.
  useEffect(() => {
    if (!accountId) return;
    let stored = loadDropPinDraft(accountId);
    const savedAt = Date.now();
    const step = (
      kind: DropPinDraftKind,
      held: HeldPin<unknown> | null,
      print: string | null
    ) => {
      const next = dropPinSyncStep(
        kind,
        held?.fingerprint ?? null,
        print,
        stored
      );
      if (next !== 'clear') return next;
      clearDropPinDraft();
      stored = null;
      return null;
    };

    const music = step('music', heldMusic, musicPrint);
    if (music === 'save' && heldMusic) {
      saveDropPinDraft({
        kind: 'music',
        templateId: 'audio',
        musicFormat,
        accountId,
        fingerprint: heldMusic.fingerprint,
        savedAt,
        pinned: heldMusic.pinned,
      });
    } else if (music === 'revive' && stored?.kind === 'music') {
      // Local storage lives outside React; this is the sync.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHeldMusic({ pinned: stored.pinned, fingerprint: stored.fingerprint });
    }

    const clip = step('clip', heldClip, clipPrint);
    if (clip === 'save' && heldClip) {
      saveDropPinDraft({
        kind: 'clip',
        templateId,
        accountId,
        fingerprint: heldClip.fingerprint,
        savedAt,
        pinned: { playable: heldClip.pinned },
      });
    } else if (clip === 'revive' && stored?.kind === 'clip') {
      setHeldClip({
        pinned: stored.pinned.playable,
        fingerprint: stored.fingerprint,
      });
    }

    const writing = step('writing', heldWriting, writingPrint);
    if (writing === 'save' && heldWriting) {
      saveDropPinDraft({
        kind: 'writing',
        templateId: 'writing',
        writingFormat,
        accountId,
        fingerprint: heldWriting.fingerprint,
        savedAt,
        pinned: heldWriting.pinned,
      });
    } else if (writing === 'revive' && stored?.kind === 'writing') {
      setHeldWriting({
        pinned: stored.pinned,
        fingerprint: stored.fingerprint,
      });
    }

    const largeSet = step('large-set', heldLargeSet, largeSetPrint);
    if (largeSet === 'save' && heldLargeSet) {
      saveDropPinDraft({
        kind: 'large-set',
        templateId,
        accountId,
        fingerprint: heldLargeSet.fingerprint,
        savedAt,
        pinned: heldLargeSet.pinned,
      });
    } else if (largeSet === 'revive' && stored?.kind === 'large-set') {
      setHeldLargeSet({
        pinned: stored.pinned,
        fingerprint: stored.fingerprint,
      });
    }
  }, [
    accountId,
    templateId,
    musicFormat,
    writingFormat,
    heldMusic,
    musicPrint,
    heldClip,
    clipPrint,
    heldWriting,
    writingPrint,
    heldLargeSet,
    largeSetPrint,
  ]);

  /** Puts saved fields and a stored pin back on screen. */
  const restoreSavedWork = useCallback(
    (
      formDraft: DropFormDraft | null,
      pinDraft: DropPinDraft | null,
      formTemplate: string | undefined
    ) => {
      if (formDraft) {
        const screen = draftScreen(formDraft, seriesQuery);
        setTemplateId(screen.templateId);
        setTitle(screen.title);
        setIdSuffix(screen.idSuffix);
        setDescription(screen.description);
        setDescriptionOpen(screen.descriptionOpen);
        setSeriesName(screen.seriesName);
        setSupplyInput(screen.supplyInput);
        setPriceInput(screen.priceInput);
        setPriceUnit(screen.priceUnit);
        setStartTime(screen.startTime);
        setEndTime(screen.endTime);
        setEventStarts(screen.eventStarts);
        setEventEnds(screen.eventEnds);
        setPlaceDraft(screen.placeDraft);
        setAccessEnds(screen.accessEnds);
        setMaxPerWallet(screen.maxPerWallet);
        setRoyaltyBps(screen.royaltyBps);
        setIsCustomRoyalty(screen.isCustomRoyalty);
        setCustomRoyaltyInput(screen.customRoyaltyInput);
        setRoyaltyShares(screen.royaltyShares);
        setTransferable(screen.transferable);
        setBurnable(screen.burnable);
        setUncancellable(screen.uncancellable);
        setRenewable(screen.renewable);
        setMaxRedeemsInput(screen.maxRedeemsInput);
        setDraftAllowlist(screen.draftAllowlist);
        setArtMode(screen.artMode);
        setMusicFormat(screen.musicFormat);
        setWritingFormat(screen.writingFormat);
        setFacets(screen.facets);
        setVariationsExt(screen.variationsExt);
        setCoverSeatInput(screen.coverSeatInput);
        setRandomAssign(screen.randomAssign);
        setShowAdvanced(screen.showAdvanced);
        setVariationSource(screen.variationSource);
        setVariationsCid(screen.variationsCid);
        setTraitsCid(screen.traitsCid);
        setGeneratedRarity(screen.generatedRarity);
      }

      if (!pinDraft) return;
      const pinTemplate = dropPinDraftTemplateId(pinDraft);
      if (pinDraft.kind === 'music') {
        if (!formTemplate || formTemplate === 'audio') {
          setTemplateId(pinTemplate);
          setMusicFormat(pinDraft.musicFormat);
          setHeldMusic({
            pinned: pinDraft.pinned,
            fingerprint: pinDraft.fingerprint,
          });
        }
      } else if (pinDraft.kind === 'clip') {
        if (!formTemplate || formTemplate === pinTemplate) {
          setTemplateId(pinTemplate);
          if (pinDraft.pinned.playable.length > 0) {
            setHeldClip({
              pinned: pinDraft.pinned.playable,
              fingerprint: pinDraft.fingerprint,
            });
          }
        }
      } else if (pinDraft.kind === 'writing') {
        if (!formTemplate || formTemplate === 'writing') {
          setTemplateId(pinTemplate);
          setWritingFormat(
            pinDraft.pinned.writingFormat || pinDraft.writingFormat
          );
          setHeldWriting({
            pinned: pinDraft.pinned,
            fingerprint: pinDraft.fingerprint,
          });
        }
      } else if (
        !formTemplate ||
        formTemplate === 'art' ||
        formTemplate === 'custom'
      ) {
        setTemplateId(pinTemplate);
        setArtMode('variations');
        if (pinDraft.kind === 'generate-job') {
          setVariationSource('generate');
          setGenerateJobId(pinDraft.jobId);
          setStudioOpen(true);
        } else {
          setVariationSource('upload');
          setHeldLargeSet({
            pinned: pinDraft.pinned,
            fingerprint: pinDraft.fingerprint,
          });
          setSupplyInput(String(pinDraft.pinned.pieceCount));
        }
      }
    },
    [seriesQuery]
  );

  // Kind, art mode, and sheets are not in hasDiscardableDraft. A late wallet
  // settle must not wipe a tap the person already made on the empty form.
  const signedOutFormMoved =
    title !== (painted?.title ?? '') ||
    description !== (painted?.description ?? '') ||
    templateId !== (painted?.templateId ?? seed.templateId) ||
    artMode !== (painted?.artMode ?? 'single') ||
    musicFormat !== (painted?.musicFormat ?? 'single') ||
    writingFormat !== (painted?.writingFormat ?? 'issue') ||
    variationSource !== (painted?.variationSource ?? 'upload') ||
    studioOpen ||
    showAdvanced !== (painted?.showAdvanced ?? false) ||
    descriptionOpen !== (painted?.descriptionOpen ?? false) ||
    extraSheet != null ||
    helpOpen ||
    confirmOpen ||
    allowlistSheetOpen ||
    Boolean(imageFile) ||
    trackFiles.length > 0 ||
    chapterFiles.length > 0 ||
    variationFiles.length > 0 ||
    Boolean(bookPdfFile) ||
    supplyInput !== (painted?.supplyInput ?? '') ||
    priceInput !== (painted?.priceInput ?? '') ||
    seriesName !== (painted?.seriesName ?? seriesQuery.slice(0, 48));

  // Resume form fields + successful pins after refresh (same account, unexpired).
  useEffect(() => {
    const prev = prevAccountIdRef.current;
    prevAccountIdRef.current = accountId;
    // Every pass that reaches an account re-arms saves: a re-run (Strict Mode,
    // same account) cancels the previous pass's timer before it fires.
    const allowSavesNextTick = () => {
      const t = window.setTimeout(() => {
        skipFormSaveRef.current = false;
      }, 0);
      return () => window.clearTimeout(t);
    };

    if (!accountId) {
      // Hydration paints no account. Keep the cookie draft until the wallet
      // finishes, or the later paintedHere pass will not put the title back.
      if (isLoading) return;
      // Opening More or a settings sheet re-runs this pass. Reset only once,
      // or that later pass closes the fold the person just opened.
      if (signedOutResetRef.current) return;
      signedOutResetRef.current = true;
      // The wallet can settle after the person has already typed, picked a
      // kind, or opened a sheet.
      if (signedOutFormMoved) {
        return;
      }
      // Wallet account and local storage live outside React; this is the sync.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      clearPins();
      resetFormFields();
      pinHydratedRef.current = false;
      formHydratedRef.current = false;
      skipFormSaveRef.current = true;
      return;
    }

    signedOutResetRef.current = false;

    // Another account's work stays in its own draft — never carry it over.
    const switched = Boolean(prev && prev !== accountId);
    if (switched) {
      setHeldMusic(null);
      setHeldClip(null);
      setHeldWriting(null);
      setHeldLargeSet(null);
      setGenerateJobId(null);
      resetFormFields();
      pinHydratedRef.current = false;
      formHydratedRef.current = false;
      skipFormSaveRef.current = true;
    }

    // The server painted this account's draft — keep it, still resume pins.
    const painted = paintedDraftRef.current;
    paintedDraftRef.current = null;
    const paintedHere = painted?.accountId === accountId;
    const paintedElsewhere = Boolean(painted && !paintedHere);
    if (paintedElsewhere) resetFormFields();

    if (formHydratedRef.current && pinHydratedRef.current) {
      return allowSavesNextTick();
    }

    skipFormSaveRef.current = true;
    // Work typed before the account was known stays on screen and saves.
    // A reset above has not rendered yet, so the last frame's typing is gone.
    const keepScreen =
      !switched && !paintedElsewhere && !paintedHere && formDirtyRef.current;
    const formDraft = paintedHere
      ? painted
      : keepScreen
        ? null
        : loadDropFormDraft(accountId);
    const restoreForm =
      !formHydratedRef.current && formDraft && !paintedHere ? formDraft : null;
    const pinDraft =
      pinHydratedRef.current || keepScreen ? null : loadDropPinDraft(accountId);
    if (!formHydratedRef.current && painted && paintedHere) {
      // The fold stays as painted, so a description that rode in storage
      // fills in without moving the form.
      const rest = paintedDraftRest(painted);
      if (rest) {
        setDraftAllowlist(rest.draftAllowlist);
        setRoyaltyShares(rest.royaltyShares);
        setDescription(rest.description);
      }
    }
    formHydratedRef.current = true;
    pinHydratedRef.current = true;

    const savedKind =
      restoreForm?.templateId ??
      (pinDraft && !paintedHere ? dropPinDraftTemplateId(pinDraft) : null);
    if (!paintedHere && dropCreateLinkSetsAside(templateQuery, savedKind)) {
      setSetAside({ form: restoreForm, pin: pinDraft });
    } else {
      restoreSavedWork(restoreForm, pinDraft, formDraft?.templateId);
    }

    return allowSavesNextTick();
  }, [
    accountId,
    clearPins,
    isLoading,
    resetFormFields,
    restoreSavedWork,
    templateQuery,
    signedOutFormMoved,
  ]);

  // The hint cookie outlived the session: no account, so nothing to resume.
  useEffect(() => {
    if (isLoading || accountId) return;
    // Wallet account and local storage live outside React; this is the sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSetAside(null);
    if (!paintedDraftRef.current) return;
    paintedDraftRef.current = null;
    if (signedOutFormMoved) return;
    resetFormFields();
  }, [isLoading, accountId, resetFormFields, signedOutFormMoved]);

  const template = useMemo(
    () =>
      DROP_TEMPLATES.find((entry) => entry.id === templateId) ??
      DROP_TEMPLATES[0],
    [templateId]
  );
  // A value typed under another kind stays in the draft but never publishes
  // on a kind that has no access end or place.
  const accessEnds = dropTemplateAllowsAccessEnd(template)
    ? accessEndsInput
    : '';

  // Persist non-file form state so refresh restores title / pricing / Advanced.
  useEffect(() => {
    if (!accountId || skipFormSaveRef.current) return;
    const save = () => {
      pendingFormSaveRef.current = null;
      // A kind tap alone is not new work; held-back work stays saved.
      if (setAside && !formDirtyRef.current) return;
      if (setAside) {
        if (setAside.pin) clearDropPinDraft();
        setSetAside(null);
      }
      saveDropFormDraft({
        accountId,
        templateId,
        title,
        idSuffix,
        description,
        seriesName,
        supplyInput,
        priceInput,
        priceUnit,
        startTime,
        endTime,
        eventStarts,
        eventEnds,
        placeDraft,
        accessEnds: accessEndsInput,
        maxPerWallet,
        royaltyBps,
        isCustomRoyalty,
        customRoyaltyInput,
        royaltyShares,
        transferable,
        burnable,
        uncancellable,
        renewable,
        maxRedeemsInput,
        draftAllowlist,
        artMode,
        musicFormat,
        writingFormat,
        facets,
        variationSource,
        variationsCid,
        variationsExt,
        coverSeatInput,
        traitsCid,
        randomAssign,
        showAdvanced,
        ...(generatedRarity ? { generativeRarity: generatedRarity } : {}),
      });
    };
    pendingFormSaveRef.current = save;
    const handle = window.setTimeout(save, 400);
    return () => {
      window.clearTimeout(handle);
      if (pendingFormSaveRef.current === save) {
        pendingFormSaveRef.current = null;
      }
    };
  }, [
    accountId,
    templateId,
    title,
    idSuffix,
    description,
    seriesName,
    supplyInput,
    priceInput,
    priceUnit,
    startTime,
    endTime,
    eventStarts,
    eventEnds,
    placeDraft,
    accessEndsInput,
    maxPerWallet,
    royaltyBps,
    isCustomRoyalty,
    customRoyaltyInput,
    royaltyShares,
    transferable,
    burnable,
    uncancellable,
    renewable,
    maxRedeemsInput,
    draftAllowlist,
    artMode,
    musicFormat,
    writingFormat,
    facets,
    variationSource,
    variationsCid,
    variationsExt,
    coverSeatInput,
    traitsCid,
    randomAssign,
    showAdvanced,
    generatedRarity,
    setAside,
  ]);

  // Review lives in the header; bring the field that needs fixing into view.
  useEffect(() => {
    const reviewed = reviewAttempt !== lastReviewAttemptRef.current;
    lastReviewAttemptRef.current = reviewAttempt;
    if (!reviewed && !error) return;
    const target = formRef.current?.querySelector<HTMLElement>(
      reviewed
        ? '[data-drop-create-error], [data-drop-create-missing]'
        : '[data-drop-create-error]'
    );
    if (!target) return;
    if (reviewed) {
      const focusTarget = target.matches('button, input, [tabindex]')
        ? target
        : (target.querySelector<HTMLElement>('button, input') ?? target);
      focusTarget.focus({ preventScroll: true });
    }
    target.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'nearest',
    });
  }, [error, reviewAttempt]);

  const applyTemplatePresets = useCallback((next: DropTemplate) => {
    const rights = dropCreateRightsFromTemplate(next);
    setTransferable(rights.transferable);
    setRenewable(rights.renewable);
    setMaxRedeemsInput(rights.maxRedeems);
  }, []);

  const applyTemplate = useCallback(
    (next: DropTemplate) => {
      // Re-tap restores this kind's rights and leaves the work on the page.
      // Custom has no presets, so a re-tap does not wipe what they typed.
      if (templateId === next.id) {
        if (!next.presets) return;
        applyTemplatePresets(next);
        if (next.id === 'ticket') setAccessEnds('');
        return;
      }
      // Held-back work keeps its stored pin; nothing is pinned on screen.
      if (!setAside) clearPins();
      clearUploadSetMedia();
      clearGenerateSetMedia();
      clearSingleArtMedia();
      setTrackFiles([]);
      setTrackLyrics([]);
      setChapterFiles([]);
      setBookPdfFile(null);
      setSupplyInput('');
      setVariationSource('upload');
      setTemplateId(next.id);
      setFacets([]);
      setBurnable(DROP_CREATE_DEFAULT_BURNABLE);
      setUncancellable(DROP_CREATE_DEFAULT_UNCANCELLABLE);
      applyTemplatePresets(next);
      if (next.id === 'ticket') {
        // Event ends stamps expires_at — no separate Access ends field.
        setAccessEnds('');
      } else {
        setEventStarts('');
        setEventEnds('');
      }
      // Required event and access fields sit on the page. More stays closed.
      setShowAdvanced(false);
      setDescriptionOpen(dropCreateDescriptionOpen(description));
      setExtraSheet(null);
      setStudioOpen(false);
      if (next.id === 'audio') {
        setMusicFormat('single');
      }
      if (next.id === 'writing') {
        setWritingFormat('issue');
      }
      // Sets only belong on Art / Custom — other kinds start as one piece.
      if (next.id !== 'art' && next.id !== 'custom') {
        setArtMode('single');
      }
      setError(null);
    },
    [
      templateId,
      setAside,
      applyTemplatePresets,
      clearGenerateSetMedia,
      clearPins,
      clearSingleArtMedia,
      clearUploadSetMedia,
      description,
    ]
  );

  const resumeSetAside = () => {
    if (!setAside) return;
    const { form, pin } = setAside;
    if (!form && pin) {
      const entry = DROP_TEMPLATES.find(
        (t) => t.id === dropPinDraftTemplateId(pin)
      );
      if (entry) applyTemplate(entry);
    }
    // A cookie-painted draft may leave lists and the description in storage.
    const rest = form ? paintedDraftRest(form) : null;
    setSetAside(null);
    restoreSavedWork(
      form && rest ? { ...form, ...rest } : form,
      pin,
      form?.templateId
    );
  };

  const isAudio = templateId === 'audio';
  const allowsOptionalClip = dropTemplateAllowsOptionalAudio(templateId);
  const isWriting = templateId === 'writing';
  const isTicket = templateId === 'ticket';
  const isPostcard = templateId === 'postcard';
  const isCoupon = templateId === 'coupon';
  const isPassKind = isPassMediumKind(template.kind ?? templateId);
  // The contract refuses mints after expires_at, so a set access end also
  // closes the sale.
  const accessSaleAnchored =
    isCoupon || (!isTicket && accessEnds.trim().length > 0);
  const renewalsApply = dropCreateRenewalsApply({
    isTicket,
    requiresAccessEnd: Boolean(template.requiresAccessEnd),
    accessEnds,
  });
  const isCustom = templateId === 'custom';
  /** Coupons and Memberships show the end on the page. Custom keeps it in More. */
  const accessEndsOnPage =
    Boolean(template.requiresAccessEnd) || templateId === 'membership';
  const createFacetMedium = isAudio
    ? ('audio' as const)
    : isWriting
      ? ('writing' as const)
      : normalizeDropFacetMedium(template.kind ?? templateId);
  const allowsSets = templateId === 'art' || templateId === 'custom';
  const isVariations = allowsSets && artMode === 'variations';
  const isGeneratedSet = isVariations && variationSource === 'generate';
  const pinnedCidValid = looksLikeCid(variationsCid.trim());
  /** Generated (or any traits-backed) directory set ready to publish. */
  const generatedSetReady =
    isGeneratedSet && pinnedCidValid && looksLikeCid(traitsCid.trim());
  const usePinnedCids = generatedSetReady;
  /** Upload too big to attach directly — zipped and pinned at submit. */
  const isLargeUpload =
    isVariations &&
    variationSource === 'upload' &&
    variationFiles.length > MAX_VARIATIONS;
  const derivedSlug = useMemo(() => dropIdStemFromTitle(title), [title]);
  const collectionId = useMemo(
    () =>
      derivedSlug.length >= 3 ? buildCollectionId(derivedSlug, idSuffix) : '',
    [derivedSlug, idSuffix]
  );
  const editionSupply = Number.parseInt(supplyInput, 10);
  const supply =
    isVariations && !usePinnedCids
      ? variationFiles.length > 0
        ? variationFiles.length
        : (pinnedLargeSet?.pieceCount ?? 0)
      : editionSupply;
  const priceDecimals = dropCreatePriceDecimals(priceUnit);
  const priceAmount = finalizeAmountInput(priceInput, priceDecimals);
  const priceIsFree = !priceAmount || Number(priceAmount) === 0;
  const price = priceIsFree ? '' : priceAmount;
  const supplyValid =
    isVariations && !usePinnedCids
      ? pinnedLargeSet != null
        ? supply >= MIN_VARIATIONS && supply <= MAX_SET_PIECES
        : variationFiles.length >= MIN_VARIATIONS &&
          variationFiles.length <= MAX_SET_PIECES
      : Number.isSafeInteger(editionSupply) &&
        editionSupply >= (usePinnedCids ? MIN_VARIATIONS : MIN_SUPPLY) &&
        editionSupply <= MAX_SUPPLY;
  const maxRedeems = isPassKind
    ? dropCreateMaxRedeemsPayload(maxRedeemsInput, true)
    : null;
  const perWalletInput = dropCreatePerWalletInput(
    maxPerWallet,
    supplyValid ? supply : null
  );
  const coverSeat = Number.parseInt(coverSeatInput, 10);
  const coverSeatValid =
    !isVariations ||
    (Number.isSafeInteger(coverSeat) &&
      coverSeat >= 1 &&
      (!supplyValid || coverSeat <= supply));

  const collageCoverSeat = coverSeatValid ? coverSeat : 1;
  const [fileCollageImages, setFileCollageImages] = useState<
    CollageSeatImage[]
  >([]);

  useEffect(() => {
    if (!isVariations || variationFiles.length === 0) return;
    const ephemeral: string[] = [];
    const seats = sampleCollageSeats(
      Array.from({ length: variationFiles.length }, (_, i) => i + 1),
      collageCoverSeat,
      16
    );
    // Seats past the previews need their own blob URLs, revoked on cleanup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFileCollageImages(
      seats.flatMap((seat) => {
        const file = variationFiles[seat - 1];
        if (!file) return [];
        const preview = variationPreviews[seat - 1];
        if (preview) return [{ seat, src: preview }];
        const url = URL.createObjectURL(file);
        ephemeral.push(url);
        return [{ seat, src: url }];
      })
    );
    return () => {
      for (const url of ephemeral) URL.revokeObjectURL(url);
    };
  }, [isVariations, variationFiles, variationPreviews, collageCoverSeat]);

  const collageImages = useMemo((): CollageSeatImage[] => {
    if (!isVariations) return [];
    if (variationFiles.length > 0) return fileCollageImages;
    if (generatedPreviews.length > 0) {
      return sampleCollageSeats(
        Array.from({ length: generatedPreviews.length }, (_, i) => i + 1),
        collageCoverSeat,
        16
      ).flatMap((seat) => {
        const src = generatedPreviews[seat - 1];
        return src ? [{ seat, src }] : [];
      });
    }
    if (pinnedCidValid && supplyValid) {
      const cid = variationsCid.trim();
      return sampleCollageSeats(
        Array.from({ length: Math.min(supply, 64) }, (_, i) => i + 1),
        collageCoverSeat,
        16
      ).map((seat) => ({
        seat,
        src: collageFetchUrl(`ipfs://${cid}/${seat}.${variationsExt}`),
      }));
    }
    return [];
  }, [
    isVariations,
    variationFiles.length,
    fileCollageImages,
    generatedPreviews,
    pinnedCidValid,
    supplyValid,
    variationsCid,
    variationsExt,
    supply,
    collageCoverSeat,
  ]);

  const collageReady =
    !isVariations || collageImages.length === 0 || collage.blob != null;

  const tracksReady =
    !isAudio ||
    musicTracksValid(musicFormat, trackFiles.length) ||
    pinnedMusic != null;
  const chaptersReady =
    !isWriting ||
    writingChaptersValid(writingFormat, chapterFiles.length) ||
    pinnedWriting != null;
  const customRoyaltyBps = parseCustomRoyaltyBps(customRoyaltyInput);
  const resolvedRoyaltyBps = isCustomRoyalty ? customRoyaltyBps : royaltyBps;
  const resolvedRoyaltyShares =
    royaltyShares.length > 0
      ? royaltyShares
      : defaultRoyaltyShares(accountId ?? '');
  const canSubmit =
    isConnected &&
    !pending &&
    title.trim().length >= DROP_TITLE_MIN &&
    derivedSlug.length >= 3 &&
    supplyValid &&
    coverSeatValid &&
    collageReady &&
    tracksReady &&
    chaptersReady &&
    (!transferable || resolvedRoyaltyBps != null) &&
    (!template.requiresEventEnd || eventEnds.trim().length > 0) &&
    (!template.requiresAccessEnd || accessEnds.trim().length > 0) &&
    (!isTicket || Boolean(normalizePlaceSlug(placeDraft))) &&
    (isVariations
      ? usePinnedCids
        ? pinnedCidValid
        : variationFiles.length >= MIN_VARIATIONS || pinnedLargeSet != null
      : imageFile != null || pinnedMusic != null || pinnedWriting != null);
  const missing =
    reviewTriedKind === templateId
      ? {
          art:
            !isVariations &&
            imageFile == null &&
            pinnedMusic == null &&
            pinnedWriting == null,
          title: !title.trim(),
          supply:
            dropCreateDealShowsSupplyField({ isGeneratedSet, isVariations }) &&
            !supplyValid,
          eventEnds: Boolean(template.requiresEventEnd) && !eventEnds.trim(),
          location: isTicket && !normalizePlaceSlug(placeDraft),
          accessEnds: Boolean(template.requiresAccessEnd) && !accessEnds.trim(),
          royalty: transferable && resolvedRoyaltyBps == null,
          writing: isWriting && !pinnedWriting && chapterFiles.length === 0,
          tracks: isAudio && !pinnedMusic && trackFiles.length === 0,
          saleOpens: dropCreateAllowlistNeedsSaleOpen(
            draftAllowlist.length,
            startTime
          ),
          set:
            isVariations &&
            variationSource === 'upload' &&
            variationFiles.length === 0 &&
            pinnedLargeSet == null,
        }
      : null;
  const audioAttachKind = dropCreateAudioAttachKind(musicFormat);
  const writingAttachKind = writingFormat === 'issue' ? 'file' : 'files';

  const imageCapBytes = dropCreateImageCapBytes(templateId);
  const onImageChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0] ?? null;
      event.target.value = '';
      if (!file) return;
      if (!isPostImageMime(file.type)) {
        setError({ field: 'media', message: 'Use a JPG, PNG, or WebP image.' });
        return;
      }
      if (file.size > imageCapBytes) {
        setError({
          field: 'media',
          message: `Image must be ${dropCreateFileCap(imageCapBytes)} or smaller.`,
        });
        return;
      }
      setError(null);
      setImageFile(file);
      setImagePreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setPostcardPan(MEDIA_FRAME_PAN_CENTER);
    },
    [imageCapBytes]
  );

  const onClipChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!picked) return;
    if (!isDropAudioMime(picked.type)) {
      setError({
        field: 'media',
        message: 'Use MP3, M4A, WAV, or another audio file.',
      });
      return;
    }
    if (picked.size > DROP_AUDIO_MAX_BYTES) {
      setError({
        field: 'media',
        message: `Audio must be ${dropCreateFileCap(DROP_AUDIO_MAX_BYTES)} or smaller.`,
      });
      return;
    }
    setError(null);
    setTrackFiles([picked]);
    setTrackLyrics(['']);
  }, []);

  const clearOptionalClip = useCallback(() => {
    setTrackFiles([]);
    setTrackLyrics([]);
    setHeldClip(null);
    setError(null);
    clearDropPinDraftIfKind(accountId, 'clip');
  }, [accountId]);

  const onTracksChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const picked = Array.from(event.target.files ?? []);
      event.target.value = '';
      if (picked.length === 0) return;
      for (const file of picked) {
        if (!isDropAudioMime(file.type)) {
          setError({
            field: 'media',
            message: 'Use MP3, M4A, WAV, or another audio file.',
          });
          return;
        }
        if (file.size > DROP_AUDIO_MAX_BYTES) {
          setError({
            field: 'media',
            message: `Each track must be ${dropCreateFileCap(DROP_AUDIO_MAX_BYTES)} or smaller.`,
          });
          return;
        }
      }
      setError(null);
      setTrackFiles((prev) => {
        if (!isMultiTrackAudioFormat(musicFormat)) {
          return picked.slice(0, 1);
        }
        const next = [...prev, ...picked].slice(0, DROP_AUDIO_MAX_TRACKS);
        return next;
      });
      setTrackLyrics((prev) => {
        if (!isMultiTrackAudioFormat(musicFormat)) {
          return [''];
        }
        const added = picked.map(() => '');
        return [...prev, ...added].slice(0, DROP_AUDIO_MAX_TRACKS);
      });
    },
    [musicFormat]
  );

  const removeTrackAt = useCallback((index: number) => {
    setTrackFiles((prev) => prev.filter((_, i) => i !== index));
    setTrackLyrics((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const reorderTracks = useCallback((next: File[], nextLyrics: string[]) => {
    setTrackFiles(next);
    setTrackLyrics(nextLyrics);
  }, []);

  const setTrackLyricsAt = useCallback(
    (index: number, value: string) => {
      setTrackLyrics((prev) => {
        const next = prev.slice();
        while (next.length <= index) next.push('');
        next[index] = value;
        return next;
      });
      clearErrorFor('media');
    },
    [clearErrorFor]
  );

  const setMusicReleaseFormat = useCallback((format: MusicReleaseFormat) => {
    setMusicFormat(format);
    if (format === 'single') {
      setTrackFiles((prev) => prev.slice(0, 1));
      setTrackLyrics((prev) => prev.slice(0, 1));
    }
    setError(null);
  }, []);

  const onChaptersChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const picked = Array.from(event.target.files ?? []);
      event.target.value = '';
      if (picked.length === 0) return;
      for (const file of picked) {
        if (!isDropWritingChapterMime(file.type, file.name, writingFormat)) {
          if (
            writingFormat === 'book' &&
            isWritingPdfMime(file.type, file.name)
          ) {
            setShowAdvanced(true);
            setError({
              field: 'media',
              message:
                'Books use Markdown chapters. Add a whole-book PDF under More.',
            });
          } else {
            setError({
              field: 'media',
              message:
                writingFormat === 'book'
                  ? 'Use Markdown (.md) or plain text (.txt) for chapters.'
                  : 'Use Markdown (.md), plain text (.txt), or PDF (.pdf).',
            });
          }
          return;
        }
        if (file.size > dropWritingMaxBytes(file)) {
          setError({
            field: 'media',
            message: isWritingPdfMime(file.type, file.name)
              ? `Each PDF must be ${dropCreateFileCap(DROP_WRITING_PDF_MAX_BYTES)} or smaller.`
              : `Each Markdown / text chapter must be ${dropCreateFileCap(DROP_WRITING_MAX_BYTES)} or smaller.`,
          });
          return;
        }
      }
      setError(null);
      setChapterFiles((prev) => {
        if (writingFormat === 'issue') {
          return picked.slice(0, 1);
        }
        return [...prev, ...picked].slice(0, DROP_WRITING_MAX_CHAPTERS);
      });
    },
    [writingFormat]
  );

  const onBookPdfChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0] ?? null;
      event.target.value = '';
      if (!file) return;
      if (!isWritingPdfMime(file.type, file.name)) {
        setError({
          field: 'bookPdf',
          message: 'Whole-book file must be a PDF (.pdf).',
        });
        return;
      }
      if (file.size > DROP_WRITING_PDF_MAX_BYTES) {
        setError({
          field: 'bookPdf',
          message: `Book PDF must be ${dropCreateFileCap(DROP_WRITING_PDF_MAX_BYTES)} or smaller.`,
        });
        return;
      }
      setError(null);
      setBookPdfFile(file);
    },
    []
  );

  const removeChapterAt = useCallback((index: number) => {
    setChapterFiles((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const reorderChapters = useCallback((next: File[]) => {
    setChapterFiles(next);
  }, []);

  const setWritingReleaseFormat = useCallback(
    (format: WritingReleaseFormat) => {
      setWritingFormat(format);
      if (format === 'issue') {
        setChapterFiles((prev) => prev.slice(0, 1));
        setBookPdfFile(null);
      } else if (format === 'book') {
        setChapterFiles((prev) =>
          prev.filter((file) =>
            isDropWritingChapterMime(file.type, file.name, 'book')
          )
        );
      }
      setError(null);
    },
    []
  );

  const syncVariationPreviews = useCallback((files: File[]) => {
    setVariationPreviews((prev) => {
      prev.forEach((url) => URL.revokeObjectURL(url));
      // Big sets preview a sample — object URLs for 10k files would hurt.
      return files
        .slice(
          0,
          files.length > MAX_VARIATIONS ? LARGE_SET_PREVIEW_LIMIT : undefined
        )
        .map((file) => URL.createObjectURL(file));
    });
  }, []);

  const openVariationPicker = useCallback((mode: 'replace' | 'append') => {
    variationPickModeRef.current = mode;
    variationsInputRef.current?.click();
  }, []);

  const onVariationsChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const picked = Array.from(event.target.files ?? []);
      event.target.value = '';
      if (picked.length === 0) return;

      const mode = variationPickModeRef.current;
      variationPickModeRef.current = 'replace';
      const next = mode === 'append' ? [...variationFiles, ...picked] : picked;

      if (next.length < MIN_VARIATIONS || next.length > MAX_SET_PIECES) {
        const range = `${MIN_VARIATIONS}–${MAX_SET_PIECES.toLocaleString()}`;
        setError({
          field: 'media',
          message:
            mode === 'append'
              ? `Sets hold ${range} images — this would be ${next.length.toLocaleString()}.`
              : `Add ${range} images — one per piece.`,
        });
        return;
      }

      const format = next[0].type;
      let totalBytes = 0;
      for (const file of next) {
        if (!isPostImageMime(file.type)) {
          setError({
            field: 'media',
            message: 'Use JPG, PNG, or WebP images.',
          });
          return;
        }
        if (file.type !== format) {
          setError({
            field: 'media',
            message: 'All set images must share one format.',
          });
          return;
        }
        if (file.size > POST_IMAGE_MAX_BYTES) {
          setError({
            field: 'media',
            message: `Each image must be ${dropCreateFileCap(POST_IMAGE_MAX_BYTES)} or smaller.`,
          });
          return;
        }
        totalBytes += file.size;
      }
      if (totalBytes > MAX_SET_TOTAL_BYTES) {
        setError({
          field: 'media',
          message: `The whole set must stay under ${Math.floor(MAX_SET_TOTAL_BYTES / (1024 * 1024))} MB — try smaller files.`,
        });
        return;
      }

      setError(null);
      setVariationFiles(next);
      syncVariationPreviews(next);
      setCoverSeatInput((prev) => {
        const seat = Number.parseInt(prev, 10);
        return Number.isSafeInteger(seat) && seat >= 1 && seat <= next.length
          ? prev
          : '1';
      });
    },
    [variationFiles, syncVariationPreviews]
  );

  const removeVariationAt = useCallback(
    (index: number) => {
      if (index < 0 || index >= variationFiles.length) return;
      const next = variationFiles.filter((_, i) => i !== index);
      setVariationFiles(next);
      syncVariationPreviews(next);
      setCoverSeatInput((prev) => {
        const seat = Number.parseInt(prev, 10);
        if (!Number.isSafeInteger(seat) || seat < 1 || next.length === 0) {
          return '1';
        }
        // Seat numbers are 1-based file indices — shift when a lower piece drops.
        if (seat === index + 1) return '1';
        if (seat > index + 1) return String(seat - 1);
        return prev;
      });
      setError(null);
    },
    [variationFiles, syncVariationPreviews]
  );

  /** Drag reorder — Cover seat follows the same file identity. */
  const reorderVariations = useCallback(
    (from: number, insertAt: number) => {
      const existing = variationFiles;
      const coverIdx = (() => {
        const seat = Number.parseInt(coverSeatInput, 10);
        return Number.isSafeInteger(seat) &&
          seat >= 1 &&
          seat <= existing.length
          ? seat - 1
          : 0;
      })();
      const coverFile = existing[coverIdx];
      const next = reorderByInsert(existing, from, insertAt);
      if (next === existing) return;
      setVariationFiles(next);
      syncVariationPreviews(next);
      if (coverFile) {
        const moved = next.indexOf(coverFile);
        setCoverSeatInput(String((moved >= 0 ? moved : 0) + 1));
      }
      setError(null);
    },
    [variationFiles, coverSeatInput, syncVariationPreviews]
  );

  const uploadVariationArchives = useCallback(
    async (imagesZip: Blob, traitsZip: Blob) => {
      if (!isConnected) await connect();
      const { accountId, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(accountId, wallet);
      return client.scarces.collections.uploadVariationSet({
        imagesZip,
        traitsZip,
      });
    },
    [isConnected, connect, getSigningWallet]
  );

  const startServerGeneration = useCallback(
    async (supply: number, layers: GenerativeLayerSpec[]) => {
      if (!isConnected) await connect();
      const { accountId, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(accountId, wallet);
      return client.scarces.collections.generateVariationSet({
        supply,
        layers,
      });
    },
    [isConnected, connect, getSigningWallet]
  );

  const pollServerGeneration = useCallback(
    async (jobId: string) => {
      if (!accountId) {
        throw new GenerativePollPaused(jobId);
      }
      const client = createAppOnSocialClient(accountId);
      return client.scarces.collections.generateVariationSetStatus(jobId);
    },
    [accountId]
  );

  const persistGenerateJob = useCallback(
    (jobId: string) => {
      setGenerateJobId(jobId);
      if (!accountId) return;
      saveDropPinDraft({
        kind: 'generate-job',
        templateId: templateId === 'custom' ? 'custom' : 'art',
        accountId,
        fingerprint: `generate-job::${jobId}`,
        savedAt: Date.now(),
        jobId,
      });
    },
    [accountId, templateId]
  );

  const clearGenerateJob = useCallback(() => {
    setGenerateJobId(null);
    clearDropPinDraftIfKind(accountId, 'generate-job');
  }, [accountId]);

  // Stay on Generate layers — CIDs are the pinned set, not a source flip.
  const onGenerated = useCallback(
    (result: GeneratedSet) => {
      setVariationsCid(result.artCid);
      setTraitsCid(result.traitsCid);
      setVariationsExt('png');
      setSupplyInput(String(result.count));
      setCoverSeatInput('1');
      setRandomAssign(true);
      setFacets((prev) => ensureGenerativeFacet(prev));
      setGeneratedRarity(result.rarity ?? null);
      setGeneratedPreviews((prev) => {
        prev.forEach((url) => URL.revokeObjectURL(url));
        return result.previews;
      });
      setVariationSource('generate');
      setGenerateJobId(null);
      clearDropPinDraftIfKind(accountId, 'generate-job');
      setStudioOpen(false);
    },
    [accountId]
  );

  const needsWalletConfirm =
    (isAudio && pinnedMusic != null) ||
    (allowsOptionalClip && (pinnedClip?.length ?? 0) > 0) ||
    (isWriting && pinnedWriting != null) ||
    (isVariations && variationSource === 'upload' && pinnedLargeSet != null);

  const pinResumeLabel = useMemo(() => {
    if (isAudio && pinnedMusic) {
      const n = pinnedMusic.playable.length;
      return `${n} ${n === 1 ? 'track' : 'tracks'} uploaded`;
    }
    if (allowsOptionalClip && pinnedClip && pinnedClip.length > 0) {
      return 'Audio uploaded';
    }
    if (isWriting && pinnedWriting) {
      const n = pinnedWriting.chapterCount;
      const parts =
        pinnedWriting.writingFormat === 'book' && n > 0
          ? [`${n} ${n === 1 ? 'chapter' : 'chapters'}`]
          : ['Manuscript'];
      if (pinnedWriting.hasBookPdf) parts.push('PDF');
      return `${parts.join(' · ')} uploaded`;
    }
    if (isVariations && pinnedLargeSet) {
      const n = pinnedLargeSet.pieceCount;
      return `${n} ${n === 1 ? 'piece' : 'pieces'} uploaded`;
    }
    return 'Uploaded';
  }, [
    isAudio,
    allowsOptionalClip,
    pinnedClip,
    isWriting,
    isVariations,
    pinnedMusic,
    pinnedWriting,
    pinnedLargeSet,
  ]);

  const hasDiscardableDraft =
    Boolean(title.trim()) ||
    Boolean(description.trim()) ||
    facets.length > 0 ||
    draftAllowlist.length > 0 ||
    needsWalletConfirm ||
    Boolean(imageFile) ||
    trackFiles.length > 0 ||
    chapterFiles.length > 0 ||
    variationFiles.length > 0 ||
    dropCreateDealDraftDirty(supplyInput, priceInput, priceUnit) ||
    dropCreateRoyaltyDraftDirty({
      royaltyBps,
      isCustomRoyalty,
      shareCount: royaltyShares.length,
    }) ||
    dropCreateDesignDraftDirty(design) ||
    generatedSetReady ||
    dropCreateLeaveFieldsDirty({
      seriesName,
      seriesQuery,
      startTime,
      endTime,
      eventStarts,
      eventEnds,
      placeDraft,
      accessEnds,
      maxPerWallet,
      transferable,
      burnable,
      uncancellable,
      renewable,
      maxRedeemsInput,
      template,
    });
  useEffect(() => {
    formDirtyRef.current = hasDiscardableDraft;
  }, [hasDiscardableDraft]);
  const hasUnsavedFiles = dropCreateHasUnsavedFiles({
    image:
      imageFile != null &&
      imageFile !== heldMusic?.cover &&
      imageFile !== heldWriting?.cover,
    trackCount: trackFiles.length,
    chapterCount: chapterFiles.length,
    bookPdf: bookPdfFile != null,
    variationCount: variationFiles.length,
    pinnedMusic: pinnedMusic != null,
    pinnedClip: pinnedClip != null,
    pinnedWriting: pinnedWriting != null,
    pinnedLargeSet: pinnedLargeSet != null,
  });

  // Signed in, text survives a refresh in the draft; picked files do not.
  // Signed out, nothing is saved. Publishing may leave for the wallet.
  const signedOutDraft = !isLoading && !accountId && hasDiscardableDraft;
  useUnloadGuard((hasUnsavedFiles || signedOutDraft) && !pending);
  const discardDraftOpenRef = useRef(discardDraftOpen);
  discardDraftOpenRef.current = discardDraftOpen;
  useDirtyHistoryGuard(hasDiscardableDraft && !pending, () => {
    if (discardDraftOpenRef.current) {
      setDiscardDraftOpen(false);
      return;
    }
    setDiscardDraftOpen(true);
  });

  const leaveToParent = useCallback(() => {
    router.push(dropCreateBackHref(appId));
  }, [router, appId]);

  const handleDockBack = useCallback(() => {
    if (pending) return;
    if (closeTopDrawer()) return;
    if (hasDiscardableDraft) {
      setDiscardDraftOpen(true);
      return;
    }
    leaveToParent();
  }, [pending, hasDiscardableDraft, leaveToParent]);

  const handleDiscardDraft = useCallback(() => {
    noteCreatePageLeave();
    resetCreateForm();
    leaveToParent();
  }, [resetCreateForm, leaveToParent]);

  const startSummaryRows = useMemo((): DropStartSummaryRow[] => {
    // Only the open sheet reads these. Closing always runs in a phase without rows.
    if (!confirmOpen) return [];
    const kindParts = [template.label];
    if (isAudio) {
      kindParts.push(audioReleaseFormatLabel(musicFormat));
      const audioCount =
        trackFiles.length > 0
          ? trackFiles.length
          : (pinnedMusic?.playable.length ?? 0);
      if (audioCount > 0) {
        kindParts.push(
          `${audioCount} ${audioPartNoun(musicFormat, audioCount)}`
        );
      }
    } else if (isWriting) {
      kindParts.push(writingFormat === 'book' ? 'Book' : 'Issue');
      const chapterCount =
        chapterFiles.length > 0
          ? chapterFiles.length
          : (pinnedWriting?.chapterCount ?? 0);
      if (chapterCount > 0) {
        kindParts.push(
          `${chapterCount} ${chapterCount === 1 ? 'chapter' : 'chapters'}`
        );
      }
      if (
        writingFormat === 'book' &&
        (bookPdfFile != null || pinnedWriting?.hasBookPdf)
      ) {
        kindParts.push('PDF');
      }
    } else if (isVariations) {
      kindParts.push('Set');
      if (supplyValid) {
        kindParts.push(`${supply} pieces`);
      }
    } else if (
      allowsOptionalClip &&
      (trackFiles.length > 0 || (pinnedClip?.length ?? 0) > 0)
    ) {
      kindParts.push('Audio');
    }

    const royaltyValue =
      resolvedRoyaltyBps == null || resolvedRoyaltyBps <= 0
        ? 'None'
        : `${formatRoyaltyPercent(resolvedRoyaltyBps)}%${
            resolvedRoyaltyShares.length > 1
              ? ` · ${resolvedRoyaltyShares.length} recipients`
              : ''
          }`;

    const rows: DropStartSummaryRow[] = [
      { label: 'Kind', value: kindParts.join(' · ') },
      { label: 'Title', value: title.trim() },
      { label: 'Drop ID', value: collectionId },
      {
        label: 'Supply',
        value: dropCreateUnitCount(
          supply,
          template.unit,
          template.unitSingular
        ),
      },
      { label: 'Price', value: dropCreatePriceSummary(price, priceUnit) },
      {
        label: dropCreateExtraRowLabel('transferable'),
        value: dropCreateTransferableSummary(transferable),
      },
      {
        label: dropCreateExtraRowLabel('burnable'),
        value: dropCreateBurnableSummary(burnable),
      },
      {
        label: dropCreateExtraRowLabel('uncancellable'),
        value: dropCreateCancellableSummary(uncancellable),
      },
      ...(renewalsApply
        ? [
            {
              label: dropCreateExtraRowLabel('renewals', { isTicket }),
              value: dropCreateRenewalsChoice(renewable),
            },
          ]
        : []),
      ...(transferable ? [{ label: 'Royalty', value: royaltyValue }] : []),
      {
        label: 'Sale',
        value: dropCreateSaleReviewSummary({
          opensLabel: startTime ? formatScheduleLabel(startTime) : 'Now',
          isTicket,
          endTimeLabel: endTime ? formatScheduleLabel(endTime) : '',
          eventEndsLabel: eventEnds ? formatScheduleLabel(eventEnds) : '',
          accessAnchored: accessSaleAnchored,
          accessEndsLabel: accessEnds ? formatScheduleLabel(accessEnds) : '',
        }),
      },
    ];

    const eventWhen = isTicket
      ? eventScheduleLine(
          localDateTimeToMs(eventStarts),
          localDateTimeToMs(eventEnds)
        )
      : null;
    if (eventWhen) {
      rows.push({ label: 'Event', value: eventWhen });
    }
    const placeShown = dropCreatePlaceShown(placeDraft);
    if (placeShown) {
      rows.push({
        label: dropCreateExtraRowLabel('place', { isTicket }),
        value: placeShown,
      });
    }

    if (appId) {
      rows.push({ label: 'Hub', value: appId });
    }
    const trimmedSeries = seriesName.trim();
    if (trimmedSeries) {
      rows.push({ label: 'Series', value: trimmedSeries });
    }
    // Tickets stamp expires_at from Event ends — skip duplicate Access ends row.
    if (!isTicket && accessEnds.trim()) {
      rows.push({
        label: 'Access ends',
        value: formatScheduleLabel(accessEnds),
      });
    }
    if (maxRedeems != null) {
      rows.push({
        label: DROP_CREATE_CHECK_INS_LABEL,
        value:
          dropCreateCheckInsCount(String(maxRedeems)) ?? String(maxRedeems),
      });
    }
    const perWallet = Number.parseInt(perWalletInput, 10);
    if (Number.isSafeInteger(perWallet) && perWallet > 0) {
      rows.push({
        label: dropCreateExtraRowLabel('perWallet'),
        value: dropCreateUnitCount(
          perWallet,
          template.unit,
          template.unitSingular
        ),
      });
    }
    if (draftAllowlist.length > 0) {
      rows.push({
        label: 'Allowlist',
        value: dropCreateAllowlistSummary(draftAllowlist.length),
      });
    }
    const facetLabel = dropFacetsLabel(
      normalizeDropFacets(facets, createFacetMedium)
    );
    if (facetLabel && createFacetMedium) {
      rows.push({
        label: dropFacetFieldLabel(createFacetMedium),
        value: facetLabel,
      });
    }
    if (depositNear) {
      rows.push({
        label: 'Storage',
        value: `${depositNear} NEAR · unused stays as credit`,
      });
    }
    return rows;
  }, [
    confirmOpen,
    depositNear,
    template.label,
    template.unit,
    template.unitSingular,
    renewalsApply,
    isAudio,
    allowsOptionalClip,
    pinnedClip,
    musicFormat,
    trackFiles.length,
    pinnedMusic,
    isWriting,
    writingFormat,
    chapterFiles.length,
    bookPdfFile,
    pinnedWriting,
    isVariations,
    supplyValid,
    supply,
    title,
    collectionId,
    appId,
    price,
    priceUnit,
    transferable,
    burnable,
    uncancellable,
    renewable,
    resolvedRoyaltyBps,
    resolvedRoyaltyShares.length,
    startTime,
    endTime,
    eventStarts,
    eventEnds,
    placeDraft,
    isTicket,
    accessSaleAnchored,
    seriesName,
    accessEnds,
    maxRedeems,
    perWalletInput,
    draftAllowlist.length,
    facets,
    createFacetMedium,
  ]);

  // Hub link: the contract refuses a missing hub, creators the hub hasn't
  // let in, and royalties its own cut pushes past the cap. Ask once
  // (prefetched on open) so Review stops before uploads and the wallet.
  const hubCheckRef = useRef<{
    key: string;
    result: Promise<HubCheck>;
  } | null>(null);
  const checkHub = useCallback((): Promise<HubCheck> | null => {
    if (!appId) return null;
    const creator = accountId?.trim() || null;
    const key = `${appId}\n${creator ?? ''}`;
    if (hubCheckRef.current?.key !== key) {
      hubCheckRef.current = {
        key,
        result: fetchAppOrThrow(appId).then(
          (hub): HubCheck =>
            hub
              ? {
                  status: 'found',
                  allowed: creator ? canCreateInApp(hub, creator) : null,
                  royalty: hub.defaultRoyalty ?? null,
                }
              : { status: 'missing' },
          (): HubCheck => ({ status: 'unknown' })
        ),
      };
    }
    return hubCheckRef.current.result;
  }, [appId, accountId]);
  useEffect(() => {
    let live = true;
    void checkHub()?.then((hub) => {
      if (!live) return;
      setHubRoyalty(hub.status === 'found' ? hub.royalty : null);
      setHubBlocked(hubBlockedLine(hub));
    });
    return () => {
      live = false;
    };
  }, [checkHub]);

  const openStartConfirm = useCallback(async () => {
    setError(null);

    if (!isConnected) {
      await connect();
      return;
    }
    setReviewTriedKind(templateId);
    setReviewAttempt((n) => n + 1);
    if (isVariations && isGeneratedSet && !generatedSetReady) {
      setVariationSource('generate');
      if (!pinnedCidValid) {
        setVariationsCid('');
        setTraitsCid('');
      }
      setStudioOpen(true);
      return;
    }
    if (
      isVariations &&
      !usePinnedCids &&
      variationFiles.length < MIN_VARIATIONS &&
      !pinnedLargeSet
    ) {
      if (variationFiles.length === 0) return;
      setError({
        field: 'media',
        message: `Add ${MIN_VARIATIONS}–${MAX_SET_PIECES.toLocaleString()} images — one per piece.`,
      });
      return;
    }
    if (!isVariations && !imageFile && !pinnedMusic && !pinnedWriting) return;
    if (
      isAudio &&
      !pinnedMusic &&
      !musicTracksValid(musicFormat, trackFiles.length)
    ) {
      if (trackFiles.length === 0) return;
      setError({
        field: 'media',
        message: musicTracksInvalidMessage(musicFormat),
      });
      return;
    }
    if (
      isWriting &&
      !pinnedWriting &&
      !writingChaptersValid(writingFormat, chapterFiles.length)
    ) {
      if (chapterFiles.length === 0) return;
      setError({
        field: 'media',
        message: `Add 2–${DROP_WRITING_MAX_CHAPTERS} chapters for a book.`,
      });
      return;
    }
    if (!title.trim()) return;
    if (title.trim().length < DROP_TITLE_MIN) {
      setError({
        field: 'title',
        message: `Use at least ${DROP_TITLE_MIN} characters.`,
      });
      return;
    }
    if (!supplyValid) {
      if (dropCreateDealShowsSupplyField({ isGeneratedSet, isVariations })) {
        return;
      }
      setError({
        field: 'media',
        message: usePinnedCids
          ? `Supply must be between ${MIN_VARIATIONS} and ${MAX_SUPPLY}.`
          : `Variation sets are ${MIN_VARIATIONS}–${MAX_SET_PIECES.toLocaleString()} pieces.`,
      });
      return;
    }
    if (isPassKind) {
      const committed = dropCreatePassMaxRedeemsCommit(maxRedeemsInput);
      if (committed !== maxRedeemsInput) setMaxRedeemsInput(committed);
    }
    if (!coverSeatValid) {
      setError({
        field: 'media',
        message: `Cover piece must be between 1 and ${supply}.`,
      });
      return;
    }
    if (isVariations && collageImages.length > 0 && !collage.blob) {
      setError({
        field: 'media',
        message: 'Wait for the cover collage to finish.',
      });
      return;
    }
    if (template.requiresEventEnd && !eventEnds) return;
    if (isTicket && !normalizePlaceSlug(placeDraft)) return;
    if (template.requiresAccessEnd && !accessEnds) {
      if (!accessEndsOnPage) setShowAdvanced(true);
      return;
    }
    if (transferable && resolvedRoyaltyBps == null) return;

    const startNs = localDateTimeToNs(startTime);
    const endNs = localDateTimeToNs(endTime);
    const eventStartsMs = eventStarts
      ? localDateTimeToMs(eventStarts)
      : undefined;
    const eventEndsMs = eventEnds ? localDateTimeToMs(eventEnds) : undefined;
    // Tickets: Event ends is the single end date (also stamps expires_at).
    // Renewable only decides whether this end can move later.
    const expiresAtMs = isTicket
      ? eventEndsMs
      : accessEnds
        ? localDateTimeToMs(accessEnds)
        : undefined;
    const nowNs = BigInt(Date.now()) * 1_000_000n;
    const nowMs = Date.now();
    if (startNs && BigInt(startNs) <= nowNs) {
      setError({ field: 'sale', message: saleWindowPastError('opens') });
      return;
    }
    if (endNs && BigInt(endNs) <= nowNs) {
      setError({ field: 'sale', message: saleWindowPastError('closes') });
      return;
    }
    if (startNs && endNs && BigInt(endNs) <= BigInt(startNs)) {
      setError({
        field: 'sale',
        message: 'The close time must be after the open time.',
      });
      return;
    }
    if (eventStartsMs != null && eventStartsMs <= nowMs) {
      setError({ field: 'event', message: saleWindowPastError('eventStarts') });
      return;
    }
    if (eventEndsMs != null && eventEndsMs <= nowMs) {
      setError({ field: 'event', message: saleWindowPastError('eventEnds') });
      return;
    }
    if (
      eventStartsMs != null &&
      eventEndsMs != null &&
      eventEndsMs <= eventStartsMs
    ) {
      setError({
        field: 'event',
        message: 'Event end must be after event start.',
      });
      return;
    }
    if (isTicket && eventEndsMs != null) {
      const ticketSale = dropCreateTicketSaleWindow({
        saleOpensMs: startTime.trim()
          ? (localDateTimeToMs(startTime) ?? null)
          : null,
        saleClosesMs: endTime.trim()
          ? (localDateTimeToMs(endTime) ?? null)
          : null,
        eventEndsMs,
      });
      if (ticketSale.error) {
        setError({ field: 'sale', message: ticketSale.error });
        return;
      }
    }
    if (accessSaleAnchored) {
      const accessSale = dropCreateAccessSaleWindow({
        saleOpensMs: startTime.trim()
          ? (localDateTimeToMs(startTime) ?? null)
          : null,
        saleClosesMs: endTime.trim()
          ? (localDateTimeToMs(endTime) ?? null)
          : null,
        accessEndsMs: accessEnds.trim()
          ? (localDateTimeToMs(accessEnds) ?? null)
          : null,
      });
      if (accessSale.error) {
        setError({ field: 'sale', message: accessSale.error });
        return;
      }
    }
    if (expiresAtMs != null && expiresAtMs <= nowMs) {
      if (!isTicket && !accessEndsOnPage) setShowAdvanced(true);
      setError(
        isTicket
          ? { field: 'event', message: saleWindowPastError('eventEnds') }
          : { field: 'access', message: saleWindowPastError('access') }
      );
      return;
    }
    if (transferable && resolvedRoyaltyBps != null && resolvedRoyaltyBps > 0) {
      const shareError = validateRoyaltyShares(resolvedRoyaltyShares);
      if (shareError) {
        setError({ field: 'royalty', message: shareError });
        return;
      }
    }
    const estimatedMetadata = dropCollectionMetadata({
      seriesName,
      coverSeat: isVariations ? (coverSeatValid ? coverSeat : 1) : null,
      coverUrl: collage.blob
        ? (resolveScarceMediaUrl(PLACEHOLDER_CID) ?? null)
        : null,
      collage,
    });
    const metadataBytes = collectionMetadataBytes(
      withCollectionProvenance(
        {
          collectionId,
          totalSupply: supply,
          title: title.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          mediaCid: PLACEHOLDER_CID,
          mediaHash: PLACEHOLDER_HASH,
          mediaUrl: resolveScarceMediaUrl(PLACEHOLDER_CID) ?? undefined,
          ...(expiresAtMs != null ? { expiresAtMs } : {}),
          extra: dropCreateExtra({
            kind: template.kind,
            audioFormat: isAudio ? musicFormat : null,
            playable: isAudio
              ? (pinnedMusic?.playable ??
                playableFromPinnedFiles(
                  trackFiles,
                  trackFiles.map(() => ({ cid: PLACEHOLDER_CID })),
                  trackFiles.map((_, index) =>
                    normalizeTrackLyrics(trackLyrics[index])
                      ? { cid: PLACEHOLDER_CID }
                      : null
                  )
                ))
              : null,
            writing: isWriting
              ? {
                  writingFormat,
                  writingManifest: PLACEHOLDER_CID,
                  chapterCount:
                    chapterFiles.length || pinnedWriting?.chapterCount || 0,
                }
              : null,
            isTicket,
            eventStartsMs,
            eventEndsMs,
            place: placeDraft,
            facets,
            facetMedium: createFacetMedium,
          }),
          ...(estimatedMetadata ? { metadata: estimatedMetadata } : {}),
        },
        accountId
      )
    );
    if (
      metadataBytes.template > MAX_COLLECTION_METADATA_BYTES ||
      metadataBytes.collection > MAX_COLLECTION_METADATA_BYTES
    ) {
      const trackListOverflow = isAudio && !description.trim();
      if (!trackListOverflow) setDescriptionOpen(true);
      setError(
        trackListOverflow
          ? {
              field: 'media',
              message: 'Too many tracks to publish. Remove a track.',
            }
          : {
              field: 'description',
              message: 'Too long to publish. Shorten the description.',
            }
      );
      return;
    }
    if (!canSubmit) return;
    if (dropCreateAllowlistNeedsSaleOpen(draftAllowlist.length, startTime)) {
      return;
    }

    const uploaderAccountId = accountId?.trim();
    if (!uploaderAccountId) {
      await connect();
      return;
    }
    let hub = await checkHub();
    if (hub?.status === 'unknown') {
      hubCheckRef.current = null;
      hub = await checkHub();
    }
    if (hub && hub.status !== 'found') hubCheckRef.current = null;
    // The contract still checks the hub; an unread hub would fail in the wallet.
    const blocked = hub
      ? hub.status === 'unknown'
        ? DROP_CREATE_HUB_UNREACHABLE
        : hubBlockedLine(hub)
      : null;
    setHubBlocked(blocked);
    if (blocked) {
      hubCheckRef.current = null;
      setReviewAttempt((n) => n + 1);
      return;
    }
    if (hub?.status === 'found') {
      const hubRoyaltyError =
        transferable && resolvedRoyaltyBps != null && resolvedRoyaltyBps > 0
          ? hubRoyaltyMergeError(
              hub.royalty,
              buildRoyaltyMap(resolvedRoyaltyBps, resolvedRoyaltyShares)
            )
          : null;
      if (hubRoyaltyError) {
        setError({ field: 'royalty', message: hubRoyaltyError });
        return;
      }
    }

    postcardImageRef.current = null;
    if (isPostcard && imageFile) {
      try {
        postcardImageRef.current = await prepareCoverJpeg(
          imageFile,
          COVER_JPEG_POSTCARD,
          postcardPan,
          'postcard.jpg'
        );
      } catch {
        setError({ field: 'media', message: 'Could not read that image.' });
        return;
      }
    }

    setDepositNear(
      dropCreateStorageDepositNear({
        metadataBytes: metadataBytes.template + metadataBytes.collection,
        collectionId,
        allowlist: draftAllowlist,
      })
    );
    setConfirmPhase(needsWalletConfirm ? 'ready' : 'review');
    setConfirmOpen(true);
  }, [
    isPostcard,
    postcardPan,
    checkHub,
    draftAllowlist,
    isConnected,
    connect,
    templateId,
    isVariations,
    isGeneratedSet,
    generatedSetReady,
    usePinnedCids,
    pinnedCidValid,
    variationFiles.length,
    pinnedLargeSet,
    imageFile,
    pinnedMusic,
    pinnedWriting,
    isAudio,
    isWriting,
    musicFormat,
    writingFormat,
    chapterFiles.length,
    supplyValid,
    title,
    isPassKind,
    maxRedeemsInput,
    coverSeat,
    coverSeatValid,
    supply,
    canSubmit,
    collage,
    collageImages.length,
    template,
    endTime,
    eventEnds,
    eventStarts,
    placeDraft,
    isTicket,
    accessSaleAnchored,
    accessEndsOnPage,
    accessEnds,
    startTime,
    transferable,
    resolvedRoyaltyBps,
    resolvedRoyaltyShares,
    accountId,
    needsWalletConfirm,
    seriesName,
    collectionId,
    description,
    trackFiles,
    trackLyrics,
    facets,
    createFacetMedium,
  ]);

  const walletNear = useWalletNearBalance(accountId, confirmOpen);
  const publishAfford = scarceBuyAfford({
    depositYocto: depositNear ? BigInt(nearToYocto(depositNear)) : null,
    nearBalanceYocto: walletNear.balanceYocto,
    payWithToken: false,
    tokenAmountIn: null,
    tokenBalance: null,
    tokenSymbol: null,
    tokenDecimals: 0,
    otherPayLabel: null,
  });
  const publishBlocked = publishAfford.blocked;

  const executeStartDrop = useCallback(async () => {
    if (startInFlightRef.current || publishBlocked) return;
    startInFlightRef.current = true;
    try {
      const uploaderAccountId = accountId?.trim();
      if (!uploaderAccountId) {
        await connect();
        return;
      }
      if (!collectionId || !depositNear) return;

      // Ignore cross-kind leftover pins — only the active template may use them.
      const musicPin = isAudio ? pinnedMusic : null;
      const clipPin =
        allowsOptionalClip && pinnedClip && pinnedClip.length > 0
          ? pinnedClip
          : null;
      const writingPin = isWriting ? pinnedWriting : null;
      const largePin =
        isVariations && variationSource === 'upload' ? pinnedLargeSet : null;
      const hasMatchingPin =
        musicPin != null ||
        clipPin != null ||
        writingPin != null ||
        largePin != null;

      // Phase 1 — pin heavy media without touching the wallet. Sheet stays open;
      // wallet approve is a separate confirm once phase is ready. Cancel aborts
      // the requests; files that already landed stay in the pin cache.
      const pinMedia = async (
        firstLabel: string,
        pin: (
          uploadClient: ReturnType<typeof createAppOnSocialClient>,
          signal: AbortSignal
        ) => Promise<void>
      ) => {
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        setConfirmPhase('uploading');
        setProgressLabel(firstLabel);
        setPending(true);
        try {
          await pin(
            createAppOnSocialClient(uploaderAccountId),
            controller.signal
          );
          setConfirmPhase(controller.signal.aborted ? 'review' : 'ready');
        } catch (cause) {
          setConfirmPhase('review');
          if (controller.signal.aborted) return;
          setError(null);
          setTxResult({
            type: 'error',
            msg: formatTxActionError(cause, txToastError.dropUploadFailed),
          });
        } finally {
          uploadAbortRef.current = null;
          setPending(false);
          setProgressLabel('');
        }
      };
      const pinCache = filePinCacheRef.current;

      if (isAudio && !musicPin) {
        await pinMedia(
          trackFiles.length > 1 ? 'Uploading tracks…' : 'Uploading track…',
          async (uploadClient, signal) => {
            const uploaded = await pinFilesOnce(
              uploadClient.storage,
              pinCache,
              trackFiles,
              signal
            );
            const lyricsUploaded = await pinOptionalFilesOnce(
              uploadClient.storage,
              pinCache,
              trackLyricsFiles(trackLyrics, trackFiles.length),
              signal
            );
            const playable = playableFromPinnedFiles(
              trackFiles,
              uploaded,
              lyricsUploaded
            );
            setProgressLabel('Uploading cover…');
            const cover = await pinFileOnce(
              uploadClient.storage,
              pinCache,
              imageFile!,
              signal
            );
            const coverHash = await sha256BlobBase64(imageFile!);
            const pinned = {
              playable,
              coverCid: cover.cid,
              coverHash,
            };
            const fingerprint = musicPinFingerprint({
              format: musicFormat,
              tracks: trackFiles,
              lyrics: trackLyrics,
              cover: imageFile!,
            });
            setHeldMusic({ pinned, fingerprint, cover: imageFile! });
            saveDropPinDraft({
              kind: 'music',
              templateId: 'audio',
              musicFormat,
              accountId: uploaderAccountId,
              fingerprint,
              savedAt: Date.now(),
              pinned,
            });
          }
        );
        return;
      }

      if (allowsOptionalClip && trackFiles.length > 0 && !clipPin) {
        await pinMedia('Uploading audio…', async (uploadClient, signal) => {
          const clipFile = trackFiles[0]!;
          const uploaded = await pinFilesOnce(
            uploadClient.storage,
            pinCache,
            [clipFile],
            signal
          );
          const playable = playableFromPinnedFiles([clipFile], uploaded);
          const fingerprint = clipPinFingerprint(clipFile);
          setHeldClip({ pinned: playable, fingerprint });
          saveDropPinDraft({
            kind: 'clip',
            templateId,
            accountId: uploaderAccountId,
            fingerprint,
            savedAt: Date.now(),
            pinned: { playable },
          });
        });
        return;
      }

      if (isWriting && !writingPin) {
        await pinMedia(
          chapterFiles.length > 1
            ? 'Uploading chapters…'
            : 'Uploading manuscript…',
          async (uploadClient, signal) => {
            const uploaded = await pinFilesOnce(
              uploadClient.storage,
              pinCache,
              chapterFiles,
              signal
            );
            const chapters = chaptersFromPinnedFiles(chapterFiles, uploaded);
            let bookPdf:
              | ReturnType<typeof bookPdfRefFromPinnedFile>
              | undefined;
            if (bookPdfFile && writingFormat === 'book') {
              setProgressLabel('Uploading book PDF…');
              const pdfPinned = await pinFileOnce(
                uploadClient.storage,
                pinCache,
                bookPdfFile,
                signal
              );
              bookPdf = bookPdfRefFromPinnedFile(bookPdfFile, pdfPinned);
            }
            setProgressLabel('Uploading text…');
            const manifesto = buildWritingManifest({
              title: title.trim() || undefined,
              chapters,
              ...(bookPdf ? { bookPdf } : {}),
            });
            const manifestoPinned = await uploadClient.storage.uploadJson(
              manifesto,
              { signal }
            );
            setProgressLabel('Uploading cover…');
            const cover = await pinFileOnce(
              uploadClient.storage,
              pinCache,
              imageFile!,
              signal
            );
            const coverHash = await sha256BlobBase64(imageFile!);
            const pinned = {
              writingManifestCid: manifestoPinned.cid,
              writingFormat,
              chapterCount: chapters.length,
              coverCid: cover.cid,
              coverHash,
              hasBookPdf: Boolean(bookPdf),
            };
            const fingerprint = writingPinFingerprint({
              format: writingFormat,
              chapters: chapterFiles,
              cover: imageFile!,
              bookPdf: bookPdfFile,
            });
            setHeldWriting({ pinned, fingerprint, cover: imageFile! });
            saveDropPinDraft({
              kind: 'writing',
              templateId: 'writing',
              writingFormat,
              accountId: uploaderAccountId,
              fingerprint,
              savedAt: Date.now(),
              pinned,
            });
          }
        );
        return;
      }

      // A resumed pin carries the cover from before the refresh. A cover
      // picked since then uploads alone and replaces it.
      const resumedCoverPin = musicPin
        ? heldMusic
        : writingPin
          ? heldWriting
          : null;
      if (imageFile && resumedCoverPin && resumedCoverPin.cover !== imageFile) {
        await pinMedia('Uploading cover…', async (uploadClient, signal) => {
          const cover = await pinFileOnce(
            uploadClient.storage,
            pinCache,
            imageFile,
            signal
          );
          const coverHash = await sha256BlobBase64(imageFile);
          const savedAt = Date.now();
          if (musicPin && heldMusic) {
            const pinned = { ...musicPin, coverCid: cover.cid, coverHash };
            setHeldMusic({ ...heldMusic, pinned, cover: imageFile });
            saveDropPinDraft({
              kind: 'music',
              templateId: 'audio',
              musicFormat,
              accountId: uploaderAccountId,
              fingerprint: heldMusic.fingerprint,
              savedAt,
              pinned,
            });
          } else if (writingPin && heldWriting) {
            const pinned = { ...writingPin, coverCid: cover.cid, coverHash };
            setHeldWriting({ ...heldWriting, pinned, cover: imageFile });
            saveDropPinDraft({
              kind: 'writing',
              templateId: 'writing',
              writingFormat: writingPin.writingFormat,
              accountId: uploaderAccountId,
              fingerprint: heldWriting.fingerprint,
              savedAt,
              pinned,
            });
          }
        });
        return;
      }

      if (isLargeUpload && !largePin) {
        await pinMedia('Uploading set…', async (uploadClient, signal) => {
          const { imagesZip } = await buildVariationSetZip(variationFiles);
          const uploaded =
            await uploadClient.scarces.collections.uploadVariationSet({
              imagesZip,
              signal,
            });
          const pinned = {
            cid: uploaded.variations.cid,
            ext: uploaded.variations.ext,
            pieceCount: variationFiles.length,
          };
          const fingerprint = largeSetPinFingerprint(variationFiles);
          setHeldLargeSet({ pinned, fingerprint });
          saveDropPinDraft({
            kind: 'large-set',
            templateId,
            accountId: uploaderAccountId,
            fingerprint,
            savedAt: Date.now(),
            pinned,
          });
        });
        return;
      }

      const startNs = localDateTimeToNs(startTime);
      const eventStartsMs = eventStarts
        ? localDateTimeToMs(eventStarts)
        : undefined;
      const eventEndsMs = eventEnds ? localDateTimeToMs(eventEnds) : undefined;
      const ticketSale = isTicket
        ? dropCreateTicketSaleWindow({
            saleOpensMs: startTime.trim()
              ? (localDateTimeToMs(startTime) ?? null)
              : null,
            saleClosesMs: endTime.trim()
              ? (localDateTimeToMs(endTime) ?? null)
              : null,
            eventEndsMs: eventEndsMs ?? null,
          })
        : null;
      const endNs =
        ticketSale != null && ticketSale.closesMs != null && !endTime.trim()
          ? (BigInt(ticketSale.closesMs) * 1_000_000n).toString()
          : localDateTimeToNs(endTime);
      const expiresAtMs = isTicket
        ? eventEndsMs
        : accessEnds
          ? localDateTimeToMs(accessEnds)
          : undefined;
      const perWallet = Number.parseInt(perWalletInput, 10);

      // Phase 2 — pins ready (or light path); a set cover uploads, then the
      // wallet opens.
      const uploadsCover = isVariations && collage.blob != null;
      const coverAbort = uploadsCover ? new AbortController() : null;
      uploadAbortRef.current = coverAbort;
      setConfirmPhase(uploadsCover ? 'uploading' : 'listing');
      setPending(true);
      setProgressLabel(
        uploadsCover ? 'Uploading cover…' : 'Confirm in wallet…'
      );
      try {
        const { accountId: signerId, wallet } = await getSigningWallet();
        const client = createAppScarcesWalletClient(signerId, wallet);

        let collageCoverUrl: string | null = null;
        if (coverAbort && collage.blob) {
          try {
            const coverFile = new File([collage.blob], 'drop-cover.png', {
              type: 'image/png',
            });
            const pinnedCover = await client.storage.upload(coverFile, {
              signal: coverAbort.signal,
            });
            collageCoverUrl =
              resolveScarceMediaUrl(pinnedCover.cid) ??
              (pinnedCover.cid ? `ipfs://${pinnedCover.cid}` : null);
            if (!collageCoverUrl) {
              throw new Error('Cover upload returned no CID.');
            }
          } catch (cause) {
            if (!coverAbort.signal.aborted) {
              setError(null);
              setTxResult({
                type: 'error',
                msg: formatTxActionError(
                  cause,
                  txToastError.dropCoverUploadFailed
                ),
              });
            }
            setConfirmPhase(hasMatchingPin ? 'ready' : 'review');
            return;
          } finally {
            uploadAbortRef.current = null;
          }
          if (coverAbort.signal.aborted) {
            setConfirmPhase(hasMatchingPin ? 'ready' : 'review');
            return;
          }
          setConfirmPhase('listing');
          setProgressLabel('Confirm in wallet…');
        }

        const collectionMetadata = dropCollectionMetadata({
          seriesName,
          coverSeat: isVariations ? (coverSeatValid ? coverSeat : 1) : null,
          coverUrl: collageCoverUrl,
          collage,
        });

        const singleImage = isPostcard ? postcardImageRef.current : imageFile;

        const response = await client.scarces.collections.create(
          {
            collectionId,
            totalSupply: supply,
            title: title.trim(),
            ...(isVariations
              ? usePinnedCids
                ? {
                    variationsCid: variationsCid.trim(),
                    ...(variationsExt !== 'png' ? { variationsExt } : {}),
                  }
                : largePin
                  ? {
                      variationsCid: largePin.cid,
                      ...(largePin.ext !== 'png'
                        ? { variationsExt: largePin.ext }
                        : {}),
                    }
                  : { images: variationFiles }
              : isAudio && musicPin
                ? {
                    mediaCid: musicPin.coverCid,
                    mediaHash: musicPin.coverHash,
                  }
                : isWriting && writingPin
                  ? {
                      mediaCid: writingPin.coverCid,
                      mediaHash: writingPin.coverHash,
                    }
                  : { image: singleImage! }),
            ...(usePinnedCids && traitsCid.trim()
              ? { referenceCid: traitsCid.trim() }
              : {}),
            ...(isVariations && randomAssign ? { randomAssignment: true } : {}),
            transferable,
            burnable,
            uncancellable,
            renewable,
            extra: dropCreateExtra({
              kind: template.kind,
              audioFormat: isAudio ? musicFormat : null,
              playable: isAudio ? musicPin?.playable : clipPin,
              writing:
                isWriting && writingPin
                  ? {
                      writingFormat: writingPin.writingFormat,
                      writingManifest: writingPin.writingManifestCid,
                      chapterCount: writingPin.chapterCount,
                    }
                  : null,
              isTicket,
              eventStartsMs,
              eventEndsMs,
              place: placeDraft,
              facets,
              facetMedium: createFacetMedium,
            }),
            ...(collectionMetadata ? { metadata: collectionMetadata } : {}),
            ...dropCreatePriceFields(price, priceUnit),
            ...(description.trim() ? { description: description.trim() } : {}),
            ...(startNs ? { startTime: startNs } : {}),
            ...(endNs ? { endTime: endNs } : {}),
            ...(expiresAtMs != null ? { expiresAtMs } : {}),
            ...(Number.isSafeInteger(perWallet) && perWallet > 0
              ? { maxPerWallet: perWallet }
              : {}),
            ...(maxRedeems != null ? { maxRedeems } : {}),
            ...(transferable &&
            resolvedRoyaltyBps != null &&
            resolvedRoyaltyBps > 0
              ? (() => {
                  const royalty = buildRoyaltyMap(
                    resolvedRoyaltyBps,
                    resolvedRoyaltyShares
                  );
                  return royalty ? { royalty } : {};
                })()
              : {}),
            ...(appId ? { appId } : {}),
          },
          {
            depositYocto: nearToYocto(depositNear),
            ...(draftAllowlist.length > 0 ? { allowlist: draftAllowlist } : {}),
          }
        );
        let idTaken = false;
        const confirmed = await trackTransaction({
          txHashes: collectRelayTxHashes(response),
          successMessage: txToastSuccess.collectionCreated,
          failureMessage: txToastError.createCollectionFailed,
          onFailure: (message) => {
            idTaken = isDropIdTakenError(message);
          },
        });
        if (!confirmed) {
          if (idTaken) {
            setIdSuffix(randomDropIdSuffix());
            setTxResult({ type: 'error', msg: txToastError.dropIdTaken });
          }
          setConfirmPhase(hasMatchingPin ? 'ready' : 'review');
          return;
        }

        clearDropPinDraft();
        clearDropFormDraft(uploaderAccountId);
        setHeldMusic(null);
        setHeldClip(null);
        setHeldWriting(null);
        setHeldLargeSet(null);
        setConfirmOpen(false);
        openDrop({
          href: collectionPath(collectionId),
          initial: seedCollectionViewFromPeek({
            collectionId,
            title: title.trim(),
            creatorId: accountId,
          }),
        });
        resetCreateForm();
      } catch (cause) {
        if (isWalletUserCancellation(cause)) {
          setConfirmPhase(hasMatchingPin ? 'ready' : 'review');
          return;
        }
        setError(null);
        const idTaken = isDropIdTakenError(
          cause instanceof Error ? cause.message : String(cause)
        );
        if (idTaken) setIdSuffix(randomDropIdSuffix());
        setTxResult({
          type: 'error',
          msg: idTaken
            ? txToastError.dropIdTaken
            : formatTxActionError(cause, txToastError.createCollectionFailed),
        });
        setConfirmPhase(hasMatchingPin ? 'ready' : 'review');
      } finally {
        uploadAbortRef.current = null;
        setPending(false);
        setProgressLabel('');
      }
    } finally {
      startInFlightRef.current = false;
    }
  }, [
    accountId,
    connect,
    collectionId,
    isAudio,
    allowsOptionalClip,
    pinnedMusic,
    pinnedClip,
    trackFiles,
    trackLyrics,
    imageFile,
    isPostcard,
    musicFormat,
    isWriting,
    pinnedWriting,
    chapterFiles,
    bookPdfFile,
    writingFormat,
    facets,
    title,
    isLargeUpload,
    openDrop,
    pinnedLargeSet,
    variationFiles,
    variationSource,
    templateId,
    startTime,
    endTime,
    eventStarts,
    eventEnds,
    placeDraft,
    isTicket,
    renewable,
    accessEnds,
    perWalletInput,
    seriesName,
    isVariations,
    coverSeat,
    coverSeatValid,
    collage,
    getSigningWallet,
    supply,
    usePinnedCids,
    variationsCid,
    variationsExt,
    traitsCid,
    randomAssign,
    transferable,
    burnable,
    uncancellable,
    template,
    createFacetMedium,
    price,
    priceUnit,
    description,
    maxRedeems,
    resolvedRoyaltyBps,
    resolvedRoyaltyShares,
    appId,
    trackTransaction,
    setTxResult,
    draftAllowlist,
    resetCreateForm,
    depositNear,
    heldMusic,
    heldWriting,
    publishBlocked,
  ]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void openStartConfirm();
  };

  const facetRowLabel = createFacetMedium
    ? dropFacetFieldLabel(createFacetMedium)
    : 'Style';
  const royaltyRowValue =
    resolvedRoyaltyBps == null
      ? 'Required'
      : dropCreateRoyaltySummary({
          percentLabel: `${formatRoyaltyPercent(resolvedRoyaltyBps)}%`,
          isNone: resolvedRoyaltyBps <= 0,
          splitCount: resolvedRoyaltyShares.length,
        });
  const allowlistNeedsOpen = dropCreateAllowlistNeedsSaleOpen(
    draftAllowlist.length,
    startTime
  );
  const earlierSaleCloseStays = dropCreateEarlierSaleCloseStays(
    endTime.trim() ? localDateTimeToMs(endTime) : null,
    isTicket
      ? eventEnds.trim()
        ? localDateTimeToMs(eventEnds)
        : null
      : accessSaleAnchored && accessEnds.trim()
        ? localDateTimeToMs(accessEnds)
        : null
  );
  const earlierSaleCloseHint = isTicket
    ? DROP_CREATE_EARLIER_SALE_CLOSE_HINT
    : dropCreateAccessEarlierCloseHint(template.unit);
  const saleRowValue = allowlistNeedsOpen
    ? DROP_CREATE_OPENS_REQUIRED
    : dropCreateSaleWindowSummary(
        startTime ? formatScheduleLabel(startTime) : 'Now',
        dropCreateSaleCloseShown({
          isTicket,
          endTimeLabel: endTime ? formatScheduleLabel(endTime) : '',
          eventEndsLabel: eventEnds ? formatScheduleLabel(eventEnds) : '',
          accessAnchored: accessSaleAnchored,
          accessEndsLabel: accessEnds ? formatScheduleLabel(accessEnds) : '',
        })
      );
  const perWalletRowValue = dropCreatePerWalletSummary(
    perWalletInput,
    template.unit,
    template.unitSingular
  );
  const transferableRowValue = dropCreateTransferableSummary(transferable);
  const burnableRowValue = dropCreateBurnableSummary(burnable);
  const uncancellableRowValue = dropCreateCancellableSummary(uncancellable);
  const fieldError = (field: DropCreateFieldError['field']) =>
    error?.field === field ? (
      <p
        className="profile-support-error"
        role="alert"
        tabIndex={-1}
        data-drop-create-error=""
      >
        {error.message}
      </p>
    ) : null;
  const accessEndsGroup = (
    <div
      className="drop-create-extra-event"
      role="group"
      aria-label="Access ends"
    >
      <span className="drop-create-extra-row-label">Access ends</span>
      <DropScheduleCell
        label="Ends"
        value={accessEnds ? formatScheduleLabel(accessEnds) : ''}
        empty={template.requiresAccessEnd ? 'Required' : 'No end'}
        clearLabel="Clear access end"
        disabled={pending}
        missing={missing?.accessEnds}
        onOpen={() => setScheduleField('access')}
        onClear={() => setAccessEnds('')}
      />
      {template.requiresAccessEnd || accessEnds ? (
        <p className="drop-create-advanced-hint">
          {dropCreateExtraHint('access')}
        </p>
      ) : null}
      {fieldError('access')}
    </div>
  );
  const renewalsRow = renewalsApply ? (
    <DropCreateExtraRow
      label={dropCreateExtraRowLabel('renewals', { isTicket })}
      value={dropCreateRenewalsChoice(renewable)}
      disabled={pending}
      onClick={() => openExtraSheet('renewals')}
    />
  ) : null;
  const checkInsRow = (
    <DropCreateExtraRow
      label={DROP_CREATE_CHECK_INS_LABEL}
      value={dropCreatePassCheckInsSummary(maxRedeemsInput)}
      disabled={pending}
      onClick={() => openExtraSheet('checkIns')}
    />
  );
  const dealShowsSupply = dropCreateDealShowsSupplyField({
    isGeneratedSet,
    isVariations,
  });
  const setDealCount = dropCreateSetDealCount({
    isVariations,
    fileCount: variationFiles.length,
    pinnedPieceCount: pinnedLargeSet?.pieceCount ?? 0,
    generatedCount: isGeneratedSet && generatedSetReady ? editionSupply : 0,
  });
  const setDealLabel =
    setDealCount == null ? null : dropCreateSetDealLabel(setDealCount);
  const imageIsCover = isAudio || isWriting || isPassKind;

  // Layout phase: the opener still holds focus before the form hides.
  useLayoutEffect(() => {
    if (studioOpen === studioWasOpenRef.current) return;
    studioWasOpenRef.current = studioOpen;
    if (studioOpen) {
      const active = document.activeElement;
      studioOpenerRef.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : null;
      // The region, not its first field — a text field would raise the
      // phone keyboard on every open.
      studioPageRef.current?.focus({ preventScroll: true });
      return;
    }
    const opener = studioOpenerRef.current;
    studioOpenerRef.current = null;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }, [studioOpen]);

  useEffect(() => {
    if (!studioOpen || studioHelpOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      setStudioOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [studioOpen, studioHelpOpen]);

  return (
    <OsAppScreen
      title={dropCreateScreenTitle(studioOpen)}
      headerOwnsConnect={!studioOpen}
      compactChrome
      glassChrome
      scrollRootRef={scrollRootRef}
      style={screenStyle}
      actions={
        studioOpen ? (
          <>
            <OsIconAction
              ariaLabel="How the layer studio works"
              aria-expanded={studioHelpOpen}
              aria-haspopup="dialog"
              onClick={() => setStudioHelpOpen(true)}
            >
              <QuestionMarkCircleFillIcon
                aria-hidden
                className="glass-sheet-close-icon"
              />
            </OsIconAction>
            <OsSheetActions
              layout="row-compact"
              tone="frosted-primary"
              size="sm"
              borderless
              className="os-header-commit"
            >
              <OsSheetAction
                variant="primary"
                ready={Boolean(design?.canGenerate)}
                pending={Boolean(design?.working)}
                pendingLabel="Generating…"
                disabled={!design?.canGenerate}
                onClick={() => builderRef.current?.generate()}
              >
                Generate
              </OsSheetAction>
            </OsSheetActions>
          </>
        ) : (
          <>
            <OsIconAction
              ariaLabel={`About ${template.helpTitle}`}
              aria-expanded={helpOpen}
              aria-haspopup="dialog"
              onClick={() => setHelpOpen(true)}
            >
              <QuestionMarkCircleFillIcon
                aria-hidden
                className="glass-sheet-close-icon"
              />
            </OsIconAction>
            <OsSheetActions
              layout="row-compact"
              tone="frosted-primary"
              size="sm"
              borderless
              className="os-header-commit"
            >
              <OsSheetAction
                type="button"
                variant="primary"
                ready={!hubBlocked && (canSubmit || needsWalletConfirm)}
                pending={pending}
                pendingLabel={progressLabel}
                disabled={pending}
                onClick={() => {
                  void openStartConfirm();
                }}
              >
                {!isConnected && !(isLoading && signedInHint)
                  ? 'Connect'
                  : 'Review'}
              </OsSheetAction>
            </OsSheetActions>
          </>
        )
      }
      toolbar={
        studioOpen ? undefined : (
          <OsAppChromeToolbarRail
            hidden={toolbarHidden}
            className="drop-template-toolbar"
          >
            <OsChipRail
              className="drop-kind-rail"
              ariaLabel="What are you dropping?"
              items={DROP_TEMPLATES.map((entry) => ({
                id: entry.id,
                label: entry.label,
              }))}
              value={templateId}
              disabled={pending}
              reselect
              tabIdFor={(id) => fieldId(`kind-${id}`)}
              ariaControls={fieldId('form')}
              onValueChange={(id) => {
                const entry = DROP_TEMPLATES.find((t) => t.id === id);
                if (entry) applyTemplate(entry);
              }}
            />
          </OsAppChromeToolbarRail>
        )
      }
      leading={
        <OsHeaderBack
          fallbackHref={dropCreateBackHref(appId)}
          disabled={pending && !studioOpen}
          onBack={() => {
            if (studioOpen) {
              setStudioOpen(false);
              return;
            }
            handleDockBack();
          }}
        />
      }
    >
      {/* The studio is hidden (not unmounted) when closed so uploaded layers
          and an in-flight server render survive stepping back to the form. */}
      {isGeneratedSet || generateJobId ? (
        <div
          ref={studioPageRef}
          className={DROP_STUDIO_PAGE_CLASS}
          role="region"
          aria-label="Layer studio"
          tabIndex={-1}
          style={studioOpen ? undefined : { display: 'none' }}
        >
          <GenerativeDropBuilder
            ref={builderRef}
            disabled={pending}
            upload={uploadVariationArchives}
            remoteStart={startServerGeneration}
            remotePoll={pollServerGeneration}
            onGenerated={onGenerated}
            resumeJobId={accountId ? generateJobId : null}
            onJobStarted={persistGenerateJob}
            onJobCleared={clearGenerateJob}
            onDesignChange={setDesign}
          />
        </div>
      ) : null}
      <form
        id={fieldId('form')}
        role="tabpanel"
        aria-labelledby={fieldId(`kind-${templateId}`)}
        className={DROP_CREATE_FORM_CLASS}
        data-drop-create-back={dropCreateBackHref(appId)}
        data-drop-create-series={seriesName.trim() || undefined}
        ref={markFormReady}
        data-keyboard={formKeyboardOpen ? 'open' : undefined}
        style={studioOpen ? { display: 'none' } : undefined}
        onFocusCapture={handleFormFocusCapture}
        onBlurCapture={handleFormBlurCapture}
        onSubmit={handleSubmit}
      >
        <p
          className={`drop-kind-lede${hubBlocked ? ' is-blocked' : ''}`}
          aria-live="polite"
          tabIndex={hubBlocked ? -1 : undefined}
          data-drop-create-error={hubBlocked ? '' : undefined}
        >
          {hubBlocked ? (
            hubBlocked
          ) : setAside && !hasDiscardableDraft ? (
            <>
              {dropCreateSetAsideLabel(
                setAside.form?.templateId ??
                  (setAside.pin ? dropPinDraftTemplateId(setAside.pin) : '')
              )}{' '}
              <button
                type="button"
                className="os-text-action os-disabled-ink"
                disabled={pending}
                onClick={resumeSetAside}
              >
                Resume
              </button>
            </>
          ) : (
            template.tagline
          )}
        </p>
        {needsWalletConfirm ? (
          <div className="drop-pin-resume" role="status">
            <p className="drop-media-ready-chip">{pinResumeLabel}</p>
          </div>
        ) : null}

        <div className="drop-create-stage">
          <div className="drop-create-section" data-drop-create-section="work">
            {isAudio ? (
              <div className="drop-create-mode">
                <DropCreateOptions
                  label="Release format"
                  value={musicFormat}
                  options={MUSIC_FORMAT_OPTIONS}
                  disabled={pending}
                  onChange={setMusicReleaseFormat}
                />
              </div>
            ) : isWriting ? (
              <div className="drop-create-mode">
                <DropCreateOptions
                  label="Writing format"
                  value={writingFormat}
                  options={WRITING_FORMAT_OPTIONS}
                  disabled={pending}
                  onChange={setWritingReleaseFormat}
                />
              </div>
            ) : allowsSets ? (
              <div className="drop-create-mode">
                <DropCreateOptions
                  label="Artwork mode"
                  className="drop-create-artwork-line"
                  value={artMode}
                  options={ART_MODE_OPTIONS}
                  disabled={pending}
                  onChange={selectArtMode}
                />
                {isVariations ? (
                  <DropCreateOptions
                    label="How the set is made"
                    className="drop-create-set-source"
                    value={variationSource}
                    options={SET_SOURCE_OPTIONS}
                    disabled={pending}
                    onChange={selectVariationSource}
                  />
                ) : null}
              </div>
            ) : null}

            {isGeneratedSet && !generatedSetReady ? (
              <button
                type="button"
                className={dropCreatePiecePickerClass('studio')}
                onClick={() => setStudioOpen(true)}
                disabled={pending}
              >
                <span className="drop-cover-placeholder">
                  <strong>
                    {design?.working
                      ? 'Generating your set…'
                      : design && design.traits > 0
                        ? 'Continue designing'
                        : 'Design your set'}
                  </strong>
                  {design?.working ? null : (
                    <small>
                      {design && design.traits > 0
                        ? `${design.layers} ${design.layers === 1 ? 'layer' : 'layers'} · ${design.traits} trait ${design.traits === 1 ? 'image' : 'images'} so far`
                        : 'PNG or WebP layers'}
                    </small>
                  )}
                </span>
              </button>
            ) : null}

            {isVariations && variationSource === 'upload' ? (
              variationFiles.length === 0 ? (
                pinnedLargeSet ? (
                  <div className="guild-field">
                    <div
                      className="app-storage-presets"
                      role="group"
                      aria-label="Set actions"
                    >
                      <OsChipAction
                        disabled={pending}
                        onClick={() => openVariationPicker('replace')}
                      >
                        Replace set
                      </OsChipAction>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={`${dropCreatePiecePickerClass()}${
                      missing?.set ? ' is-missing' : ''
                    }`}
                    onClick={() => openVariationPicker('replace')}
                    disabled={pending}
                    data-drop-create-missing={missing?.set ? '' : undefined}
                  >
                    <span className="drop-cover-placeholder">
                      <strong>
                        {missing?.set ? 'Set required' : 'Add your set'}
                      </strong>
                      <small>
                        {MIN_VARIATIONS}–{MAX_SET_PIECES.toLocaleString()}{' '}
                        images · same format · ≤
                        {dropCreateFileCap(POST_IMAGE_MAX_BYTES)} each
                      </small>
                    </span>
                  </button>
                )
              ) : (
                <DropVariationSetManager
                  previews={variationPreviews}
                  totalCount={variationFiles.length}
                  coverSeat={coverSeatValid ? coverSeat : 1}
                  disabled={pending}
                  sortable={!isLargeUpload}
                  canAddMore={variationFiles.length < MAX_SET_PIECES}
                  onRemove={removeVariationAt}
                  onReorder={isLargeUpload ? undefined : reorderVariations}
                  onSetCover={(seat) => setCoverSeatInput(String(seat))}
                  onAddMore={() => openVariationPicker('append')}
                  onReplace={() => openVariationPicker('replace')}
                />
              )
            ) : null}

            {isGeneratedSet && generatedSetReady ? (
              <>
                {generatedPreviews.length > 0 ? (
                  <div
                    className="gen-preview-grid"
                    aria-label="Generated set previews"
                  >
                    {generatedPreviews.map((src, index) => (
                      <img
                        key={src}
                        src={src}
                        alt={`Generated piece ${index + 1}`}
                      />
                    ))}
                  </div>
                ) : null}
                {generatedRarity ? (
                  <ul className="collection-set-peek-rarity">
                    {formatGenerativeRarityLines(generatedRarity).map(
                      (line) => (
                        <li key={line}>{line}</li>
                      )
                    )}
                  </ul>
                ) : null}
                <div
                  className="app-storage-presets"
                  role="group"
                  aria-label="Set actions"
                >
                  <OsChipAction
                    disabled={pending}
                    onClick={() => setStudioOpen(true)}
                  >
                    Continue designing
                  </OsChipAction>
                  <OsChipAction
                    disabled={pending}
                    onClick={() => {
                      clearGenerateSetMedia();
                      setVariationSource('generate');
                      setStudioOpen(true);
                    }}
                  >
                    Replace set
                  </OsChipAction>
                </div>
              </>
            ) : null}

            {/*
              Cover seat: upload strip / manage sets Cover. Number field
              only when there is no strip (generated set).
            */}
            {generatedSetReady ? (
              <label className="guild-field" htmlFor={fieldId('cover-seat')}>
                <span>Cover piece</span>
                <SuffixField
                  id={fieldId('cover-seat')}
                  value={coverSeatInput}
                  onValueChange={(value) =>
                    setCoverSeatInput(
                      dropCreateSupplyInput(
                        value,
                        supplyValid ? supply : MAX_SET_PIECES
                      )
                    )
                  }
                  placeholder="1"
                  aria-label="Cover piece number"
                  suffix={supplyValid ? `of ${supply}` : 'piece #'}
                  disabled={pending}
                />
              </label>
            ) : null}

            {isVariations && collageImages.length > 0 ? (
              <DropCoverCollagePicker
                images={collageImages}
                coverSeat={coverSeatValid ? coverSeat : 1}
                uniqueCount={supplyValid ? supply : collageImages.length}
                title={title}
                disabled={pending}
                value={collage}
                onChange={setCollage}
              />
            ) : null}

            {isVariations &&
            !isGeneratedSet &&
            !traitsCid.trim() &&
            (variationFiles.length > 0 || pinnedLargeSet != null) ? (
              <div className="guild-field">
                <span>Mint order</span>
                <DropCreateOptions
                  label="Mint order"
                  value={randomAssign ? 'random' : 'order'}
                  options={MINT_ORDER_OPTIONS}
                  disabled={pending}
                  onChange={(next) => setRandomAssign(next === 'random')}
                />
              </div>
            ) : null}

            {!isVariations ? (
              imagePreview ? (
                <div className="guild-field">
                  <DropArtworkPreview
                    src={imagePreview}
                    label={imageIsCover ? 'Cover preview' : 'Artwork preview'}
                    disabled={pending}
                    {...(isPostcard
                      ? {
                          frame: {
                            pan: postcardPan,
                            onPanChange: setPostcardPan,
                          },
                        }
                      : {})}
                  />
                  <div
                    className="app-storage-presets"
                    role="group"
                    aria-label={
                      imageIsCover ? 'Cover actions' : 'Artwork actions'
                    }
                  >
                    <OsChipAction
                      disabled={pending}
                      onClick={() => imageInputRef.current?.click()}
                    >
                      Replace
                    </OsChipAction>
                  </div>
                </div>
              ) : pinnedMusic || pinnedWriting ? (
                <div className="guild-field">
                  <div
                    className="app-storage-presets"
                    role="group"
                    aria-label={
                      imageIsCover ? 'Cover actions' : 'Artwork actions'
                    }
                  >
                    <OsChipAction
                      disabled={pending}
                      onClick={() => imageInputRef.current?.click()}
                    >
                      Replace cover
                    </OsChipAction>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className={`${dropCreatePiecePickerClass(
                    isPostcard ? 'postcard' : 'piece'
                  )}${missing?.art ? ' is-missing' : ''}`}
                  onClick={() => imageInputRef.current?.click()}
                  disabled={pending}
                  data-drop-create-missing={missing?.art ? '' : undefined}
                >
                  <span className="drop-cover-placeholder">
                    <strong>
                      {missing?.art
                        ? imageIsCover
                          ? 'Cover required'
                          : 'Artwork required'
                        : imageIsCover
                          ? 'Add cover'
                          : 'Add artwork'}
                    </strong>
                    <small>
                      JPG, PNG, or WebP · ≤{dropCreateFileCap(imageCapBytes)}
                    </small>
                  </span>
                </button>
              )
            ) : null}
            {!isVariations ? (
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="scarce-cover-file-input"
                tabIndex={-1}
                aria-hidden
                disabled={pending}
                onChange={onImageChange}
              />
            ) : null}
            {isAudio ? (
              <div
                className="drop-create-attach"
                data-drop-create-attach="audio"
              >
                {trackFiles.length > 0 ? (
                  <DropTrackPreviewList
                    files={trackFiles}
                    lyrics={trackLyrics}
                    disabled={pending}
                    sortable={isMultiTrackAudioFormat(musicFormat)}
                    onRemove={removeTrackAt}
                    onReorder={reorderTracks}
                    onLyricsChange={setTrackLyricsAt}
                  />
                ) : pinnedMusic ? null : (
                  <>
                    <button
                      type="button"
                      className={`drop-create-attach-action${
                        missing?.tracks ? ' is-missing' : ''
                      }`}
                      disabled={pending}
                      data-drop-create-missing={
                        missing?.tracks ? '' : undefined
                      }
                      onClick={() => tracksInputRef.current?.click()}
                    >
                      {missing?.tracks
                        ? dropCreateAttachMissing(audioAttachKind)
                        : dropCreateAttachAction(audioAttachKind)}
                    </button>
                    <p className="drop-create-attach-hint">
                      {dropCreateAttachHint(musicFormat, {
                        maxTracks: DROP_AUDIO_MAX_TRACKS,
                      })}
                    </p>
                  </>
                )}
                {trackFiles.length > 0 || pinnedMusic ? (
                  <div
                    className="app-storage-presets"
                    role="group"
                    aria-label={`${audioPartTitle(musicFormat)} actions`}
                  >
                    <OsChipAction
                      disabled={
                        pending ||
                        (isMultiTrackAudioFormat(musicFormat) &&
                          trackFiles.length >= DROP_AUDIO_MAX_TRACKS)
                      }
                      onClick={() => tracksInputRef.current?.click()}
                    >
                      {trackFiles.length === 0
                        ? dropCreateAttachAction(audioAttachKind)
                        : musicFormat === 'single'
                          ? 'Replace track'
                          : 'Add more'}
                    </OsChipAction>
                    {trackFiles.length > 0 ? (
                      <OsChipAction
                        disabled={pending}
                        onClick={() => {
                          setTrackFiles([]);
                          setTrackLyrics([]);
                          setError(null);
                        }}
                      >
                        Clear
                      </OsChipAction>
                    ) : null}
                  </div>
                ) : null}
                <input
                  ref={tracksInputRef}
                  type="file"
                  accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.webm"
                  multiple={isMultiTrackAudioFormat(musicFormat)}
                  className="scarce-cover-file-input"
                  tabIndex={-1}
                  aria-hidden
                  disabled={pending}
                  onChange={onTracksChange}
                />
              </div>
            ) : null}
            {allowsOptionalClip ? (
              <div
                className="drop-create-attach"
                data-drop-create-attach="clip"
              >
                {trackFiles.length > 0 ? (
                  <DropTrackPreviewList
                    files={trackFiles}
                    disabled={pending}
                    ariaLabel="Audio"
                    onRemove={() => {
                      clearOptionalClip();
                    }}
                  />
                ) : pinnedClip && pinnedClip.length > 0 ? null : (
                  <>
                    <button
                      type="button"
                      className="drop-create-attach-action"
                      disabled={pending}
                      onClick={() => tracksInputRef.current?.click()}
                    >
                      {dropCreateAttachAction('audio')}
                    </button>
                  </>
                )}
                {trackFiles.length > 0 ||
                (pinnedClip && pinnedClip.length > 0) ? (
                  <div
                    className="app-storage-presets"
                    role="group"
                    aria-label="Audio actions"
                  >
                    <OsChipAction
                      disabled={pending}
                      onClick={() => tracksInputRef.current?.click()}
                    >
                      {trackFiles.length === 0 ? 'Add audio' : 'Replace audio'}
                    </OsChipAction>
                    <OsChipAction
                      disabled={pending}
                      onClick={clearOptionalClip}
                    >
                      Clear
                    </OsChipAction>
                  </div>
                ) : null}
                <input
                  ref={tracksInputRef}
                  type="file"
                  accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.webm"
                  className="drop-clip-file-input"
                  tabIndex={-1}
                  aria-hidden
                  disabled={pending}
                  onChange={onClipChange}
                />
              </div>
            ) : null}
            {isWriting ? (
              <div
                className="drop-create-attach"
                data-drop-create-attach="writing"
              >
                {chapterFiles.length > 0 ? (
                  <DropChapterPreviewList
                    files={chapterFiles}
                    disabled={pending}
                    sortable={writingFormat === 'book'}
                    onRemove={removeChapterAt}
                    onReorder={reorderChapters}
                  />
                ) : pinnedWriting ? null : (
                  <>
                    <button
                      type="button"
                      className={`drop-create-attach-action${
                        missing?.writing ? ' is-missing' : ''
                      }`}
                      disabled={pending}
                      data-drop-create-missing={
                        missing?.writing ? '' : undefined
                      }
                      onClick={() => chaptersInputRef.current?.click()}
                    >
                      {missing?.writing
                        ? dropCreateAttachMissing(writingAttachKind)
                        : dropCreateAttachAction(writingAttachKind)}
                    </button>
                    <p className="drop-create-attach-hint">
                      {dropCreateAttachHint(
                        writingFormat === 'issue' ? 'issue' : 'book',
                        { maxChapters: DROP_WRITING_MAX_CHAPTERS }
                      )}
                    </p>
                  </>
                )}
                {chapterFiles.length > 0 || pinnedWriting ? (
                  <div
                    className="app-storage-presets"
                    role="group"
                    aria-label={
                      writingFormat === 'issue'
                        ? 'Issue file actions'
                        : 'Chapter actions'
                    }
                  >
                    <OsChipAction
                      disabled={
                        pending ||
                        (writingFormat === 'book' &&
                          chapterFiles.length >= DROP_WRITING_MAX_CHAPTERS)
                      }
                      onClick={() => chaptersInputRef.current?.click()}
                    >
                      {chapterFiles.length === 0
                        ? dropCreateAttachAction(writingAttachKind)
                        : writingFormat === 'issue'
                          ? 'Replace file'
                          : 'Add more'}
                    </OsChipAction>
                    {chapterFiles.length > 0 ? (
                      <OsChipAction
                        disabled={pending}
                        onClick={() => {
                          setChapterFiles([]);
                          setError(null);
                        }}
                      >
                        Clear
                      </OsChipAction>
                    ) : null}
                  </div>
                ) : null}
                <input
                  ref={chaptersInputRef}
                  type="file"
                  accept={
                    writingFormat === 'book'
                      ? '.md,.markdown,.txt,text/markdown,text/plain'
                      : '.md,.markdown,.txt,.pdf,text/markdown,text/plain,application/pdf'
                  }
                  multiple={writingFormat === 'book'}
                  className="scarce-cover-file-input"
                  tabIndex={-1}
                  aria-hidden
                  disabled={pending}
                  onChange={onChaptersChange}
                />
              </div>
            ) : null}
            {isVariations && variationSource === 'upload' ? (
              <input
                ref={variationsInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="scarce-cover-file-input"
                tabIndex={-1}
                aria-hidden
                disabled={pending}
                onChange={onVariationsChange}
              />
            ) : null}
            {fieldError('media')}
          </div>

          <div className="drop-create-section" data-drop-create-section="title">
            <label
              className={`drop-create-title${missing?.title ? ' is-missing' : ''}`}
              htmlFor={fieldId('title')}
              data-drop-create-missing={missing?.title ? '' : undefined}
            >
              <span className="sr-only">Title</span>
              <input
                id={fieldId('title')}
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  clearErrorFor('title');
                }}
                placeholder={missing?.title ? 'Title required' : 'Title'}
                maxLength={MAX_TITLE}
                aria-invalid={missing?.title || undefined}
                className="drop-create-title-input"
              />
              <Divider variant="detail" className="drop-create-field-rule" />
            </label>
            {fieldError('title')}
          </div>
        </div>

        <div className="drop-create-deal" data-drop-create-section="deal">
          <div className="drop-create-deal-line">
            {dealShowsSupply ? (
              <div
                className={`drop-create-deal-lead${
                  missing?.supply ? ' is-missing' : ''
                }`}
                data-drop-create-missing={missing?.supply ? '' : undefined}
              >
                <span className="sr-only">Supply</span>
                <SuffixField
                  value={supplyInput}
                  onValueChange={(value) =>
                    setSupplyInput(dropCreateSupplyInput(value, MAX_SUPPLY))
                  }
                  placeholder={missing?.supply ? 'Required' : 'Supply'}
                  aria-label="Total supply"
                  suffix={template.unit}
                  chrome="plain"
                  disabled={pending}
                  invalid={missing?.supply}
                />
                <span className="drop-create-deal-sep" aria-hidden>
                  ·
                </span>
              </div>
            ) : setDealLabel ? (
              <div className="drop-create-deal-lead">
                <span className="drop-create-deal-count">
                  <span className="drop-create-deal-count-value">
                    {setDealLabel.value}
                  </span>
                  <span className="drop-create-deal-count-unit">
                    {setDealLabel.unit}
                  </span>
                </span>
                <span className="drop-create-deal-sep" aria-hidden>
                  ·
                </span>
              </div>
            ) : null}
            <span className="sr-only">Price per {template.unitSingular}</span>
            <AmountField
              value={priceInput}
              onValueChange={(value) =>
                setPriceInput(dropCreatePriceInput(value))
              }
              maxDecimals={priceDecimals}
              placeholder="Free"
              aria-label={
                priceUnit === 'usd'
                  ? `Price per ${template.unitSingular} in dollars`
                  : `Price per ${template.unitSingular} in NEAR`
              }
              chrome="plain"
              disabled={pending}
              trailing={
                <span
                  className="drop-create-price-unit"
                  role="group"
                  aria-label="Price unit"
                  data-drop-price-unit={priceUnit}
                >
                  <button
                    type="button"
                    aria-pressed={priceUnit === 'near'}
                    disabled={pending}
                    onClick={() => {
                      if (priceUnit === 'near') return;
                      setPriceUnit('near');
                      setPriceInput((current) =>
                        finalizeAmountInput(
                          current,
                          dropCreatePriceDecimals('near')
                        )
                      );
                    }}
                  >
                    NEAR
                  </button>
                  <button
                    type="button"
                    aria-pressed={priceUnit === 'usd'}
                    disabled={pending}
                    onClick={() => {
                      if (priceUnit === 'usd') return;
                      setPriceUnit('usd');
                      setPriceInput((current) =>
                        finalizeAmountInput(
                          current,
                          dropCreatePriceDecimals('usd')
                        )
                      );
                    }}
                  >
                    USD
                  </button>
                </span>
              }
            />
          </div>
          {priceUnit === 'usd' ? (
            <p className="profile-support-hint">
              Buyers pay the NEAR value at mint.
            </p>
          ) : null}
        </div>

        <div
          className="drop-create-section"
          data-drop-create-section="description"
        >
          <CreateDisclosure
            className="drop-create-description-toggle"
            open={descriptionOpen}
            label="Description"
            controlsId={fieldId('description-panel')}
            disabled={pending}
            onClick={() => setDescriptionOpen((open) => !open)}
          />
          <CreateRevealPanel
            open={descriptionOpen}
            id={fieldId('description-panel')}
            className="drop-create-description-reveal"
            onOpened={() => descriptionRef.current?.focus()}
          >
            <div className="guild-field">
              <textarea
                id={fieldId('description')}
                ref={descriptionRef}
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  clearErrorFor('description');
                }}
                aria-label="Description"
                maxLength={MAX_DESCRIPTION}
                className={osFieldBorderedClassName}
              />
              <small>
                {description.length}/{MAX_DESCRIPTION}
              </small>
              {fieldError('description')}
            </div>
          </CreateRevealPanel>
        </div>

        <div className="drop-create-terms">
          <DropCreateExtraList>
            {isTicket ? (
              <div
                className="drop-create-extra-event"
                role="group"
                aria-label="Event"
              >
                <span className="drop-create-extra-row-label">Event</span>
                <div className="drop-schedule-pair">
                  <DropScheduleCell
                    label="Starts"
                    value={eventStarts ? formatScheduleLabel(eventStarts) : ''}
                    empty={'Optional'}
                    clearLabel="Clear event start"
                    disabled={pending}
                    onOpen={() => setScheduleField('eventStarts')}
                    onClear={() => setEventStarts('')}
                  />
                  <DropScheduleCell
                    label="Ends"
                    value={eventEnds ? formatScheduleLabel(eventEnds) : ''}
                    empty={'Required'}
                    clearLabel="Clear event end"
                    disabled={pending}
                    missing={missing?.eventEnds}
                    onOpen={() => setScheduleField('eventEnds')}
                    onClear={() => setEventEnds('')}
                  />
                </div>
                <DropCreateExtraRow
                  label={dropCreateExtraRowLabel('place', { isTicket: true })}
                  value={dropCreatePlaceSummary(placeDraft, true)}
                  disabled={pending}
                  missing={missing?.location}
                  onClick={() => openExtraSheet('place')}
                />
                {fieldError('event')}
              </div>
            ) : null}
            {accessEndsOnPage ? accessEndsGroup : null}
            {isPassKind ? renewalsRow : null}
            {isPassKind ? checkInsRow : null}
            {transferable ? (
              <>
                <DropCreateExtraRow
                  label={dropCreateExtraRowLabel('royalty')}
                  value={royaltyRowValue}
                  disabled={pending}
                  missing={missing?.royalty}
                  onClick={() => {
                    clearErrorFor('royalty');
                    openExtraSheet('royalty');
                  }}
                />
                {fieldError('royalty')}
              </>
            ) : null}
            <div className="drop-create-sale-row">
              <DropCreateExtraRow
                label={dropCreateExtraRowLabel('saleRules')}
                value={saleRowValue}
                disabled={pending}
                missing={missing?.saleOpens}
                onClick={() => openExtraSheet('saleRules')}
              />
              {fieldError('sale')}
            </div>
            <DropCreateExtraRow
              label={dropCreateExtraRowLabel('transferable')}
              value={transferableRowValue}
              disabled={pending}
              onClick={() => openExtraSheet('transferable')}
            />
          </DropCreateExtraList>
        </div>

        <div className="drop-create-advanced">
          <CreateDisclosure
            open={showAdvanced}
            label={dropCreateMoreToggle(showAdvanced)}
            controlsId={fieldId('advanced-panel')}
            disabled={pending}
            onClick={() => setShowAdvanced((open) => !open)}
          />
          <CreateRevealPanel
            open={showAdvanced}
            id={fieldId('advanced-panel')}
            className="drop-create-advanced-reveal"
          >
            {isWriting && writingFormat === 'book' ? (
              <div
                className="drop-create-attach"
                data-drop-create-attach="book-pdf"
              >
                {bookPdfFile ? (
                  <p className="drop-create-attach-hint">{bookPdfFile.name}</p>
                ) : pinnedWriting?.hasBookPdf ? null : (
                  <>
                    <button
                      type="button"
                      className="drop-create-attach-action"
                      disabled={pending}
                      onClick={() => bookPdfInputRef.current?.click()}
                    >
                      {dropCreateAttachAction('pdf')}
                    </button>
                    <p className="drop-create-attach-hint">
                      Optional · holders download the full book · ≤
                      {dropCreateFileCap(DROP_WRITING_PDF_MAX_BYTES)}
                    </p>
                  </>
                )}
                {bookPdfFile || pinnedWriting?.hasBookPdf ? (
                  <div
                    className="app-storage-presets"
                    role="group"
                    aria-label="Book PDF actions"
                  >
                    <OsChipAction
                      disabled={pending}
                      onClick={() => bookPdfInputRef.current?.click()}
                    >
                      {bookPdfFile ? 'Replace' : dropCreateAttachAction('pdf')}
                    </OsChipAction>
                    {bookPdfFile ? (
                      <OsChipAction
                        disabled={pending}
                        onClick={() => {
                          setBookPdfFile(null);
                          setError(null);
                        }}
                      >
                        Clear
                      </OsChipAction>
                    ) : null}
                  </div>
                ) : null}
                <input
                  ref={bookPdfInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="scarce-cover-file-input"
                  tabIndex={-1}
                  aria-hidden
                  disabled={pending}
                  onChange={onBookPdfChange}
                />
                {fieldError('bookPdf')}
              </div>
            ) : null}
            <DropCreateExtraList>
              <DropCreateExtraRow
                label={dropCreateExtraRowLabel('series')}
                value={dropCreateOptionalSummary(seriesName)}
                disabled={pending}
                onClick={() => openExtraSheet('series')}
              />
              {!isTicket ? (
                <DropCreateExtraRow
                  label={dropCreateExtraRowLabel('place', { isTicket: false })}
                  value={dropCreatePlaceSummary(placeDraft, false)}
                  disabled={pending}
                  onClick={() => openExtraSheet('place')}
                />
              ) : null}
              {createFacetMedium ? (
                <DropCreateExtraRow
                  label={dropCreateExtraRowLabel('facets', {
                    facetLabel: facetRowLabel,
                  })}
                  value={dropCreateFacetsSummary(facets, dropFacetLabel)}
                  disabled={pending}
                  onClick={() => openExtraSheet('facets')}
                />
              ) : null}
              <DropCreateExtraRow
                label={dropCreateExtraRowLabel('perWallet')}
                value={perWalletRowValue}
                disabled={pending}
                onClick={() => openExtraSheet('perWallet')}
              />
              <DropCreateExtraRow
                label={dropCreateExtraRowLabel('burnable')}
                value={burnableRowValue}
                disabled={pending}
                onClick={() => openExtraSheet('burnable')}
              />
              <DropCreateExtraRow
                label={dropCreateExtraRowLabel('uncancellable')}
                value={uncancellableRowValue}
                disabled={pending}
                onClick={() => openExtraSheet('uncancellable')}
              />
              {isCustom ? accessEndsGroup : null}
              {isCustom ? renewalsRow : null}
              <DropCreateExtraRow
                label={dropCreateExtraRowLabel('allowlist')}
                value={dropCreateAllowlistSummary(
                  draftAllowlist.length,
                  Boolean(accountId)
                )}
                disabled={pending}
                onClick={() => {
                  if (!accountId) {
                    void connect();
                    return;
                  }
                  setAllowlistSheetOpen(true);
                }}
              />
            </DropCreateExtraList>
          </CreateRevealPanel>
        </div>
      </form>

      <InfoDrawer
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title={template.helpTitle}
        detail={template.hint}
      />

      {accountId ? (
        <DiscardConfirmSheet
          open={discardDraftOpen}
          history={false}
          onDiscard={handleDiscardDraft}
          onKeepEditing={() => {
            pendingFormSaveRef.current?.();
            noteCreatePageLeave();
            setDiscardDraftOpen(false);
            leaveToParent();
          }}
          onDismiss={() => setDiscardDraftOpen(false)}
          title="Keep this draft?"
          body={
            hasUnsavedFiles
              ? 'Text and settings stay. Picked files don’t — add them again next time.'
              : 'Pick up where you left off next time.'
          }
          discardLabel="Discard"
          keepEditingLabel="Keep draft"
          dismissLabel="Keep editing"
        />
      ) : (
        <DiscardConfirmSheet
          open={discardDraftOpen}
          history={false}
          onDiscard={handleDiscardDraft}
          onKeepEditing={() => setDiscardDraftOpen(false)}
          title="Discard draft?"
          body="This form isn't saved."
          discardLabel="Discard draft"
          keepEditingLabel="Keep editing"
        />
      )}

      <GenerativeStudioHelpDrawer
        open={studioHelpOpen}
        onClose={() => setStudioHelpOpen(false)}
      />

      <DropCreateExtraSheet
        open={extraSheet != null}
        sheetId={`${extraSheet ?? ''}:${extraSheetOpenSeq}`}
        title={
          extraSheet
            ? dropCreateExtraRowLabel(extraSheet, {
                isTicket,
                facetLabel: facetRowLabel,
              })
            : ''
        }
        hint={
          extraSheet && extraSheet !== 'royalty' && extraSheet !== 'facets'
            ? (dropCreateExtraHint(extraSheet, { isTicket, templateId }) ??
              undefined)
            : undefined
        }
        onDone={() => {
          if (extraSheet === 'checkIns') {
            setMaxRedeemsInput(dropCreatePassMaxRedeemsCommit);
          }
          setExtraSheet(null);
        }}
      >
        {extraSheet === 'series' ? (
          <label className="guild-field" htmlFor={fieldId('series')}>
            <input
              id={fieldId('series')}
              ref={markSheetInitialField}
              value={seriesName}
              onChange={(event) => setSeriesName(event.target.value)}
              maxLength={48}
              disabled={pending}
              autoComplete="off"
              aria-label="Series"
              className={osFieldBorderedClassName}
            />
          </label>
        ) : null}
        {extraSheet === 'facets' && createFacetMedium ? (
          <DropFacetsEditor
            medium={createFacetMedium}
            facets={facets}
            onChange={setFacets}
            disabled={pending}
          />
        ) : null}
        {extraSheet === 'royalty' ? (
          <ScarceRoyaltyField
            royaltyBps={royaltyBps}
            isCustomRoyalty={isCustomRoyalty}
            customRoyaltyInput={customRoyaltyInput}
            pending={pending}
            primaryAccountId={accountId ?? ''}
            shares={resolvedRoyaltyShares}
            onSharesChange={setRoyaltyShares}
            onRoyaltyBpsChange={setRoyaltyBps}
            onCustomRoyaltyChange={setCustomRoyaltyInput}
            onCustomToggle={setIsCustomRoyalty}
            splitZIndex={SHEET_Z.nested}
            hideLabel
            hubCommission={Boolean(appId)}
            hubRoyaltyBps={totalRoyaltyBps(hubRoyalty)}
          />
        ) : null}
        {extraSheet === 'saleRules' ? (
          <div
            className="drop-schedule-pair"
            role="group"
            aria-label="Sale window"
          >
            <DropScheduleCell
              label="Opens"
              value={startTime ? formatScheduleLabel(startTime) : ''}
              empty={allowlistNeedsOpen ? 'Required' : 'Now'}
              clearLabel="Clear open time"
              disabled={pending}
              onOpen={() => setScheduleField('opens')}
              onClear={() => setStartTime('')}
            />
            <div>
              <DropScheduleCell
                label="Closes"
                value={endTime ? formatScheduleLabel(endTime) : ''}
                empty={dropCreateSaleCloseEmptyLabel(
                  isTicket ? 'event' : accessSaleAnchored ? 'access' : 'none'
                )}
                clearLabel="Clear close time"
                disabled={pending}
                onOpen={() => setScheduleField('closes')}
                onClear={() => setEndTime('')}
              />
              {earlierSaleCloseStays ? (
                <p className="drop-create-advanced-hint drop-create-sale-open-hint">
                  {earlierSaleCloseHint}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
        {extraSheet === 'perWallet' ? (
          <label className="guild-field" htmlFor={fieldId('per-wallet')}>
            <SuffixField
              id={fieldId('per-wallet')}
              inputRef={markSheetInitialField}
              value={perWalletInput}
              onValueChange={(value) =>
                setMaxPerWallet(
                  dropCreatePerWalletInput(value, supplyValid ? supply : null)
                )
              }
              placeholder="No limit"
              aria-label={`Max ${template.unit} per wallet`}
              suffix={template.unit}
              disabled={pending}
            />
          </label>
        ) : null}
        {extraSheet === 'transferable' ? (
          <DropCreateChoice
            label="Transferable"
            on={transferable}
            disabled={pending}
            onChange={setTransferable}
          />
        ) : null}
        {extraSheet === 'burnable' ? (
          <DropCreateChoice
            label="Burnable"
            on={burnable}
            disabled={pending}
            onChange={setBurnable}
          />
        ) : null}
        {extraSheet === 'uncancellable' ? (
          <DropCreateChoice
            label="Cancellable"
            on={!uncancellable}
            disabled={pending}
            onChange={(cancellable) => setUncancellable(!cancellable)}
          />
        ) : null}
        {extraSheet === 'place' ? (
          <label className="guild-field" htmlFor={fieldId('place')}>
            <input
              id={fieldId('place')}
              ref={markSheetInitialField}
              className={osFieldBorderedClassName}
              value={placeDraft}
              disabled={pending}
              maxLength={64}
              autoComplete="off"
              aria-label={isTicket ? 'Location' : 'Place'}
              onChange={(event) => {
                setPlaceDraft(event.target.value);
                clearErrorFor('event');
              }}
            />
          </label>
        ) : null}
        {extraSheet === 'renewals' ? (
          <DropCreateChoice
            label={dropCreateExtraRowLabel('renewals', { isTicket })}
            on={renewable}
            disabled={pending}
            onChange={setRenewable}
          />
        ) : null}
        {extraSheet === 'checkIns' ? (
          <label className="guild-field" htmlFor={fieldId('check-ins')}>
            <SuffixField
              id={fieldId('check-ins')}
              inputRef={markSheetInitialField}
              value={maxRedeemsInput}
              onValueChange={(value) =>
                setMaxRedeemsInput(dropCreateMaxRedeemsDraft(value))
              }
              onBlur={() => setMaxRedeemsInput(dropCreatePassMaxRedeemsCommit)}
              placeholder="1"
              aria-label={DROP_CREATE_CHECK_INS_LABEL}
              suffix={dropCreateCheckInsSuffix(template.unitSingular)}
              disabled={pending}
            />
          </label>
        ) : null}
      </DropCreateExtraSheet>

      <DropSaleWindowSheet
        open={scheduleField != null}
        field={scheduleField}
        note={
          allowlistNeedsOpen && scheduleField === 'opens'
            ? DROP_CREATE_ALLOWLIST_OPEN_HINT
            : undefined
        }
        value={
          scheduleField === 'closes'
            ? endTime
            : scheduleField === 'access'
              ? accessEnds
              : scheduleField === 'eventStarts'
                ? eventStarts
                : scheduleField === 'eventEnds'
                  ? eventEnds
                  : startTime
        }
        allowClear={
          !(
            scheduleField === 'eventEnds' ||
            (scheduleField === 'access' && template.requiresAccessEnd) ||
            (scheduleField === 'opens' && draftAllowlist.length > 0)
          )
        }
        clearLabel={
          scheduleField === 'closes' && isTicket
            ? 'Event end'
            : scheduleField === 'closes' && accessSaleAnchored
              ? 'Access end'
              : undefined
        }
        minValue={
          scheduleField === 'closes' && startTime
            ? startTime
            : scheduleField === 'eventEnds' && eventStarts
              ? eventStarts
              : undefined
        }
        maxValue={
          scheduleField === 'opens'
            ? earlierScheduleBound(
                endTime,
                isTicket ? eventEnds : accessSaleAnchored ? accessEnds : ''
              )
            : scheduleField === 'closes' && isTicket && eventEnds
              ? eventEnds
              : scheduleField === 'closes' && accessSaleAnchored && accessEnds
                ? accessEnds
                : scheduleField === 'eventStarts' && eventEnds
                  ? eventEnds
                  : undefined
        }
        maxInclusive={
          (scheduleField === 'closes' && isTicket) ||
          (scheduleField === 'closes' &&
            accessSaleAnchored &&
            Boolean(accessEnds))
        }
        maxError={
          scheduleField === 'closes' && isTicket
            ? 'Must be on or before the event end.'
            : scheduleField === 'closes' && accessSaleAnchored && accessEnds
              ? 'Must be on or before the access end.'
              : undefined
        }
        onClose={() => setScheduleField(null)}
        onChange={(next) => {
          clearErrorFor('event', 'sale', 'access');
          if (scheduleField === 'closes') setEndTime(next);
          else if (scheduleField === 'access') setAccessEnds(next);
          else if (scheduleField === 'eventStarts') setEventStarts(next);
          else if (scheduleField === 'eventEnds') setEventEnds(next);
          else setStartTime(next);
        }}
      />

      <DropStartConfirmSheet
        open={confirmOpen}
        phase={confirmPhase}
        rows={startSummaryRows}
        note={
          !needsWalletConfirm &&
          (isAudio ||
            isWriting ||
            isLargeUpload ||
            (allowsOptionalClip && trackFiles.length > 0))
            ? 'Files upload first, then your wallet opens.'
            : null
        }
        blockedReason={publishAfford.hint}
        uploadLabel={progressLabel}
        onClose={() => setConfirmOpen(false)}
        onCancelUpload={() => uploadAbortRef.current?.abort()}
        onConfirm={() => {
          void executeStartDrop();
        }}
      />

      {accountId ? (
        <CollectionAllowlistSheet
          open={allowlistSheetOpen}
          creatorId={accountId}
          maxPerWallet={(() => {
            const perWallet = Number.parseInt(perWalletInput, 10);
            return Number.isSafeInteger(perWallet) && perWallet > 0
              ? perWallet
              : null;
          })()}
          initialEntries={draftAllowlist}
          onApply={setDraftAllowlist}
          onClose={() => setAllowlistSheetOpen(false)}
        />
      ) : null}
    </OsAppScreen>
  );
}
