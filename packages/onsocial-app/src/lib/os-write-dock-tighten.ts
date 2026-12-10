import { POST_TEXT_MAX_LENGTH } from '@/lib/post-display';
import { summaryAuthorizationHeaders } from '@/lib/summary-viewer-auth';

export const WRITE_DOCK_TIGHTEN_ERROR = "Couldn't tighten right now";
export const WRITE_DOCK_SHARPEN_ERROR = "Couldn't sharpen right now";
export const WRITE_DOCK_CLARIFY_ERROR = "Couldn't clarify right now";
export const WRITE_DOCK_TIGHTEN_ARIA = 'Tighten';
export const WRITE_DOCK_SHARPEN_ARIA = 'Sharpen';
export const WRITE_DOCK_CLARIFY_ARIA = 'Clarify';
export const WRITE_DOCK_TIGHTEN_REVERT_ARIA = 'Revert';
export const WRITE_DOCK_CRAFT_MORE_ARIA = 'Tighten, Sharpen, or Clarify';
export const WRITE_DOCK_TIGHTENING_LIVE = 'Tightening';
export const WRITE_DOCK_SHARPENING_LIVE = 'Sharpening';
export const WRITE_DOCK_CLARIFYING_LIVE = 'Clarifying';

export type WriteDockTightenPhase = 'ready' | 'pending' | 'applied';
export type WriteDockCraftMode = 'tighten' | 'sharpen' | 'clarify';

/** Text present and in budget — same readiness language as send, text-only. */
export function writeDockShowTighten(text: string, disabled = false): boolean {
  if (disabled) return false;
  const trimmed = text.trim();
  return Boolean(trimmed) && text.length <= POST_TEXT_MAX_LENGTH;
}

export function writeDockTightenAriaLabel(
  phase: WriteDockTightenPhase,
  pendingMode: WriteDockCraftMode | null = null
): string {
  if (phase === 'applied') return WRITE_DOCK_TIGHTEN_REVERT_ARIA;
  if (phase === 'pending') {
    return writeDockCraftPendingLive(pendingMode ?? 'tighten');
  }
  return WRITE_DOCK_CRAFT_MORE_ARIA;
}

export function writeDockCraftModeLabel(mode: WriteDockCraftMode): string {
  if (mode === 'sharpen') return WRITE_DOCK_SHARPEN_ARIA;
  if (mode === 'clarify') return WRITE_DOCK_CLARIFY_ARIA;
  return WRITE_DOCK_TIGHTEN_ARIA;
}

/** Polite live region copy while a craft pass is in flight. */
export function writeDockCraftPendingLive(mode: WriteDockCraftMode): string {
  if (mode === 'sharpen') return WRITE_DOCK_SHARPENING_LIVE;
  if (mode === 'clarify') return WRITE_DOCK_CLARIFYING_LIVE;
  return WRITE_DOCK_TIGHTENING_LIVE;
}

export function writeDockCraftFailedCopy(mode: WriteDockCraftMode): string {
  if (mode === 'sharpen') return WRITE_DOCK_SHARPEN_ERROR;
  if (mode === 'clarify') return WRITE_DOCK_CLARIFY_ERROR;
  return WRITE_DOCK_TIGHTEN_ERROR;
}

export function writeDockCraftUnchangedCopy(mode: WriteDockCraftMode): string {
  if (mode === 'sharpen') return 'Already sharp.';
  if (mode === 'clarify') return 'Already clear.';
  return 'Already tight.';
}

export function normalizeWriteDockCraftMode(raw: unknown): WriteDockCraftMode {
  if (raw === 'sharpen') return 'sharpen';
  if (raw === 'clarify') return 'clarify';
  return 'tighten';
}

export function readTightenText(body: unknown): string | null {
  if (!body || typeof body !== 'object' || !('text' in body)) return null;
  const text = (body as { text?: unknown }).text;
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > POST_TEXT_MAX_LENGTH) return null;
  return trimmed;
}

/**
 * Manual edit cancels an in-flight craft, or drops the revert buffer after
 * an applied pass. Keeps the field enabled so the mobile keyboard stays up.
 */
export function writeDockTightenClearsOnEdit(input: {
  phase: WriteDockTightenPhase;
  previousText: string;
  nextText: string;
}): boolean {
  if (input.phase !== 'applied' && input.phase !== 'pending') return false;
  return input.previousText !== input.nextText;
}

/** No revert seat when the craft pass left the draft the same. */
export function writeDockTightenUnchanged(
  draft: string,
  polished: string
): boolean {
  return draft.trim() === polished.trim();
}

export async function requestTightenDraft(
  text: string,
  signal: AbortSignal,
  /** Connected account. Used only to mint a silent viewer JWT. */
  viewerAccountId?: string | null,
  mode: WriteDockCraftMode = 'tighten'
): Promise<{ ok: true; text: string } | { ok: false; aborted?: boolean }> {
  const craft = normalizeWriteDockCraftMode(mode);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(await summaryAuthorizationHeaders(viewerAccountId)),
  };
  let response: Response;
  try {
    response = await fetch('/api/onapi/summaries/tighten', {
      method: 'POST',
      headers,
      body: JSON.stringify({ text, mode: craft }),
      signal,
      cache: 'no-store',
    });
  } catch (error) {
    if (
      signal.aborted ||
      (error instanceof Error && error.name === 'AbortError')
    ) {
      return { ok: false, aborted: true };
    }
    return { ok: false };
  }
  if (!response.ok) return { ok: false };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false };
  }
  const polished = readTightenText(body);
  if (!polished) return { ok: false };
  return { ok: true, text: polished };
}
