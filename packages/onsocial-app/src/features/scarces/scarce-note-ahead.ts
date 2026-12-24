import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  scarcePersonalNoteFromHistory,
  type ScarcePersonalNote,
} from '@/features/scarces/scarce-transfer-note';

/**
 * Latest personal note on held copies. Warmed while Collectibles rows and
 * the editions list are on screen so the envelope can paint without a
 * second wait. Keyed by token: each copy carries its own note.
 */
const MAX = 96;
const HISTORY_LIMIT = 40;
const BATCH = 24;

type NoteState = ScarcePersonalNote | null;

const settled = new Map<string, NoteState>();
const inflight = new Map<string, Promise<NoteState>>();
const listeners = new Set<() => void>();
let version = 0;

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function rememberLru(key: string, value: NoteState): void {
  if (settled.has(key)) settled.delete(key);
  settled.set(key, value);
  while (settled.size > MAX) {
    const oldest = settled.keys().next().value;
    if (oldest == null) break;
    settled.delete(oldest);
  }
}

export function subscribeScarceNotes(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function scarceNotesVersion(): number {
  return version;
}

/** Note already loaded for this copy. `undefined` means it is still unknown. */
export function peekScarcePersonalNote(
  tokenId: string
): ScarcePersonalNote | null | undefined {
  const id = tokenId.trim();
  if (!id) return null;
  if (!settled.has(id)) return undefined;
  return settled.get(id) ?? null;
}

async function loadNote(tokenId: string): Promise<NoteState> {
  const rows = await createReadOnlyOnSocialClient().query.scarces.tokenHistory(
    tokenId,
    { newestFirst: true, limit: HISTORY_LIMIT }
  );
  return scarcePersonalNoteFromHistory(rows);
}

/** One note load per copy. A holding on screen and a tap share it. */
export function prefetchScarcePersonalNote(
  tokenId: string
): Promise<NoteState> {
  const id = tokenId.trim();
  if (!id) return Promise.resolve(null);
  if (settled.has(id)) return Promise.resolve(settled.get(id) ?? null);
  const pending = inflight.get(id);
  if (pending) return pending;
  const promise = loadNote(id)
    .then((note) => {
      rememberLru(id, note);
      notify();
      return note;
    })
    .catch(() => {
      // A failed read stays unknown so the next open can ask again.
      return null;
    })
    .finally(() => {
      inflight.delete(id);
    });
  inflight.set(id, promise);
  return promise;
}

/** Warm a vault window. Caps concurrent history reads. */
export async function prefetchScarcePersonalNotes(
  tokenIds: readonly string[]
): Promise<void> {
  const ids = [
    ...new Set(tokenIds.map((id) => id.trim()).filter(Boolean)),
  ].filter((id) => !settled.has(id) && !inflight.has(id));
  for (let i = 0; i < ids.length; i += BATCH) {
    await Promise.all(
      ids.slice(i, i + BATCH).map((id) => prefetchScarcePersonalNote(id))
    );
  }
}

/** Test helper — empty the ahead maps between cases. */
export function clearScarceNoteAhead(): void {
  settled.clear();
  inflight.clear();
  version = 0;
}
