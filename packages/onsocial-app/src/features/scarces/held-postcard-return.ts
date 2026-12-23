const KEY = 'onsocial.held-postcard-return';

export type HeldPostcardFaceSide = 'front' | 'back';

export interface HeldPostcardReturnRecord {
  tokenId: string;
  path: string;
  face: HeldPostcardFaceSide;
}

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedRecord: HeldPostcardReturnRecord | null = null;

function currentPath(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.pathname}${window.location.search}`;
}

function faceSide(value: unknown): HeldPostcardFaceSide {
  return value === 'back' ? 'back' : 'front';
}

function notifyHeldPostcardReturn() {
  cachedRaw = undefined;
  for (const listener of listeners) listener();
}

function readRaw(): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Saved return, without consuming it. Stable while the stored text is unchanged. */
export function readHeldPostcardReturnRecord(): HeldPostcardReturnRecord | null {
  const raw = readRaw();
  if (raw === cachedRaw) return cachedRecord;
  cachedRaw = raw;
  if (!raw) {
    cachedRecord = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as HeldPostcardReturnRecord;
    const tokenId = parsed?.tokenId?.trim() ?? '';
    const path = parsed?.path?.trim() ?? '';
    cachedRecord =
      tokenId && path ? { tokenId, path, face: faceSide(parsed.face) } : null;
  } catch {
    cachedRecord = null;
  }
  return cachedRecord;
}

export function subscribeHeldPostcardReturn(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Side to reopen for this copy, when Back landed on the screen that left. */
export function heldPostcardReturnFaceFor(
  record: HeldPostcardReturnRecord | null,
  tokenId: string
): HeldPostcardFaceSide | null {
  const id = tokenId.trim();
  if (
    !record ||
    !id ||
    record.tokenId !== id ||
    record.path !== currentPath()
  ) {
    return null;
  }
  return record.face;
}

/** Sender tap leaves for a profile. Back should reopen this card on the same side. */
export function rememberHeldPostcardReturn(
  tokenId: string,
  face: HeldPostcardFaceSide = 'front'
): string {
  const id = tokenId.trim();
  const path = currentPath();
  if (!id || !path || typeof sessionStorage === 'undefined') return '';
  const next: HeldPostcardReturnRecord = {
    tokenId: id,
    path,
    face: faceSide(face),
  };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
    notifyHeldPostcardReturn();
  } catch {
    // Private mode can refuse session storage. The card just stays closed.
  }
  return path;
}

/** True while Back still has to reopen this copy. Does not consume the key. */
export function heldPostcardReturnPending(tokenId: string): boolean {
  const id = tokenId.trim();
  if (!id || typeof sessionStorage === 'undefined') return false;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as HeldPostcardReturnRecord;
    return parsed?.tokenId === id;
  } catch {
    return false;
  }
}

/** The saved side, once, when this copy’s face should reopen after a profile Back. */
export function takeHeldPostcardReturn(
  tokenId: string
): { face: HeldPostcardFaceSide } | null {
  const id = tokenId.trim();
  if (!id || typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HeldPostcardReturnRecord;
    if (parsed?.tokenId !== id || parsed.path !== currentPath()) return null;
    sessionStorage.removeItem(KEY);
    notifyHeldPostcardReturn();
    return { face: faceSide(parsed.face) };
  } catch {
    return null;
  }
}
