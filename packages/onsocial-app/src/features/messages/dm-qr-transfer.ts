import {
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  base64ToBytes,
  openHistoryGrantText,
  verifyDmEnvelopeSignature,
  type DmDeviceKeys,
  type DmHistoryGrant,
  type DmMailboxMessage,
  type DmMessageAlg,
} from '@onsocial/sdk';
import type { RestoredHistoryItem } from '@/features/messages/dm-history-store';

export async function eachMailboxPage(
  list: (cursor?: string) => Promise<{
    messages: DmMailboxMessage[];
    nextCursor: string | null;
  }>
): Promise<DmMailboxMessage[]> {
  const all: DmMailboxMessage[] = [];
  let cursor: string | undefined;
  do {
    const page = await list(cursor);
    all.push(...page.messages);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return all;
}

export interface QrSenderKey {
  /** Ed25519 public key from the device record, or the 64-hex id when revoked. */
  key: Uint8Array;
  /**
   * Companion key from the verified device record. The algorithm is `pq`,
   * not the length of this key or of the signature.
   */
  mldsa?: Uint8Array | null;
  /** True when the verified record carries `mldsa_sha256`. */
  pq?: boolean;
  /** True when the original sender device was revoked and is not a live key. */
  unverified: boolean;
}

/** Count unique acked grants. Stop only at the signed total or when the token expires. */
export function recordQrIntake(
  seen: Set<string>,
  ackIds: readonly string[],
  totalGrants: number | null,
  expired: boolean
): { count: number; done: boolean } {
  for (const id of ackIds) seen.add(id);
  const count = seen.size;
  const done =
    expired || (totalGrants != null && totalGrants > 0 && count >= totalGrants);
  return { count, done };
}

export async function ingestQrGrants(input: {
  grants: readonly DmHistoryGrant[];
  reader: DmDeviceKeys;
  token: string;
  nowMs: number;
  senderKey: (
    messageSenderAccountId: string,
    messageSenderDeviceId: string
  ) => Promise<QrSenderKey | null>;
}): Promise<{
  items: RestoredHistoryItem[];
  ackIds: string[];
  skipped: number;
}> {
  const items: RestoredHistoryItem[] = [];
  const ackIds: string[] = [];
  let skipped = 0;
  for (const grant of input.grants) {
    if (grant.token !== input.token || grant.exp <= input.nowMs) {
      skipped += 1;
      continue;
    }
    if (
      !grant.messageSenderAccountId ||
      !grant.messageSenderDeviceId ||
      !grant.messageSignature
    ) {
      skipped += 1;
      continue;
    }
    let grantSigner: QrSenderKey | null = null;
    let author: QrSenderKey | null = null;
    try {
      grantSigner = await input.senderKey(
        grant.accountId,
        grant.senderDeviceId
      );
      author = await input.senderKey(
        grant.messageSenderAccountId,
        grant.messageSenderDeviceId
      );
    } catch {
      grantSigner = null;
      author = null;
    }
    if (!grantSigner || grantSigner.unverified || !author) {
      skipped += 1;
      continue;
    }
    const messageSignature = base64ToBytes(grant.messageSignature);
    const deletedPq =
      author.unverified &&
      author.pq !== true &&
      messageSignature?.length === ML_DSA_65_SIGNATURE_BYTES;
    if (!deletedPq && !envelopeSignatureOk(grant, author)) {
      skipped += 1;
      continue;
    }
    try {
      const text = openHistoryGrantText({
        grant,
        reader: input.reader,
        senderPublicKey: grantSigner.key,
        nowMs: input.nowMs,
        token: input.token,
        ...(deletedPq
          ? {}
          : {
              messageAuthor: {
                ed25519PublicKey: author.key,
                mldsaPublicKey: author.pq ? (author.mldsa ?? null) : null,
              },
              messageAlg: author.pq
                ? ('ml-dsa-65' as const)
                : ('ed25519' as const),
            }),
      });
      items.push({
        id: grant.messageId,
        conversationId: grant.conversationId ?? '',
        senderAccountId: grant.messageSenderAccountId,
        recipientAccountId: grant.recipientAccountId ?? grant.accountId,
        createdAt:
          grant.messageCreatedAt ?? new Date(input.nowMs).toISOString(),
        text,
        ...(author.unverified ? { senderUnverified: true } : {}),
      });
      ackIds.push(grant.id);
    } catch {
      skipped += 1;
    }
  }
  return { items, ackIds, skipped };
}

function envelopeSignatureOk(
  grant: DmHistoryGrant,
  author: QrSenderKey
): boolean {
  if (
    !grant.messageSignature ||
    !grant.messageNonce ||
    !grant.ciphertext ||
    !grant.recipientAccountId ||
    !grant.messageSenderAccountId ||
    !grant.messageSenderDeviceId
  ) {
    return false;
  }
  const alg: DmMessageAlg = author.pq ? 'ml-dsa-65' : 'ed25519';
  if (
    alg === 'ml-dsa-65' &&
    (!author.mldsa || author.mldsa.length !== ML_DSA_65_PUBLIC_KEY_BYTES)
  ) {
    return false;
  }
  const signature = base64ToBytes(grant.messageSignature);
  if (!signature) return false;
  return verifyDmEnvelopeSignature({
    id: grant.messageId,
    senderAccountId: grant.messageSenderAccountId,
    senderDeviceId: grant.messageSenderDeviceId,
    recipientAccountId: grant.recipientAccountId,
    nonce: grant.messageNonce,
    ciphertext: grant.ciphertext,
    wrapCommitments: grant.messageWrapHashes ?? [],
    signature,
    alg,
    ed25519PublicKey: author.key,
    mldsaPublicKey: alg === 'ml-dsa-65' ? (author.mldsa ?? null) : null,
  });
}
