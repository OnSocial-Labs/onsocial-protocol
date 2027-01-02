import {
  parsePostContentLabels,
  safeModePeekText,
} from '@/lib/post-content-labels';
import {
  parsePostText,
  postTextRemaining,
  truncatePostPreview,
} from '@/lib/post-display';
import { OS_MOBILE_MAX_WIDTH_PX } from '@/lib/os-mobile-breakpoint';
import { displayName } from '@/lib/profile-display';

export const WRITE_DOCK_MEDIA_ACCEPT =
  'image/jpeg,image/png,image/webp,video/mp4,video/webm';

/** DM composers keep this many UTF-16 units. Posts still use the post cap. */
export const DM_TEXT_MAX_LENGTH = 4000;

export const DM_TEXT_OVER_LIMIT_MESSAGE =
  'Messages can be at most 4,000 characters.';

/** Direct messages keep the character cap; posts also count stored size. */
export function writeDockTextRemaining(
  text: string,
  directMessage = false
): number {
  return directMessage
    ? DM_TEXT_MAX_LENGTH - text.length
    : postTextRemaining(text);
}

/** Compact dock — show the budget whenever there is draft text. */
export function writeDockShowTextCount(text: string): boolean {
  return text.length > 0;
}

export function writeDockCanSend(
  text: string,
  fileCount: number,
  disabled = false,
  directMessage = false
): boolean {
  return (
    !disabled &&
    writeDockTextRemaining(text, directMessage) >= 0 &&
    (Boolean(text.trim()) || fileCount > 0)
  );
}

/** Send owns the bar — hide the dead circle until there is something to send. */
export function writeDockShowSend(canSend: boolean, pending = false): boolean {
  return pending || canSend;
}

/**
 * Footer tools follow keyboard or draft — not the reply chip alone.
 * Keyboard or draft → attach left. Empty + keyboard down → fold to one line
 * (chip may stay). Mid-edit clear keeps the footer only while keys stay up.
 */
export function writeDockFooterOpen(input: {
  hasContent: boolean;
  hasError: boolean;
  pending: boolean;
  keyboardOpen: boolean;
}): boolean {
  return (
    input.hasContent || input.hasError || input.pending || input.keyboardOpen
  );
}

/** Footer toolbar — media once the compose session opens. */
export function writeDockShowMedia(footerOpen: boolean): boolean {
  return footerOpen;
}

/** Footer toolbar — expand once the compose session opens. */
export function writeDockShowExpand(
  hasExpand: boolean,
  footerOpen: boolean
): boolean {
  return hasExpand && footerOpen;
}

/** One-line dock — media + expand stay visible on the bar until the footer opens. */
export function writeDockShowCompactBarTools(footerOpen: boolean): boolean {
  return !footerOpen;
}

export function writeDockShouldSendOnEnter(
  maxWidthPx = OS_MOBILE_MAX_WIDTH_PX
): boolean {
  if (typeof window === 'undefined') return false;
  return !window.matchMedia(`(max-width: ${maxWidthPx}px)`).matches;
}

export const WRITE_DOCK_ADD_REPLY_PLACEHOLDER = 'Add a reply…';

/** Dock chrome — whether the write seat is a reply field (vs rest / pen). */
export function replyWriteFieldUp(
  write: {
    accessPending?: boolean;
    above?: unknown;
    onClearReply?: unknown;
    placeholder?: string;
  } | null
): boolean {
  if (!write) return false;
  // Cold probe is dots-only (no chip) — keep rest chrome until it resolves.
  // Retarget keeps the chip during probe; stay up so dock-back does not flash.
  if (write.accessPending && !write.above) return false;
  if (write.onClearReply) return true;
  return write.placeholder === WRITE_DOCK_ADD_REPLY_PLACEHOLDER;
}

/**
 * One input line in rem — font is locked to 16px (iOS); leading matches
 * `--os-post-body-leading` so wrapped reply lines match post body.
 */
export const WRITE_DOCK_INPUT_LINE_REM = 1.5;

/** Full compose — four full rows before in-field scroll. */
export const WRITE_DOCK_COMPOSE_MAX_LINES = 4;

/** Home quick reply — keep the dock compact; three full rows then scroll. */
export const WRITE_DOCK_REPLY_MAX_LINES = 3;

export function writeDockInputLineHeightPx(rootFontSizePx = 16): number {
  return Math.round(WRITE_DOCK_INPUT_LINE_REM * rootFontSizePx);
}

export function writeDockInputMaxLines(hasReplyChrome: boolean): number {
  return hasReplyChrome
    ? WRITE_DOCK_REPLY_MAX_LINES
    : WRITE_DOCK_COMPOSE_MAX_LINES;
}

/** Snap visible height to whole lines so capped text never clips mid-row. */
export function writeDockInputHeightPx(
  scrollHeightPx: number,
  maxLines: number,
  rootFontSizePx = 16
): number {
  const linePx = writeDockInputLineHeightPx(rootFontSizePx);
  const lines = Math.min(
    Math.max(1, Math.ceil(scrollHeightPx / linePx)),
    maxLines
  );
  return lines * linePx;
}

/** Reply chip — spoken name, never the raw id or “this post”. */
export function writeDockReplySpokenName(
  accountId: string,
  profileName?: string | null
): string {
  return displayName(accountId, profileName);
}

/** Reply chip — one quiet line of the post being answered. */
export function writeDockReplyPreview(
  value: string,
  maxChars = 96,
  safeMode = false
): string {
  const text = parsePostText(value);
  if (!text) return '';
  const shown = safeModePeekText(text, parsePostContentLabels(value), safeMode);
  return truncatePostPreview(shown, maxChars);
}

let writeDockDraftViewer: string | null = null;

/** Bind compose / DM drafts to the connected viewer. */
export function bindWriteDockDraftViewer(accountId: string | null): void {
  writeDockDraftViewer = accountId?.trim().toLowerCase() || null;
}

/** The connected viewer drafts are bound to. */
export function boundWriteDockViewer(): string | null {
  return writeDockDraftViewer;
}

export function writeDockDraftKey(kind: 'post' | 'dm', id: string): string {
  return writeDockDraftViewer
    ? `${kind}:${id}:${writeDockDraftViewer}`
    : `${kind}:${id}`;
}

/** The post a reply draft answers. */
export function writeDockDraftPostKey(key: string | undefined): string | null {
  if (!key?.startsWith('post:')) return null;
  const id = key.slice('post:'.length);
  const suffix = writeDockDraftViewer ? `:${writeDockDraftViewer}` : '';
  return suffix && id.endsWith(suffix) ? id.slice(0, -suffix.length) : id;
}

/**
 * The reply close control dismisses on pointerdown, which removes it before
 * the tap's click. That click then lands on the post or article under the dock.
 * Catch the one click that follows, then leave later taps alone.
 */
export function swallowFollowingPointerClick(target: EventTarget): void {
  let timer = 0;
  const cleanup = () => {
    target.removeEventListener('click', stopClick, true);
    target.removeEventListener('pointerdown', release, true);
    globalThis.clearTimeout(timer);
  };
  const stopClick = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    cleanup();
  };
  // The ghost click belongs to this press. A later press starts with
  // pointerdown, and that one must still open whatever is underneath.
  const release = () => {
    cleanup();
  };
  target.addEventListener('click', stopClick, true);
  target.addEventListener('pointerdown', release, true);
  timer = globalThis.setTimeout(cleanup, 700) as unknown as number;
}

/**
 * Empty reply — keyboard dismiss or a tap outside the field drops the chip.
 * A draft (text or media), a send in flight, or an error keeps the target.
 * Focus moving to another control in the dock is not a dismiss.
 */
export function writeDockShouldClearReplyOnDismiss(input: {
  text: string;
  fileCount: number;
  pending?: boolean;
  hasError?: boolean;
  focusInsideDock?: boolean;
}): boolean {
  if (input.pending || input.hasError || input.focusInsideDock) return false;
  return input.text.trim().length === 0 && input.fileCount === 0;
}

/**
 * Empty quick reply on the feed — scrolling the top screen drops the chip even
 * when the field stays focused (desktop wheel). Draft / media rules match blur.
 */
export function writeDockShouldClearReplyOnFeedScroll(input: {
  text: string;
  fileCount: number;
  pending?: boolean;
  hasError?: boolean;
}): boolean {
  return writeDockShouldClearReplyOnDismiss({
    ...input,
    focusInsideDock: false,
  });
}
