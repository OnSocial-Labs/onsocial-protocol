import { POST_TEXT_MAX_LENGTH } from '@/lib/post-display';

export const WRITE_DOCK_TIGHTEN_ERROR = "Couldn't tighten right now";
export const WRITE_DOCK_TIGHTEN_ARIA = 'Tighten';
export const WRITE_DOCK_TIGHTEN_REVERT_ARIA = 'Revert';

export type WriteDockTightenPhase = 'ready' | 'pending' | 'applied';

/** Text present and in budget — same readiness language as send, text-only. */
export function writeDockShowTighten(
  text: string,
  disabled = false
): boolean {
  if (disabled) return false;
  const trimmed = text.trim();
  return Boolean(trimmed) && text.length <= POST_TEXT_MAX_LENGTH;
}

export function writeDockTightenAriaLabel(
  phase: WriteDockTightenPhase
): string {
  if (phase === 'applied') return WRITE_DOCK_TIGHTEN_REVERT_ARIA;
  return WRITE_DOCK_TIGHTEN_ARIA;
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
 * Manual edit after a tighten pass drops the revert buffer.
 * Pending ignores edits (field should be locked while waiting).
 */
export function writeDockTightenClearsOnEdit(input: {
  phase: WriteDockTightenPhase;
  previousText: string;
  nextText: string;
}): boolean {
  if (input.phase !== 'applied') return false;
  return input.previousText !== input.nextText;
}

export async function requestTightenDraft(
  text: string,
  signal: AbortSignal,
  viewerAccountId?: string | null
): Promise<{ ok: true; text: string } | { ok: false; aborted?: boolean }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const viewer = viewerAccountId?.trim().toLowerCase();
  if (viewer) headers['X-OnSocial-Viewer'] = viewer;
  let response: Response;
  try {
    response = await fetch('/api/onapi/summaries/tighten', {
      method: 'POST',
      headers,
      body: JSON.stringify({ text }),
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
