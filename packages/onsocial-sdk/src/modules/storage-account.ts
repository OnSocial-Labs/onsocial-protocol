// ---------------------------------------------------------------------------
// OnSocial SDK — storage-account module
//
// On-chain Storage record management: reads and storage-admin writes that
// require a wallet-signed transaction.
//
// Contract storage operations are reserved `execute_admin` actions. The SDK
// therefore never attempts to send them through a session FunctionCall key.
// Deposit-funded methods throw `SignerRequiredError` with a payload the caller
// can hand to any wallet adapter; zero-deposit admin methods require a wallet
// broadcast target on the client.
// ---------------------------------------------------------------------------

import type { HttpClient } from '../internal/http.js';
import { resolveContractId } from '../internal/contracts.js';
import { NEAR, type NearAmount } from '../near-amount.js';
import { SignerRequiredError } from '../errors.js';
import { NeedsWalletConfirmationError } from '../advanced/session.js';
import {
  signAndRelay,
  type SessionGetter,
  type BroadcastGetter,
} from '../internal/session-bridge.js';
import type {
  OnChainStorageBalance,
  PlatformPoolInfo,
  PlatformAllowanceInfo,
  RelayResponse,
} from '../types.js';
import type { QueryModule } from '../query/index.js';
import type {
  PendingSharedStorageOffers,
} from '../query/storage.js';

/** Live per-member group sponsor quota from `get_group_sponsor_quota`. */
export interface GroupSponsorQuotaInfo {
  group_id: string;
  target_id: string;
  is_override: boolean;
  enabled: boolean;
  daily_refill_bytes: number;
  allowance_max_bytes: number;
  allowance_bytes: number;
  used_bytes: number;
  applied_default_version: number;
  last_refill_ns: number;
}

/** Live group default sponsor policy from `get_group_sponsor_default`. */
export interface GroupSponsorDefaultInfo {
  group_id: string;
  enabled: boolean;
  daily_refill_bytes: number;
  allowance_max_bytes: number;
  version: number;
}

/** Amount accepted as input — branded, plain string, number, or bigint. */
export type AmountInput = NearAmount | string | number | bigint;

/** Default gas attached to deposit-funded ops (300 TGas). */
const DEFAULT_DEPOSIT_GAS = '300000000000000';

/**
 * Optional per-call observability hook.
 *
 * Fired with `'submitted'` when the relayer accepts the request and
 * `'confirmed'` when the on-chain receipt is observed (only when the
 * relayer was called with `wait=true`, which is the default for writes
 * here so callers see real failures).
 */
export interface TxObserver {
  onSubmitted?: (tx: RelayResponse) => void;
  onConfirmed?: (tx: RelayResponse) => void;
}

/**
 * Options accepted by storage admin writes — currently just observability.
 */
export type WriteOptions = TxObserver;

/**
 * Options for deposit-funded writes — accepts a signer for direct broadcast,
 * otherwise throws `SignerRequiredError` with the wallet-ready payload.
 */
export interface DepositWriteOptions extends WriteOptions {
  /** When provided, the SDK signs and broadcasts directly via the signer. */
  signer?: TransactionSigner;
}

/**
 * Minimal signer surface — kept tiny so any wallet adapter can implement it
 * without the SDK depending on `near-api-js`.
 */
export interface TransactionSigner {
  /** Sign and broadcast a function call to `receiverId`. */
  signAndSendTransaction(req: {
    receiverId: string;
    methodName: 'execute' | 'execute_admin' | 'execute_session' | 'execute_app';
    args: Record<string, unknown>;
    deposit: NearAmount;
    gas: string;
  }): Promise<RelayResponse>;
}

function toAmount(input: AmountInput): NearAmount {
  return typeof input === 'string' && /^[0-9]+$/.test(input)
    ? // already yocto
      NEAR.fromYocto(input)
    : NEAR(input as string | number | bigint);
}

/**
 * Storage account module — on-chain Storage record operations.
 *
 * **Reads** are pure HTTP view calls.
 *
 * **Storage admin writes** (`withdraw`, `tip`, `sponsor`, `unsponsor`,
 *  `setSponsorQuota`, `setSponsorDefault`) are contract-reserved operations.
 *  They route through `execute_admin`, so they require an explicit wallet
 *  broadcast target (`defaultBroadcast: { kind: 'wallet', signer }`).
 *
 * **Deposit-funded writes** (`deposit`, `fundPlatform`, `fundGroupPool`,
 *  `fundSharedPool`) require a `signer` — either configured per call via
 *  `opts.signer` or once on the client config. Without a signer they throw
 *  `SignerRequiredError` carrying a wallet-ready payload.
 *
 * ```ts
 * import { OnSocial, NEAR } from '@onsocial/sdk';
 *
 * const os = new OnSocial({ network: 'testnet' });
 *
 * // Reads
 * const me = await os.storageAccount.balance();
 * const alice = await os.storageAccount.balance('alice.testnet');
 * const pool = await os.storageAccount.groupPool('cool-cats');
 *
 * // Wallet-signed storage admin writes require
 * // defaultBroadcast: { kind: 'wallet', signer } on the client.
 * await os.storageAccount.withdraw(NEAR('0.05'));
 * await os.storageAccount.tip('bob.testnet', NEAR('0.001'));
 * await os.storageAccount.sponsor('bob.testnet', { maxBytes: 4096 });
 *
 * // Deposit-funded writes (signer required)
 * try {
 *   await os.storageAccount.deposit(NEAR('0.1'));
 * } catch (e) {
 *   if (e instanceof SignerRequiredError) {
 *     await wallet.signAndSendTransaction(e.payload);
 *   }
 * }
 * ```
 */
export class StorageAccountModule {
  private readonly _coreContract: string;

  constructor(
    private readonly _http: HttpClient,
    private readonly _getSession: SessionGetter,
    private readonly _defaultSigner?: TransactionSigner,
    private readonly _getBroadcast?: BroadcastGetter,
    private readonly _query?: QueryModule
  ) {
    this._coreContract = resolveContractId(_http.network, 'core');
  }

  // ── Reads ─────────────────────────────────────────────────────────────

  /** Incoming shared-storage offers, confirmed on chain. */
  pendingSharedStorageOffers(
    accountId?: string,
    opts?: { limit?: number }
  ): Promise<PendingSharedStorageOffers> {
    if (!this._query) {
      throw new Error('pendingSharedStorageOffers requires the query module');
    }
    return this._query.storage.pendingOffers(accountId, opts);
  }

  /** On-chain storage record for an account (defaults to caller). */
  async balance(accountId?: string): Promise<OnChainStorageBalance | null> {
    const account = accountId ?? this._http.actorId;
    if (!account) {
      throw new Error(
        'storageAccount.balance() requires accountId — no actor configured'
      );
    }
    const p = new URLSearchParams({ accountId: account });
    return this._http.get<OnChainStorageBalance | null>(
      `/data/storage-balance?${p}`
    );
  }

  /** Platform-wide shared storage pool. */
  async platformPool(): Promise<PlatformPoolInfo | null> {
    return this._http.get<PlatformPoolInfo | null>(`/data/platform-pool`);
  }

  /** A group's storage pool. */
  async groupPool(groupId: string): Promise<Record<string, unknown> | null> {
    const p = new URLSearchParams({ groupId });
    return this._http.get<Record<string, unknown> | null>(
      `/data/group-pool?${p}`
    );
  }

  /**
   * Live per-member group sponsor quota (`get_group_sponsor_quota`).
   * Returns `null` when no quota row exists for `(groupId, targetId)`.
   */
  async groupSponsorQuota(
    groupId: string,
    targetId: string
  ): Promise<GroupSponsorQuotaInfo | null> {
    const p = new URLSearchParams({ groupId, targetId });
    return this._http.get<GroupSponsorQuotaInfo | null>(
      `/data/group-sponsor-quota?${p}`
    );
  }

  /**
   * Live group default sponsor policy (`get_group_sponsor_default`).
   * Returns `null` when no default has been set.
   */
  async groupSponsorDefault(
    groupId: string
  ): Promise<GroupSponsorDefaultInfo | null> {
    const p = new URLSearchParams({ groupId });
    return this._http.get<GroupSponsorDefaultInfo | null>(
      `/data/group-sponsor-default?${p}`
    );
  }

  /** A user-owned shared pool. */
  async sharedPool(poolId: string): Promise<Record<string, unknown> | null> {
    const p = new URLSearchParams({ poolId });
    return this._http.get<Record<string, unknown> | null>(
      `/data/shared-pool?${p}`
    );
  }

  /** Platform-sponsored byte allowance for an account. */
  async platformAllowance(accountId: string): Promise<PlatformAllowanceInfo> {
    const p = new URLSearchParams({ accountId });
    return this._http.get<PlatformAllowanceInfo>(
      `/data/platform-allowance?${p}`
    );
  }

  /**
   * Sponsorship the given account currently *receives* (the `shared_storage`
   * field on its Storage record). Returns `null` when not sponsored.
   *
   * Note: listing sponsorships an account *grants* is not available without
   * an indexer scan and is intentionally omitted here.
   */
  async sponsorshipReceived(
    accountId?: string
  ): Promise<OnChainStorageBalance['shared_storage'] | null> {
    const balance = await this.balance(accountId);
    return balance?.shared_storage ?? null;
  }

  // ── Wallet-signed storage admin writes ────────────────────────────────

  /**
   * Withdraw available balance to the caller. Omit `amount` to withdraw all
   * available (after locked balance and storage coverage).
   */
  withdraw(amount?: AmountInput, opts?: WriteOptions): Promise<RelayResponse> {
    const data: Record<string, unknown> = {};
    if (amount !== undefined) data.amount = toAmount(amount);
    return this._adminSet('storage/withdraw', data, opts);
  }

  /** Move balance from caller's storage record to another account's. */
  tip(
    targetId: string,
    amount: AmountInput,
    opts?: WriteOptions
  ): Promise<RelayResponse> {
    return this._adminSet(
      'storage/tip',
      { target_id: targetId, amount: toAmount(amount) },
      opts
    );
  }

  /**
   * Offer `maxBytes` of the caller's share pool to `targetId`.
   * Nothing is allocated until the target accepts.
   */
  sponsor(
    targetId: string,
    args: { maxBytes: number },
    opts?: WriteOptions
  ): Promise<RelayResponse> {
    return this._adminSet(
      'storage/share_storage',
      { target_id: targetId, max_bytes: args.maxBytes },
      opts
    );
  }

  /** Release the caller's currently received sponsorship allocation. */
  unsponsor(opts?: WriteOptions): Promise<RelayResponse> {
    return this._adminSet('storage/return_shared_storage', {}, opts);
  }

  /** Accept a pending shared-storage offer. Wallet `execute_admin`, 1 yocto. */
  acceptSharedStorage(
    poolId: string,
    opts?: WriteOptions
  ): Promise<RelayResponse> {
    return this._adminSet(
      'storage/accept_shared_storage',
      { pool_id: poolId },
      opts
    );
  }

  /** Decline a pending shared-storage offer. Target only. */
  declineSharedStorage(
    poolId: string,
    opts?: WriteOptions
  ): Promise<RelayResponse> {
    return this._adminSet(
      'storage/decline_shared_storage',
      { pool_id: poolId },
      opts
    );
  }

  /** Withdraw a pending shared-storage offer. Sponsor only. */
  withdrawOffer(
    targetId: string,
    opts?: WriteOptions
  ): Promise<RelayResponse> {
    return this._adminSet(
      'storage/withdraw_shared_storage_offer',
      { target_id: targetId },
      opts
    );
  }

  /**
   * Set per-target sponsor quota for a group. Caller must be group owner
   * or hold `manage` permission.
   */
  setSponsorQuota(
    groupId: string,
    targetId: string,
    args: {
      enabled: boolean;
      dailyRefillBytes: number;
      allowanceMaxBytes: number;
    },
    opts?: WriteOptions
  ): Promise<RelayResponse> {
    return this._adminSet(
      'storage/group_sponsor_quota_set',
      {
        group_id: groupId,
        target_id: targetId,
        enabled: args.enabled,
        daily_refill_bytes: args.dailyRefillBytes,
        allowance_max_bytes: args.allowanceMaxBytes,
      },
      opts
    );
  }

  /** Set group's default sponsor configuration applied to members without override. */
  setSponsorDefault(
    groupId: string,
    args: {
      enabled: boolean;
      dailyRefillBytes: number;
      allowanceMaxBytes: number;
    },
    opts?: WriteOptions
  ): Promise<RelayResponse> {
    return this._adminSet(
      'storage/group_sponsor_default_set',
      {
        group_id: groupId,
        enabled: args.enabled,
        daily_refill_bytes: args.dailyRefillBytes,
        allowance_max_bytes: args.allowanceMaxBytes,
      },
      opts
    );
  }

  // ── Deposit-funded writes (signer required) ───────────────────────────

  /** Deposit NEAR into caller's storage record. Requires signer. */
  deposit(
    amount: AmountInput,
    opts?: DepositWriteOptions
  ): Promise<RelayResponse> {
    const yocto = toAmount(amount);
    return this._depositSet('storage/deposit', { amount: yocto }, yocto, opts);
  }

  /** Fund the platform-wide shared storage pool. Requires signer. */
  fundPlatform(
    amount: AmountInput,
    opts?: DepositWriteOptions
  ): Promise<RelayResponse> {
    const yocto = toAmount(amount);
    return this._depositSet(
      'storage/platform_pool_deposit',
      { amount: yocto },
      yocto,
      opts
    );
  }

  /**
   * Fund a group's shared storage pool. Caller must be group owner or hold
   * `manage` permission. Requires signer.
   */
  fundGroupPool(
    groupId: string,
    amount: AmountInput,
    opts?: DepositWriteOptions
  ): Promise<RelayResponse> {
    const yocto = toAmount(amount);
    return this._depositSet(
      'storage/group_pool_deposit',
      { group_id: groupId, amount: yocto },
      yocto,
      opts
    );
  }

  /**
   * Fund a user-owned shared storage pool. The caller must own the pool
   * (`pool_id == actor`). Requires signer.
   */
  fundSharedPool(
    poolId: string,
    amount: AmountInput,
    opts?: DepositWriteOptions
  ): Promise<RelayResponse> {
    const yocto = toAmount(amount);
    return this._depositSet(
      'storage/shared_pool_deposit',
      { pool_id: poolId, amount: yocto },
      yocto,
      opts
    );
  }

  // ── Internals ─────────────────────────────────────────────────────────

  private async _adminSet(
    storagePath: string,
    value: Record<string, unknown>,
    opts?: WriteOptions
  ): Promise<RelayResponse> {
    const action = { type: 'set', data: { [storagePath]: value } };
    const broadcast = this._getBroadcast?.();
    if (typeof broadcast !== 'object' || broadcast.kind !== 'wallet') {
      throw new NeedsWalletConfirmationError(
        `storageAccount.${storagePath} requires a wallet-signed transaction (execute_admin / FullAccess key). ` +
          `Configure OnSocial with { defaultBroadcast: { kind: 'wallet', signer } } before calling storage admin methods.`,
        'wrong_method'
      );
    }

    const tx = await signAndRelay(
      this._http,
      this._getSession(),
      action,
      this._coreContract,
      `storageAccount.${storagePath}`,
      { wait: true, methodName: 'execute_admin', broadcast }
    );
    opts?.onSubmitted?.(tx);
    opts?.onConfirmed?.(tx);
    return tx;
  }

  private async _depositSet(
    storagePath: string,
    value: Record<string, unknown>,
    deposit: NearAmount,
    opts?: DepositWriteOptions
  ): Promise<RelayResponse> {
    const action = { type: 'set', data: { [storagePath]: value } };
    const args = { request: { action } };

    const signer = opts?.signer ?? this._defaultSigner;
    if (!signer) {
      throw new SignerRequiredError(
        `${storagePath} requires an attached deposit and cannot use the session-relayed path. ` +
          `Configure a signer on the OnSocial client or pass { signer } to this call. ` +
          `The wallet-ready payload is on err.payload.`,
        {
          receiverId: this._coreContract,
          methodName: 'execute_admin',
          args,
          deposit,
          gas: DEFAULT_DEPOSIT_GAS,
        }
      );
    }

    const tx = await signer.signAndSendTransaction({
      receiverId: this._coreContract,
      methodName: 'execute_admin',
      args,
      deposit,
      gas: DEFAULT_DEPOSIT_GAS,
    });
    opts?.onSubmitted?.(tx);
    opts?.onConfirmed?.(tx);
    return tx;
  }
}
