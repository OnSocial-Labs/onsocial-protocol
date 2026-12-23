const KEY = 'onsocial.held-postcard-return';

export type HeldPostcardFaceSide = 'front' | 'back';

interface HeldPostcardReturn {
  tokenId: string;
  path: string;
  face: HeldPostcardFaceSide;
}

function currentPath(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.pathname}${window.location.search}`;
}

function faceSide(value: unknown): HeldPostcardFaceSide {
  return value === 'back' ? 'back' : 'front';
}

/** Sender tap leaves for a profile. Back should reopen this card on the same side. */
export function rememberHeldPostcardReturn(
  tokenId: string,
  face: HeldPostcardFaceSide = 'front'
): string {
  const id = tokenId.trim();
  const path = currentPath();
  if (!id || !path || typeof sessionStorage === 'undefined') return '';
  const next: HeldPostcardReturn = { tokenId: id, path, face: faceSide(face) };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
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
    const parsed = JSON.parse(raw) as HeldPostcardReturn;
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
    const parsed = JSON.parse(raw) as HeldPostcardReturn;
    if (parsed?.tokenId !== id || parsed.path !== currentPath()) return null;
    sessionStorage.removeItem(KEY);
    return { face: faceSide(parsed.face) };
  } catch {
    return null;
  }
}
