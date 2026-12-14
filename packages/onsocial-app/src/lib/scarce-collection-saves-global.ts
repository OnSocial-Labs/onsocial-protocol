/**
 * Same-tab drop bookmark bus — each screen mounts its own
 * `useScarceCollectionSaves`; this overlay keeps optimistic + confirmed
 * bookmarks aligned across those instances (post engagement / standing).
 */

const baseSavedIds = new Set<string>();
/** Local truth until the indexer agrees (save add or unsave remove). */
const overrides = new Map<string, boolean>();
const pendingIds = new Set<string>();
let boundViewerId = '';
let globalVersion = 0;
const listeners = new Set<() => void>();
let notifyScheduled = false;

function bump(): void {
  globalVersion += 1;
  if (notifyScheduled) return;
  notifyScheduled = true;
  queueMicrotask(() => {
    notifyScheduled = false;
    for (const listener of listeners) listener();
  });
}

function visibleSavedIds(): Set<string> {
  const next = new Set(baseSavedIds);
  for (const [id, saved] of overrides) {
    if (saved) next.add(id);
    else next.delete(id);
  }
  return next;
}

export function getScarceCollectionSavesVersion(): number {
  return globalVersion;
}

export function subscribeScarceCollectionSaves(
  listener: () => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getScarceCollectionSavesViewerId(): string {
  return boundViewerId;
}

/** Bind the bus to the connected viewer — clears on switch / sign-out. */
export function bindScarceCollectionSavesViewer(
  accountId: string | null | undefined
): void {
  const next = accountId?.trim() || '';
  if (next === boundViewerId) return;
  boundViewerId = next;
  baseSavedIds.clear();
  overrides.clear();
  pendingIds.clear();
  bump();
}

export function copyScarceCollectionSavedIds(): Set<string> {
  return visibleSavedIds();
}

export function isScarceCollectionSaved(collectionId: string): boolean {
  const id = collectionId.trim();
  if (!id) return false;
  if (overrides.has(id)) return Boolean(overrides.get(id));
  return baseSavedIds.has(id);
}

export function isScarceCollectionSavePending(collectionId: string): boolean {
  return pendingIds.has(collectionId.trim());
}

export function copyScarceCollectionSavePendingIds(): Set<string> {
  return new Set(pendingIds);
}

export function setScarceCollectionSavePending(
  collectionId: string,
  pending: boolean
): void {
  const id = collectionId.trim();
  if (!id) return;
  if (pending) pendingIds.add(id);
  else pendingIds.delete(id);
  bump();
}

/**
 * Optimistic bookmark flip. Override holds until a reload sees the same
 * membership from the indexer.
 */
export function setScarceCollectionSavedLocal(
  collectionId: string,
  saved: boolean
): void {
  const id = collectionId.trim();
  if (!id) return;
  overrides.set(id, saved);
  if (saved === baseSavedIds.has(id)) {
    overrides.delete(id);
  }
  bump();
}

/**
 * Fold an indexer read into the bus.
 * Seeded probes only update the asked-for ids; a full list replaces the base
 * set (same limit semantics as the list query).
 */
export function mergeScarceCollectionSavesFromIndexer(
  indexerIds: Iterable<string>,
  opts?: { seedIds?: ReadonlyArray<string> }
): void {
  const fromIndexer = new Set<string>();
  for (const raw of indexerIds) {
    const id = raw.trim();
    if (id) fromIndexer.add(id);
  }

  const seedIds = (opts?.seedIds ?? [])
    .map((id) => id.trim())
    .filter(Boolean);

  if (seedIds.length > 0) {
    for (const id of seedIds) {
      if (fromIndexer.has(id)) baseSavedIds.add(id);
      else baseSavedIds.delete(id);
      if (overrides.has(id) && overrides.get(id) === fromIndexer.has(id)) {
        overrides.delete(id);
      }
    }
  } else {
    baseSavedIds.clear();
    for (const id of fromIndexer) baseSavedIds.add(id);
    for (const [id, saved] of [...overrides]) {
      if (saved === baseSavedIds.has(id)) overrides.delete(id);
    }
  }
  bump();
}

/** Test helper. */
export function clearScarceCollectionSavesGlobal(): void {
  boundViewerId = '';
  baseSavedIds.clear();
  overrides.clear();
  pendingIds.clear();
  bump();
}
