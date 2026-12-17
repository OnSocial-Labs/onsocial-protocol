'use client';

import {
  useCallback,
  useEffect,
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
  DiscardConfirmSheet,
  ChevronLeftIcon,
  OsSheetAction,
  OsSheetActions,
  OsIconAction,
  OsAppChromeToolbarRail,
  QuestionMarkCircleFillIcon,
  osFieldBorderedClassName,
} from '@onsocial/ui';
import { InfoDrawer } from '@onsocial/ui';
import { AmountField } from '@onsocial/ui';
import { Divider } from '@onsocial/ui';
import { SuffixField } from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import {
  CreateDisclosure,
  CreateRevealPanel,
} from '@/components/create/create-disclosure';
import { OsChipRail } from '@/components/os/os-chip-rail';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useRegisterImmersiveChromeQuiet } from '@/contexts/dock-chrome-context';
import { useDockAutoHide } from '@/hooks/use-dock-auto-hide';
import { scrollMobileFieldIntoView } from '@/hooks/use-mobile-field-focus-scroll';
import { markSheetInitialField } from '@/lib/hold-drawer-still';
import {
  keyboardLiftCssVars,
  useVisualViewportSheetMetrics,
} from '@/hooks/use-visual-viewport-sheet';
import { useAppWallet } from '@/contexts/app-wallet-context';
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
  audioPartNoun,
  audioReleaseFormatLabel,
  isDropAudioMime,
  isMultiTrackAudioFormat,
  musicTracksInvalidMessage,
  musicTracksValid,
  playableFromPinnedFiles,
  sha256BlobBase64,
  type MusicReleaseFormat,
} from '@/features/scarces/drop-audio';
import { DropTrackPreviewList } from '@/features/scarces/drop-track-preview-list';
import {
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
  dropTemplateAllowsOptionalAudio,
  dropTemplateFromQuery,
  type DropTemplate,
  type DropTemplateId,
} from '@/features/scarces/drop-templates';
import { buildVariationSetZip } from '@/features/scarces/variation-set-zip';
import type { GenerativeLayerSpec } from '@onsocial/sdk';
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
import {
  clearDropPinDraft,
  clearDropPinDraftIfKind,
  clipPinFingerprint,
  largeSetPinFingerprint,
  loadDropPinDraft,
  musicPinFingerprint,
  saveDropPinDraft,
  writingPinFingerprint,
} from '@/features/scarces/drop-pin-draft';
import {
  clearDropFormDraft,
  loadDropFormDraft,
  saveDropFormDraft,
} from '@/features/scarces/drop-form-draft';
import {
  dropCreateAllowlistSummary,
  dropCreateAttachAction,
  dropCreateAttachHint,
  dropCreateDescriptionOpen,
  dropCreateDescriptionPlaceholder,
  dropCreateDescriptionToggle,
  dropCreateBookPdfPlacement,
  dropCreateDealDraftDirty,
  dropCreateDealShowsSupplyField,
  dropCreatePriceDecimals,
  dropCreatePriceFields,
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
  dropCreatePlaceSummary,
  dropCreateExtraHint,
  dropCreatePerWalletInput,
  dropCreatePerWalletSummary,
  dropCreatePiecePickerClass,
  dropCreateRenewalsChoice,
  dropCreateRenewalsSummary,
  dropCreateRoyaltySummary,
  DROP_CREATE_ALLOWLIST_OPEN_HINT,
  DROP_CREATE_COUPON_EARLIER_CLOSE_HINT,
  DROP_CREATE_EARLIER_SALE_CLOSE_HINT,
  DROP_CREATE_MEMBERSHIP_EARLIER_CLOSE_HINT,
  DROP_CREATE_OPENS_REQUIRED,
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
  dropSetSourceSwitchIsNoop,
  DROP_CREATE_CHECK_INS_HINT,
  DROP_CREATE_CHECK_INS_LABEL,
  DROP_CREATE_DEFAULT_BURNABLE,
  dropCreateCheckInsCount,
  dropCreatePassCheckInsSummary,
  dropCreateDraftMaxRedeems,
  dropCreateMaxRedeemsAfterKind,
  dropCreateMaxRedeemsDraft,
  dropCreateMaxRedeemsPayload,
  dropCreateMaxRedeemsValid,
  dropCreatePassMaxRedeemsCommit,
  dropCreateRightsFromTemplate,
  dropCreateDiscardSeed,
  dropCreateSeed,
  type DropCreateExtraSheetId,
  type DropSetSourceChoice,
} from '@/features/scarces/drop-create-layout';
import {
  DropCreateChoice,
  DropCreateExtraList,
  DropCreateExtraRow,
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
  type SaleWindowField,
} from '@/features/scarces/drop-sale-window-sheet';
import { ticketEventExtraFields } from '@/features/scarces/ticket-event-meta';
import { isPassMediumKind } from '@/features/scarces/ticket-pass-payload';
import { SHEET_Z } from '@/lib/sheet-z';
import { normalizePlaceSlug } from '@/lib/post-place';
import {
  buildRoyaltyMap,
  DEFAULT_ROYALTY_BPS,
  defaultRoyaltyShares,
  formatRoyaltyPercent,
  parseCustomRoyaltyBps,
  validateRoyaltyShares,
  type RoyaltySplitShare,
} from '@/features/scarces/scarce-royalty';
import { ScarceRoyaltyField } from '@/features/scarces/scarce-royalty-field';
import { finalizeAmountInput } from '@/lib/amount-input';
import { nearToYocto } from '@/lib/app-near-rpc';
import { collectionPath, dropCreateBackHref } from '@/lib/app-routes';
import { DROP_STUDIO_PAGE_CLASS } from '@/lib/os-chrome-page';
import { DROP_CREATE_FORM_CLASS } from '@/lib/os-create-page';
import { isPostImageMime, POST_IMAGE_MAX_BYTES } from '@/lib/post-media';
import { STORAGE_DEPOSIT_PRESETS_NEAR } from '@/lib/user-storage-display';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

const MIN_SUPPLY = 1;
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
const MAX_TITLE = 80;
/** Attached on create so scarces can fund storage; unused NEAR is refunded. */
const CREATE_STORAGE_BUFFER_NEAR = STORAGE_DEPOSIT_PRESETS_NEAR[0];
const MAX_DESCRIPTION = 1000;

/** One shared artwork minted N times, or one artwork per token. */
type DropArtMode = 'single' | 'variations';

/** Variation art source: direct upload, a pre-pinned IPFS directory, or the in-app generator. */
type VariationSource = 'upload' | 'cid' | 'generate';

/** Seat-file extension inside a pinned variation directory. */
type VariationExt = 'png' | 'jpg' | 'webp' | 'gif';

/** Loose CID shape check — base58 / base32 CIDs are ≥32 alphanumerics. */
function looksLikeCid(value: string): boolean {
  return /^[A-Za-z0-9]{32,}$/.test(value);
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
}: {
  app?: string;
  series?: string;
  template?: string;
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
  const [templateId, setTemplateId] = useState<DropTemplateId>(seed.templateId);
  const [title, setTitle] = useState('');
  /** Fixed for this form session — keeps the generated drop ID stable. */
  const [idSuffix, setIdSuffix] = useState(() => randomDropIdSuffix());
  const [description, setDescription] = useState('');
  const [supplyInput, setSupplyInput] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [priceUnit, setPriceUnit] = useState<DropPriceUnit>('near');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [eventStarts, setEventStarts] = useState('');
  const [eventEnds, setEventEnds] = useState('');
  const [placeDraft, setPlaceDraft] = useState('');
  const [accessEnds, setAccessEnds] = useState('');
  const [scheduleField, setScheduleField] = useState<SaleWindowField | null>(
    null
  );
  const [maxPerWallet, setMaxPerWallet] = useState('');
  const [royaltyBps, setRoyaltyBps] = useState(DEFAULT_ROYALTY_BPS);
  const [isCustomRoyalty, setIsCustomRoyalty] = useState(false);
  const [customRoyaltyInput, setCustomRoyaltyInput] = useState('');
  const [royaltyShares, setRoyaltyShares] = useState<RoyaltySplitShare[]>([]);
  const [transferable, setTransferable] = useState(seed.transferable);
  const [burnable, setBurnable] = useState(DROP_CREATE_DEFAULT_BURNABLE);
  const [renewable, setRenewable] = useState(seed.renewable);
  const [maxRedeemsInput, setMaxRedeemsInput] = useState(seed.maxRedeems);
  const [draftAllowlist, setDraftAllowlist] = useState<AllowlistEntry[]>([]);
  const [allowlistSheetOpen, setAllowlistSheetOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [extraSheet, setExtraSheet] = useState<DropCreateExtraSheetId | null>(
    null
  );
  /** Bumps on every open so the same sheet can reopen while it is still closing. */
  const [extraSheetOpenSeq, setExtraSheetOpenSeq] = useState(0);
  const openExtraSheet = useCallback((id: DropCreateExtraSheetId) => {
    setExtraSheetOpenSeq((seq) => seq + 1);
    setExtraSheet(id);
  }, []);
  const [createReady, setCreateReady] = useState(false);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const [discardDraftOpen, setDiscardDraftOpen] = useState(false);
  const [leaveAfterDiscard, setLeaveAfterDiscard] = useState(false);
  const [artMode, setArtMode] = useState<DropArtMode>('single');
  const [musicFormat, setMusicFormat] = useState<MusicReleaseFormat>('single');
  const [trackFiles, setTrackFiles] = useState<File[]>([]);
  /** Parallel to `trackFiles` — optional lyrics draft per track. */
  const [trackLyrics, setTrackLyrics] = useState<string[]>([]);
  const [writingFormat, setWritingFormat] =
    useState<WritingReleaseFormat>('issue');
  const [facets, setFacets] = useState<string[]>([]);
  const [chapterFiles, setChapterFiles] = useState<File[]>([]);
  const [bookPdfFile, setBookPdfFile] = useState<File | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [variationFiles, setVariationFiles] = useState<File[]>([]);
  const [variationPreviews, setVariationPreviews] = useState<string[]>([]);
  const [variationSource, setVariationSource] =
    useState<VariationSource>('upload');
  const [variationsCid, setVariationsCid] = useState('');
  const [variationsExt, setVariationsExt] = useState<VariationExt>('png');
  /** 1-based piece number shown as the drop's cover in the market. */
  const [coverSeatInput, setCoverSeatInput] = useState('1');
  const [collage, setCollage] = useState<DropCoverCollageSelection>(() =>
    emptyCollageSelection()
  );
  const [traitsCid, setTraitsCid] = useState('');
  const [randomAssign, setRandomAssign] = useState(true);
  const [generatedNote, setGeneratedNote] = useState<string | null>(null);
  const [generatedPreviews, setGeneratedPreviews] = useState<string[]>([]);
  const [generatedRarity, setGeneratedRarity] =
    useState<GenerativeRarity | null>(null);
  /** Server generate job — persisted so a refresh can resume polling. */
  const [generateJobId, setGenerateJobId] = useState<string | null>(null);
  /** Full-screen layer studio step — the builder stays mounted underneath. */
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioHelpOpen, setStudioHelpOpen] = useState(false);
  const [design, setDesign] = useState<BuilderDesignSummary | null>(null);
  const builderRef = useRef<GenerativeBuilderHandle>(null);
  const [seriesName, setSeriesName] = useState(() => seriesQuery.slice(0, 48));
  const [pending, setPending] = useState(false);
  /** Upload pins first (album tracks); wallet sign stays a separate label. */
  const [pendingLabel, setPendingLabel] = useState('Publishing…');
  /**
   * Heavy pins finished — next submit only opens the wallet. A second click
   * keeps the user gesture so the approve sheet actually pops.
   */
  const [pinnedMusic, setPinnedMusic] = useState<{
    playable: Array<{
      cid: string;
      mime: string;
      title?: string;
      lyrics?: string;
    }>;
    coverCid: string;
    coverHash: string;
  } | null>(null);
  /** Optional clip on Art / Postcard. Does not change `kind` or `audioFormat`. */
  const [pinnedClip, setPinnedClip] = useState<Array<{
    cid: string;
    mime: string;
    title?: string;
    lyrics?: string;
  }> | null>(null);
  const [pinnedWriting, setPinnedWriting] = useState<{
    writingManifestCid: string;
    writingFormat: WritingReleaseFormat;
    chapterCount: number;
    coverCid: string;
    coverHash: string;
    hasBookPdf?: boolean;
  } | null>(null);
  const [pinnedLargeSet, setPinnedLargeSet] = useState<{
    cid: string;
    ext: string;
    pieceCount: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmPhase, setConfirmPhase] =
    useState<DropStartConfirmPhase>('review');
  const [uploadLabel, setUploadLabel] = useState('Uploading…');
  const pinHydratedRef = useRef(false);
  const formHydratedRef = useRef(false);
  const draftRestoredRef = useRef(false);
  const skipFormSaveRef = useRef(true);
  const seriesQueryAppliedRef = useRef(false);
  const prevAccountIdRef = useRef<string | null | undefined>(undefined);
  const startInFlightRef = useRef(false);
  const skipMusicPinInvalidate = useRef(true);
  const skipClipPinInvalidate = useRef(true);
  const skipWritingPinInvalidate = useRef(true);
  const skipLargePinInvalidate = useRef(true);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const tracksInputRef = useRef<HTMLInputElement>(null);
  const chaptersInputRef = useRef<HTMLInputElement>(null);
  const bookPdfInputRef = useRef<HTMLInputElement>(null);
  const variationsInputRef = useRef<HTMLInputElement>(null);
  /** Replace wipes the set; append adds to the end (same format). */
  const variationPickModeRef = useRef<'replace' | 'append'>('replace');
  const variationFilesRef = useRef(variationFiles);
  variationFilesRef.current = variationFiles;
  const variationSourceRef = useRef(variationSource);
  variationSourceRef.current = variationSource;
  const artModeRef = useRef(artMode);
  artModeRef.current = artMode;
  const errorRef = useRef<HTMLParagraphElement>(null);
  const saleRowRef = useRef<HTMLDivElement>(null);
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
    setPinnedMusic(null);
    setPinnedClip(null);
    setPinnedWriting(null);
    setPinnedLargeSet(null);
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
    setPinnedLargeSet(null);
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
    setGeneratedNote(null);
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
  }, []);

  /**
   * Upload ↔ Generate radio — clear the inactive path. No-op when the
   * choice already matches (pinned CID counts as Generate).
   */
  const selectVariationSource = useCallback(
    (next: DropSetSourceChoice) => {
      const current = variationSourceRef.current;
      if (dropSetSourceSwitchIsNoop(current, next)) return;
      if (next === 'generate') {
        clearUploadSetMedia();
        setVariationSource('generate');
        return;
      }
      clearGenerateSetMedia();
      setVariationSource('upload');
    },
    [clearGenerateSetMedia, clearUploadSetMedia]
  );

  /** One artwork ↔ Set — silent clear of the inactive path. */
  const selectArtMode = useCallback(
    (next: DropArtMode) => {
      if (artModeRef.current === next) return;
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
    [clearGenerateSetMedia, clearSingleArtMedia, clearUploadSetMedia]
  );

  const resetCreateForm = useCallback(() => {
    const seed = dropCreateDiscardSeed(templateQuery, seriesQuery);
    clearPins();
    clearDropFormDraft();
    skipFormSaveRef.current = true;
    setTemplateId(seed.templateId);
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
    setGeneratedNote(null);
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
    window.setTimeout(() => {
      skipFormSaveRef.current = false;
    }, 0);
  }, [clearPins, seriesQuery, templateQuery]);

  // Invalidate pins if the creator changes files after prepare — keep when
  // the local fingerprint still matches the saved draft for this account.
  useEffect(() => {
    if (skipMusicPinInvalidate.current) {
      skipMusicPinInvalidate.current = false;
      return;
    }
    if (trackFiles.length === 0 || !imageFile) return;
    if (accountId) {
      const fingerprint = musicPinFingerprint({
        format: musicFormat,
        tracks: trackFiles,
        lyrics: trackLyrics,
        cover: imageFile,
      });
      const draft = loadDropPinDraft(accountId);
      if (draft?.kind === 'music' && draft.fingerprint === fingerprint) {
        setPinnedMusic(draft.pinned);
        return;
      }
    }
    setPinnedMusic(null);
    clearDropPinDraftIfKind(accountId, 'music');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackFiles, trackLyrics, imageFile, musicFormat]);

  useEffect(() => {
    if (skipClipPinInvalidate.current) {
      skipClipPinInvalidate.current = false;
      return;
    }
    if (!dropTemplateAllowsOptionalAudio(templateId)) return;
    const file = trackFiles[0];
    if (!file) return;
    if (accountId) {
      const fingerprint = clipPinFingerprint(file);
      const draft = loadDropPinDraft(accountId);
      if (draft?.kind === 'clip' && draft.fingerprint === fingerprint) {
        setPinnedClip(draft.pinned.playable);
        return;
      }
    }
    setPinnedClip(null);
    clearDropPinDraftIfKind(accountId, 'clip');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackFiles, accountId, templateId]);

  useEffect(() => {
    if (skipWritingPinInvalidate.current) {
      skipWritingPinInvalidate.current = false;
      return;
    }
    if (chapterFiles.length === 0 || !imageFile) return;
    if (accountId) {
      const fingerprint = writingPinFingerprint({
        format: writingFormat,
        chapters: chapterFiles,
        cover: imageFile,
        bookPdf: bookPdfFile,
      });
      const draft = loadDropPinDraft(accountId);
      if (draft?.kind === 'writing' && draft.fingerprint === fingerprint) {
        setPinnedWriting(draft.pinned);
        return;
      }
    }
    setPinnedWriting(null);
    clearDropPinDraftIfKind(accountId, 'writing');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterFiles, bookPdfFile, imageFile, writingFormat]);

  useEffect(() => {
    if (skipLargePinInvalidate.current) {
      skipLargePinInvalidate.current = false;
      return;
    }
    if (variationFiles.length === 0) return;
    if (accountId) {
      const fingerprint = largeSetPinFingerprint(variationFiles);
      const draft = loadDropPinDraft(accountId);
      if (draft?.kind === 'large-set' && draft.fingerprint === fingerprint) {
        setPinnedLargeSet(draft.pinned);
        return;
      }
    }
    setPinnedLargeSet(null);
    clearDropPinDraftIfKind(accountId, 'large-set');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variationFiles]);

  // Resume form fields + successful pins after refresh (same account, unexpired).
  useEffect(() => {
    const prev = prevAccountIdRef.current;
    prevAccountIdRef.current = accountId;

    if (!accountId) {
      clearPins();
      pinHydratedRef.current = false;
      formHydratedRef.current = false;
      skipFormSaveRef.current = true;
      return;
    }

    if (prev && prev !== accountId) {
      clearPins();
      pinHydratedRef.current = false;
      formHydratedRef.current = false;
      skipFormSaveRef.current = true;
    }

    if (formHydratedRef.current && pinHydratedRef.current) return;

    skipFormSaveRef.current = true;
    const formDraft = loadDropFormDraft(accountId);
    if (!formHydratedRef.current) {
      formHydratedRef.current = true;
      if (formDraft) {
        draftRestoredRef.current = true;
        setTemplateId(formDraft.templateId);
        setTitle(formDraft.title);
        setIdSuffix(formDraft.idSuffix);
        setDescription(formDraft.description);
        setDescriptionOpen(dropCreateDescriptionOpen(formDraft.description));
        setSeriesName(formDraft.seriesName);
        setSupplyInput(formDraft.supplyInput);
        setPriceInput(formDraft.priceInput);
        setPriceUnit(formDraft.priceUnit === 'usd' ? 'usd' : 'near');
        setStartTime(formDraft.startTime);
        setEndTime(formDraft.endTime);
        setEventStarts(formDraft.eventStarts);
        setEventEnds(formDraft.eventEnds);
        setPlaceDraft(formDraft.placeDraft);
        setAccessEnds(formDraft.accessEnds);
        setMaxPerWallet(formDraft.maxPerWallet);
        setRoyaltyBps(formDraft.royaltyBps);
        setIsCustomRoyalty(formDraft.isCustomRoyalty);
        setCustomRoyaltyInput(formDraft.customRoyaltyInput);
        setRoyaltyShares(formDraft.royaltyShares);
        setTransferable(formDraft.transferable);
        setBurnable(formDraft.burnable);
        setRenewable(formDraft.renewable);
        setMaxRedeemsInput(
          dropCreateDraftMaxRedeems(
            formDraft.templateId,
            formDraft.maxRedeemsInput
          )
        );
        setDraftAllowlist(formDraft.draftAllowlist);
        setArtMode(formDraft.artMode);
        setMusicFormat(formDraft.musicFormat);
        setWritingFormat(formDraft.writingFormat);
        setFacets(formDraft.facets);
        setVariationsExt(formDraft.variationsExt);
        setCoverSeatInput(formDraft.coverSeatInput);
        setRandomAssign(formDraft.randomAssign);
        setShowAdvanced(formDraft.showAdvanced);
        const storedCid = formDraft.variationsCid.trim();
        // `cid` was a leaked source flip after generate — restore as generate.
        const source =
          formDraft.variationSource === 'cid'
            ? 'generate'
            : formDraft.variationSource;
        if (source === 'generate' && !looksLikeCid(storedCid)) {
          setVariationSource('generate');
          setVariationsCid('');
          setTraitsCid('');
        } else {
          setVariationSource(source);
          setVariationsCid(formDraft.variationsCid);
          setTraitsCid(formDraft.traitsCid);
          if (looksLikeCid(storedCid)) {
            const count = formDraft.supplyInput.trim();
            setGeneratedNote(
              count
                ? `Set pinned — ${count} pieces ready to mint.`
                : 'Set pinned — ready to mint.'
            );
            if (formDraft.generativeRarity) {
              setGeneratedRarity(formDraft.generativeRarity);
            }
          }
        }
      }
    }

    if (!pinHydratedRef.current) {
      pinHydratedRef.current = true;
      const draft = loadDropPinDraft(accountId);
      if (draft) {
        const formTemplate = formDraft?.templateId;
        if (draft.kind === 'music') {
          if (!formTemplate || formTemplate === 'audio') {
            setTemplateId('audio');
            setMusicFormat(draft.musicFormat);
            setPinnedMusic(draft.pinned);
          }
        } else if (draft.kind === 'clip') {
          const clipTemplate =
            draft.templateId === 'postcard' ? 'postcard' : 'art';
          if (!formTemplate || formTemplate === clipTemplate) {
            setTemplateId(clipTemplate);
            if (draft.pinned.playable.length > 0) {
              setPinnedClip(draft.pinned.playable);
            }
          }
        } else if (draft.kind === 'writing') {
          if (!formTemplate || formTemplate === 'writing') {
            setTemplateId('writing');
            setWritingFormat(draft.pinned.writingFormat || draft.writingFormat);
            setPinnedWriting(draft.pinned);
          }
        } else if (draft.kind === 'generate-job') {
          if (
            !formTemplate ||
            formTemplate === 'art' ||
            formTemplate === 'custom'
          ) {
            setTemplateId(draft.templateId === 'custom' ? 'custom' : 'art');
            setArtMode('variations');
            setVariationSource('generate');
            setGenerateJobId(draft.jobId);
            setStudioOpen(true);
          }
        } else if (draft.kind === 'large-set') {
          if (
            !formTemplate ||
            formTemplate === 'art' ||
            formTemplate === 'custom'
          ) {
            setTemplateId(draft.templateId === 'custom' ? 'custom' : 'art');
            setArtMode('variations');
            setVariationSource('upload');
            setPinnedLargeSet(draft.pinned);
            setSupplyInput(String(draft.pinned.pieceCount));
          }
        }
      }
    }

    // Allow saves after hydrate settles.
    const t = window.setTimeout(() => {
      skipFormSaveRef.current = false;
    }, 0);
    return () => window.clearTimeout(t);
  }, [accountId, clearPins]);

  // Optional `?series=` prefill when nothing else set the series field.
  useEffect(() => {
    if (seriesQueryAppliedRef.current) return;
    if (!seriesQuery) return;
    seriesQueryAppliedRef.current = true;
    setSeriesName((prev) => (prev.trim() ? prev : seriesQuery.slice(0, 48)));
  }, [seriesQuery]);

  const template =
    DROP_TEMPLATES.find((entry) => entry.id === templateId) ??
    DROP_TEMPLATES[0];

  // Persist non-file form state so refresh restores title / pricing / Advanced.
  useEffect(() => {
    if (!accountId || skipFormSaveRef.current) return;
    const handle = window.setTimeout(() => {
      saveDropFormDraft({
        accountId,
        templateId,
        title,
        slug: '',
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
        accessEnds,
        maxPerWallet,
        royaltyBps,
        isCustomRoyalty,
        customRoyaltyInput,
        royaltyShares,
        transferable,
        burnable,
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
    }, 400);
    return () => window.clearTimeout(handle);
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
    accessEnds,
    maxPerWallet,
    royaltyBps,
    isCustomRoyalty,
    customRoyaltyInput,
    royaltyShares,
    transferable,
    burnable,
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
  ]);

  // The submit action lives in the header, so bring failures into view.
  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [error]);

  const templateIdRef = useRef(templateId);
  templateIdRef.current = templateId;

  const applyTemplatePresets = useCallback((next: DropTemplate) => {
    const rights = dropCreateRightsFromTemplate(next);
    setTransferable(rights.transferable);
    setRenewable(rights.renewable);
    setMaxRedeemsInput((current) =>
      dropCreateMaxRedeemsAfterKind(current, next)
    );
    if (!rights.renewable) setAccessEnds('');
  }, []);

  const applyTemplate = useCallback(
    (next: DropTemplate) => {
      // Re-tap restores this kind's rights and leaves the work on the page.
      // Custom has no presets, so a re-tap does not wipe what they typed.
      if (templateIdRef.current === next.id) {
        if (!next.presets) return;
        applyTemplatePresets(next);
        if (next.id === 'ticket') setAccessEnds('');
        return;
      }
      clearPins();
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
      applyTemplatePresets(next);
      if (next.id === 'ticket') {
        // Event ends stamps expires_at — no separate Access ends field.
        setAccessEnds('');
      } else {
        setEventStarts('');
        setEventEnds('');
        setPlaceDraft('');
      }
      // Required event and access fields sit on the page. More stays closed.
      setShowAdvanced(false);
      setExtraSheet(null);
      setStudioOpen(false);
      if (next.id === 'audio') {
        setMusicFormat('single');
      }
      if (next.id === 'postcard') {
        setArtMode('single');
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
      applyTemplatePresets,
      clearGenerateSetMedia,
      clearPins,
      clearSingleArtMedia,
      clearUploadSetMedia,
    ]
  );

  // `?template=` applies the same rights as tapping the chip, once.
  // A restored draft wins. Later chip edits are not reset when callbacks change.
  const templateQueryAppliedRef = useRef(false);
  useEffect(() => {
    if (templateQueryAppliedRef.current || draftRestoredRef.current) return;
    templateQueryAppliedRef.current = true;
    const next = dropTemplateFromQuery(templateQuery);
    if (!next) return;
    if (templateIdRef.current === next.id) {
      if (next.presets) applyTemplatePresets(next);
      return;
    }
    applyTemplate(next);
  }, [templateQuery, applyTemplate, applyTemplatePresets]);

  const isAudio = templateId === 'audio';
  const isPostcard = templateId === 'postcard';
  const allowsOptionalClip = dropTemplateAllowsOptionalAudio(templateId);
  const isWriting = templateId === 'writing';
  const isTicket = templateId === 'ticket';
  const isCoupon = templateId === 'coupon';
  const isMembership = templateId === 'membership';
  const isPassKind = isPassMediumKind(template.kind ?? templateId);
  const accessSaleAnchored =
    isCoupon || (isMembership && accessEnds.trim().length > 0);
  const createFacetMedium = isAudio
    ? ('audio' as const)
    : isWriting
      ? ('writing' as const)
      : normalizeDropFacetMedium(template.kind ?? templateId);
  const isVariations =
    !isAudio && !isWriting && !isPostcard && artMode === 'variations';
  const isPinnedSet = isVariations && variationSource === 'cid';
  const isGeneratedSet = isVariations && variationSource === 'generate';
  const pinnedCidValid = looksLikeCid(variationsCid.trim());
  const traitsCidValid = !traitsCid.trim() || looksLikeCid(traitsCid.trim());
  /** Generated (or any traits-backed) directory set ready to start. */
  const generatedSetReady =
    isGeneratedSet && pinnedCidValid && looksLikeCid(traitsCid.trim());
  const usePinnedCids = isPinnedSet || generatedSetReady;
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
  const maxRedeems = dropCreateMaxRedeemsPayload(maxRedeemsInput, isPassKind);
  const maxRedeemsValid = dropCreateMaxRedeemsValid(
    maxRedeemsInput,
    isPassKind
  );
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

  const [collageImages, setCollageImages] = useState<CollageSeatImage[]>([]);

  useEffect(() => {
    if (!isVariations) {
      setCollageImages([]);
      return;
    }

    const ephemeral: string[] = [];
    const takeFileUrl = (seat: number, file: File): string => {
      if (seat <= variationPreviews.length && variationPreviews[seat - 1]) {
        return variationPreviews[seat - 1]!;
      }
      const url = URL.createObjectURL(file);
      ephemeral.push(url);
      return url;
    };

    if (variationFiles.length > 0) {
      const seats = sampleCollageSeats(
        Array.from({ length: variationFiles.length }, (_, i) => i + 1),
        coverSeatValid ? coverSeat : 1,
        16
      );
      setCollageImages(
        seats.flatMap((seat) => {
          const file = variationFiles[seat - 1];
          return file ? [{ seat, src: takeFileUrl(seat, file) }] : [];
        })
      );
    } else if (generatedPreviews.length > 0) {
      const seats = sampleCollageSeats(
        Array.from({ length: generatedPreviews.length }, (_, i) => i + 1),
        coverSeatValid ? coverSeat : 1,
        16
      );
      setCollageImages(
        seats.flatMap((seat) => {
          const src = generatedPreviews[seat - 1];
          return src ? [{ seat, src }] : [];
        })
      );
    } else if (pinnedCidValid && supplyValid) {
      const cid = variationsCid.trim();
      const ext = variationsExt;
      const seats = sampleCollageSeats(
        Array.from({ length: Math.min(supply, 64) }, (_, i) => i + 1),
        coverSeatValid ? coverSeat : 1,
        16
      );
      setCollageImages(
        seats.map((seat) => ({
          seat,
          src: collageFetchUrl(`ipfs://${cid}/${seat}.${ext}`),
        }))
      );
    } else {
      setCollageImages([]);
    }

    return () => {
      for (const url of ephemeral) URL.revokeObjectURL(url);
    };
  }, [
    isVariations,
    variationFiles,
    variationPreviews,
    generatedPreviews,
    pinnedCidValid,
    supplyValid,
    variationsCid,
    variationsExt,
    supply,
    coverSeat,
    coverSeatValid,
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
    title.trim().length >= 2 &&
    derivedSlug.length >= 3 &&
    supplyValid &&
    maxRedeemsValid &&
    traitsCidValid &&
    coverSeatValid &&
    collageReady &&
    tracksReady &&
    chaptersReady &&
    resolvedRoyaltyBps != null &&
    (!template.requiresEventEnd || eventEnds.trim().length > 0) &&
    (!template.requiresAccessEnd || accessEnds.trim().length > 0) &&
    (isVariations
      ? usePinnedCids
        ? pinnedCidValid
        : variationFiles.length >= MIN_VARIATIONS || pinnedLargeSet != null
      : imageFile != null || pinnedMusic != null || pinnedWriting != null);

  const onImageChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file) return;
    if (!isPostImageMime(file.type)) {
      setError('Use a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > POST_IMAGE_MAX_BYTES) {
      setError('Image must be 5 MB or smaller.');
      return;
    }
    setError(null);
    setImageFile(file);
    setImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  }, []);

  const onClipChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!picked) return;
    if (!isDropAudioMime(picked.type)) {
      setError('Use MP3, M4A, WAV, or another audio file.');
      return;
    }
    if (picked.size > DROP_AUDIO_MAX_BYTES) {
      setError('Audio must be 20 MB or smaller.');
      return;
    }
    setError(null);
    setTrackFiles([picked]);
    setTrackLyrics(['']);
  }, []);

  const clearOptionalClip = useCallback(() => {
    setTrackFiles([]);
    setTrackLyrics([]);
    setPinnedClip(null);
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
          setError('Use MP3, M4A, WAV, or another audio file.');
          return;
        }
        if (file.size > DROP_AUDIO_MAX_BYTES) {
          setError('Each track must be 20 MB or smaller.');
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

  const setTrackLyricsAt = useCallback((index: number, value: string) => {
    setTrackLyrics((prev) => {
      const next = prev.slice();
      while (next.length <= index) next.push('');
      next[index] = value;
      return next;
    });
  }, []);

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
            setError(
              'Books use Markdown chapters — add a whole-book PDF below.'
            );
          } else {
            setError(
              writingFormat === 'book'
                ? 'Use Markdown (.md) or plain text (.txt) for chapters.'
                : 'Use Markdown (.md), plain text (.txt), or PDF (.pdf).'
            );
          }
          return;
        }
        if (file.size > dropWritingMaxBytes(file)) {
          setError(
            isWritingPdfMime(file.type, file.name)
              ? `Each PDF must be ${Math.round(DROP_WRITING_PDF_MAX_BYTES / (1024 * 1024))} MB or smaller.`
              : 'Each Markdown / text chapter must be 500 KB or smaller.'
          );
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
        setError('Whole-book file must be a PDF (.pdf).');
        return;
      }
      if (file.size > DROP_WRITING_PDF_MAX_BYTES) {
        setError(
          `Book PDF must be ${Math.round(DROP_WRITING_PDF_MAX_BYTES / (1024 * 1024))} MB or smaller.`
        );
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
      const existing = variationFilesRef.current;
      const next = mode === 'append' ? [...existing, ...picked] : picked;

      if (next.length < MIN_VARIATIONS || next.length > MAX_SET_PIECES) {
        setTxResult({
          type: 'error',
          msg:
            mode === 'append'
              ? txToastError.variationSetSize(
                  MIN_VARIATIONS,
                  MAX_SET_PIECES.toLocaleString(),
                  next.length.toLocaleString()
                )
              : txToastError.variationSetPickRange(
                  MIN_VARIATIONS,
                  MAX_SET_PIECES.toLocaleString()
                ),
        });
        return;
      }

      const format = next[0].type;
      let totalBytes = 0;
      for (const file of next) {
        if (!isPostImageMime(file.type)) {
          setTxResult({ type: 'error', msg: txToastError.variationImageType });
          return;
        }
        if (file.type !== format) {
          setTxResult({
            type: 'error',
            msg: txToastError.variationFormatMismatch,
          });
          return;
        }
        if (file.size > POST_IMAGE_MAX_BYTES) {
          setTxResult({
            type: 'error',
            msg: txToastError.variationImageTooLarge,
          });
          return;
        }
        totalBytes += file.size;
      }
      if (totalBytes > MAX_SET_TOTAL_BYTES) {
        setTxResult({
          type: 'error',
          msg: txToastError.variationSetTooLarge(
            Math.floor(MAX_SET_TOTAL_BYTES / (1024 * 1024))
          ),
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
    [setTxResult, syncVariationPreviews]
  );

  const removeVariationAt = useCallback(
    (index: number) => {
      const existing = variationFilesRef.current;
      if (index < 0 || index >= existing.length) return;
      const next = existing.filter((_, i) => i !== index);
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
    [syncVariationPreviews]
  );

  /** Drag reorder — Cover seat follows the same file identity. */
  const reorderVariations = useCallback(
    (from: number, insertAt: number) => {
      const existing = variationFilesRef.current;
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
    [coverSeatInput, syncVariationPreviews]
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
      setGeneratedNote(
        `Set generated and pinned — ${result.count} pieces ready to mint.`
      );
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
      return `Pinned · ${n} ${n === 1 ? 'track' : 'tracks'} · ready to sign`;
    }
    if (allowsOptionalClip && pinnedClip && pinnedClip.length > 0) {
      return 'Pinned · audio · ready to sign';
    }
    if (isWriting && pinnedWriting) {
      const n = pinnedWriting.chapterCount;
      const unit =
        pinnedWriting.writingFormat === 'book'
          ? n === 1
            ? 'chapter'
            : 'chapters'
          : 'manuscript';
      return n > 0 && pinnedWriting.writingFormat === 'book'
        ? `Pinned · ${n} ${unit} · ready to sign`
        : 'Pinned · manuscript · ready to sign';
    }
    if (isVariations && pinnedLargeSet) {
      const n = pinnedLargeSet.pieceCount;
      return `Pinned · ${n} ${n === 1 ? 'piece' : 'pieces'} · ready to sign`;
    }
    return 'Media ready · confirm in wallet to start';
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
      renewable,
      maxRedeemsInput,
      template,
    });

  const leaveToParent = useCallback(() => {
    router.push(dropCreateBackHref(appId));
  }, [router, appId]);

  const handleDockBack = useCallback(() => {
    if (pending) return;
    if (hasDiscardableDraft) {
      setLeaveAfterDiscard(true);
      setDiscardDraftOpen(true);
      return;
    }
    leaveToParent();
  }, [pending, hasDiscardableDraft, leaveToParent]);

  const handleDiscardDraft = useCallback(() => {
    const shouldLeave = leaveAfterDiscard;
    resetCreateForm();
    setLeaveAfterDiscard(false);
    if (shouldLeave) leaveToParent();
  }, [leaveAfterDiscard, resetCreateForm, leaveToParent]);

  const startSummaryRows = useMemo((): DropStartSummaryRow[] => {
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
      resolvedRoyaltyBps == null
        ? '—'
        : resolvedRoyaltyBps <= 0
          ? 'None'
          : `${formatRoyaltyPercent(resolvedRoyaltyBps)}%${
              resolvedRoyaltyShares.length > 1
                ? ` · ${resolvedRoyaltyShares.length} recipients`
                : ''
            }`;

    const rows: DropStartSummaryRow[] = [
      { label: 'Kind', value: kindParts.join(' · ') },
      { label: 'Title', value: title.trim() || '—' },
      {
        label: 'Drop ID',
        value: collectionId || derivedSlug || '—',
      },
      { label: 'Supply', value: `${supply} ${template.unit}` },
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
        label: dropCreateExtraRowLabel('renewals', { isTicket }),
        value: dropCreateRenewalsChoice(renewable),
      },
      { label: 'Royalty', value: royaltyValue },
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

    if (isTicket && (eventStarts || eventEnds)) {
      rows.push({
        label: 'Event',
        value: `${eventStarts ? formatScheduleLabel(eventStarts) : '—'} → ${
          eventEnds ? formatScheduleLabel(eventEnds) : '—'
        }`,
      });
    }
    const placeSlug = normalizePlaceSlug(placeDraft);
    if (placeSlug) {
      rows.push({
        label: dropCreateExtraRowLabel('place', { isTicket }),
        value: placeDraft.trim(),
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
    if (
      !isTicket &&
      (renewable || template.requiresAccessEnd) &&
      accessEnds.trim()
    ) {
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
        value: `${perWallet} ${template.unit}`,
      });
    }
    if (draftAllowlist.length > 0) {
      rows.push({
        label: 'Allowlist',
        value: `${draftAllowlist.length} accounts`,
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
    return rows;
  }, [
    template.label,
    template.unit,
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
    derivedSlug,
    appId,
    price,
    priceUnit,
    transferable,
    burnable,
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
    maxRedeemsInput,
    maxRedeems,
    perWalletInput,
    draftAllowlist.length,
    facets,
    createFacetMedium,
  ]);

  const openStartConfirm = useCallback(async () => {
    setError(null);

    if (!isConnected) {
      await connect();
      return;
    }
    if (
      isVariations &&
      (isGeneratedSet || (isPinnedSet && !pinnedCidValid)) &&
      !generatedSetReady
    ) {
      setVariationSource('generate');
      if (!pinnedCidValid) {
        setVariationsCid('');
        setTraitsCid('');
      }
      setStudioOpen(true);
      setError(
        'Finish generating your set in the studio — then start the drop.'
      );
      return;
    }
    if (
      isVariations &&
      !usePinnedCids &&
      variationFiles.length < MIN_VARIATIONS &&
      !pinnedLargeSet
    ) {
      setError(
        `Add ${MIN_VARIATIONS}–${MAX_SET_PIECES.toLocaleString()} images — one per piece.`
      );
      return;
    }
    if (!isVariations && !imageFile && !pinnedMusic && !pinnedWriting) {
      setError(
        isAudio || isWriting
          ? 'Add cover art for the release.'
          : 'Add artwork for the drop.'
      );
      return;
    }
    if (
      isAudio &&
      !pinnedMusic &&
      !musicTracksValid(musicFormat, trackFiles.length)
    ) {
      setError(musicTracksInvalidMessage(musicFormat));
      return;
    }
    if (
      isWriting &&
      !pinnedWriting &&
      !writingChaptersValid(writingFormat, chapterFiles.length)
    ) {
      setError(
        writingFormat === 'issue'
          ? 'Add a file for this issue.'
          : `Add 2–${DROP_WRITING_MAX_CHAPTERS} chapters for a book.`
      );
      return;
    }
    if (!traitsCidValid) {
      setError(
        'That traits folder link doesn’t look valid. Generate layers to pin it automatically.'
      );
      return;
    }
    if (!supplyValid) {
      setError(
        isVariations && !usePinnedCids
          ? `Variation sets are ${MIN_VARIATIONS}–${MAX_SET_PIECES.toLocaleString()} pieces.`
          : usePinnedCids
            ? `Supply must be between ${MIN_VARIATIONS} and ${MAX_SUPPLY}.`
            : `Supply must be between ${MIN_SUPPLY} and ${MAX_SUPPLY}.`
      );
      return;
    }
    const committed = isPassKind
      ? dropCreatePassMaxRedeemsCommit(maxRedeemsInput)
      : dropCreateMaxRedeemsDraft(maxRedeemsInput);
    if (committed !== maxRedeemsInput) setMaxRedeemsInput(committed);
    if (!maxRedeemsValid) {
      setError('Check-ins must be a whole number of at least 1.');
      return;
    }
    if (!coverSeatValid) {
      setError(`Cover piece must be between 1 and ${supply}.`);
      return;
    }
    if (isVariations && collageImages.length > 0 && !collage.blob) {
      setError('Wait for the drop cover collage to finish, then try again.');
      return;
    }
    if (!canSubmit) {
      setError('Add a title, cover art, and supply to start the drop.');
      return;
    }
    if (template.requiresEventEnd && !eventEnds) {
      setError('Set when the event ends — tickets need an event window.');
      return;
    }
    if (isTicket && !normalizePlaceSlug(placeDraft)) {
      setError('Add a location — tickets need a where.');
      return;
    }
    if (template.requiresAccessEnd && !accessEnds) {
      setError(`Set when access ends — ${template.unit} need an expiry date.`);
      return;
    }

    const startNs = localDateTimeToNs(startTime);
    const endNs = localDateTimeToNs(endTime);
    const eventStartsMs = eventStarts
      ? localDateTimeToMs(eventStarts)
      : undefined;
    const eventEndsMs = eventEnds ? localDateTimeToMs(eventEnds) : undefined;
    // Tickets: Event ends is the single end date (also stamps expires_at).
    // Coupons keep their expiry even when renewals are toggled off.
    const expiresAtMs = isTicket
      ? eventEndsMs
      : (renewable || template.requiresAccessEnd) && accessEnds
        ? localDateTimeToMs(accessEnds)
        : undefined;
    const nowNs = BigInt(Date.now()) * 1_000_000n;
    const nowMs = Date.now();
    if (startNs && BigInt(startNs) <= nowNs) {
      setError('The open time must be in the future. Clear it for Now.');
      return;
    }
    if (endNs && BigInt(endNs) <= nowNs) {
      setError('The close time must be in the future.');
      return;
    }
    if (startNs && endNs && BigInt(endNs) <= BigInt(startNs)) {
      setError('The close time must be after the open time.');
      return;
    }
    if (eventStartsMs != null && eventStartsMs <= nowMs) {
      setError('Event start must be in the future.');
      return;
    }
    if (eventEndsMs != null && eventEndsMs <= nowMs) {
      setError('Event end must be in the future.');
      return;
    }
    if (
      eventStartsMs != null &&
      eventEndsMs != null &&
      eventEndsMs <= eventStartsMs
    ) {
      setError('Event end must be after event start.');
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
        setError(ticketSale.error);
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
        setError(accessSale.error);
        return;
      }
    }
    if (expiresAtMs != null && expiresAtMs <= nowMs) {
      setError(
        isTicket
          ? 'Event end must be in the future.'
          : 'Access end must be in the future.'
      );
      return;
    }
    if (resolvedRoyaltyBps == null) {
      setError('Enter a royalty between 0 and 50%.');
      return;
    }
    if (resolvedRoyaltyBps > 0) {
      const shareError = validateRoyaltyShares(resolvedRoyaltyShares);
      if (shareError) {
        setError(shareError);
        return;
      }
    }
    if (dropCreateAllowlistNeedsSaleOpen(draftAllowlist.length, startTime)) {
      setError(null);
      openExtraSheet('saleRules');
      setScheduleField('opens');
      saleRowRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
      return;
    }

    if (!collectionId) {
      setError('Add a title to build a drop ID.');
      return;
    }

    const uploaderAccountId = accountId?.trim();
    if (!uploaderAccountId) {
      await connect();
      return;
    }

    setConfirmPhase(needsWalletConfirm ? 'ready' : 'review');
    setConfirmOpen(true);
  }, [
    isConnected,
    connect,
    isVariations,
    isPinnedSet,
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
    trackFiles.length,
    writingFormat,
    chapterFiles.length,
    traitsCidValid,
    supplyValid,
    maxRedeemsValid,
    isPassKind,
    maxRedeemsInput,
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
    renewable,
    accessEnds,
    startTime,
    resolvedRoyaltyBps,
    resolvedRoyaltyShares,
    draftAllowlist.length,
    collectionId,
    accountId,
    needsWalletConfirm,
  ]);

  const executeStartDrop = useCallback(async () => {
    if (startInFlightRef.current) return;
    startInFlightRef.current = true;
    try {
      const uploaderAccountId = accountId?.trim();
      if (!uploaderAccountId) {
        await connect();
        return;
      }
      if (!collectionId) {
        setError('Add a title to build a drop ID.');
        setConfirmPhase('review');
        return;
      }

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
      // wallet approve is a separate confirm once phase is ready.
      if (isAudio && !musicPin) {
        const trackLabel =
          trackFiles.length > 1 ? 'Uploading tracks…' : 'Uploading track…';
        setConfirmPhase('uploading');
        setUploadLabel(trackLabel);
        setPending(true);
        setPendingLabel(trackLabel);
        try {
          const uploadClient = createAppOnSocialClient(uploaderAccountId);
          const uploaded = await uploadClient.storage.uploadMany(trackFiles);
          const playable = playableFromPinnedFiles(
            trackFiles,
            uploaded,
            trackLyrics
          );
          setUploadLabel('Uploading cover…');
          setPendingLabel('Uploading cover…');
          const cover = await uploadClient.storage.upload(imageFile!);
          const coverHash = await sha256BlobBase64(imageFile!);
          const pinned = {
            playable,
            coverCid: cover.cid,
            coverHash,
          };
          setPinnedMusic(pinned);
          if (imageFile) {
            saveDropPinDraft({
              kind: 'music',
              templateId: 'audio',
              musicFormat,
              accountId: uploaderAccountId,
              fingerprint: musicPinFingerprint({
                format: musicFormat,
                tracks: trackFiles,
                lyrics: trackLyrics,
                cover: imageFile,
              }),
              savedAt: Date.now(),
              pinned,
            });
          }
          setConfirmPhase('ready');
          setUploadLabel('Uploading…');
        } catch (cause) {
          setConfirmPhase('review');
          setError(null);
          setTxResult({
            type: 'error',
            msg:
              cause instanceof Error
                ? cause.message
                : txToastError.createCollectionFailed,
          });
        } finally {
          setPending(false);
          setPendingLabel('Publishing…');
        }
        return;
      }

      if (allowsOptionalClip && trackFiles.length > 0 && !clipPin) {
        setConfirmPhase('uploading');
        setUploadLabel('Uploading audio…');
        setPending(true);
        setPendingLabel('Uploading audio…');
        try {
          const uploadClient = createAppOnSocialClient(uploaderAccountId);
          const clipFile = trackFiles[0]!;
          const uploaded = await uploadClient.storage.uploadMany([clipFile]);
          const playable = playableFromPinnedFiles([clipFile], uploaded);
          setPinnedClip(playable);
          saveDropPinDraft({
            kind: 'clip',
            templateId,
            accountId: uploaderAccountId,
            fingerprint: clipPinFingerprint(clipFile),
            savedAt: Date.now(),
            pinned: { playable },
          });
          setConfirmPhase('ready');
          setUploadLabel('Uploading…');
        } catch (cause) {
          setConfirmPhase('review');
          setError(null);
          setTxResult({
            type: 'error',
            msg:
              cause instanceof Error
                ? cause.message
                : txToastError.createCollectionFailed,
          });
        } finally {
          setPending(false);
          setPendingLabel('Publishing…');
        }
        return;
      }

      if (isWriting && !writingPin) {
        const chapterLabel =
          chapterFiles.length > 1
            ? 'Uploading chapters…'
            : 'Uploading manuscript…';
        setConfirmPhase('uploading');
        setUploadLabel(chapterLabel);
        setPending(true);
        setPendingLabel(chapterLabel);
        try {
          const uploadClient = createAppOnSocialClient(uploaderAccountId);
          const uploaded = await uploadClient.storage.uploadMany(chapterFiles);
          const chapters = chaptersFromPinnedFiles(chapterFiles, uploaded);
          let bookPdf: ReturnType<typeof bookPdfRefFromPinnedFile> | undefined;
          if (bookPdfFile && writingFormat === 'book') {
            setUploadLabel('Uploading book PDF…');
            setPendingLabel('Uploading book PDF…');
            const pdfPinned = await uploadClient.storage.upload(bookPdfFile);
            bookPdf = bookPdfRefFromPinnedFile(bookPdfFile, pdfPinned);
          }
          setUploadLabel('Uploading manifesto…');
          setPendingLabel('Uploading manifesto…');
          const manifesto = buildWritingManifest({
            title: title.trim() || undefined,
            chapters,
            ...(bookPdf ? { bookPdf } : {}),
          });
          const manifestoPinned =
            await uploadClient.storage.uploadJson(manifesto);
          setUploadLabel('Uploading cover…');
          setPendingLabel('Uploading cover…');
          const cover = await uploadClient.storage.upload(imageFile!);
          const coverHash = await sha256BlobBase64(imageFile!);
          const pinned = {
            writingManifestCid: manifestoPinned.cid,
            writingFormat,
            chapterCount: chapters.length,
            coverCid: cover.cid,
            coverHash,
            hasBookPdf: Boolean(bookPdf),
          };
          setPinnedWriting(pinned);
          if (imageFile) {
            saveDropPinDraft({
              kind: 'writing',
              templateId: 'writing',
              writingFormat,
              accountId: uploaderAccountId,
              fingerprint: writingPinFingerprint({
                format: writingFormat,
                chapters: chapterFiles,
                cover: imageFile,
                bookPdf: bookPdfFile,
              }),
              savedAt: Date.now(),
              pinned,
            });
          }
          setConfirmPhase('ready');
          setUploadLabel('Uploading…');
        } catch (cause) {
          setConfirmPhase('review');
          setError(null);
          setTxResult({
            type: 'error',
            msg:
              cause instanceof Error
                ? cause.message
                : txToastError.createCollectionFailed,
          });
        } finally {
          setPending(false);
          setPendingLabel('Publishing…');
        }
        return;
      }

      if (isLargeUpload && !largePin) {
        setConfirmPhase('uploading');
        setUploadLabel('Uploading set…');
        setPending(true);
        setPendingLabel('Uploading set…');
        try {
          const uploadClient = createAppOnSocialClient(uploaderAccountId);
          const { imagesZip } = await buildVariationSetZip(variationFiles);
          const uploaded =
            await uploadClient.scarces.collections.uploadVariationSet({
              imagesZip,
            });
          const pinned = {
            cid: uploaded.variations.cid,
            ext: uploaded.variations.ext,
            pieceCount: variationFiles.length,
          };
          setPinnedLargeSet(pinned);
          saveDropPinDraft({
            kind: 'large-set',
            templateId,
            accountId: uploaderAccountId,
            fingerprint: largeSetPinFingerprint(variationFiles),
            savedAt: Date.now(),
            pinned,
          });
          setConfirmPhase('ready');
          setUploadLabel('Uploading…');
        } catch (cause) {
          setConfirmPhase('review');
          setError(null);
          setTxResult({
            type: 'error',
            msg:
              cause instanceof Error
                ? cause.message
                : txToastError.createCollectionFailed,
          });
        } finally {
          setPending(false);
          setPendingLabel('Publishing…');
        }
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
        : (renewable || template.requiresAccessEnd) && accessEnds
          ? localDateTimeToMs(accessEnds)
          : undefined;
      const perWallet = Number.parseInt(perWalletInput, 10);

      const trimmedSeries = seriesName.trim();

      // Phase 2 — pins ready (or light path); open wallet + sign immediately.
      setConfirmPhase('listing');
      setPending(true);
      setPendingLabel('Confirm in wallet…');
      try {
        const { accountId: signerId, wallet } = await getSigningWallet();
        const client = createAppScarcesWalletClient(signerId, wallet);

        let collageCoverUrl: string | null = null;
        if (isVariations && collage.blob) {
          setPendingLabel('Uploading cover…');
          try {
            const coverFile = new File([collage.blob], 'drop-cover.png', {
              type: 'image/png',
            });
            const pinnedCover = await client.storage.upload(coverFile);
            collageCoverUrl =
              resolveScarceMediaUrl(pinnedCover.cid) ??
              (pinnedCover.cid ? `ipfs://${pinnedCover.cid}` : null);
            if (!collageCoverUrl) {
              throw new Error('Cover upload returned no CID.');
            }
          } catch (cause) {
            setError(null);
            setTxResult({
              type: 'error',
              msg:
                cause instanceof Error
                  ? cause.message
                  : 'Could not upload the drop cover. Try again.',
            });
            setPending(false);
            setPendingLabel('Publishing…');
            setConfirmPhase(hasMatchingPin ? 'ready' : 'review');
            return;
          }
          setPendingLabel('Confirm in wallet…');
        }

        const coverMeta =
          isVariations &&
          (collageCoverUrl ||
            (Number.isSafeInteger(coverSeat) && coverSeat >= 1))
            ? {
                cover: {
                  seat: coverSeatValid ? coverSeat : 1,
                  ...(collageCoverUrl ? { url: collageCoverUrl } : {}),
                  ...(collage.blob
                    ? {
                        style: collage.style,
                        label: collage.showLabel,
                        showTitle: collage.showTitle,
                        paper: collage.paper,
                        font: collage.font,
                      }
                    : {}),
                },
              }
            : null;
        const collectionMetadata =
          trimmedSeries || coverMeta
            ? {
                ...(trimmedSeries
                  ? {
                      series: {
                        id: slugifyDropStem(trimmedSeries),
                        title: trimmedSeries,
                      },
                    }
                  : {}),
                ...(coverMeta ?? {}),
              }
            : null;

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
                  : { image: imageFile! }),
            ...(usePinnedCids && traitsCid.trim()
              ? { referenceCid: traitsCid.trim() }
              : {}),
            ...(isVariations && randomAssign ? { randomAssignment: true } : {}),
            transferable,
            burnable,
            renewable,
            extra: {
              ...dropCreateMediumExtra({
                kind: template.kind,
                audioFormat: isAudio ? musicFormat : null,
                playable: isAudio ? musicPin?.playable : clipPin,
              }),
              ...(isWriting && writingPin
                ? {
                    writingFormat: writingPin.writingFormat,
                    writingManifest: writingPin.writingManifestCid,
                    chapterCount: writingPin.chapterCount,
                  }
                : {}),
              ...ticketEventExtraFields(
                isTicket
                  ? {
                      eventStartsAtMs: eventStartsMs,
                      eventEndsAtMs: eventEndsMs,
                      place: placeDraft,
                    }
                  : { place: placeDraft }
              ),
              ...dropFacetsExtraFields(facets, createFacetMedium),
            },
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
            ...(resolvedRoyaltyBps != null && resolvedRoyaltyBps > 0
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
            depositYocto: nearToYocto(CREATE_STORAGE_BUFFER_NEAR),
            ...(draftAllowlist.length > 0 ? { allowlist: draftAllowlist } : {}),
          }
        );
        const confirmed = await trackTransaction({
          txHashes: collectRelayTxHashes(response),
          submittedMessage: txToastConfirming.creatingCollection,
          successMessage: txToastSuccess.collectionCreated,
          failureMessage: txToastError.createCollectionFailed,
        });
        if (!confirmed) {
          setConfirmPhase(hasMatchingPin ? 'ready' : 'review');
          return;
        }

        clearDropPinDraft();
        clearDropFormDraft();
        setPinnedMusic(null);
        setPinnedClip(null);
        setPinnedWriting(null);
        setPinnedLargeSet(null);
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
        setTxResult({
          type: 'error',
          msg:
            cause instanceof Error
              ? cause.message
              : txToastError.createCollectionFailed,
        });
        setConfirmPhase(hasMatchingPin ? 'ready' : 'review');
      } finally {
        setPending(false);
        setPendingLabel('Publishing…');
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
    collageImages.length,
    getSigningWallet,
    supply,
    isPinnedSet,
    usePinnedCids,
    variationsCid,
    variationsExt,
    traitsCid,
    randomAssign,
    transferable,
    burnable,
    template,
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
    router,
    resetCreateForm,
  ]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void openStartConfirm();
  };

  const descriptionShown = descriptionOpen;
  const facetRowLabel = createFacetMedium
    ? dropFacetFieldLabel(createFacetMedium)
    : 'Style';
  const royaltyRowValue = dropCreateRoyaltySummary({
    percentLabel: `${formatRoyaltyPercent(resolvedRoyaltyBps ?? royaltyBps)}%`,
    isNone: (resolvedRoyaltyBps ?? royaltyBps) <= 0,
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
    : isCoupon
      ? DROP_CREATE_COUPON_EARLIER_CLOSE_HINT
      : DROP_CREATE_MEMBERSHIP_EARLIER_CLOSE_HINT;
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
    template.unit
  );
  const transferableRowValue = dropCreateTransferableSummary(transferable);
  const burnableRowValue = dropCreateBurnableSummary(burnable);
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
  const bookPdfInMore = dropCreateBookPdfPlacement() === 'more';

  useEffect(() => {
    setCreateReady(true);
  }, []);

  useEffect(() => {
    if (perWalletInput !== maxPerWallet) setMaxPerWallet(perWalletInput);
  }, [perWalletInput, maxPerWallet]);

  // Focus after the reveal settles so the keyboard does not yank the layout.
  useEffect(() => {
    if (!descriptionOpen) return;
    const timer = window.setTimeout(() => descriptionRef.current?.focus(), 360);
    return () => window.clearTimeout(timer);
  }, [descriptionOpen]);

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
                ready={canSubmit || needsWalletConfirm}
                pending={pending}
                pendingLabel={pendingLabel}
                disabled={
                  pending || (isConnected && !canSubmit && !needsWalletConfirm)
                }
                onClick={() => {
                  void openStartConfirm();
                }}
              >
                {!isConnected && !isLoading
                  ? 'Connect'
                  : needsWalletConfirm
                    ? 'Continue'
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
              onValueChange={(id) => {
                const entry = DROP_TEMPLATES.find((t) => t.id === id);
                if (entry) applyTemplate(entry);
              }}
            />
          </OsAppChromeToolbarRail>
        )
      }
      leading={
        <OsIconAction
          ariaLabel="Back"
          disabled={pending && !studioOpen}
          onClick={() => {
            if (studioOpen) {
              setStudioOpen(false);
              return;
            }
            handleDockBack();
          }}
        >
          <ChevronLeftIcon className="glass-sheet-close-icon" aria-hidden />
        </OsIconAction>
      }
    >
      {/* The studio is hidden (not unmounted) when closed so uploaded layers
          and an in-flight server render survive stepping back to the form. */}
      {isGeneratedSet || generateJobId ? (
        <div
          className={DROP_STUDIO_PAGE_CLASS}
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
        className={DROP_CREATE_FORM_CLASS}
        data-drop-create-back={dropCreateBackHref(appId)}
        data-drop-create-series={seriesName.trim() || undefined}
        data-drop-create-ready={createReady ? '' : undefined}
        data-keyboard={formKeyboardOpen ? 'open' : undefined}
        style={studioOpen ? { display: 'none' } : undefined}
        onFocusCapture={handleFormFocusCapture}
        onBlurCapture={handleFormBlurCapture}
        onSubmit={handleSubmit}
      >
        <p className="drop-kind-lede" aria-live="polite">
          {template.tagline}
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
                <div
                  className="app-access-options"
                  role="radiogroup"
                  aria-label="Release format"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={musicFormat === 'single'}
                    className={`app-access-option os-disabled-ink${
                      musicFormat === 'single' ? ' is-selected' : ''
                    }`}
                    disabled={pending}
                    onClick={() => setMusicReleaseFormat('single')}
                  >
                    Single
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={musicFormat === 'album'}
                    className={`app-access-option os-disabled-ink${
                      musicFormat === 'album' ? ' is-selected' : ''
                    }`}
                    disabled={pending}
                    onClick={() => setMusicReleaseFormat('album')}
                  >
                    Album
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={musicFormat === 'podcast'}
                    className={`app-access-option os-disabled-ink${
                      musicFormat === 'podcast' ? ' is-selected' : ''
                    }`}
                    disabled={pending}
                    onClick={() => setMusicReleaseFormat('podcast')}
                  >
                    Podcast
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={musicFormat === 'audiobook'}
                    className={`app-access-option os-disabled-ink${
                      musicFormat === 'audiobook' ? ' is-selected' : ''
                    }`}
                    disabled={pending}
                    onClick={() => setMusicReleaseFormat('audiobook')}
                  >
                    Audiobook
                  </button>
                </div>
              </div>
            ) : isWriting ? (
              <div className="drop-create-mode">
                <div
                  className="app-access-options"
                  role="radiogroup"
                  aria-label="Writing format"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={writingFormat === 'issue'}
                    className={`app-access-option os-disabled-ink${
                      writingFormat === 'issue' ? ' is-selected' : ''
                    }`}
                    disabled={pending}
                    onClick={() => setWritingReleaseFormat('issue')}
                  >
                    Issue
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={writingFormat === 'book'}
                    className={`app-access-option os-disabled-ink${
                      writingFormat === 'book' ? ' is-selected' : ''
                    }`}
                    disabled={pending}
                    onClick={() => setWritingReleaseFormat('book')}
                  >
                    Book
                  </button>
                </div>
              </div>
            ) : isPostcard ? null : (
              <div className="drop-create-mode">
                <div
                  className="app-access-options drop-create-artwork-line"
                  role="radiogroup"
                  aria-label="Artwork mode"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!isVariations}
                    className={`app-access-option os-disabled-ink${
                      !isVariations ? ' is-selected' : ''
                    }`}
                    disabled={pending}
                    onClick={() => selectArtMode('single')}
                  >
                    One artwork
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isVariations}
                    className={`app-access-option os-disabled-ink${
                      isVariations ? ' is-selected' : ''
                    }`}
                    disabled={pending}
                    onClick={() => selectArtMode('variations')}
                  >
                    Set of variations
                  </button>
                </div>
                {isVariations ? (
                  <div
                    className="app-access-options drop-create-set-source"
                    role="radiogroup"
                    aria-label="How the set is made"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={variationSource === 'upload'}
                      className={`app-access-option os-disabled-ink${
                        variationSource === 'upload' ? ' is-selected' : ''
                      }`}
                      disabled={pending}
                      onClick={() => selectVariationSource('upload')}
                    >
                      Upload images
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isGeneratedSet || isPinnedSet}
                      className={`app-access-option os-disabled-ink${
                        isGeneratedSet || isPinnedSet ? ' is-selected' : ''
                      }`}
                      disabled={pending}
                      onClick={() => selectVariationSource('generate')}
                    >
                      Generate layers
                    </button>
                  </div>
                ) : null}
              </div>
            )}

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
                  <small>
                    {design?.working
                      ? 'Open the studio to watch progress.'
                      : design && design.traits > 0
                        ? `${design.layers} ${design.layers === 1 ? 'layer' : 'layers'} · ${design.traits} trait ${design.traits === 1 ? 'image' : 'images'} so far`
                        : 'Bring PNG or WebP layers — stack, generate, start the drop.'}
                  </small>
                </span>
              </button>
            ) : null}

            {isVariations && variationSource === 'upload' ? (
              variationFiles.length === 0 ? (
                pinnedLargeSet ? (
                  <div className="guild-field">
                    <p className="drop-pin-resume-detail">
                      {pinnedLargeSet.pieceCount} pieces pinned · ready to sign
                    </p>
                    <div
                      className="app-storage-presets"
                      role="group"
                      aria-label="Set actions"
                    >
                      <button
                        type="button"
                        className="os-surface-chip"
                        disabled={pending}
                        onClick={() => openVariationPicker('replace')}
                      >
                        Replace set
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={dropCreatePiecePickerClass()}
                    onClick={() => openVariationPicker('replace')}
                    disabled={pending}
                  >
                    <span className="drop-cover-placeholder">
                      <strong>Add your set</strong>
                      <small>
                        {MIN_VARIATIONS}–{MAX_SET_PIECES.toLocaleString()}{' '}
                        images · same format · ≤5 MB each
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

            {isGeneratedSet && generatedSetReady && generatedNote ? (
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
                <p className="drop-generated-note">{generatedNote}</p>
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
                  <button
                    type="button"
                    className="os-surface-chip"
                    disabled={pending}
                    onClick={() => setStudioOpen(true)}
                  >
                    Continue designing
                  </button>
                  <button
                    type="button"
                    className="os-surface-chip"
                    disabled={pending}
                    onClick={() => {
                      clearGenerateSetMedia();
                      setVariationSource('generate');
                      setStudioOpen(true);
                    }}
                  >
                    Replace set
                  </button>
                </div>
              </>
            ) : null}

            {/*
              Cover seat: upload strip / manage sets Cover. Number field
              only when there is no strip (pinned CID or generated set).
            */}
            {isPinnedSet || generatedSetReady ? (
              <label className="guild-field" htmlFor={fieldId('cover-seat')}>
                <span>Cover piece</span>
                <SuffixField
                  id={fieldId('cover-seat')}
                  value={coverSeatInput}
                  onValueChange={(value) =>
                    setCoverSeatInput(value.replace(/[^\d]/g, ''))
                  }
                  placeholder="1"
                  aria-label="Cover piece number"
                  suffix={supplyValid ? `of ${supply}` : 'piece #'}
                  disabled={pending}
                />
                <small>
                  Shown on the cover. Each mint keeps its own artwork.
                </small>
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
                <div
                  className="app-access-options"
                  role="radiogroup"
                  aria-label="Mint order"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={randomAssign}
                    className={`app-access-option os-disabled-ink${
                      randomAssign ? ' is-selected' : ''
                    }`}
                    disabled={pending}
                    onClick={() => setRandomAssign(true)}
                  >
                    Random
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!randomAssign}
                    className={`app-access-option os-disabled-ink${
                      !randomAssign ? ' is-selected' : ''
                    }`}
                    disabled={pending}
                    onClick={() => setRandomAssign(false)}
                  >
                    In order
                  </button>
                </div>
                <small>
                  {randomAssign
                    ? 'Each collector draws a random piece — rare pieces can’t be sniped by timing.'
                    : 'Collectors receive the next piece in order (piece 1 first).'}
                </small>
              </div>
            ) : null}

            {!isVariations ? (
              imagePreview ? (
                <div className="guild-field">
                  <DropArtworkPreview
                    src={imagePreview}
                    label={
                      isAudio || isWriting ? 'Cover preview' : 'Artwork preview'
                    }
                    disabled={pending}
                  />
                  <div
                    className="app-storage-presets"
                    role="group"
                    aria-label={
                      isAudio || isWriting ? 'Cover actions' : 'Artwork actions'
                    }
                  >
                    <button
                      type="button"
                      className="os-surface-chip"
                      disabled={pending}
                      onClick={() => imageInputRef.current?.click()}
                    >
                      Replace
                    </button>
                  </div>
                </div>
              ) : pinnedMusic || pinnedWriting ? (
                <div className="guild-field">
                  <p className="drop-pin-resume-detail">
                    Cover pinned · re-add only if you need to replace it
                  </p>
                  <div
                    className="app-storage-presets"
                    role="group"
                    aria-label={
                      isAudio || isWriting ? 'Cover actions' : 'Artwork actions'
                    }
                  >
                    <button
                      type="button"
                      className="os-surface-chip"
                      disabled={pending}
                      onClick={() => imageInputRef.current?.click()}
                    >
                      Replace cover
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className={dropCreatePiecePickerClass()}
                  onClick={() => imageInputRef.current?.click()}
                  disabled={pending}
                >
                  <span className="drop-cover-placeholder">
                    <strong>
                      {isAudio || isWriting || isTicket
                        ? 'Add cover'
                        : 'Add artwork'}
                    </strong>
                    <small>JPG, PNG, or WebP · ≤5 MB</small>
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
                ) : pinnedMusic ? (
                  <p className="drop-pin-resume-detail">
                    {pinnedMusic.playable.length}{' '}
                    {audioPartNoun(musicFormat, pinnedMusic.playable.length)}{' '}
                    pinned · ready to sign
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      className="collection-allowlist-toggle drop-create-attach-action"
                      disabled={pending}
                      onClick={() => tracksInputRef.current?.click()}
                    >
                      {dropCreateAttachAction(
                        musicFormat === 'single'
                          ? 'track'
                          : musicFormat === 'podcast'
                            ? 'episodes'
                            : musicFormat === 'audiobook'
                              ? 'chapters'
                              : 'tracks'
                      )}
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
                    aria-label={`${audioPartNoun(musicFormat, 2)} actions`}
                  >
                    <button
                      type="button"
                      className="os-surface-chip"
                      disabled={
                        pending ||
                        (!isMultiTrackAudioFormat(musicFormat) &&
                          trackFiles.length >= 1) ||
                        (isMultiTrackAudioFormat(musicFormat) &&
                          trackFiles.length >= DROP_AUDIO_MAX_TRACKS)
                      }
                      onClick={() => tracksInputRef.current?.click()}
                    >
                      {trackFiles.length === 0
                        ? dropCreateAttachAction(
                            musicFormat === 'single'
                              ? 'track'
                              : musicFormat === 'podcast'
                                ? 'episodes'
                                : musicFormat === 'audiobook'
                                  ? 'chapters'
                                  : 'tracks'
                          )
                        : musicFormat === 'single'
                          ? 'Replace track'
                          : 'Add more'}
                    </button>
                    {trackFiles.length > 0 ? (
                      <button
                        type="button"
                        className="os-surface-chip"
                        disabled={pending}
                        onClick={() => {
                          setTrackFiles([]);
                          setTrackLyrics([]);
                          setError(null);
                        }}
                      >
                        Clear
                      </button>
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
                ) : pinnedClip && pinnedClip.length > 0 ? (
                  <p className="drop-pin-resume-detail">
                    Audio pinned · ready to sign
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      className="collection-allowlist-toggle drop-create-attach-action"
                      disabled={pending}
                      onClick={() => tracksInputRef.current?.click()}
                    >
                      {dropCreateAttachAction('audio')}
                    </button>
                    <p className="drop-create-attach-hint">
                      {dropCreateAttachHint('single')}
                    </p>
                  </>
                )}
                {trackFiles.length > 0 ||
                (pinnedClip && pinnedClip.length > 0) ? (
                  <div
                    className="app-storage-presets"
                    role="group"
                    aria-label="Audio actions"
                  >
                    <button
                      type="button"
                      className="os-surface-chip"
                      disabled={pending}
                      onClick={() => tracksInputRef.current?.click()}
                    >
                      {trackFiles.length === 0 ? 'Add audio' : 'Replace audio'}
                    </button>
                    <button
                      type="button"
                      className="os-surface-chip"
                      disabled={pending}
                      onClick={clearOptionalClip}
                    >
                      Clear
                    </button>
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
                ) : pinnedWriting ? (
                  <p className="drop-pin-resume-detail">
                    {pinnedWriting.writingFormat === 'book'
                      ? `${pinnedWriting.chapterCount} ${
                          pinnedWriting.chapterCount === 1
                            ? 'chapter'
                            : 'chapters'
                        } pinned · ready to sign`
                      : 'Manuscript pinned · ready to sign'}
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      className="collection-allowlist-toggle drop-create-attach-action"
                      disabled={pending}
                      onClick={() => chaptersInputRef.current?.click()}
                    >
                      {dropCreateAttachAction(
                        writingFormat === 'issue' ? 'file' : 'files'
                      )}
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
                    <button
                      type="button"
                      className="os-surface-chip"
                      disabled={
                        pending ||
                        (writingFormat === 'issue' &&
                          chapterFiles.length >= 1) ||
                        (writingFormat === 'book' &&
                          chapterFiles.length >= DROP_WRITING_MAX_CHAPTERS)
                      }
                      onClick={() => chaptersInputRef.current?.click()}
                    >
                      {chapterFiles.length === 0
                        ? dropCreateAttachAction(
                            writingFormat === 'issue' ? 'file' : 'files'
                          )
                        : writingFormat === 'issue'
                          ? 'Replace file'
                          : 'Add more'}
                    </button>
                    {chapterFiles.length > 0 ? (
                      <button
                        type="button"
                        className="os-surface-chip"
                        disabled={pending}
                        onClick={() => {
                          setChapterFiles([]);
                          setError(null);
                        }}
                      >
                        Clear
                      </button>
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
          </div>

          <div className="drop-create-section" data-drop-create-section="title">
            <label className="drop-create-title" htmlFor={fieldId('title')}>
              <span className="sr-only">Title</span>
              <input
                id={fieldId('title')}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Title"
                maxLength={MAX_TITLE}
                className="drop-create-title-input"
              />
              <Divider variant="detail" className="drop-create-field-rule" />
            </label>
          </div>
        </div>

        <div className="drop-create-deal" data-drop-create-section="deal">
          <div className="drop-create-deal-line">
            {dealShowsSupply ? (
              <div className="drop-create-deal-lead">
                <span className="sr-only">Supply</span>
                <SuffixField
                  value={supplyInput}
                  onValueChange={(value) =>
                    setSupplyInput(value.replace(/[^\d]/g, ''))
                  }
                  placeholder="0"
                  aria-label="Total supply"
                  suffix={template.unit}
                  chrome="plain"
                  disabled={pending}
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
              onValueChange={setPriceInput}
              maxDecimals={priceDecimals}
              placeholder="0"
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
              The dollar amount stays put. Buyers pay the NEAR it is worth.
            </p>
          ) : null}
        </div>

        <div
          className="drop-create-section"
          data-drop-create-section="description"
        >
          <CreateDisclosure
            className="drop-create-description-toggle"
            open={descriptionShown}
            label={dropCreateDescriptionToggle()}
            controlsId={fieldId('description-panel')}
            disabled={pending}
            onClick={() => setDescriptionOpen((open) => !open)}
          />
          <CreateRevealPanel
            open={descriptionShown}
            id={fieldId('description-panel')}
            className="drop-create-description-reveal"
          >
            <div className="guild-field">
              <textarea
                id={fieldId('description')}
                ref={descriptionRef}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={dropCreateDescriptionPlaceholder(isWriting)}
                aria-label="Description"
                maxLength={MAX_DESCRIPTION}
                className={osFieldBorderedClassName}
              />
              <small>
                {description.length}/{MAX_DESCRIPTION}
              </small>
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
                  <div
                    className={`drop-schedule-cell${
                      eventStarts ? ' has-value' : ''
                    }`}
                  >
                    <button
                      type="button"
                      className="drop-schedule-cell-main"
                      disabled={pending}
                      onClick={() => setScheduleField('eventStarts')}
                    >
                      <span className="drop-schedule-cell-label">Starts</span>
                      <span className="drop-schedule-cell-value">
                        {eventStarts
                          ? formatScheduleLabel(eventStarts)
                          : 'Optional'}
                      </span>
                    </button>
                    {eventStarts ? (
                      <button
                        type="button"
                        className="drop-schedule-cell-clear"
                        disabled={pending}
                        aria-label="Clear event start"
                        onClick={() => setEventStarts('')}
                      >
                        ✕
                      </button>
                    ) : null}
                  </div>
                  <div
                    className={`drop-schedule-cell${
                      eventEnds ? ' has-value' : ''
                    }`}
                  >
                    <button
                      type="button"
                      className="drop-schedule-cell-main"
                      disabled={pending}
                      onClick={() => setScheduleField('eventEnds')}
                    >
                      <span className="drop-schedule-cell-label">Ends</span>
                      <span className="drop-schedule-cell-value">
                        {eventEnds
                          ? formatScheduleLabel(eventEnds)
                          : 'Required'}
                      </span>
                    </button>
                    {eventEnds ? (
                      <button
                        type="button"
                        className="drop-schedule-cell-clear"
                        disabled={pending}
                        aria-label="Clear event end"
                        onClick={() => setEventEnds('')}
                      >
                        ✕
                      </button>
                    ) : null}
                  </div>
                </div>
                <DropCreateExtraRow
                  label={dropCreateExtraRowLabel('place', { isTicket: true })}
                  value={dropCreatePlaceSummary(placeDraft, true)}
                  disabled={pending}
                  onClick={() => openExtraSheet('place')}
                />
              </div>
            ) : null}
            {template.requiresAccessEnd ? (
              <div
                className="drop-create-extra-event"
                role="group"
                aria-label="Access ends"
              >
                <span className="drop-create-extra-row-label">Access ends</span>
                <div
                  className={`drop-schedule-cell${
                    accessEnds ? ' has-value' : ''
                  }`}
                >
                  <button
                    type="button"
                    className="drop-schedule-cell-main"
                    disabled={pending}
                    onClick={() => setScheduleField('access')}
                  >
                    <span className="drop-schedule-cell-label">Ends</span>
                    <span className="drop-schedule-cell-value">
                      {accessEnds
                        ? formatScheduleLabel(accessEnds)
                        : 'Required'}
                    </span>
                  </button>
                  {accessEnds ? (
                    <button
                      type="button"
                      className="drop-schedule-cell-clear"
                      disabled={pending}
                      aria-label="Clear access end"
                      onClick={() => setAccessEnds('')}
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
                <p className="drop-create-advanced-hint">
                  {dropCreateExtraHint('access')}
                </p>
              </div>
            ) : null}
            {isPassKind ? (
              <DropCreateExtraRow
                label={dropCreateExtraRowLabel('renewals', { isTicket })}
                value={dropCreateRenewalsChoice(renewable)}
                disabled={pending}
                onClick={() => openExtraSheet('renewals')}
              />
            ) : null}
            {isPassKind ? (
              <DropCreateExtraRow
                label={DROP_CREATE_CHECK_INS_LABEL}
                value={dropCreatePassCheckInsSummary(maxRedeemsInput)}
                disabled={pending}
                onClick={() => openExtraSheet('checkIns')}
              />
            ) : null}
            <DropCreateExtraRow
              label={dropCreateExtraRowLabel('royalty')}
              value={royaltyRowValue}
              disabled={pending}
              onClick={() => openExtraSheet('royalty')}
            />
            <div
              ref={saleRowRef}
              className={`drop-create-sale-row${
                allowlistNeedsOpen ? ' is-required' : ''
              }`}
            >
              <DropCreateExtraRow
                label={dropCreateExtraRowLabel('saleRules')}
                value={saleRowValue}
                disabled={pending}
                onClick={() => openExtraSheet('saleRules')}
              />
              {allowlistNeedsOpen ? (
                <p className="drop-create-advanced-hint">
                  {DROP_CREATE_ALLOWLIST_OPEN_HINT}
                </p>
              ) : null}
              {earlierSaleCloseStays ? (
                <p className="drop-create-advanced-hint">
                  {earlierSaleCloseHint}
                </p>
              ) : null}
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
            {isWriting && writingFormat === 'book' && bookPdfInMore ? (
              <div
                className="drop-create-attach"
                data-drop-create-attach="book-pdf"
              >
                {bookPdfFile ? (
                  <p className="drop-create-attach-hint">{bookPdfFile.name}</p>
                ) : pinnedWriting?.hasBookPdf ? (
                  <p className="drop-pin-resume-detail">
                    PDF pinned · ready to sign
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      className="collection-allowlist-toggle drop-create-attach-action"
                      disabled={pending}
                      onClick={() => bookPdfInputRef.current?.click()}
                    >
                      {dropCreateAttachAction('pdf')}
                    </button>
                    <p className="drop-create-attach-hint">
                      Optional · holders download the full book · ≤20 MB
                    </p>
                  </>
                )}
                {bookPdfFile || pinnedWriting?.hasBookPdf ? (
                  <div
                    className="app-storage-presets"
                    role="group"
                    aria-label="Book PDF actions"
                  >
                    <button
                      type="button"
                      className="os-surface-chip"
                      disabled={pending}
                      onClick={() => bookPdfInputRef.current?.click()}
                    >
                      {bookPdfFile ? 'Replace' : dropCreateAttachAction('pdf')}
                    </button>
                    {bookPdfFile ? (
                      <button
                        type="button"
                        className="os-surface-chip"
                        disabled={pending}
                        onClick={() => {
                          setBookPdfFile(null);
                          setError(null);
                        }}
                      >
                        Clear
                      </button>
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
              {!isPassKind ? (
                <DropCreateExtraRow
                  label={dropCreateExtraRowLabel('renewals', {
                    isTicket: false,
                  })}
                  value={dropCreateRenewalsSummary({
                    on: renewable,
                    accessEndsLabel: accessEnds
                      ? formatScheduleLabel(accessEnds)
                      : '',
                    maxRedeems: maxRedeemsInput,
                  })}
                  disabled={pending}
                  onClick={() => openExtraSheet('renewals')}
                />
              ) : null}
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

        {error ? (
          <p ref={errorRef} className="guild-form-error">
            {error}
          </p>
        ) : null}
      </form>

      <InfoDrawer
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title={template.helpTitle}
        summary={template.tagline}
        detail={template.hint}
      />

      <DiscardConfirmSheet
        open={discardDraftOpen}
        onDiscard={handleDiscardDraft}
        onKeepEditing={() => {
          setLeaveAfterDiscard(false);
          setDiscardDraftOpen(false);
        }}
        title="Discard draft?"
        body="Clears this drop form and any pinned media for it."
        discardLabel="Discard draft"
        keepEditingLabel="Keep editing"
      />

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
          extraSheet &&
          extraSheet !== 'royalty' &&
          extraSheet !== 'renewals' &&
          extraSheet !== 'facets'
            ? dropCreateExtraHint(extraSheet, {
                isTicket,
                accessAnchored: accessSaleAnchored,
                pass: isPassKind,
                unitSingular: template.unitSingular,
              })
            : undefined
        }
        onDone={() => {
          if (extraSheet === 'checkIns' && isPassKind) {
            setMaxRedeemsInput((current) =>
              dropCreatePassMaxRedeemsCommit(current)
            );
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
              placeholder="Ink Studies"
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
          />
        ) : null}
        {extraSheet === 'saleRules' ? (
          <>
            {allowlistNeedsOpen ? (
              <p className="drop-create-advanced-hint drop-create-sale-open-hint">
                {DROP_CREATE_ALLOWLIST_OPEN_HINT}
              </p>
            ) : null}
            <div
              className="drop-schedule-pair"
              role="group"
              aria-label="Sale window"
            >
              <div
                className={`drop-schedule-cell${startTime ? ' has-value' : ''}`}
              >
                <button
                  type="button"
                  className="drop-schedule-cell-main"
                  disabled={pending}
                  onClick={() => setScheduleField('opens')}
                >
                  <span className="drop-schedule-cell-label">Opens</span>
                  <span className="drop-schedule-cell-value">
                    {startTime
                      ? formatScheduleLabel(startTime)
                      : allowlistNeedsOpen
                        ? 'Required'
                        : 'Now'}
                  </span>
                </button>
                {startTime ? (
                  <button
                    type="button"
                    className="drop-schedule-cell-clear"
                    disabled={pending}
                    aria-label="Clear open time"
                    onClick={() => setStartTime('')}
                  >
                    ✕
                  </button>
                ) : null}
              </div>
              <div>
                <div
                  className={`drop-schedule-cell${endTime ? ' has-value' : ''}`}
                >
                  <button
                    type="button"
                    className="drop-schedule-cell-main"
                    disabled={pending}
                    onClick={() => setScheduleField('closes')}
                  >
                    <span className="drop-schedule-cell-label">Closes</span>
                    <span className="drop-schedule-cell-value">
                      {endTime
                        ? formatScheduleLabel(endTime)
                        : dropCreateSaleCloseEmptyLabel(
                            isTicket
                              ? 'event'
                              : accessSaleAnchored
                                ? 'access'
                                : 'none'
                          )}
                    </span>
                  </button>
                  {endTime ? (
                    <button
                      type="button"
                      className="drop-schedule-cell-clear"
                      disabled={pending}
                      aria-label="Clear close time"
                      onClick={() => setEndTime('')}
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
                {earlierSaleCloseStays ? (
                  <p className="drop-create-advanced-hint drop-create-sale-open-hint">
                    {earlierSaleCloseHint}
                  </p>
                ) : null}
              </div>
            </div>
          </>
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
          <div
            className="app-access-options"
            role="radiogroup"
            aria-label="Transferable"
          >
            <button
              type="button"
              role="radio"
              aria-checked={transferable}
              className={`app-access-option os-disabled-ink${
                transferable ? ' is-selected' : ''
              }`}
              disabled={pending}
              onClick={() => setTransferable(true)}
            >
              Yes
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!transferable}
              className={`app-access-option os-disabled-ink${
                !transferable ? ' is-selected' : ''
              }`}
              disabled={pending}
              onClick={() => setTransferable(false)}
            >
              No
            </button>
          </div>
        ) : null}
        {extraSheet === 'burnable' ? (
          <div
            className="app-access-options"
            role="radiogroup"
            aria-label="Burnable"
          >
            <button
              type="button"
              role="radio"
              aria-checked={!burnable}
              className={`app-access-option os-disabled-ink${!burnable ? ' is-selected' : ''}`}
              disabled={pending}
              onClick={() => setBurnable(false)}
            >
              No
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={burnable}
              className={`app-access-option os-disabled-ink${burnable ? ' is-selected' : ''}`}
              disabled={pending}
              onClick={() => setBurnable(true)}
            >
              Yes
            </button>
          </div>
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
              placeholder="Lisbon, ETH Denver…"
              autoComplete="off"
              aria-label={isTicket ? 'Location' : 'Place'}
              onChange={(event) => setPlaceDraft(event.target.value)}
            />
          </label>
        ) : null}
        {extraSheet === 'renewals' ? (
          <div className="drop-create-renewals">
            <div className="guild-field">
              <DropCreateChoice
                label={dropCreateExtraRowLabel('renewals', { isTicket })}
                on={renewable}
                disabled={pending}
                onChange={(next) => {
                  setRenewable(next);
                  if (!next && !template.requiresAccessEnd) setAccessEnds('');
                }}
              />
              <p className="os-choice-sheet-hint">
                {dropCreateExtraHint('renewals', { isTicket })}
              </p>
            </div>
            {renewable && !template.requiresAccessEnd && !isTicket ? (
              <div className="guild-field">
                <span>Access ends (optional)</span>
                <div
                  className={`drop-schedule-cell${
                    accessEnds ? ' has-value' : ''
                  }`}
                >
                  <button
                    type="button"
                    className="drop-schedule-cell-main"
                    disabled={pending}
                    onClick={() => setScheduleField('access')}
                  >
                    <span className="drop-schedule-cell-label">
                      Access ends
                    </span>
                    <span className="drop-schedule-cell-value">
                      {accessEnds ? formatScheduleLabel(accessEnds) : 'No end'}
                    </span>
                  </button>
                  {accessEnds ? (
                    <button
                      type="button"
                      className="drop-schedule-cell-clear"
                      disabled={pending}
                      aria-label="Clear access end"
                      onClick={() => setAccessEnds('')}
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
                <p className="os-choice-sheet-hint">
                  {dropCreateExtraHint('access')}
                </p>
              </div>
            ) : null}
            {isPassKind ? null : (
              <div className="guild-field">
                <label htmlFor={fieldId('max-redeems')}>
                  {DROP_CREATE_CHECK_INS_LABEL}
                </label>
                <SuffixField
                  id={fieldId('max-redeems')}
                  value={maxRedeemsInput}
                  onValueChange={(value) =>
                    setMaxRedeemsInput(value.replace(/\D/g, ''))
                  }
                  onBlur={() =>
                    setMaxRedeemsInput((current) =>
                      dropCreateMaxRedeemsDraft(current)
                    )
                  }
                  aria-label={DROP_CREATE_CHECK_INS_LABEL}
                  suffix="scans"
                  disabled={pending}
                />
                <p className="os-choice-sheet-hint">
                  {DROP_CREATE_CHECK_INS_HINT}
                </p>
              </div>
            )}
          </div>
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
              onBlur={() =>
                setMaxRedeemsInput((current) =>
                  dropCreatePassMaxRedeemsCommit(current)
                )
              }
              placeholder="1"
              aria-label={DROP_CREATE_CHECK_INS_LABEL}
              suffix="scans"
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
        clearLabel={
          scheduleField === 'closes' && isTicket
            ? 'Event end'
            : scheduleField === 'closes' && accessSaleAnchored
              ? 'Access end'
              : scheduleField === 'access' && template.requiresAccessEnd
                ? 'Clear'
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
          needsWalletConfirm
            ? 'Media is already uploaded.'
            : isAudio || isWriting || isLargeUpload
              ? 'Media uploads first, then you confirm in your wallet.'
              : null
        }
        uploadLabel={uploadLabel}
        onClose={() => {
          if (confirmPhase === 'uploading' || confirmPhase === 'listing')
            return;
          setConfirmOpen(false);
        }}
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
