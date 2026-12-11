// DM v1 client: device registration, text mailbox, and acks.

import { buildCoreSetAction } from '../../advanced/actions.js';
import {
  NeedsWalletConfirmationError,
  type Session,
} from '../../advanced/session.js';
import { resolveContractId } from '../../internal/contracts.js';
import type { HttpClient } from '../../internal/http.js';
import {
  signAndRelay,
  type BroadcastGetter,
  type SessionGetter,
} from '../../internal/session-bridge.js';
import type {
  BroadcastTarget,
  PlatformAllowanceInfo,
  RelayResponse,
  WalletBroadcastSigner,
} from '../../types.js';
import { bytesToBase64 } from './bytes.js';
import { signEd25519 } from './crypto.js';
import type { DmDeviceKeys } from './crypto.js';
import {
  DM_DEVICE_ID_HEADER,
  DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO,
  DM_DEVICE_SIG_HEADER,
  DM_DEVICE_TS_HEADER,
  DM_MEDIA_NONCE_HEADER,
  DM_MEDIA_SHA_HEADER,
  DM_MEDIA_TYPE_HEADER,
  DM_V1_ACK_DOMAIN,
  DM_V1_PAGE_DEFAULT,
  NEP413_NONCE_BYTES,
  canonicalAckBytes,
  canonicalAcctMessage,
  canonicalDeviceAuthBytes,
  dmBodySha256,
  dmDevicePath,
  randomMessageId,
} from './domain.js';
import {
  allowanceBytesForDeviceRecord,
  buildDmDeviceRecord,
  chooseDeviceRegistrationPath,
  dmDeviceStorageBytes,
  fullAccessExecuteDelegateAvailable,
  verifyDmDeviceRecord,
  type DmDeviceRecord,
  type DmRegistrationPath,
} from './record.js';
import {
  assertDmMediaContentType,
  dmMediaAuthBody,
  mediaCiphertextSha256,
  mediaNonceBase64,
  mediaNonceBytes,
  openDmMedia,
  sealDmMedia,
} from './media.js';
import {
  openDmMessage,
  openDmText,
  sealDmMessage,
  type DmCipherEnvelope,
  type DmPublicDevice,
  type DmWrapWire,
} from './seal.js';

export class DmRegistrationError extends Error {
  readonly code = 'DM_REGISTRATION_UNAVAILABLE' as const;
  constructor(message: string) {
    super(message);
    this.name = 'DmRegistrationError';
  }
}

export interface DmAcctSignerInput {
  message: string;
  recipient: string;
  nonce: Uint8Array;
}

export interface DmAcctSignature {
  /** Base64 Ed25519 signature over the NEP-413 hash. */
  signature: string;
  /** `ed25519:<base58>` wallet public key. */
  publicKey: string;
}

export interface RegisterDmDeviceInput {
  accountId: string;
  device: DmDeviceKeys;
  signAcct: (input: DmAcctSignerInput) => Promise<DmAcctSignature>;
  /** Skip the allowance read and use this remaining-byte figure. */
  allowanceBytes?: number;
  walletSigner?: WalletBroadcastSigner;
}

export interface DmDeviceRegistrationResult {
  path: DmRegistrationPath;
  relay: RelayResponse;
  record: DmDeviceRecord;
  storageBytes: number;
  allowanceBytes: number;
}

export type DmMailboxWrap = DmWrapWire;

export interface DmMailboxAck {
  accountId: string;
  deviceId: string;
  ackedAt: string;
  signature: string;
  signatureDomain: string;
}

export interface DmMailboxMessage {
  id: string;
  conversationId: string;
  senderAccountId: string;
  recipientAccountId: string;
  senderDeviceId: string;
  createdAt: string;
  ciphertext: string;
  nonce: string;
  signature: string;
  signatureDomain: string;
  wrapHashes: string[];
  wrap: DmMailboxWrap;
  acks: DmMailboxAck[];
}

export interface DmMailboxPage {
  messages: DmMailboxMessage[];
  nextCursor: string | null;
}

export interface DmSendResult {
  message: { id: string; createdAt: string; conversationId: string };
  envelope: DmCipherEnvelope;
}

export interface DmMediaRecord {
  id: string;
  contentType: string;
  byteLength: number;
  sha256: string;
  nonce: string;
  createdAt: string;
}

export interface DmMediaUploadResult {
  media: DmMediaRecord;
  key: Uint8Array;
  nonce: Uint8Array;
}

export interface DmMediaDownload {
  id: string;
  contentType: string;
  nonce: Uint8Array;
  sha256: string;
  ciphertext: Uint8Array;
}

function shouldFallbackDeviceRegistration(error: unknown): boolean {
  if (error instanceof NeedsWalletConfirmationError) return true;
  const message = error instanceof Error ? error.message : '';
  return /allowance|exhausted|insufficient|not enough storage|storage balance/i.test(
    message
  );
}

function randomNonce(): Uint8Array {
  const nonce = new Uint8Array(NEP413_NONCE_BYTES);
  crypto.getRandomValues(nonce);
  return nonce;
}

export function dmDeviceAuthHeaders(input: {
  accountId: string;
  device: DmDeviceKeys;
  method: string;
  path: string;
  body?: unknown;
  nowMs?: number;
}): Record<string, string> {
  const timestampMs = input.nowMs ?? Date.now();
  const method = input.method.toUpperCase();
  const bodySha256 =
    method === 'GET' || method === 'HEAD'
      ? dmBodySha256(undefined)
      : dmBodySha256(input.body);
  const message = canonicalDeviceAuthBytes({
    accountId: input.accountId,
    deviceId: input.device.id,
    method,
    path: input.path,
    timestampMs,
    bodySha256,
  });
  return {
    [DM_DEVICE_ID_HEADER]: input.device.id,
    [DM_DEVICE_SIG_HEADER]: bytesToBase64(
      signEd25519(message, input.device.ed25519SecretKey)
    ),
    [DM_DEVICE_TS_HEADER]: String(timestampMs),
  };
}

/**
 * Per-device encrypted text mailbox.
 *
 * Device records are written on chain at `dm_device/<id>` through a
 * 1-yoctoNEAR FullAccess NEP-366 delegate to `core.execute` while the
 * record still fits in the platform onboarding allowance. When that
 * allowance is exhausted or no FullAccess delegate signer is attached,
 * registration falls back to a user-paid wallet transaction.
 */
export class DmModule {
  constructor(
    private readonly http: HttpClient,
    private readonly getSession: SessionGetter = () => null,
    private readonly getBroadcast: BroadcastGetter = () => undefined,
    private readonly getWalletSigner: () =>
      | WalletBroadcastSigner
      | undefined = () => undefined
  ) {}

  async registerDevice(
    input: RegisterDmDeviceInput
  ): Promise<DmDeviceRegistrationResult> {
    const accountId = input.accountId.trim().toLowerCase();
    const session = this.getSession();
    if (session && session.accountId !== accountId) {
      throw new DmRegistrationError(
        'Device registration account must match the attached session.'
      );
    }
    const nonce = randomNonce();
    const preview = buildUnsignedAcctMessage(accountId, input.device);
    const acct = await input.signAcct({
      message: preview,
      recipient: 'onsocial-dm-v1',
      nonce,
    });
    const record = buildDmDeviceRecord({
      accountId,
      device: input.device,
      acct: {
        nonce,
        publicKey: acct.publicKey,
        signature: acct.signature,
      },
    });
    const storageBytes = dmDeviceStorageBytes(accountId, record);
    const allowanceBytes =
      input.allowanceBytes ?? (await this.readAllowanceBytes(accountId));
    const action = buildCoreSetAction({
      [dmDevicePath(record.device_id)]: record,
    });
    const delegateAvailable = fullAccessExecuteDelegateAvailable(session);
    const preferred = chooseDeviceRegistrationPath({
      storageBytes,
      allowanceBytes,
      delegateAvailable,
    });
    const walletSigner = this.resolveWalletSigner(input.walletSigner);

    if (preferred === 'delegate' && session) {
      try {
        const relay = await this.submit(session, action, 'gateway');
        return {
          path: 'delegate',
          relay,
          record,
          storageBytes,
          allowanceBytes,
        };
      } catch (error) {
        if (!shouldFallbackDeviceRegistration(error)) throw error;
      }
    }

    if (!walletSigner) {
      throw new DmRegistrationError(
        'DM device registration needs a FullAccess delegate signer or a wallet signer.'
      );
    }
    const relay = await this.submit(session, action, {
      kind: 'wallet',
      signer: walletSigner,
    });
    return { path: 'wallet', relay, record, storageBytes, allowanceBytes };
  }

  async getDevice(
    accountId: string,
    deviceId: string
  ): Promise<DmDeviceRecord | null> {
    const params = new URLSearchParams({
      key: dmDevicePath(deviceId),
      accountId,
    });
    const entry = await this.http.get<{
      value?: unknown;
      deleted?: boolean;
    }>(`/data/get-one?${params}`);
    if (!entry || entry.deleted || entry.value == null) return null;
    const value =
      typeof entry.value === 'string' ? JSON.parse(entry.value) : entry.value;
    const check = verifyDmDeviceRecord(value, accountId);
    if (!check.ok) {
      throw new DmRegistrationError(
        `On-chain device record failed verification: ${check.reason}`
      );
    }
    return check.record;
  }

  async send(input: {
    senderAccountId: string;
    device: DmDeviceKeys;
    recipientAccountId: string;
    recipientDevices: readonly DmPublicDevice[];
    copyDevices?: readonly DmPublicDevice[];
    plaintext: string | Uint8Array;
    id?: string;
  }): Promise<DmSendResult> {
    const senderAccountId = input.senderAccountId.trim().toLowerCase();
    const recipientAccountId = input.recipientAccountId.trim().toLowerCase();
    const envelope = sealDmMessage({
      id: input.id ?? randomMessageId(),
      sender: input.device,
      senderAccountId,
      recipientAccountId,
      recipientDevices: input.recipientDevices,
      copyDevices: input.copyDevices,
      plaintext: input.plaintext,
    });
    const body = {
      id: envelope.id,
      recipientAccountId: envelope.recipientAccountId,
      ciphertext: envelope.ciphertext,
      nonce: envelope.nonce,
      signature: envelope.signature,
      signatureDomain: envelope.signatureDomain,
      wraps: envelope.wraps,
    };
    const path = '/developer/dm/v1/messages';
    const posted = await this.http.post<{
      message: { id: string; createdAt: string; conversationId: string };
    }>(
      path,
      body,
      dmDeviceAuthHeaders({
        accountId: senderAccountId,
        device: input.device,
        method: 'POST',
        path,
        body,
      })
    );
    return { message: posted.message, envelope };
  }

  async list(input: {
    accountId: string;
    device: DmDeviceKeys;
    limit?: number;
    cursor?: string;
  }): Promise<DmMailboxPage> {
    const params = new URLSearchParams();
    params.set('limit', String(input.limit ?? DM_V1_PAGE_DEFAULT));
    if (input.cursor) params.set('cursor', input.cursor);
    const path = `/developer/dm/v1/messages?${params}`;
    return this.http.get<DmMailboxPage>(
      path,
      dmDeviceAuthHeaders({
        accountId: input.accountId.trim().toLowerCase(),
        device: input.device,
        method: 'GET',
        path,
      })
    );
  }

  async ack(input: {
    accountId: string;
    device: DmDeviceKeys;
    messageId: string;
  }): Promise<{ ack: DmMailboxAck & { messageId: string } }> {
    const accountId = input.accountId.trim().toLowerCase();
    const message = canonicalAckBytes({
      messageId: input.messageId,
      accountId,
      deviceId: input.device.id,
    });
    const body = {
      messageId: input.messageId,
      signature: bytesToBase64(
        signEd25519(message, input.device.ed25519SecretKey)
      ),
      signatureDomain: DM_V1_ACK_DOMAIN,
    };
    const path = '/developer/dm/v1/acks';
    return this.http.post(
      path,
      body,
      dmDeviceAuthHeaders({
        accountId,
        device: input.device,
        method: 'POST',
        path,
        body,
      })
    );
  }

  open(
    message: DmMailboxMessage,
    reader: DmDeviceKeys,
    senderEd25519PublicKey: Uint8Array
  ): Uint8Array {
    return openDmMessage({
      envelope: {
        id: message.id,
        senderAccountId: message.senderAccountId,
        senderDeviceId: message.senderDeviceId,
        recipientAccountId: message.recipientAccountId,
        ciphertext: message.ciphertext,
        nonce: message.nonce,
        signature: message.signature,
        signatureDomain: message.signatureDomain,
        wraps: [message.wrap],
        wrapHashes: message.wrapHashes,
      },
      reader,
      senderEd25519PublicKey,
    });
  }

  async uploadMedia(input: {
    accountId: string;
    device: DmDeviceKeys;
    contentType: string;
    plaintext: Uint8Array;
    id?: string;
  }): Promise<DmMediaUploadResult> {
    const accountId = input.accountId.trim().toLowerCase();
    const contentType = assertDmMediaContentType(input.contentType);
    const sealed = sealDmMedia(input.plaintext);
    const id = input.id ?? randomMessageId();
    const sha256 = mediaCiphertextSha256(sealed.ciphertext);
    const nonce = mediaNonceBase64(sealed.nonce);
    const body = dmMediaAuthBody({
      id,
      contentType,
      nonce,
      sha256,
      byteLength: sealed.ciphertext.length,
    });
    const path = '/developer/dm/v1/media';
    const form = new FormData();
    form.set('id', id);
    form.set('contentType', contentType);
    form.set('nonce', nonce);
    form.set(
      'file',
      new Blob([Uint8Array.from(sealed.ciphertext)]),
      'media.bin'
    );
    const posted = await this.http.requestForm<{ media: DmMediaRecord }>(
      'POST',
      path,
      form,
      dmDeviceAuthHeaders({
        accountId,
        device: input.device,
        method: 'POST',
        path,
        body,
      })
    );
    return { media: posted.media, key: sealed.key, nonce: sealed.nonce };
  }

  async downloadMedia(input: {
    accountId: string;
    device: DmDeviceKeys;
    id: string;
  }): Promise<DmMediaDownload> {
    const accountId = input.accountId.trim().toLowerCase();
    const path = `/developer/dm/v1/media/${encodeURIComponent(input.id)}`;
    const response = await this.http.getBytes(
      path,
      dmDeviceAuthHeaders({
        accountId,
        device: input.device,
        method: 'GET',
        path,
      })
    );
    const contentType = response.headers.get(DM_MEDIA_TYPE_HEADER) ?? '';
    const nonceHeader = response.headers.get(DM_MEDIA_NONCE_HEADER) ?? '';
    const sha256 = response.headers.get(DM_MEDIA_SHA_HEADER) ?? '';
    return {
      id: input.id,
      contentType: assertDmMediaContentType(contentType),
      nonce: mediaNonceBytes(nonceHeader),
      sha256,
      ciphertext: response.body,
    };
  }

  openMedia(sealed: {
    key: Uint8Array;
    nonce: Uint8Array;
    ciphertext: Uint8Array;
  }): Uint8Array {
    return openDmMedia(sealed);
  }

  openText(
    message: DmMailboxMessage,
    reader: DmDeviceKeys,
    senderEd25519PublicKey: Uint8Array
  ): string {
    return openDmText({
      envelope: {
        id: message.id,
        senderAccountId: message.senderAccountId,
        senderDeviceId: message.senderDeviceId,
        recipientAccountId: message.recipientAccountId,
        ciphertext: message.ciphertext,
        nonce: message.nonce,
        signature: message.signature,
        signatureDomain: message.signatureDomain,
        wraps: [message.wrap],
        wrapHashes: message.wrapHashes,
      },
      reader,
      senderEd25519PublicKey,
    });
  }

  private async readAllowanceBytes(accountId: string): Promise<number> {
    try {
      const info = await this.http.get<PlatformAllowanceInfo>(
        `/data/platform-allowance?accountId=${encodeURIComponent(accountId)}`
      );
      return allowanceBytesForDeviceRecord(info);
    } catch {
      return allowanceBytesForDeviceRecord(null);
    }
  }

  private resolveWalletSigner(
    explicit: WalletBroadcastSigner | undefined
  ): WalletBroadcastSigner | undefined {
    if (explicit) return explicit;
    const fromClient = this.getWalletSigner();
    if (fromClient) return fromClient;
    const broadcast = this.getBroadcast();
    if (
      broadcast &&
      typeof broadcast === 'object' &&
      broadcast.kind === 'wallet'
    ) {
      return broadcast.signer;
    }
    return undefined;
  }

  private submit(
    session: Session | null,
    action: ReturnType<typeof buildCoreSetAction>,
    broadcast: BroadcastTarget
  ): Promise<RelayResponse> {
    return signAndRelay(
      this.http,
      session,
      action,
      resolveContractId(this.http.network, 'core'),
      'dm.registerDevice',
      {
        depositYocto: DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO,
        methodName: 'execute',
        wait: true,
        broadcast,
      }
    );
  }
}

function buildUnsignedAcctMessage(
  accountId: string,
  device: DmDeviceKeys
): string {
  return canonicalAcctMessage({
    accountId,
    deviceId: device.id,
    ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
    mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
  });
}
