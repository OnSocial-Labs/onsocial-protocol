import {
  parseEd25519PublicKey,
  type Session,
} from '../../../onsocial-sdk/dist/advanced/index.js';
import { bytesToBase64, hashNep413Payload } from '../../src/lib/app-nep413';

const TICKET_PASS_LIVE_PREFIX = 'os2';
const TICKET_PASS_LIVE_RECIPIENT = 'onsocial.ticket.pass';

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Ed25519 os2 coupon for e2e — avoids pulling app modules that break Playwright CJS. */
export async function e2eSignTicketPassOs2(input: {
  session: Session;
  collectionId: string;
  tokenId: string;
  nowMs?: number;
  ttlMs?: number;
}): Promise<string | null> {
  const collectionId = input.collectionId.trim();
  const tokenId = input.tokenId.trim();
  if (!collectionId || !tokenId) return null;
  if (collectionId.includes('|') || tokenId.includes('|')) return null;

  const nowMs = input.nowMs ?? Date.now();
  const ttlMs = input.ttlMs ?? 60_000;
  const expMs = nowMs + ttlMs;
  const nonce = new Uint8Array(32);
  crypto.getRandomValues(nonce);
  const message = `os-pass|${collectionId}|${tokenId}|${expMs}`;
  const digest = await hashNep413Payload({
    message,
    nonce,
    recipient: TICKET_PASS_LIVE_RECIPIENT,
  });
  const signature = await input.session.key.sign(digest);
  if (signature.length !== 64) return null;

  let publicKeyRaw: Uint8Array;
  try {
    publicKeyRaw = parseEd25519PublicKey(input.session.key.publicKey);
  } catch {
    return null;
  }

  return [
    TICKET_PASS_LIVE_PREFIX,
    collectionId,
    tokenId,
    String(Math.floor(expMs)),
    bytesToBase64Url(publicKeyRaw),
    bytesToBase64Url(nonce),
    bytesToBase64Url(signature),
  ].join('|');
}