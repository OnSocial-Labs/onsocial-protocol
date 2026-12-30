// DM v1 client: device registration, text mailbox, and acks.

import { buildCoreSetAction } from '../../advanced/actions.js';
import {
  NeedsWalletConfirmationError,
  type Session,
} from '../../advanced/session.js';
import { resolveContractId } from '../../internal/contracts.js';
import { RelayExecutionError, type HttpClient } from '../../internal/http.js';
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
  WalletDelegateSigner,
} from '../../types.js';
import { base64ToBytes, bytesToBase64, bytesToUtf8 } from './bytes.js';
import {
  listDmDeviceRecords,
  loadDmDeviceRecord,
  loadVerifiedDmDevice,
  readStorageQuote,
  walletStorageDepositYocto,
  type FullAccessVerifier,
  type StorageQuote,
} from './chain.js';
import { signEd25519 } from './crypto.js';
import type { DmDeviceKeys } from './crypto.js';
import {
  DM_ACCT_CALLBACK_URL_WRITE_MAX,
  DM_BACKUP_DEVICE_ID,
  DM_DEVICE_ID_HEADER,
  DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO,
  DM_DEVICE_SIG_HEADER,
  DM_DEVICE_TS_HEADER,
  DM_MEDIA_NONCE_HEADER,
  DM_MEDIA_SHA_HEADER,
  DM_MEDIA_TYPE_HEADER,
  DM_V1_ACK_DOMAIN,
  DM_V1_HISTORY_GRANT_DOMAIN,
  DM_V1_PAGE_DEFAULT,
  ED25519_PUBLIC_KEY_BYTES,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SECRET_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  NEP413_NONCE_BYTES,
  bytesToHex,
  canonicalAckBytes,
  decodeHex,
  canonicalAcctMessage,
  canonicalDeviceAuthBytes,
  dmAcctRecipient,
  dmBodySha256,
  dmDevicePath,
  dmDevicePqPath,
  randomMessageId,
} from './domain.js';
import { DmRegistrationError } from './errors.js';
import {
  DM_BACKUP_KDF,
  allowanceBytesForDeviceRecord,
  assertDmDeviceCompanionWrite,
  buildDmBackupDeviceRecord,
  buildDmDeviceRecord,
  buildDmPqCompanion,
  chooseDeviceRegistrationPath,
  dmDeviceStorageBytes,
  dmPqCompanionStorageBytes,
  fullAccessExecuteDelegateAvailable,
  mldsaSha256Hex,
  type DmDeviceRecord,
  type DmKdfParams,
  type DmPqCompanion,
  type DmRegistrationPath,
} from './record.js';
import type { DmHistoryGrant } from './backup.js';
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
  openUnverifiedDmMessage,
  sealDmMessage,
  type DmCipherEnvelope,
  type DmPublicDevice,
  type DmWrapWire,
} from './seal.js';

export { DmRegistrationError } from './errors.js';

export interface DmModuleOptions {
  /** Replaces the independent `view_access_key` read. Tests inject this. */
  fullAccessVerifier?: FullAccessVerifier;
  /** Replaces the independent storage-balance read. Tests inject this. */
  storageQuote?: StorageQuote;
  /** Replaces `fetch` for the public NEAR RPC. Tests inject this. */
  rpcFetch?: typeof fetch;
  /** Primary URL plus fallbacks. Defaults to the public list for the network. */
  rpcUrls?: readonly string[];
}

export interface DmAcctSignerInput {
  message: string;
  recipient: string;
  nonce: Uint8Array;
  callbackUrl?: string;
}

export interface DmAcctSignature {
  /** Base64 Ed25519 signature over the NEP-413 hash. */
  signature: string;
  /** `ed25519:<base58>` wallet public key. */
  publicKey: string;
}

export interface RegisterBackupDeviceInput {
  accountId: string;
  device: DmDeviceKeys;
  kdf?: DmKdfParams;
  signAcct: (input: DmAcctSignerInput) => Promise<DmAcctSignature>;
  allowanceBytes?: number;
  storageQuote?: StorageQuote;
  callbackUrl?: string;
  walletSigner?: WalletBroadcastSigner;
  /** FullAccess NEP-366 signer used when the session key cannot call `execute`. */
  walletDelegateSigner?: WalletDelegateSigner;
}

export interface DmBackupBlobRecord {
  credentialId: string;
  seq: number;
  nonce: string;
  ciphertext: string;
  updatedAt: string;
}

export interface RegisterDmDeviceInput {
  accountId: string;
  device: DmDeviceKeys;
  signAcct: (input: DmAcctSignerInput) => Promise<DmAcctSignature>;
  /** Skip the allowance read and use this remaining-byte figure. */
  allowanceBytes?: number;
  /** Skip the independent storage-balance read on the wallet path. */
  storageQuote?: StorageQuote;
  /** NEP-413 callback URL included in the account-signature hash. */
  callbackUrl?: string;
  walletSigner?: WalletBroadcastSigner;
  /** FullAccess NEP-366 signer used when the session key cannot call `execute`. */
  walletDelegateSigner?: WalletDelegateSigner;
}

export interface DmDeviceRegistrationResult {
  path: DmRegistrationPath;
  relay: RelayResponse;
  record: DmDeviceRecord;
  storageBytes: number;
  allowanceBytes: number;
}

export interface RevokeDmDeviceInput {
  accountId: string;
  deviceId: string;
  walletSigner?: WalletBroadcastSigner;
  /**
   * Account the wallet will sign as. Required when revocation uses the
   * wallet, and it must equal `accountId`.
   */
  signerAccountId?: string;
}

export interface RevokeDmDeviceResult {
  path: DmRegistrationPath;
  relay: RelayResponse;
  deviceId: string;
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

export interface DmOpenResult {
  plaintext: Uint8Array;
  /**
   * True when the sender is not a live verified device. A legacy device uses
   * the 64-hex id as the Ed25519 key. A PQ device whose companion is missing
   * stays unverified and does not fall back to that key.
   */
  senderUnverified: boolean;
}

export interface DmOpenTextResult {
  text: string;
  /**
   * True when the sender is not a live verified device. A legacy device uses
   * the 64-hex id as the Ed25519 key. A PQ device whose companion is missing
   * stays unverified and does not fall back to that key.
   */
  senderUnverified: boolean;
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
  deletedIds?: string[];
  /** Present when more unsend ids remain after this bounded page. */
  deletedNextCursor?: string | null;
}

export interface DmMailboxWait {
  changed: boolean;
  latestId: string | null;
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
  return (
    error instanceof NeedsWalletConfirmationError ||
    error instanceof RelayExecutionError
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
 * record still fits in the platform onboarding allowance. The session
 * key signs that delegate when it can call `execute`. An `execute_session`
 * key cannot, so the wallet signs the FullAccess delegate when it can.
 * When that allowance is exhausted or no FullAccess delegate signer is
 * available, registration falls back to a user-paid wallet transaction.
 */
export class DmModule {
  constructor(
    private readonly http: HttpClient,
    private readonly getSession: SessionGetter = () => null,
    private readonly getBroadcast: BroadcastGetter = () => undefined,
    private readonly getWalletSigner: () =>
      | WalletBroadcastSigner
      | undefined = () => undefined,
    private readonly options: DmModuleOptions = {}
  ) {}

  /** In-flight lookups: overlapping reads of one device share a chain request. */
  private readonly deviceReads = new Map<
    string,
    Promise<DmDeviceRecord | null>
  >();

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
    assertCallbackUrl(input.callbackUrl);
    const companion = companionKeys(input.device);
    const mldsaSha256 = companion
      ? mldsaSha256Hex(companion.publicKey)
      : undefined;
    const nonce = randomNonce();
    const contractId = resolveContractId(this.http.network, 'core');
    const recipient = dmAcctRecipient(this.http.network, contractId);
    const preview = canonicalAcctMessage({
      accountId,
      deviceId: input.device.id,
      ed25519PublicKeyB64: bytesToBase64(input.device.ed25519PublicKey),
      mlKemPublicKeyB64: bytesToBase64(input.device.mlKemPublicKey),
      network: this.http.network,
      contractId,
      ...(mldsaSha256 ? { mldsaSha256 } : {}),
    });
    const acct = await input.signAcct({
      message: preview,
      recipient,
      nonce,
      ...(input.callbackUrl ? { callbackUrl: input.callbackUrl } : {}),
    });
    const record = buildDmDeviceRecord({
      accountId,
      network: this.http.network,
      contractId,
      device: input.device,
      callbackUrl: input.callbackUrl,
      ...(mldsaSha256 ? { mldsaSha256 } : {}),
      acct: {
        nonce,
        publicKey: acct.publicKey,
        signature: acct.signature,
      },
    });
    const existing = await loadDmDeviceRecord({
      accountId,
      deviceId: record.device_id,
      network: this.http.network,
      contractId,
      rpcUrls: this.options.rpcUrls,
      fetchImpl: this.options.rpcFetch,
    });
    assertDmDeviceCompanionWrite({
      existing,
      nextHash: mldsaSha256 ?? null,
    });
    const pqRecord = companion
      ? buildDmPqCompanion(record.device_id, companion.publicKey)
      : null;
    const storageBytes =
      dmDeviceStorageBytes(accountId, record) +
      (pqRecord ? dmPqCompanionStorageBytes(accountId, pqRecord) : 0);
    const action = buildCoreSetAction(deviceWriteData(record, pqRecord));
    const written = await this.commitDeviceWrite({
      accountId,
      session,
      action,
      storageBytes,
      allowanceBytes: input.allowanceBytes,
      storageQuote: input.storageQuote,
      walletSigner: input.walletSigner,
      walletDelegateSigner: input.walletDelegateSigner,
      label: 'dm.registerDevice',
    });
    this.forgetDevice(accountId, record.device_id);
    return { ...written, record };
  }

  /**
   * Publish `dm_device/backup` through the same 1-yocto or wallet-paid
   * `core.set` path as a normal device. The contract is unchanged.
   */
  async registerBackupDevice(
    input: RegisterBackupDeviceInput
  ): Promise<DmDeviceRegistrationResult> {
    const accountId = input.accountId.trim().toLowerCase();
    if (input.device.id !== DM_BACKUP_DEVICE_ID) {
      throw new DmRegistrationError(
        'Backup device id must be the literal backup id.',
        'DEVICE_RECORD_INVALID'
      );
    }
    const session = this.getSession();
    if (session && session.accountId !== accountId) {
      throw new DmRegistrationError(
        'Device registration account must match the attached session.'
      );
    }
    assertCallbackUrl(input.callbackUrl);
    const nonce = randomNonce();
    const contractId = resolveContractId(this.http.network, 'core');
    const recipient = dmAcctRecipient(this.http.network, contractId);
    const kdf = input.kdf ?? DM_BACKUP_KDF;
    const preview = canonicalAcctMessage({
      accountId,
      deviceId: DM_BACKUP_DEVICE_ID,
      ed25519PublicKeyB64: bytesToBase64(input.device.ed25519PublicKey),
      mlKemPublicKeyB64: bytesToBase64(input.device.mlKemPublicKey),
      network: this.http.network,
      contractId,
      role: 'backup',
      kdf,
    });
    const acct = await input.signAcct({
      message: preview,
      recipient,
      nonce,
      ...(input.callbackUrl ? { callbackUrl: input.callbackUrl } : {}),
    });
    const record = buildDmBackupDeviceRecord({
      accountId,
      network: this.http.network,
      contractId,
      device: input.device,
      kdf,
      callbackUrl: input.callbackUrl,
      acct: {
        nonce,
        publicKey: acct.publicKey,
        signature: acct.signature,
      },
    });
    const storageBytes = dmDeviceStorageBytes(accountId, record);
    const action = buildCoreSetAction({
      [dmDevicePath(DM_BACKUP_DEVICE_ID)]: record,
    });
    const written = await this.commitDeviceWrite({
      accountId,
      session,
      action,
      storageBytes,
      allowanceBytes: input.allowanceBytes,
      storageQuote: input.storageQuote,
      walletSigner: input.walletSigner,
      walletDelegateSigner: input.walletDelegateSigner,
      label: 'dm.registerBackupDevice',
    });
    this.forgetDevice(accountId, DM_BACKUP_DEVICE_ID);
    return { ...written, record };
  }

  /**
   * Active `dm_device/*` records for an account.
   * Null, tombstoned, and invalid entries are skipped.
   */
  async listDevices(accountId: string): Promise<DmDeviceRecord[]> {
    return listDmDeviceRecords({
      accountId,
      network: this.http.network,
      contractId: resolveContractId(this.http.network, 'core'),
      fetchImpl: this.options.rpcFetch,
      rpcUrls: this.options.rpcUrls,
      verifier: this.options.fullAccessVerifier,
    });
  }

  /**
   * Device lists for several accounts. Each account still reads chain,
   * with the same 30s cache as {@link listDevices}. Concurrency stays at 4.
   */
  async listDevicesForAccounts(
    accountIds: readonly string[]
  ): Promise<Record<string, DmDeviceRecord[]>> {
    const ids = [
      ...new Set(
        accountIds.map((id) => id.trim().toLowerCase()).filter(Boolean)
      ),
    ];
    const out: Record<string, DmDeviceRecord[]> = {};
    const limit = 4;
    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(limit, ids.length) },
      async () => {
        while (cursor < ids.length) {
          const index = cursor;
          cursor += 1;
          const id = ids[index];
          if (!id) return;
          out[id] = await this.listDevices(id);
        }
      }
    );
    await Promise.all(workers);
    return out;
  }

  /**
   * Delete `dm_device/<deviceId>` and `dm_device_pq/<deviceId>` together.
   * Uses the same delegate-or-wallet fallback as registration.
   */
  async revokeDevice(
    input: RevokeDmDeviceInput
  ): Promise<RevokeDmDeviceResult> {
    const accountId = input.accountId.trim().toLowerCase();
    const deviceId = input.deviceId.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(deviceId)) {
      throw new DmRegistrationError(
        'Device id is not a registered device.',
        'DEVICE_NOT_REGISTERED'
      );
    }
    const session = this.getSession();
    if (session && session.accountId !== accountId) {
      throw new DmRegistrationError(
        'Revocation account must match the attached session.'
      );
    }
    const action = buildCoreSetAction({
      [dmDevicePath(deviceId)]: null,
      [dmDevicePqPath(deviceId)]: null,
    });
    const walletSigner = this.resolveWalletSigner(input.walletSigner);
    // A delete frees storage, so the write is 1 yoctoNEAR either way.
    if (fullAccessExecuteDelegateAvailable(session) && session) {
      try {
        const relay = await this.submit(
          session,
          action,
          'gateway',
          DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO,
          undefined,
          'dm.revokeDevice'
        );
        this.forgetDevice(accountId, deviceId);
        return {
          path: 'delegate',
          relay,
          deviceId,
          storageBytes: 0,
          allowanceBytes: 0,
        };
      } catch (error) {
        if (!shouldFallbackDeviceRegistration(error)) throw error;
      }
    }
    if (!walletSigner) {
      throw new DmRegistrationError(
        'DM device revocation needs a FullAccess delegate signer or a wallet signer.'
      );
    }
    const signerAccountId = input.signerAccountId?.trim().toLowerCase();
    if (!signerAccountId || signerAccountId !== accountId) {
      throw new DmRegistrationError(
        'Revocation wallet must sign for the same account.',
        'ACCOUNT_MISMATCH'
      );
    }
    const relay = await this.submit(
      session,
      action,
      { kind: 'wallet', signer: walletSigner },
      DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO,
      { refund_unused_deposit: true },
      'dm.revokeDevice'
    );
    this.forgetDevice(accountId, deviceId);
    return {
      path: 'wallet',
      relay,
      deviceId,
      storageBytes: 0,
      allowanceBytes: 0,
    };
  }

  async getDevice(
    accountId: string,
    deviceId: string
  ): Promise<DmDeviceRecord | null> {
    const key = this.deviceCacheKey(accountId, deviceId);
    const cached = this.deviceReads.get(key);
    if (cached) return cached;
    const pending = this.readDevice(accountId, deviceId).finally(() => {
      if (this.deviceReads.get(key) === pending) this.deviceReads.delete(key);
    });
    this.deviceReads.set(key, pending);
    return pending;
  }

  private deviceCacheKey(accountId: string, deviceId: string): string {
    return `${accountId.trim().toLowerCase()}\n${deviceId.trim().toLowerCase()}`;
  }

  private forgetDevice(accountId: string, deviceId: string): void {
    this.deviceReads.delete(this.deviceCacheKey(accountId, deviceId));
  }

  private async readDevice(
    accountId: string,
    deviceId: string
  ): Promise<DmDeviceRecord | null> {
    try {
      return await loadVerifiedDmDevice({
        accountId,
        deviceId: deviceId.trim().toLowerCase(),
        network: this.http.network,
        contractId: resolveContractId(this.http.network, 'core'),
        verifier: this.options.fullAccessVerifier,
        fetchImpl: this.options.rpcFetch,
        rpcUrls: this.options.rpcUrls,
      });
    } catch (error) {
      if (
        error instanceof DmRegistrationError &&
        error.code === 'DEVICE_NOT_REGISTERED'
      ) {
        return null;
      }
      throw error;
    }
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
    deletedCursor?: string;
  }): Promise<DmMailboxPage> {
    const params = new URLSearchParams();
    params.set('limit', String(input.limit ?? DM_V1_PAGE_DEFAULT));
    if (input.cursor) params.set('cursor', input.cursor);
    if (input.deletedCursor) params.set('deletedCursor', input.deletedCursor);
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

  async wait(input: {
    accountId: string;
    device: DmDeviceKeys;
    after?: string | null;
  }): Promise<DmMailboxWait> {
    const params = new URLSearchParams();
    if (input.after) params.set('after', input.after);
    const query = params.toString();
    const path = query
      ? `/developer/dm/v1/messages/wait?${query}`
      : '/developer/dm/v1/messages/wait';
    return this.http.get<DmMailboxWait>(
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

  async deleteMessage(input: {
    accountId: string;
    device: DmDeviceKeys;
    messageId: string;
  }): Promise<{ deleted: boolean }> {
    const accountId = input.accountId.trim().toLowerCase();
    const path = `/developer/dm/v1/messages/${encodeURIComponent(input.messageId)}`;
    return this.http.request<{ deleted: boolean }>(
      'DELETE',
      path,
      undefined,
      false,
      dmDeviceAuthHeaders({
        accountId,
        device: input.device,
        method: 'DELETE',
        path,
      })
    );
  }

  async open(
    message: DmMailboxMessage,
    reader: DmDeviceKeys
  ): Promise<Uint8Array> {
    return (await this.openWithStatus(message, reader)).plaintext;
  }

  async openWithStatus(
    message: DmMailboxMessage,
    reader: DmDeviceKeys,
    options?: { allowRevokedSender?: boolean }
  ): Promise<DmOpenResult> {
    const sender = await this.senderKey(
      message,
      options?.allowRevokedSender === true
    );
    const envelope = mailboxEnvelope(message);
    if (sender.unboundPq) {
      return {
        plaintext: openUnverifiedDmMessage({ envelope, reader }),
        senderUnverified: true,
      };
    }
    return {
      plaintext: openDmMessage({
        envelope,
        reader,
        senderEd25519PublicKey: sender.ed25519,
        senderMldsaPublicKey: sender.mldsa,
      }),
      senderUnverified: sender.unverified,
    };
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

  async openText(
    message: DmMailboxMessage,
    reader: DmDeviceKeys
  ): Promise<string> {
    return (await this.openTextWithStatus(message, reader)).text;
  }

  async openTextWithStatus(
    message: DmMailboxMessage,
    reader: DmDeviceKeys,
    options?: { allowRevokedSender?: boolean }
  ): Promise<DmOpenTextResult> {
    const sender = await this.senderKey(
      message,
      options?.allowRevokedSender === true
    );
    const envelope = mailboxEnvelope(message);
    if (sender.unboundPq) {
      return {
        text: bytesToUtf8(openUnverifiedDmMessage({ envelope, reader })),
        senderUnverified: true,
      };
    }
    return {
      text: openDmText({
        envelope,
        reader,
        senderEd25519PublicKey: sender.ed25519,
        senderMldsaPublicKey: sender.mldsa,
      }),
      senderUnverified: sender.unverified,
    };
  }

  async getBackupBlob(): Promise<DmBackupBlobRecord | null> {
    const page = await this.http.get<{ blob: DmBackupBlobRecord | null }>(
      '/developer/dm/v1/backup'
    );
    return page.blob;
  }

  async putBackupBlob(input: {
    accountId: string;
    device: DmDeviceKeys;
    blob: {
      credentialId: string;
      seq: number;
      nonce: string;
      ciphertext: string;
    };
  }): Promise<DmBackupBlobRecord> {
    const path = '/developer/dm/v1/backup';
    const body = input.blob;
    const saved = await this.http.post<{ blob: DmBackupBlobRecord }>(
      path,
      body,
      dmDeviceAuthHeaders({
        accountId: input.accountId,
        device: input.device,
        method: 'POST',
        path,
        body,
      })
    );
    return saved.blob;
  }

  async deleteBackupBlob(input: {
    accountId: string;
    device: DmDeviceKeys;
  }): Promise<void> {
    const path = '/developer/dm/v1/backup';
    await this.http.request(
      'DELETE',
      path,
      undefined,
      false,
      dmDeviceAuthHeaders({
        accountId: input.accountId,
        device: input.device,
        method: 'DELETE',
        path,
      })
    );
  }

  async postHistoryGrants(input: {
    accountId: string;
    device: DmDeviceKeys;
    grants: DmHistoryGrant[];
  }): Promise<{ grants: DmHistoryGrant[] }> {
    for (const grant of input.grants) {
      if (grant.signatureDomain !== DM_V1_HISTORY_GRANT_DOMAIN) {
        throw new DmRegistrationError(
          'History grant domain is not DM v1.',
          'DOMAIN_MISMATCH'
        );
      }
    }
    const path = '/developer/dm/v1/history-grants';
    const body = { grants: input.grants };
    return this.http.post(
      path,
      body,
      dmDeviceAuthHeaders({
        accountId: input.accountId,
        device: input.device,
        method: 'POST',
        path,
        body,
      })
    );
  }

  async listHistoryGrants(input: {
    accountId: string;
    device: DmDeviceKeys;
    token?: string;
  }): Promise<{ grants: DmHistoryGrant[] }> {
    const params = new URLSearchParams();
    if (input.token) params.set('t', input.token);
    const query = params.toString();
    const path = query
      ? `/developer/dm/v1/history-grants?${query}`
      : '/developer/dm/v1/history-grants';
    return this.http.get(
      path,
      dmDeviceAuthHeaders({
        accountId: input.accountId,
        device: input.device,
        method: 'GET',
        path,
      })
    );
  }

  async ackHistoryGrants(input: {
    accountId: string;
    device: DmDeviceKeys;
    ids: string[];
  }): Promise<{ acked: string[] }> {
    const path = '/developer/dm/v1/history-grants/ack';
    const body = { ids: input.ids };
    return this.http.post(
      path,
      body,
      dmDeviceAuthHeaders({
        accountId: input.accountId,
        device: input.device,
        method: 'POST',
        path,
        body,
      })
    );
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

  private async senderKey(
    message: DmMailboxMessage,
    allowRevoked = false
  ): Promise<
    | { unboundPq: true }
    | {
        unboundPq: false;
        ed25519: Uint8Array;
        mldsa: Uint8Array | null;
        unverified: boolean;
      }
  > {
    try {
      const record = await this.getDevice(
        message.senderAccountId,
        message.senderDeviceId
      );
      if (!record) {
        if (allowRevoked) {
          const signature = base64ToBytes(message.signature);
          if (signature?.length === ML_DSA_65_SIGNATURE_BYTES) {
            return { unboundPq: true };
          }
          const historical = decodeHex(message.senderDeviceId);
          if (historical?.length === ED25519_PUBLIC_KEY_BYTES) {
            return {
              unboundPq: false,
              ed25519: historical,
              mldsa: null,
              unverified: true,
            };
          }
        }
        throw new DmRegistrationError(
          'Sender device is not registered.',
          'SENDER_UNREGISTERED'
        );
      }
      const key = base64ToBytes(record.ed25519);
      if (!key || bytesToHex(key) !== message.senderDeviceId) {
        throw new DmRegistrationError(
          'Sender key does not match the registered device.',
          'SENDER_KEY_MISMATCH'
        );
      }
      if (record.mldsa_sha256) {
        if (!record.mldsaKey) {
          if (allowRevoked) return { unboundPq: true };
          throw new DmRegistrationError(
            'Sender device is not registered.',
            'SENDER_UNREGISTERED'
          );
        }
        return {
          unboundPq: false,
          ed25519: key,
          mldsa: record.mldsaKey,
          unverified: false,
        };
      }
      return { unboundPq: false, ed25519: key, mldsa: null, unverified: false };
    } catch (error) {
      if (
        error instanceof DmRegistrationError &&
        error.code === 'PQ_KEY_UNBOUND'
      ) {
        if (allowRevoked) return { unboundPq: true };
        throw new DmRegistrationError(
          'Sender device is not registered.',
          'SENDER_UNREGISTERED'
        );
      }
      throw error;
    }
  }

  private async walletDeposit(
    accountId: string,
    storageBytes: number,
    allowanceBytes: number,
    explicit: StorageQuote | undefined
  ): Promise<bigint> {
    const quote =
      explicit ??
      this.options.storageQuote ??
      (await readStorageQuote({
        accountId,
        network: this.http.network,
        rpcUrls: this.options.rpcUrls,
        fetchImpl: this.options.rpcFetch,
      }));
    return walletStorageDepositYocto({
      storageBytes,
      remainingAllowanceBytes: allowanceBytes,
      byteCostYocto: quote.byteCostYocto,
      balanceYocto: quote.balanceYocto,
    });
  }

  private async commitDeviceWrite(input: {
    accountId: string;
    session: Session | null;
    action: ReturnType<typeof buildCoreSetAction>;
    storageBytes: number;
    allowanceBytes?: number;
    storageQuote?: StorageQuote;
    walletSigner?: WalletBroadcastSigner;
    walletDelegateSigner?: WalletDelegateSigner;
    label: string;
  }): Promise<{
    path: DmRegistrationPath;
    relay: RelayResponse;
    storageBytes: number;
    allowanceBytes: number;
  }> {
    let allowanceBytes =
      input.allowanceBytes ?? (await this.readAllowanceBytes(input.accountId));
    const delegateAvailable = fullAccessExecuteDelegateAvailable(input.session);
    const preferred = chooseDeviceRegistrationPath({
      storageBytes: input.storageBytes,
      allowanceBytes,
      delegateAvailable,
    });
    const walletSigner = this.resolveWalletSigner(input.walletSigner);

    if (preferred === 'delegate' && input.session) {
      try {
        const relay = await this.submit(
          input.session,
          input.action,
          'gateway',
          DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO,
          undefined,
          input.label
        );
        return {
          path: 'delegate',
          relay,
          storageBytes: input.storageBytes,
          allowanceBytes,
        };
      } catch (error) {
        if (!shouldFallbackDeviceRegistration(error)) throw error;
        if (error instanceof RelayExecutionError) {
          // The sponsored write was rejected on chain. Do not trust the
          // earlier allowance estimate. walletDeposit reads storage itself.
          allowanceBytes = 0;
        }
      }
    }

    const sponsorshipCovers =
      allowanceBytes > 0 && input.storageBytes <= allowanceBytes;
    if (sponsorshipCovers && input.walletDelegateSigner) {
      try {
        const relay = await this.submitWalletDelegate(
          input.action,
          input.walletDelegateSigner
        );
        return {
          path: 'delegate',
          relay,
          storageBytes: input.storageBytes,
          allowanceBytes,
        };
      } catch (error) {
        if (!shouldFallbackDeviceRegistration(error)) throw error;
        if (error instanceof RelayExecutionError) {
          allowanceBytes = 0;
        }
      }
    }

    if (!walletSigner) {
      throw new DmRegistrationError(
        'DM device registration needs a FullAccess delegate signer or a wallet signer.'
      );
    }
    const deposit = await this.walletDeposit(
      input.accountId,
      input.storageBytes,
      allowanceBytes,
      input.storageQuote
    );
    const relay = await this.submit(
      input.session,
      input.action,
      { kind: 'wallet', signer: walletSigner },
      deposit,
      { refund_unused_deposit: true },
      input.label
    );
    return {
      path: 'wallet',
      relay,
      storageBytes: input.storageBytes,
      allowanceBytes,
    };
  }

  /**
   * Wallet-signed FullAccess `core.execute` delegate. The inner method is
   * `execute`, never `execute_session`, so the session key does not write
   * `dm_device` or `dm_device_pq`.
   */
  private async submitWalletDelegate(
    action: ReturnType<typeof buildCoreSetAction>,
    signer: WalletDelegateSigner
  ): Promise<RelayResponse> {
    const signed = await signer({
      receiverId: resolveContractId(this.http.network, 'core'),
      actions: [
        {
          type: 'FunctionCall',
          methodName: 'execute',
          args: { request: { action } },
          gas: WALLET_DELEGATE_GAS_YOCTO,
          deposit: DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO.toString(),
        },
      ],
    });
    const signedDelegate = signed.signedDelegate.trim();
    if (!signedDelegate) {
      throw new DmRegistrationError(
        'Wallet did not return a signed Messages delegate.'
      );
    }
    return this.http.post<RelayResponse>('/relay/delegate?wait=true', {
      signed_delegate: signedDelegate,
    });
  }

  private submit(
    session: Session | null,
    action: ReturnType<typeof buildCoreSetAction>,
    broadcast: BroadcastTarget,
    depositYocto: bigint,
    requestOptions?: Record<string, unknown>,
    label = 'dm.registerDevice'
  ): Promise<RelayResponse> {
    return signAndRelay(
      this.http,
      session,
      action,
      resolveContractId(this.http.network, 'core'),
      label,
      {
        depositYocto,
        methodName: 'execute',
        wait: true,
        broadcast,
        ...(requestOptions ? { requestOptions } : {}),
      }
    );
  }
}

/** Matches the session delegate inner FunctionCall gas (100 TGas). */
const WALLET_DELEGATE_GAS_YOCTO = '100000000000000';

function assertCallbackUrl(callbackUrl: string | undefined): void {
  if (callbackUrl && callbackUrl.length > DM_ACCT_CALLBACK_URL_WRITE_MAX) {
    throw new DmRegistrationError(
      'Account callback URL is too long.',
      'CALLBACK_URL_TOO_LONG'
    );
  }
}

function companionKeys(
  device: DmDeviceKeys
): { publicKey: Uint8Array; secretKey: Uint8Array } | null {
  const publicKey = device.mldsaPublicKey;
  const secretKey = device.mldsaSecretKey;
  if (publicKey == null && secretKey == null) return null;
  if (
    !publicKey ||
    !secretKey ||
    publicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
    secretKey.length !== ML_DSA_65_SECRET_KEY_BYTES
  ) {
    throw new DmRegistrationError(
      'ML-DSA-65 device key is invalid.',
      'PQ_KEY_INVALID'
    );
  }
  return { publicKey, secretKey };
}

function deviceWriteData(
  record: DmDeviceRecord,
  companion: DmPqCompanion | null
): Record<string, unknown> {
  const data: Record<string, unknown> = {
    [dmDevicePath(record.device_id)]: record,
  };
  if (companion) data[dmDevicePqPath(record.device_id)] = companion;
  return data;
}

function mailboxEnvelope(message: DmMailboxMessage) {
  return {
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
  };
}
