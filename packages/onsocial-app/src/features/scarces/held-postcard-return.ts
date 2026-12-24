const KEY = 'onsocial.held-postcard-return';

export type HeldPostcardFaceSide = 'front' | 'back';

/** Which card host should reopen after the sender hop. */
export type HeldPostcardReturnHost = 'shelf' | 'drop' | 'page' | 'editions';

export interface HeldPostcardReturnRecord {
  tokenId: string;
  path: string;
  face: HeldPostcardFaceSide;
  host: HeldPostcardReturnHost;
  /** True after this tab has left the screen that saved the return. */
  left: boolean;
}

function returnHost(value: unknown): HeldPostcardReturnHost {
  return value === 'drop' || value === 'page' || value === 'editions'
    ? value
    : 'shelf';
}

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedRecord: HeldPostcardReturnRecord | null = null;
let leaveWatch = 0;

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

function writeRecord(record: HeldPostcardReturnRecord) {
  sessionStorage.setItem(KEY, JSON.stringify(record));
  cachedRaw = undefined;
  cachedRecord = record;
}

function parseRecord(raw: string): HeldPostcardReturnRecord | null {
  try {
    const parsed = JSON.parse(raw) as HeldPostcardReturnRecord;
    const tokenId = parsed?.tokenId?.trim() ?? '';
    const path = parsed?.path?.trim() ?? '';
    if (!tokenId || !path) return null;
    return {
      tokenId,
      path,
      face: faceSide(parsed.face),
      host: returnHost(parsed.host),
      left: parsed.left === true,
    };
  } catch {
    return null;
  }
}

/** Mark the return ready once this tab is no longer on the screen that left. */
function markLeftIfAway(
  record: HeldPostcardReturnRecord
): HeldPostcardReturnRecord {
  if (record.left) return record;
  const path = currentPath();
  if (!path || path === record.path) return record;
  const next = { ...record, left: true };
  try {
    writeRecord(next);
  } catch {
    return record;
  }
  return next;
}

function watchUntilLeft() {
  if (typeof window === 'undefined') return;
  if (typeof window.requestAnimationFrame !== 'function') return;
  if (leaveWatch) return;
  const tick = () => {
    leaveWatch = 0;
    const raw = readRaw();
    if (!raw) return;
    const record = parseRecord(raw);
    if (!record || record.left) return;
    if (currentPath() !== record.path) {
      markLeftIfAway(record);
      notifyHeldPostcardReturn();
      return;
    }
    leaveWatch = window.requestAnimationFrame(tick);
  };
  leaveWatch = window.requestAnimationFrame(tick);
}

/** Saved return, without consuming it. Stable while the stored text is unchanged. */
export function readHeldPostcardReturnRecord(): HeldPostcardReturnRecord | null {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedRecord = raw ? parseRecord(raw) : null;
  }
  if (!cachedRecord) return null;
  const marked = markLeftIfAway(cachedRecord);
  cachedRecord = marked;
  cachedRaw = readRaw();
  return marked;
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
  tokenId: string,
  host: HeldPostcardReturnHost
): HeldPostcardFaceSide | null {
  const id = tokenId.trim();
  if (
    !record ||
    !record.left ||
    !id ||
    record.tokenId !== id ||
    record.host !== host ||
    record.path !== currentPath()
  ) {
    return null;
  }
  return record.face;
}

/** Sender tap leaves for a profile. Back should reopen this card on the same side. */
export function rememberHeldPostcardReturn(
  tokenId: string,
  face: HeldPostcardFaceSide = 'front',
  host: HeldPostcardReturnHost = 'shelf'
): string {
  const id = tokenId.trim();
  const path = currentPath();
  if (!id || !path || typeof sessionStorage === 'undefined') return '';
  const next: HeldPostcardReturnRecord = {
    tokenId: id,
    path,
    face: faceSide(face),
    host: returnHost(host),
    left: false,
  };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
    notifyHeldPostcardReturn();
    watchUntilLeft();
  } catch {
    // Private mode can refuse session storage. The card just stays closed.
  }
  return path;
}

/** Note that the hop left, so Back can reopen the card. */
export function armHeldPostcardReturn(): void {
  const raw = readRaw();
  if (!raw) return;
  const record = parseRecord(raw);
  if (!record) return;
  const before = record.left;
  const marked = markLeftIfAway(record);
  if (!before && marked.left) notifyHeldPostcardReturn();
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
    const parsed = parseRecord(raw);
    if (!parsed || parsed.tokenId !== id) return null;
    const record = markLeftIfAway(parsed);
    if (!record.left || record.path !== currentPath()) return null;
    sessionStorage.removeItem(KEY);
    notifyHeldPostcardReturn();
    return { face: record.face };
  } catch {
    return null;
  }
}
