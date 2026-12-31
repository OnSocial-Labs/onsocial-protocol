'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { type PostRow, type ProfileAboutAlign } from '@onsocial/sdk';
import {
  ChartVerticalFillIcon,
  ChartVerticalIcon,
  DiscardConfirmSheet,
  ImageFillIcon,
  ImageIcon,
  MapMarkerFillIcon,
  MapMarkerIcon,
  ChevronLeftIcon,
  ExclamationTriangleFillIcon,
  ExclamationTriangleIcon,
  OsHugSheet,
  OsIconAction,
  OsPageSheet,
  PlusCircleFillIcon,
  PlusCircleIcon,
  StarsCFillIcon,
  StarsCIcon,
  osFieldBorderedClassName,
} from '@onsocial/ui';
import { ChoiceDrawerMenu, type ChoiceOption } from '@onsocial/ui';
import { OsSheetAction, OsSheetActions } from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { ProfileEssayFormatToolbar } from '@/components/profile/profile-essay-format-toolbar';
import { composerCommitCopy } from '@/features/guilds/composer-commit-copy';
import { hideLinkPreviewAfterTextChange } from '@/features/home/post-link-preview-flag';
import { ThreadRail } from '@/features/home/thread-rail';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useViewerProfileShellContext } from '@/contexts/viewer-profile-shell-context';
import { ComposeCraftTool } from '@/components/os/compose-craft-tool';
import { useComposerTighten } from '@/hooks/use-composer-tighten';
import { useViewerWalletMoodVars } from '@/hooks/use-viewer-wallet-mood-vars';
import {
  pageContentDrawerPanelStyle,
  portfolioMoodShellStyle,
  resolvePortfolioMood,
} from '@/lib/moods/resolve';
import { PostIdentityMeta } from '@/features/home/post-identity-meta';
import { PostRichText } from '@/features/home/post-rich-text';
import { ComposerDropPicker } from '@/features/guilds/composer-drop-picker';
import { ComposerArticleCoverSheet } from '@/features/guilds/composer-article-cover';
import { defaultArticleCoverTheme } from '@/lib/article-cover-theme';
import type { ArticleCoverPin } from '@/lib/article-post-payload';
import {
  COMPOSER_MIN_POLL_OPTIONS,
  ComposerThreadBeat,
  type ComposerSheetBeat,
} from '@/features/guilds/composer-thread-beat';
import { warmRichTextField } from '@/lib/deferred-chunk';
import { OsChipRail } from '@/components/os/os-chip-rail';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { scarceNestZIndex } from '@/features/scarces/scarce-overlay-z';
import {
  focusComposerField,
  shouldForceComposerPrimaryFocus,
  scrollMobileFieldIntoView,
  useMobileFieldFocusScroll,
} from '@/hooks/use-mobile-field-focus-scroll';
import { markSheetInitialField } from '@/lib/hold-drawer-still';
import { useVisualViewportSheetMetrics } from '@/hooks/use-visual-viewport-sheet';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import {
  parsePostText,
  POST_TEXT_MAX_LENGTH,
  POST_TEXT_WARN_REMAINING,
  postTextFits,
  postTextRemaining,
} from '@/lib/post-display';
import {
  POST_IMAGE_MAX_BYTES,
  POST_MEDIA_MAX_FILES,
  isPostImageMime,
  postMediaLocalPreviewUrl,
  postMediaPreviewEntriesFromFiles,
  postMediaRevokeLocalPreviewUrl,
  validatePostMediaFile,
} from '@/lib/post-media';
import {
  clearComposerCoverPhoto,
  collapseComposerMediaToCoverImage,
  replaceComposerCoverPhoto,
} from '@/lib/composer-article-cover-media';
import { parsePostContentLabels } from '@/lib/post-content-labels';
import { displayName } from '@/lib/profile-display';
import { SHEET_Z } from '@/lib/sheet-z';
import { PostSensitiveGate } from '@/features/home/post-sensitive-gate';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import { composerProgressLabel } from '@/lib/composer-progress';
import { composerToolbarToolShown } from '@/lib/composer-toolbar';
import {
  canAddComposerThreadBeat,
  collapseTrailingEmptyComposerBeat,
  composerBeatsForThread,
  composerBeatsToSubmit,
  composerThreadHasFilledExtras,
  emptyComposerBeat,
  keepUnsentComposerBeats,
  publishableComposerBeats,
  removeComposerThreadBeat,
  threadPlusHint,
  type ComposerBeat,
} from '@/lib/composer-thread';

type SheetBeat = ComposerSheetBeat;

let sheetBeatSeq = 0;

function nextSheetBeatId() {
  sheetBeatSeq += 1;
  return `beat-${sheetBeatSeq}`;
}

function emptySheetBeat(
  seed?: Partial<
    Pick<
      ComposerBeat,
      | 'text'
      | 'files'
      | 'drop'
      | 'articleMode'
      | 'articleTitle'
      | 'hideLinkPreview'
    >
  >
): SheetBeat {
  const files = seed?.files ? [...seed.files] : [];
  return {
    ...emptyComposerBeat({ ...seed, files }),
    id: nextSheetBeatId(),
    previews: postMediaPreviewEntriesFromFiles(files),
  };
}

function sheetBeatFromComposer(beat: ComposerBeat): SheetBeat {
  return {
    ...beat,
    files: [...beat.files],
    pollOptions: [...beat.pollOptions],
    id: nextSheetBeatId(),
    previews: postMediaPreviewEntriesFromFiles(beat.files),
  };
}

function composerBeatFromSheet(beat: SheetBeat): ComposerBeat {
  return {
    text: beat.text,
    pollEnabled: beat.pollEnabled,
    pollOptions: [...beat.pollOptions],
    ...(beat.pollDurationMs != null
      ? { pollDurationMs: beat.pollDurationMs }
      : {}),
    drop: beat.drop,
    files: [...beat.files],
    contentWarning: beat.contentWarning,
    nsfw: beat.nsfw,
    placeDraft: beat.placeDraft,
    placeOpen: beat.placeOpen,
    articleMode: beat.articleMode,
    articleTitle: beat.articleTitle,
    articleAlign: beat.articleAlign,
    articleCoverTheme: beat.articleCoverTheme,
    hideLinkPreview: beat.hideLinkPreview,
  };
}

function seedSheetBeats(input: {
  initialBeats?: ComposerBeat[];
  initialText: string;
  initialFiles: File[];
  initialDrop: ComposerDropDraft | null;
  initialArticleMode: boolean;
  initialHideLinkPreview: boolean;
}): SheetBeat[] {
  if (input.initialBeats && input.initialBeats.length > 0) {
    return input.initialBeats.map(sheetBeatFromComposer);
  }
  return [
    emptySheetBeat({
      text: input.initialText,
      files: input.initialFiles,
      drop: input.initialDrop,
      articleMode: input.initialArticleMode,
      hideLinkPreview: input.initialHideLinkPreview,
    }),
  ];
}

function revokeSheetBeatPreviews(beat: SheetBeat) {
  revokeComposerPreviewFiles(beat.files);
}

const COMPOSER_NEST_Z = scarceNestZIndex(SHEET_Z.list);

export type ComposerMode = 'post' | 'reply' | 'quote';

export interface ComposerPollDraft {
  options: string[];
  /** Duration from now in ms; omit for open-ended. */
  durationMs?: number;
}

/** Drop / resale reference attached to a post (“Post this Drop”). */
export interface ComposerDropDraft {
  /** Drop collection when announcing a primary mint or Drop edition. */
  collectionId?: string;
  /** Specific edition — required for non-collection (`s:`) resale announces. */
  tokenId?: string;
  title: string;
  mediaUrl?: string | null;
  mediumKind?: string | null;
  /** Original mint post path for See original on resale Buy/Bid. */
  sourcePostPath?: string | null;
}

export interface ComposerSubmit {
  text: string;
  poll?: ComposerPollDraft;
  drop?: ComposerDropDraft;
  /** Titled article — Writing shelf. Not used with poll or drop. */
  article?: {
    title: string;
    align?: ProfileAboutAlign;
    /** Full text-card cover pin at publish (photo covers win). */
    cover?: ArticleCoverPin | Partial<ArticleCoverPin>;
  };
  /** Attached image/video files (uploaded by SDK on write). */
  files?: File[];
  /** Optional place slug(s) — PostV1 `places` (city / venue / event). */
  places?: string[];
  /** Optional spoiler / content warning (PostV1 `contentWarning`). */
  contentWarning?: string;
  /** Hard NSFW flag (PostV1 `nsfw`). */
  nsfw?: boolean;
  /** Drop the preview card; the URL stays in the text. */
  hideLinkPreview?: boolean;
  /** Extra self-replies after this root. New personal posts only. */
  thread?: ComposerSubmit[];
}

/** Result from a parent publish — used to keep unsent beats after a partial flush. */
export type ComposerPublishResult = {
  confirmed: boolean;
  postedCount?: number;
  totalCount?: number;
};
const TITLE: Record<ComposerMode, string> = {
  post: 'New post',
  reply: 'Reply',
  quote: 'Quote',
};

function composerSheetTitle(
  mode: ComposerMode,
  articleMode: boolean,
  hasDrop: boolean
): string {
  if (mode === 'post' && articleMode) return 'New article';
  if (mode === 'post' && hasDrop) return 'Post this drop';
  return TITLE[mode];
}

/** Where a new post lands — guild room or personal public feed. */
export type ComposerDestination =
  | {
      kind: 'guild';
      /** Shown beside the avatar when this sheet is opened from the guild. */
      name: string;
      channels: { id: string; title: string }[];
      selectedChannelId: string;
      onChannelChange: (channelId: string) => void;
      /** Rooms still fetching — show Room chip as Loading…. */
      loading?: boolean;
    }
  | {
      kind: 'personal';
    };

interface ComposerSheetProps {
  open: boolean;
  mode: ComposerMode;
  /** Post being replied to / quoted. Not used in `post` mode. */
  target?: PostRow | null;
  targetAuthorProfile?: PostAuthorProfile;
  onModeChange?: (mode: ComposerMode) => void;
  /** Destination picker for `post` mode. */
  destination?: ComposerDestination;
  /**
   * Optional Public / Guild switcher for Drop compose (and similar
   * cross-surface posts). Rendered above room chips when present.
   */
  feedTargets?: {
    options: { id: string; label: string }[];
    selectedId: string;
    onChange: (id: string) => void;
  };
  /**
   * Optional author switcher — Me vs DAO (eligible proposers only).
   * When mode is DAO, `daoOptions` lists which DAO to post as.
   */
  authorTargets?: {
    mode: 'me' | 'dao';
    onModeChange: (mode: 'me' | 'dao') => void;
    daoOptions: { id: string; label: string }[];
    selectedDaoId: string | null;
    onDaoChange: (daoAccountId: string) => void;
    daoLoading?: boolean;
  };
  /** Prefill a Drop reference chip (“Post this Drop”). */
  initialDrop?: ComposerDropDraft | null;
  /** Prefill caption when opening with a Drop. */
  initialText?: string;
  /** Prefill media when expanding from the compact write dock. */
  initialFiles?: File[];
  /** Restore a dismissed link preview from the write dock. */
  initialHideLinkPreview?: boolean;
  /** Open already flipped to Article (Writing shelf CTA). */
  initialArticleMode?: boolean;
  /** Restore a closed new-post thread (text / polls / extras). */
  initialBeats?: ComposerBeat[];
  pending: boolean;
  /** Why the chosen destination cannot take this post. */
  destinationError?: string | null;
  /** Shown while the post has no Drop attached. */
  missingDropError?: string | null;
  onClose: (draft?: {
    text: string;
    files: File[];
    hideLinkPreview?: boolean;
    beats?: ComposerBeat[];
  }) => void;
  onSubmit: (
    payload: ComposerSubmit
  ) => void | Promise<void | ComposerPublishResult>;
  /** Stack above a host sheet (media-face thread drawer). */
  zIndex?: number;
}

function IdentityLine({
  name,
  handle,
  timestamp,
}: {
  name: string;
  handle: string;
  timestamp?: number | string;
}) {
  return (
    <PostIdentityMeta
      name={name}
      accountId={handle}
      timestamp={timestamp}
      className="guild-composer-identity"
    />
  );
}

/** The post being continued — rendered as it appears in the thread. */
function ReplyTargetPreview({
  post,
  authorProfile,
}: {
  post: PostRow;
  authorProfile?: PostAuthorProfile;
}) {
  const { safeMode } = useViewerSafeMode();
  const labels = parsePostContentLabels(post.value);
  const name = displayName(post.accountId, authorProfile?.displayName);

  return (
    <div className="guild-composer-reply-target">
      <ThreadRail down bridge />
      <AccountAvatar
        accountId={post.accountId}
        kind={authorProfile?.kind}
        src={authorProfile?.avatarUrl ?? null}
        fallbackInitial={name}
        size="lg"
        className="guild-composer-row-avatar"
      />
      <div className="guild-composer-row-copy">
        <IdentityLine
          name={name}
          handle={post.accountId}
          timestamp={post.blockTimestamp}
        />
        <PostSensitiveGate labels={labels} safeMode={safeMode} compact>
          <p className="guild-composer-reply-text">
            <PostRichText text={parsePostText(post.value)} />
          </p>
        </PostSensitiveGate>
      </div>
    </div>
  );
}

function normalizePollOptions(options: string[]): string[] {
  return options.map((option) => option.trim()).filter(Boolean);
}

function postMediaSeedKey(files: readonly File[]): string {
  if (files.length === 0) return '';
  return files
    .map((file) => `${file.name}:${file.size}:${file.lastModified}`)
    .join('\0');
}

function revokeComposerPreviewFiles(files: readonly File[]) {
  for (const file of files) postMediaRevokeLocalPreviewUrl(file);
}

function articleFormatFocusStays(
  event: FocusEvent<HTMLElement>,
  host: HTMLElement | null
) {
  const next = event.relatedTarget;
  if (!(next instanceof Node)) return false;
  if (host?.contains(next)) return true;
  return (
    next instanceof Element &&
    Boolean(next.closest('.profile-about-edit-format-toolbar'))
  );
}

/** Collapses with the chrome motion. A closed slot leaves no gap in the row. */
function ComposerToolSlot({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`guild-composer-tool-slot${open ? ' is-open' : ''}`}
      aria-hidden={open ? undefined : true}
      inert={open ? undefined : true}
    >
      <span className="guild-composer-tool-slot-clip">
        {children}
        <span className="guild-composer-tool-slot-gap" aria-hidden />
      </span>
    </span>
  );
}

/**
 * WYSIWYG composer in an OsPageSheet (`surface="page"` — same flat fill as the
 * old slide-over). Polls attach as an inline card on new posts only; replies/
 * quotes stay text.
 */
export function ComposerSheet({
  open,
  mode,
  target,
  targetAuthorProfile,
  onModeChange,
  destination,
  feedTargets,
  authorTargets,
  initialDrop = null,
  initialText = '',
  initialFiles = [],
  initialHideLinkPreview = false,
  initialArticleMode = false,
  initialBeats,
  pending,
  destinationError,
  missingDropError,
  onClose,
  onSubmit,
  zIndex = SHEET_Z.list,
}: ComposerSheetProps) {
  const formId = useId();
  const titleId = useId();
  const { accountId } = useAppWallet();
  const viewerShell = useViewerProfileShellContext();
  const { moodId: fetchedMoodId, style: fetchedMoodStyle } =
    useViewerWalletMoodVars(
      accountId ?? '',
      undefined,
      open && Boolean(accountId)
    );
  // Seed protocol mood immediately so the slide never flashes a flat empty
  // base while the wallet mood fetch catches up.
  const fallbackMood = useMemo(() => resolvePortfolioMood({}), []);
  const viewerMoodId = fetchedMoodId ?? (accountId ? fallbackMood.id : null);
  const viewerMoodStyle = useMemo(() => {
    if (fetchedMoodStyle) return fetchedMoodStyle;
    if (!accountId) return undefined;
    return {
      ...portfolioMoodShellStyle(fallbackMood.cssVars),
      ...pageContentDrawerPanelStyle(fallbackMood.cssVars),
    } as CSSProperties;
  }, [accountId, fallbackMood.cssVars, fetchedMoodStyle]);
  const scrollFieldIntoView = useMobileFieldFocusScroll();
  // Seed from props when the sheet mounts already open (DropComposeHost).
  // `wasOpen` starts false so the open transition below always applies
  // `initialDrop` / `initialText` on first paint.
  const [beats, setBeats] = useState<SheetBeat[]>(() =>
    open
      ? seedSheetBeats({
          initialBeats,
          initialText,
          initialFiles,
          initialDrop,
          initialArticleMode: initialArticleMode && mode === 'post',
          initialHideLinkPreview,
        })
      : [emptySheetBeat()]
  );
  const [focusedBeat, setFocusedBeat] = useState(0);
  const [plusPressed, setPlusPressed] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [dropPickerOpen, setDropPickerOpen] = useState(false);
  const [articleExitConfirmOpen, setArticleExitConfirmOpen] = useState(false);
  const [daoThreadConfirmOpen, setDaoThreadConfirmOpen] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const placeInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const coverPhotoInputRef = useRef<HTMLInputElement>(null);
  const mediaStripRef = useRef<HTMLDivElement>(null);
  const [appliedMediaSeedKey, setAppliedMediaSeedKey] = useState('');
  const [articleWriting, setArticleWriting] = useState(false);
  const [craftFanOpen, setCraftFanOpen] = useState(false);
  const [articleFormatHost, setArticleFormatHost] =
    useState<HTMLDivElement | null>(null);
  const viewport = useVisualViewportSheetMetrics(open);
  const keyboardOpen = viewport.isMobile && viewport.lift > 0;
  const postingAsDao = authorTargets?.mode === 'dao';
  const threadBeats = composerBeatsForThread(beats);
  const safeFocus = Math.min(focusedBeat, Math.max(0, threadBeats.length - 1));
  const beat = threadBeats[safeFocus] ?? emptySheetBeat();
  const {
    text,
    pollEnabled,
    drop: dropDraft,
    files: mediaFiles,
    previews: mediaPreviews,
    contentWarning,
    nsfw,
    placeOpen,
    articleMode,
    articleTitle,
    articleAlign,
  } = beat;
  /* Nested field hugs own the keyboard seat — do not lift the page under them. */
  const nestedFieldDrawerOpen = labelsOpen || placeOpen;
  const keyboardLift = viewport.lift;
  const keyboardStyle =
    keyboardOpen && !nestedFieldDrawerOpen
      ? ({ '--os-keyboard-lift': `${keyboardLift}px` } as CSSProperties)
      : undefined;
  const articleTitleTrimmed = Boolean(articleTitle.trim());
  const toolbarState = {
    mode,
    postingAsDao,
    articleMode,
    pollEnabled,
    hasDrop: Boolean(dropDraft),
    hasMedia: mediaFiles.length > 0,
    continuation: safeFocus > 0,
    openingIsArticle: Boolean(threadBeats[0]?.articleMode),
    soleBeat: threadBeats.length === 1,
  };
  const canComposeThread = mode === 'post' && !postingAsDao;
  const showThreadPlus = composerToolbarToolShown('thread', toolbarState);
  const canUseArticle = composerToolbarToolShown('article', toolbarState);
  const canUsePoll = composerToolbarToolShown('poll', toolbarState);
  const canUseMedia = composerToolbarToolShown('media', toolbarState);
  const canUseDrop = composerToolbarToolShown('drop', toolbarState);
  const canUsePlace = composerToolbarToolShown('place', toolbarState);
  const canAddThread =
    canComposeThread && canAddComposerThreadBeat(threadBeats);

  const patchBeat = (index: number, partial: Partial<SheetBeat>) => {
    setBeats((current) => {
      const target = Math.min(index, Math.max(0, current.length - 1));
      return current.map((row, rowIndex) => {
        if (rowIndex !== target) return row;
        const next = { ...row, ...partial };
        if (
          typeof partial.text === 'string' &&
          partial.hideLinkPreview === undefined
        ) {
          next.hideLinkPreview = hideLinkPreviewAfterTextChange(
            row.text,
            partial.text,
            row.hideLinkPreview
          );
        }
        return next;
      });
    });
  };

  const tighten = useComposerTighten({
    text,
    disabled: pending,
    viewerAccountId: accountId,
    resetKey: `${formKey}:${beat.id}`,
    applyText: (next) => patchBeat(safeFocus, { text: next }),
  });
  /* Fresh sheet open — drop every beat's revert buffer. */
  useEffect(() => {
    tighten.resetAll();
    // Only when the composer session key changes, not on beat focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resetAll is stable; tighten identity is not
  }, [formKey]);

  const patchFocused = (partial: Partial<SheetBeat>) => {
    patchBeat(focusedBeat, partial);
  };

  const focusBeat = (nextFocus: number) => {
    const next = collapseTrailingEmptyComposerBeat(threadBeats, nextFocus);
    if (next.beats.length !== threadBeats.length) {
      const dropped = threadBeats[threadBeats.length - 1];
      if (dropped) revokeSheetBeatPreviews(dropped);
    }
    setBeats(next.beats);
    setFocusedBeat(next.focus);
  };

  const removeThreadBeat = (index: number) => {
    if (pending || threadBeats.length < 2) return;
    const next = removeComposerThreadBeat(threadBeats, index, safeFocus);
    if (next.beats.length === threadBeats.length) return;
    const removed = threadBeats[index];
    if (removed) revokeSheetBeatPreviews(removed);
    setBeats(next.beats);
    setFocusedBeat(next.focus);
  };

  const collapseThreadToFirst = () => {
    setBeats((current) => {
      const [first, ...rest] = current;
      for (const row of rest) revokeSheetBeatPreviews(row);
      return [first ?? emptySheetBeat()];
    });
    setFocusedBeat(0);
  };

  const requestAuthorMode = (next: 'me' | 'dao') => {
    if (!authorTargets) return;
    if (next === authorTargets.mode) return;
    if (next === 'dao' && composerThreadHasFilledExtras(threadBeats)) {
      setDaoThreadConfirmOpen(true);
      return;
    }
    if (next === 'dao' && threadBeats.length > 1) {
      collapseThreadToFirst();
    }
    authorTargets.onModeChange(next);
  };

  const confirmDaoThreadSwitch = () => {
    collapseThreadToFirst();
    setDaoThreadConfirmOpen(false);
    authorTargets?.onModeChange('dao');
  };

  const viewerName = accountId
    ? displayName(accountId, viewerShell?.displayName)
    : 'You';

  const priorityMentionAccounts = useMemo(() => {
    if ((mode !== 'reply' && mode !== 'quote') || !target) return undefined;
    return [
      {
        accountId: target.accountId,
        name: targetAuthorProfile?.displayName ?? null,
        avatar: targetAuthorProfile?.avatarUrl ?? null,
      },
    ];
  }, [mode, target, targetAuthorProfile]);

  const initialMediaSeedKey = postMediaSeedKey(initialFiles);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setFormKey((key) => key + 1);
      setBeats((current) => {
        for (const row of current) revokeSheetBeatPreviews(row);
        return seedSheetBeats({
          initialBeats,
          initialText,
          initialFiles,
          initialDrop,
          initialArticleMode: initialArticleMode && mode === 'post',
          initialHideLinkPreview,
        });
      });
      setFocusedBeat(0);
      setPlusPressed(false);
      setAppliedMediaSeedKey(initialMediaSeedKey);
      setMediaError(null);
      setLabelsOpen(false);
      setCoverOpen(false);
      setDropPickerOpen(false);
      setArticleExitConfirmOpen(false);
      setDaoThreadConfirmOpen(false);
    } else {
      setAppliedMediaSeedKey('');
      setArticleExitConfirmOpen(false);
      setCoverOpen(false);
    }
  } else if (open && appliedMediaSeedKey !== initialMediaSeedKey) {
    setAppliedMediaSeedKey(initialMediaSeedKey);
    setBeats((current) => {
      const [first, ...rest] = current;
      if (!first) {
        return [
          emptySheetBeat({
            text: initialText,
            files: initialFiles,
            drop: initialDrop,
          }),
        ];
      }
      revokeComposerPreviewFiles(first.files);
      return [
        {
          ...first,
          files: [...initialFiles],
          previews: postMediaPreviewEntriesFromFiles(initialFiles),
        },
        ...rest,
      ];
    });
  }

  useEffect(() => {
    if (!open) return;
    if (mode === 'post') warmRichTextField();
    const focusTimer = window.setTimeout(() => {
      if (initialArticleMode && mode === 'post') {
        focusComposerField(titleInputRef.current);
      } else {
        focusComposerField(textareaRef.current);
      }
    }, 280);
    return () => window.clearTimeout(focusTimer);
  }, [open, mode, formKey, initialArticleMode]);

  useEffect(() => {
    if (!open || !placeOpen) return;
    const focusTimer = window.setTimeout(() => {
      const field = placeInputRef.current;
      if (!field) return;
      field.focus();
      scrollMobileFieldIntoView(field);
    }, 360);
    return () => window.clearTimeout(focusTimer);
  }, [open, placeOpen, formKey]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canPost) return;
    setMediaError(null);
    const payload = composerBeatsToSubmit(publishBeats);
    if (!payload) return;
    void (async () => {
      const result = await onSubmit(payload);
      if (!result || result.confirmed) return;
      const posted = result.postedCount ?? 0;
      const total = result.totalCount ?? 0;
      if (posted <= 0 || posted >= total) return;
      setBeats((current) => {
        const leftover = keepUnsentComposerBeats(current, posted);
        const leftoverIds = new Set(leftover.map((row) => row.id));
        for (const row of current) {
          if (!leftoverIds.has(row.id)) revokeSheetBeatPreviews(row);
        }
        return leftover;
      });
      setFocusedBeat(0);
    })();
  };

  const requestClose = () => {
    if (pending) return;
    setArticleWriting(false);
    const first = threadBeats[0] ?? emptySheetBeat();
    onClose({
      text: first.text,
      files: first.files,
      hideLinkPreview: first.hideLinkPreview,
      beats: threadBeats.map(composerBeatFromSheet),
    });
  };

  const togglePlace = () => {
    if (!canUsePlace || pending) return;
    if (placeOpen) {
      patchFocused({ placeOpen: false, placeDraft: '' });
      return;
    }
    patchFocused({ placeOpen: true });
  };

  const togglePoll = () => {
    if (!canUsePoll || pending) return;
    if (pollEnabled) {
      patchFocused({
        pollEnabled: false,
        pollOptions: ['', ''],
        pollDurationMs: undefined,
      });
      return;
    }
    revokeComposerPreviewFiles(mediaFiles);
    setMediaError(null);
    setArticleWriting(false);
    patchFocused({
      pollEnabled: true,
      drop: null,
      articleMode: false,
      articleTitle: '',
      articleAlign: 'left',
      articleCoverTheme: defaultArticleCoverTheme(),
      files: [],
      previews: [],
    });
  };

  const clearArticleMode = () => {
    setArticleWriting(false);
    patchFocused({
      articleMode: false,
      articleTitle: '',
      articleAlign: 'left',
      articleCoverTheme: defaultArticleCoverTheme(),
    });
    setArticleExitConfirmOpen(false);
    setCoverOpen(false);
    queueMicrotask(() => focusComposerField(textareaRef.current));
  };

  const toggleArticle = () => {
    if (!canUseArticle || pending) return;
    if (articleMode) {
      if (articleTitleTrimmed) {
        setArticleExitConfirmOpen(true);
        return;
      }
      clearArticleMode();
      return;
    }
    setMediaError(null);
    setArticleWriting(false);
    const collapsed = collapseComposerMediaToCoverImage({
      files: beat.files,
      previews: beat.previews,
    });
    patchFocused({
      articleMode: true,
      pollEnabled: false,
      pollOptions: ['', ''],
      pollDurationMs: undefined,
      drop: null,
      files: collapsed.files,
      previews: collapsed.previews,
    });
    queueMicrotask(() => focusComposerField(titleInputRef.current));
  };

  const pickArticleCoverPhoto = () => {
    if (pending) return;
    coverPhotoInputRef.current?.click();
  };

  const attachArticleCoverPhoto = async (fileList: FileList | null) => {
    if (!fileList?.length || pending) return;
    const file = fileList[0]!;
    if (coverPhotoInputRef.current) coverPhotoInputRef.current.value = '';
    if (!isPostImageMime(file.type)) {
      setMediaError('Use a JPG, PNG, or WebP photo for the cover.');
      return;
    }
    if (file.size > POST_IMAGE_MAX_BYTES) {
      setMediaError('Photo must be 5 MB or smaller.');
      return;
    }
    setMediaError(null);
    const next = replaceComposerCoverPhoto({
      files: mediaFiles,
      previews: mediaPreviews,
      file,
    });
    patchFocused({
      files: next.files,
      previews: next.previews,
    });
  };

  const removeArticleCoverPhoto = () => {
    if (pending) return;
    setMediaError(null);
    const next = clearComposerCoverPhoto({ files: mediaFiles });
    patchFocused({
      files: next.files,
      previews: next.previews,
    });
  };

  const selectDrop = (drop: ComposerDropDraft) => {
    revokeComposerPreviewFiles(mediaFiles);
    setMediaError(null);
    setDropPickerOpen(false);
    setArticleWriting(false);
    patchFocused({
      drop,
      pollEnabled: false,
      pollOptions: ['', ''],
      pollDurationMs: undefined,
      articleMode: false,
      articleTitle: '',
      articleAlign: 'left',
      articleCoverTheme: defaultArticleCoverTheme(),
      files: [],
      previews: [],
    });
  };

  const addThreadBeat = () => {
    if (!showThreadPlus || !canAddThread || pending) return;
    const nextIndex = threadBeats.length;
    flushSync(() => {
      setBeats((current) => {
        if (!canAddComposerThreadBeat(current)) return current;
        return [...current, emptySheetBeat()];
      });
      setFocusedBeat(nextIndex);
    });
    focusComposerField(textareaRef.current);
  };

  const attachMediaFiles = async (fileList: FileList | null) => {
    if (!fileList?.length || pending || !canUseMedia) return;
    // Article mode: photos are the cover — route through Cover, not the
    // generic attachment strip.
    if (articleMode) {
      setCoverOpen(true);
      void attachArticleCoverPhoto(fileList);
      if (mediaInputRef.current) mediaInputRef.current.value = '';
      return;
    }
    setMediaError(null);
    const incoming = Array.from(fileList);
    const candidates: File[] = [];
    const candidatePreviews: { url: string; mime: string }[] = [];

    for (const file of incoming) {
      if (candidates.length >= POST_MEDIA_MAX_FILES) break;
      const errorMessage = await validatePostMediaFile(file);
      if (errorMessage) {
        setMediaError(errorMessage);
        continue;
      }
      candidates.push(file);
      candidatePreviews.push({
        url: postMediaLocalPreviewUrl(file),
        mime: file.type || 'application/octet-stream',
      });
    }

    if (candidates.length === 0) {
      if (mediaInputRef.current) mediaInputRef.current.value = '';
      return;
    }

    const alreadyCount = mediaFiles.length;
    const room = Math.max(0, POST_MEDIA_MAX_FILES - alreadyCount);
    const take = candidates.slice(0, room);
    const takePreviews = candidatePreviews.slice(0, room);
    for (const file of candidates.slice(room)) {
      postMediaRevokeLocalPreviewUrl(file);
    }

    if (room === 0 || candidates.length > room) {
      setMediaError(`You can attach up to ${POST_MEDIA_MAX_FILES} files.`);
    }
    if (take.length === 0) {
      if (mediaInputRef.current) mediaInputRef.current.value = '';
      return;
    }

    patchFocused({
      pollEnabled: false,
      pollOptions: ['', ''],
      pollDurationMs: undefined,
      files: [...mediaFiles, ...take].slice(0, POST_MEDIA_MAX_FILES),
      previews: [...mediaPreviews, ...takePreviews].slice(
        0,
        POST_MEDIA_MAX_FILES
      ),
    });
    if (mediaInputRef.current) mediaInputRef.current.value = '';

    window.requestAnimationFrame(() => {
      const strip = mediaStripRef.current;
      if (!strip) return;
      strip.scrollTo({ left: strip.scrollWidth, behavior: 'smooth' });
    });
  };

  const textLength = text.length;
  const textRemaining = postTextRemaining(text);
  const textOverLimit = textRemaining < 0;
  const showTextCount = textLength > 0;
  const progressLabel = composerProgressLabel({
    articleMode,
    text,
    textRemaining,
    showTextCount,
  });
  const showProgress = progressLabel != null;

  const publishBeats = publishableComposerBeats(threadBeats, canComposeThread);
  const threadPollReady = publishBeats.every((row) => {
    if (!row.pollEnabled) return true;
    const options = normalizePollOptions(row.pollOptions);
    return (
      options.length >= COMPOSER_MIN_POLL_OPTIONS &&
      options.length === new Set(options).size
    );
  });
  const canPost =
    publishBeats.length > 0 &&
    !pending &&
    !tighten.busy &&
    threadPollReady &&
    publishBeats.every(
      (row) =>
        postTextFits(row.text) &&
        (!row.articleMode || Boolean(row.articleTitle.trim()))
    );
  const publishingArticle = mode === 'post' && articleMode;
  const commitCopy = composerCommitCopy({
    postingAsDao,
    publishingArticle,
    replying: mode === 'reply',
  });

  const guildPlace =
    mode === 'post' && destination?.kind === 'guild' && !postingAsDao
      ? destination
      : null;
  const showDestinationMenus =
    mode === 'post' &&
    (Boolean(feedTargets && feedTargets.options.length > 0) ||
      Boolean(authorTargets) ||
      Boolean(guildPlace));
  const roomOptions: ChoiceOption<string>[] | null =
    mode === 'post' && destination?.kind === 'guild' && !postingAsDao
      ? destination.loading && destination.channels.length === 0
        ? [{ value: '__loading__', label: 'Loading…', disabled: true }]
        : destination.channels.length > 0
          ? destination.channels.map((channel) => ({
              value: channel.id,
              label: channel.title,
            }))
          : [{ value: '__empty__', label: 'No rooms', disabled: true }]
      : null;
  const roomValue =
    destination?.kind === 'guild'
      ? destination.channels.length === 0
        ? destination.loading
          ? '__loading__'
          : '__empty__'
        : destination.selectedChannelId
      : '';
  // Only block while loading / posting — a single room must still open so
  // the chevron menu is not a dead control.
  const roomDisabled =
    pending ||
    (destination?.kind === 'guild' &&
      (Boolean(destination.loading) || destination.channels.length === 0));

  const authorMenus =
    mode === 'post' && authorTargets ? (
      <>
        <ChoiceDrawerMenu
          label="As"
          value={authorTargets.mode}
          options={[
            { value: 'me', label: 'Me' },
            {
              value: 'dao',
              label: 'DAO',
              disabled:
                Boolean(authorTargets.daoLoading) ||
                authorTargets.daoOptions.length === 0,
            },
          ]}
          onChange={(value) =>
            requestAuthorMode(value === 'dao' ? 'dao' : 'me')
          }
          disabled={pending}
          copy="Who publishes this post"
          ariaLabel={`As ${authorTargets.mode === 'dao' ? 'DAO' : 'Me'}`}
          className="standing-view-menu guild-composer-dest-menu"
          zIndex={COMPOSER_NEST_Z}
        />
        {authorTargets.mode === 'dao' ? (
          <ChoiceDrawerMenu
            label="DAO"
            value={authorTargets.selectedDaoId ?? ''}
            options={
              authorTargets.daoLoading && authorTargets.daoOptions.length === 0
                ? [
                    {
                      value: '__loading__',
                      label: 'Checking…',
                      disabled: true,
                    },
                  ]
                : authorTargets.daoOptions.map(
                    (option): ChoiceOption<string> => ({
                      value: option.id,
                      label: option.label,
                    })
                  )
            }
            onChange={authorTargets.onDaoChange}
            disabled={
              pending ||
              Boolean(authorTargets.daoLoading) ||
              authorTargets.daoOptions.length === 0
            }
            copy="DAO that publishes after approval"
            ariaLabel={`DAO ${
              authorTargets.daoOptions.find(
                (option) => option.id === authorTargets.selectedDaoId
              )?.label ?? ''
            }`}
            className="standing-view-menu guild-composer-dest-menu"
            zIndex={COMPOSER_NEST_Z}
          />
        ) : null}
      </>
    ) : null;

  const destinationMenus =
    showDestinationMenus && (feedTargets || authorTargets || guildPlace) ? (
      <div
        className="guild-composer-destination-menus"
        role="group"
        aria-label="Post destination"
      >
        {authorMenus}
        {feedTargets && !postingAsDao ? (
          <ChoiceDrawerMenu
            label="Post to"
            value={feedTargets.selectedId}
            options={feedTargets.options.map(
              (option): ChoiceOption<string> => ({
                value: option.id,
                label: option.label,
              })
            )}
            onChange={feedTargets.onChange}
            disabled={pending}
            copy="Where this post appears"
            ariaLabel={`Post to ${
              feedTargets.options.find(
                (option) => option.id === feedTargets.selectedId
              )?.label ?? 'feed'
            }`}
            className="standing-view-menu guild-composer-dest-menu"
            zIndex={COMPOSER_NEST_Z}
          />
        ) : null}
        {postingAsDao ? (
          <ChoiceDrawerMenu
            label="Post to"
            value="public"
            options={[{ value: 'public', label: 'Public' }]}
            onChange={() => undefined}
            disabled
            copy="DAO posts publish on the DAO public feed after approval"
            ariaLabel="Post to Public"
            className="standing-view-menu guild-composer-dest-menu"
            zIndex={COMPOSER_NEST_Z}
          />
        ) : null}
        {guildPlace && !feedTargets ? (
          <span className="guild-composer-dest-menu guild-composer-guild-name">
            <span
              className="os-floating-panel-trigger is-fixed"
              title={guildPlace.name}
            >
              <span className="os-floating-panel-trigger-label">
                {guildPlace.name}
              </span>
            </span>
          </span>
        ) : null}
        {destination?.kind === 'guild' && roomOptions && !postingAsDao ? (
          <ChoiceDrawerMenu
            label="Room"
            value={roomValue}
            options={roomOptions}
            onChange={destination.onChannelChange}
            disabled={roomDisabled}
            copy="Guild room for this post"
            ariaLabel={`Room ${
              roomOptions.find((option) => option.value === roomValue)?.label ??
              ''
            }`}
            className="standing-view-menu guild-composer-dest-menu"
            zIndex={COMPOSER_NEST_Z}
          />
        ) : null}
      </div>
    ) : null;

  const placeError =
    destinationError ?? (threadBeats[0]?.drop ? null : missingDropError);
  const identityLine = showDestinationMenus ? (
    destinationMenus
  ) : accountId ? (
    <IdentityLine name={viewerName} handle={accountId} />
  ) : null;
  const identitySlot = placeError ? (
    <>
      {identityLine}
      <p className="profile-support-error" role="alert">
        {placeError}
      </p>
    </>
  ) : (
    identityLine
  );

  const focusFieldOnBeat = (
    index: number,
    options?: { focusPrimary?: boolean }
  ) => {
    if (index !== safeFocus) {
      flushSync(() => focusBeat(index));
    }
    // Field onFocus (title, body, poll, place) already moved focus — do not
    // steal back to title/textarea. Only muted-beat clicks request primary.
    if (!shouldForceComposerPrimaryFocus(options)) return;

    const row = threadBeats[index];
    const useTitle =
      index === 0 &&
      mode === 'post' &&
      Boolean(row?.articleMode) &&
      !row?.drop &&
      !row?.pollEnabled;
    focusComposerField(useTitle ? titleInputRef.current : textareaRef.current);
  };

  const beatRows = threadBeats.length > 0 ? threadBeats : [emptySheetBeat()];
  const beatNodes = beatRows.map((row, index) => {
    const focused = index === safeFocus;
    return (
      <ComposerThreadBeat
        key={index}
        row={row}
        index={index}
        mode={mode}
        target={target}
        targetAuthorProfile={targetAuthorProfile}
        muted={canComposeThread && threadBeats.length > 1 && !focused}
        focused={focused}
        pending={pending}
        craftPending={focused && tighten.busy}
        craftPendingMode={focused ? tighten.pendingMode : null}
        canComposeThread={canComposeThread}
        beatCount={threadBeats.length}
        showDestinationMenus={showDestinationMenus}
        identitySlot={identitySlot}
        accountId={accountId}
        viewerKind={viewerShell?.kind}
        viewerAvatarUrl={viewerShell?.avatarUrl}
        viewerName={viewerName}
        textareaRef={focused ? textareaRef : undefined}
        titleInputRef={focused ? titleInputRef : undefined}
        mediaStripRef={focused ? mediaStripRef : undefined}
        placeInputRef={focused ? placeInputRef : undefined}
        priorityMentionAccounts={priorityMentionAccounts}
        formatChromePortal={
          articleWriting && focused ? articleFormatHost : null
        }
        onArticleBodyFocus={() => setArticleWriting(true)}
        onArticleBodyBlur={(event) => {
          if (articleFormatFocusStays(event, articleFormatHost)) return;
          setArticleWriting(false);
        }}
        onPatch={(patch) => {
          if (focused && typeof patch.text === 'string') {
            tighten.onTextChange(row.text, patch.text);
          }
          if (mediaError && typeof patch.text === 'string') setMediaError(null);
          patchBeat(index, patch);
        }}
        onRemove={
          threadBeats.length > 1 ? () => removeThreadBeat(index) : undefined
        }
        onFocusBeat={(options) => focusFieldOnBeat(index, options)}
        onScrollField={scrollFieldIntoView}
        onOpenLabels={() => setLabelsOpen(true)}
        onOpenCover={() => setCoverOpen(true)}
        onMediaError={setMediaError}
      />
    );
  });

  const articleCoverPhotoPreview =
    mediaPreviews.find((preview) => preview.mime.startsWith('image/'))?.url ??
    null;
  const articleHasCoverPhoto = Boolean(articleCoverPhotoPreview);

  const showModeRail = mode !== 'post' && Boolean(onModeChange);
  const showArticleRail = mode === 'post' && canUseArticle;

  const modeChipRail = showModeRail ? (
    <OsChipRail
      className="discover-tab-bar--header guild-composer-mode-rail"
      ariaLabel="Composer mode"
      selection="option"
      items={[
        { id: 'reply', label: 'Reply' },
        { id: 'quote', label: 'Quote' },
      ]}
      value={mode === 'quote' ? 'quote' : 'reply'}
      onValueChange={(next) => {
        if (pending) return;
        onModeChange?.(next);
      }}
    />
  ) : null;

  const articleChipRail = showArticleRail ? (
    <OsChipRail
      className="discover-tab-bar--header guild-composer-mode-rail"
      ariaLabel="Post or article"
      selection="option"
      items={[
        { id: 'post', label: 'Post' },
        { id: 'article', label: 'Article' },
      ]}
      value={articleMode ? 'article' : 'post'}
      disabled={pending || tighten.busy}
      onValueChange={(next) => {
        if (pending || tighten.busy) return;
        if (next === 'article' && !articleMode) toggleArticle();
        if (next === 'post' && articleMode) toggleArticle();
      }}
    />
  ) : null;

  const articleFormatToolbar =
    articleMode && articleWriting ? (
      <ProfileEssayFormatToolbar
        align={articleAlign}
        onAlignChange={(next) => patchBeat(safeFocus, { articleAlign: next })}
        disabled={pending || tighten.busy}
        chromeRef={setArticleFormatHost}
        alignGroupLabel="Article alignment"
      />
    ) : null;

  const hiddenOverLimit = publishBeats.some(
    (row) => row !== beat && !postTextFits(row.text)
  );
  const footerError =
    (coverOpen ? null : mediaError) ??
    (hiddenOverLimit
      ? `Posts can be at most ${POST_TEXT_MAX_LENGTH.toLocaleString()} characters.`
      : null);
  const composerFooter = (
    <div
      className={`guild-composer-sheet-footer${
        keyboardOpen ? ' is-keyboard-open' : ''
      }`}
    >
      {footerError ? (
        <p className="profile-support-error" role="alert">
          {footerError}
        </p>
      ) : null}
      {articleFormatToolbar}
      <div className="guild-composer-toolbar">
        <div
          className="guild-composer-toolbar-tools os-scrollbar-none"
          role="group"
          aria-label="Add to post"
        >
          <ComposerToolSlot open={canUseMedia}>
            <button
              type="button"
              className={`guild-composer-tool${
                (articleMode ? articleHasCoverPhoto : mediaFiles.length > 0)
                  ? ' is-active'
                  : ''
              }`}
              disabled={
                !canUseMedia ||
                pending ||
                tighten.busy ||
                (!articleMode && mediaFiles.length >= POST_MEDIA_MAX_FILES)
              }
              title={
                articleMode
                  ? articleHasCoverPhoto
                    ? 'Change cover photo'
                    : 'Add cover photo'
                  : 'Add photo or video'
              }
              aria-label={
                articleMode
                  ? articleHasCoverPhoto
                    ? 'Change cover photo'
                    : 'Add cover photo'
                  : 'Add photo or video'
              }
              aria-pressed={
                articleMode ? articleHasCoverPhoto : mediaFiles.length > 0
              }
              onClick={() => {
                if (articleMode) {
                  setCoverOpen(true);
                  if (!articleHasCoverPhoto) pickArticleCoverPhoto();
                  return;
                }
                mediaInputRef.current?.click();
              }}
            >
              {(articleMode ? articleHasCoverPhoto : mediaFiles.length > 0) ? (
                <ImageFillIcon className="guild-composer-tool-icon" />
              ) : (
                <ImageIcon className="guild-composer-tool-icon" />
              )}
            </button>
          </ComposerToolSlot>
          <ComposerToolSlot open={canUsePoll}>
            <button
              type="button"
              className={`guild-composer-tool${pollEnabled ? ' is-active' : ''}`}
              disabled={!canUsePoll || pending || tighten.busy}
              title={
                canUsePoll
                  ? pollEnabled
                    ? 'Remove poll'
                    : 'Add poll'
                  : articleMode
                    ? 'Turn off Article to add a poll'
                    : 'Polls are for new posts'
              }
              aria-label={
                canUsePoll
                  ? pollEnabled
                    ? 'Remove poll'
                    : 'Add poll'
                  : articleMode
                    ? 'Turn off Article to add a poll'
                    : 'Polls are for new posts'
              }
              aria-pressed={pollEnabled}
              onClick={togglePoll}
            >
              {pollEnabled ? (
                <ChartVerticalFillIcon className="guild-composer-tool-icon" />
              ) : (
                <ChartVerticalIcon className="guild-composer-tool-icon" />
              )}
            </button>
          </ComposerToolSlot>
          <ComposerToolSlot open={canUseDrop}>
            <button
              type="button"
              className={`guild-composer-tool${dropDraft ? ' is-active' : ''}`}
              disabled={!canUseDrop || pending || tighten.busy}
              title={
                canUseDrop
                  ? dropDraft
                    ? 'Change Drop'
                    : 'Post a Drop'
                  : pollEnabled
                    ? 'Remove poll to post a Drop'
                    : articleMode
                      ? 'Turn off Article to post a Drop'
                      : mediaFiles.length > 0
                        ? 'Remove photos to post a Drop'
                        : 'Drops are for new posts'
              }
              aria-label={
                canUseDrop
                  ? dropDraft
                    ? 'Change Drop'
                    : 'Post a Drop'
                  : pollEnabled
                    ? 'Remove poll to post a Drop'
                    : articleMode
                      ? 'Turn off Article to post a Drop'
                      : mediaFiles.length > 0
                        ? 'Remove photos to post a Drop'
                        : 'Drops are for new posts'
              }
              aria-pressed={Boolean(dropDraft)}
              onClick={() => {
                if (!canUseDrop || pending || tighten.busy) return;
                setDropPickerOpen(true);
              }}
            >
              {dropDraft ? (
                <StarsCFillIcon className="guild-composer-tool-icon" />
              ) : (
                <StarsCIcon className="guild-composer-tool-icon" />
              )}
            </button>
          </ComposerToolSlot>
          <ComposerToolSlot open={canUsePlace}>
            <button
              type="button"
              className={`guild-composer-tool${placeOpen ? ' is-active' : ''}`}
              disabled={!canUsePlace || pending || tighten.busy}
              title={
                canUsePlace
                  ? placeOpen
                    ? 'Remove place'
                    : 'Add place'
                  : 'Place is for new posts'
              }
              aria-label={
                canUsePlace
                  ? placeOpen
                    ? 'Remove place'
                    : 'Add place'
                  : 'Place is for new posts'
              }
              aria-pressed={placeOpen}
              onClick={togglePlace}
            >
              {placeOpen ? (
                <MapMarkerFillIcon className="guild-composer-tool-icon" />
              ) : (
                <MapMarkerIcon className="guild-composer-tool-icon" />
              )}
            </button>
          </ComposerToolSlot>
          <ComposerToolSlot open>
            <button
              type="button"
              className={`guild-composer-tool${
                contentWarning.trim() || nsfw ? ' is-active' : ''
              }`}
              disabled={pending || tighten.busy}
              title={
                contentWarning.trim() || nsfw
                  ? 'Edit content labels'
                  : 'Add content warning'
              }
              aria-label={
                contentWarning.trim() || nsfw
                  ? 'Edit content labels'
                  : 'Add content warning'
              }
              aria-pressed={Boolean(contentWarning.trim() || nsfw)}
              onClick={() => setLabelsOpen(true)}
            >
              {contentWarning.trim() || nsfw ? (
                <ExclamationTriangleFillIcon className="guild-composer-tool-icon" />
              ) : (
                <ExclamationTriangleIcon className="guild-composer-tool-icon" />
              )}
            </button>
          </ComposerToolSlot>
        </div>
        <div className="guild-composer-toolbar-end">
          <span
            className={[
              'guild-composer-char-count',
              showProgress ? '' : 'is-idle',
              !articleMode && textRemaining <= POST_TEXT_WARN_REMAINING
                ? 'is-warn'
                : '',
              textOverLimit ? 'is-error' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-live="polite"
            aria-hidden={!showProgress}
            aria-label={
              showProgress
                ? articleMode
                  ? progressLabel!
                  : `${textRemaining} characters remaining`
                : undefined
            }
          >
            {showProgress ? progressLabel : '\u00a0'}
          </span>
          <ComposerToolSlot open={tighten.show}>
            <ComposeCraftTool
              phase={tighten.phase}
              pendingMode={tighten.pendingMode}
              busy={tighten.busy}
              disabled={pending || !tighten.show}
              onToggle={tighten.onToggle}
              onCraft={tighten.onCraft}
              onFanOpenChange={setCraftFanOpen}
            />
          </ComposerToolSlot>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <OsPageSheet
        open={open}
        onClose={requestClose}
        surface="page"
        presentation="appear"
        zIndex={zIndex}
        ariaLabelledBy={titleId}
        backdropLabel="Close composer"
        moodId={viewerMoodId ?? undefined}
        moodStyle={viewerMoodStyle}
        panelStyle={keyboardStyle}
        panelClassName={`guild-composer-sheet-panel os-page-chrome-appear${
          keyboardOpen && !nestedFieldDrawerOpen ? ' is-keyboard-open' : ''
        }`}
        bodyClassName="guild-composer-sheet-body"
        header={null}
        footer={composerFooter}
      >
        <OsAppScreen
          title={composerSheetTitle(
            mode,
            articleMode,
            beats.some((beat) => beat.drop)
          )}
          glassChrome
          compactChrome
          embedded
          leading={
            <OsIconAction
              ariaLabel="Back"
              disabled={pending}
              onClick={requestClose}
            >
              <ChevronLeftIcon className="glass-sheet-close-icon" aria-hidden />
            </OsIconAction>
          }
          heading={
            showModeRail
              ? modeChipRail
              : showArticleRail
                ? articleChipRail
                : undefined
          }
          actions={
            <OsSheetActions
              layout="row-compact"
              size="sm"
              tone="frosted-primary"
              borderless
              className="guild-composer-toolbar-post guild-composer-header-post os-header-commit"
            >
              <OsSheetAction
                type="submit"
                form={formId}
                variant="primary"
                ready={canPost && !craftFanOpen}
                pending={pending}
                pendingLabel={commitCopy.pendingLabel}
                disabled={!canPost || craftFanOpen}
              >
                {commitCopy.label}
              </OsSheetAction>
            </OsSheetActions>
          }
          moodId={viewerMoodId}
          moodStyle={viewerMoodStyle}
        >
          <OsPageBodyAppear>
            <form
              id={formId}
              key={formKey}
              className="guild-composer-sheet-form"
              data-writing={articleMode ? 'article' : undefined}
              onSubmit={handleSubmit}
            >
              <span id={titleId} className="sr-only">
                {composerSheetTitle(
                  mode,
                  articleMode,
                  beats.some((beat) => beat.drop)
                )}
              </span>
              {mode === 'reply' && target ? (
                <div className="guild-composer-reply-flow">
                  <ReplyTargetPreview
                    post={target}
                    authorProfile={targetAuthorProfile}
                  />
                  <div className="guild-composer-reply-continue">
                    <ThreadRail up />
                    {beatNodes[0]}
                  </div>
                </div>
              ) : canComposeThread ? (
                <div
                  className="guild-composer-thread"
                  role="list"
                  aria-label="Thread"
                >
                  {threadBeats.map((row, index) => (
                    <div
                      key={row.id}
                      role="listitem"
                      className={[
                        'guild-composer-thread-item',
                        index < threadBeats.length - 1 ||
                        (showThreadPlus && index === threadBeats.length - 1)
                          ? 'is-down'
                          : '',
                        index > 0 ? 'is-up' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <ThreadRail
                        up={index > 0}
                        down={
                          index < threadBeats.length - 1 ||
                          (showThreadPlus && index === threadBeats.length - 1)
                        }
                      />
                      {beatNodes[index]}
                    </div>
                  ))}
                  <div
                    role="listitem"
                    className={`guild-composer-thread-add${
                      showThreadPlus ? ' is-open' : ''
                    }`}
                    aria-hidden={showThreadPlus ? undefined : true}
                    inert={showThreadPlus ? undefined : true}
                  >
                    <div className="guild-composer-thread-add-clip">
                      <button
                        type="button"
                        className={`guild-composer-thread-plus${
                          canAddThread && !pending ? ' is-ready' : ''
                        }${plusPressed ? ' is-active' : ''}`}
                        disabled={!canAddThread || pending}
                        title={threadPlusHint(threadBeats)}
                        aria-label={threadPlusHint(threadBeats)}
                        onMouseDown={(event) => {
                          if (!canAddThread || pending) return;
                          event.preventDefault();
                        }}
                        onPointerDown={() => {
                          if (!canAddThread || pending) return;
                          setPlusPressed(true);
                        }}
                        onPointerUp={() => setPlusPressed(false)}
                        onPointerCancel={() => setPlusPressed(false)}
                        onPointerLeave={() => setPlusPressed(false)}
                        onClick={addThreadBeat}
                      >
                        {canAddThread && !pending ? (
                          <PlusCircleFillIcon className="guild-composer-tool-icon" />
                        ) : (
                          <PlusCircleIcon className="guild-composer-tool-icon" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                beatNodes[0]
              )}

              <input
                ref={mediaInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                multiple
                hidden
                aria-hidden
                onChange={(event) => void attachMediaFiles(event.target.files)}
              />
              <input
                ref={coverPhotoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                aria-hidden
                onChange={(event) =>
                  void attachArticleCoverPhoto(event.target.files)
                }
              />
            </form>
          </OsPageBodyAppear>
        </OsAppScreen>
      </OsPageSheet>
      <ComposerDropPicker
        open={dropPickerOpen && open}
        enabled={open && mode === 'post'}
        onClose={() => setDropPickerOpen(false)}
        accountId={accountId}
        selectedDropKey={
          dropDraft?.tokenId?.trim() || dropDraft?.collectionId?.trim() || null
        }
        onSelect={selectDrop}
        zIndex={COMPOSER_NEST_Z}
      />
      <DiscardConfirmSheet
        open={articleExitConfirmOpen && open}
        title="Switch to Post?"
        body="The title will be cleared."
        discardLabel="Switch"
        keepEditingLabel="Keep article"
        zIndex={COMPOSER_NEST_Z}
        onDiscard={clearArticleMode}
        onKeepEditing={() => setArticleExitConfirmOpen(false)}
      />
      <DiscardConfirmSheet
        open={daoThreadConfirmOpen && open}
        title="Propose as a single post?"
        body="A DAO proposal is one Call. Extra thread posts will be cleared."
        discardLabel="Switch to DAO"
        keepEditingLabel="Keep thread"
        zIndex={COMPOSER_NEST_Z}
        onDiscard={confirmDaoThreadSwitch}
        onKeepEditing={() => setDaoThreadConfirmOpen(false)}
      />
      <ComposerArticleCoverSheet
        open={coverOpen && open}
        onClose={() => {
          setCoverOpen(false);
          setMediaError(null);
        }}
        error={mediaError}
        zIndex={COMPOSER_NEST_Z}
        title={articleTitle}
        accountId={accountId ?? ''}
        displayName={viewerName}
        avatarUrl={viewerShell?.avatarUrl ?? null}
        photoPreviewUrl={articleCoverPhotoPreview}
        theme={beat.articleCoverTheme}
        disabled={pending}
        onThemeChange={(theme) => patchFocused({ articleCoverTheme: theme })}
        onPickPhoto={pickArticleCoverPhoto}
        onRemovePhoto={removeArticleCoverPhoto}
      />
      <OsHugSheet
        open={labelsOpen && open}
        onClose={() => setLabelsOpen(false)}
        chrome="choice"
        label="Content labels"
        closeAriaLabel="Close"
        backdropLabel="Close content labels"
        zIndex={COMPOSER_NEST_Z}
        bodyClassName="guild-composer-labels-sheet-body"
        panelStyle={viewerMoodStyle}
      >
        <label className="guild-composer-labels-field">
          <span className="guild-composer-labels-field-label">
            Content warning
          </span>
          <input
            ref={markSheetInitialField}
            className={`${osFieldBorderedClassName} guild-composer-warning-input`}
            value={contentWarning}
            maxLength={80}
            disabled={pending}
            placeholder="Warn people about…"
            aria-label="Content warning"
            onChange={(event) =>
              patchFocused({ contentWarning: event.target.value })
            }
            onFocus={scrollFieldIntoView}
          />
        </label>
        <label
          className={`guild-composer-nsfw-switch os-disabled-ink${nsfw ? ' is-on' : ''}`}
        >
          <input
            type="checkbox"
            role="switch"
            checked={nsfw}
            disabled={pending}
            aria-checked={nsfw}
            onChange={(event) => patchFocused({ nsfw: event.target.checked })}
          />
          <span className="guild-composer-nsfw-switch-track" aria-hidden />
          <span className="guild-composer-nsfw-switch-copy">
            <span className="guild-composer-nsfw-switch-title">
              Mark as NSFW
            </span>
            <span className="guild-composer-nsfw-switch-hint">
              Blurs in Safe mode
            </span>
          </span>
        </label>
        <OsSheetActions layout="stack" tone="frosted-primary" borderless>
          <OsSheetAction
            type="button"
            variant="primary"
            ready
            disabled={pending}
            onClick={() => setLabelsOpen(false)}
          >
            Done
          </OsSheetAction>
        </OsSheetActions>
      </OsHugSheet>
    </>
  );
}
