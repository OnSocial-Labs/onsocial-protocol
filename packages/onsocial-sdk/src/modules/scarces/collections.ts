// ---------------------------------------------------------------------------
// Collections — create, mintFrom, purchaseFrom, airdrop, pause, resume, delete.
// ---------------------------------------------------------------------------

import type { HttpClient } from '../../internal/http.js';
import type { StorageProvider } from '../../storage/provider.js';
import type {
  CollectionOptions,
  GenerateSetJob,
  GenerateSetJobState,
  GenerativeLayerSpec,
  RelayResponse,
  VariationSetUpload,
} from '../../types.js';
import {
  broadcastViaWalletBatch,
  composeAndSign,
  composeFormAndSign,
  prepareCompose,
  prepareComposeForm,
  signAndRelay,
  type SessionGetter,
  type BroadcastGetter,
} from '../../internal/session-bridge.js';
import { SCARCES_VERBS } from './verbs.js';
import { resolveContractId } from '../../internal/contracts.js';
import {
  buildCreateCollectionAction,
  buildUpdateCollectionPriceAction,
  withCollectionProvenance,
} from '../../builders/scarces/collections.js';
import {
  hasLocalUpload,
  resolveScarceMedia,
  walletMediaUrl,
} from './_media.js';
import { ONE_YOCTO_NEAR, scarcesRelayOptions } from './_relay.js';

const POSTPONE_WITH_SALE_GAS_PER_CALL = '150000000000000';

/** Allowlist entry as accepted by the scarces contract. */
export interface AllowlistEntry {
  account_id: string;
  allocation: number;
}

/** Gateway wire shape of a generative render job (snake_case). */
interface RawGenerateJob {
  job_id: string;
  state: GenerateSetJobState;
  progress: { done: number; total: number };
  result?: VariationSetUpload;
  error?: string;
}

function mapGenerateJob(raw: RawGenerateJob): GenerateSetJob {
  return {
    jobId: raw.job_id,
    state: raw.state,
    progress: raw.progress,
    ...(raw.result ? { result: raw.result } : {}),
    ...(raw.error ? { error: raw.error } : {}),
  };
}

export class ScarcesCollectionsApi {
  private _scarcesContract: string;

  constructor(
    private _http: HttpClient,
    private _getSession: SessionGetter,
    private _storage?: StorageProvider,
    private _getBroadcast?: BroadcastGetter
  ) {
    this._scarcesContract = resolveContractId(_http.network, 'scarces');
  }

  private _relayOpts(opts?: { confirmation?: boolean; depositYocto?: string }) {
    return scarcesRelayOptions(this._getBroadcast, opts);
  }

  /**
   * Create a collection for batch / drop minting.
   *
   * With wallet broadcast, pass `relay.depositYocto` so the contract can fund
   * scarces storage from the attached deposit (unused NEAR is refunded). Hub
   * drops (`appId`) cannot use platform storage — without a funded app pool
   * or personal storage balance, create fails unless a deposit is attached.
   *
   * When `relay.allowlist` is non-empty and broadcast is wallet mode, create
   * and set-allowlist are packed into **one** wallet confirmation.
   *
   * A `priceUsd` sticker is the same shape: `create_collection` has no dollar
   * field, so the wallet signs create and `update_collection_price` together.
   *
   * ```ts
   * await os.scarces.collections.create({
   *   collectionId: 'genesis',
   *   totalSupply: 1000,
   *   title: 'Genesis Collection',
   *   priceNear: '1',
   * });
   * ```
   */
  async create(
    options: CollectionOptions,
    relay?: { depositYocto?: string; allowlist?: AllowlistEntry[] }
  ): Promise<RelayResponse> {
    // Every minted token carries drop / series / creator provenance in its
    // NEP-177 `extra` — wallets and marketplaces can attribute it anywhere.
    const priceUsd = options.priceUsd?.trim() ?? '';
    const opts = withCollectionProvenance(
      priceUsd ? { ...options, priceUsd, priceNear: undefined } : options,
      this._http.actorId
    );
    const relayOpts = this._relayOpts(
      relay?.depositYocto !== undefined
        ? { depositYocto: relay.depositYocto }
        : undefined
    );
    const allowlist = relay?.allowlist?.filter(
      (entry) => entry.account_id.trim().length > 0
    );
    const batchAllowlist = Boolean(allowlist && allowlist.length > 0);
    const broadcast = relayOpts.broadcast;
    const isWallet =
      typeof broadcast === 'object' && broadcast.kind === 'wallet';

    if (batchAllowlist && !isWallet) {
      throw new Error(
        'create with allowlist requires wallet broadcast (one confirmation)'
      );
    }
    if (priceUsd && !isWallet) {
      throw new Error(
        'create with a dollar price requires wallet broadcast (one confirmation)'
      );
    }

    // Variation sets, trait directories, and random drops always go through
    // the gateway — directory pins and CID liveness checks happen server-side.
    const needsGatewayCompose =
      (opts.images?.length ?? 0) > 0 ||
      Boolean(opts.variationsCid) ||
      Boolean(opts.referenceCid) ||
      Boolean(opts.randomAssignment);
    // Client-built action when cover is a local file *or* a pinned CID with
    // `mediaHash` — skip gateway FormData so the wallet prompt can follow
    // uploads immediately (album audio pins first, then one sign).
    // Bare `mediaCid` (e.g. fromPost) goes through the gateway so it can
    // hash the existing CID bytes.
    const canClientBuild =
      !needsGatewayCompose &&
      ((Boolean(opts.mediaCid?.trim()) && Boolean(opts.mediaHash?.trim())) ||
        hasLocalUpload(this._storage, opts.image, opts.mediaCid));

    let createAction: Record<string, unknown>;
    let createDeposit = relayOpts.depositYocto;
    let createTarget = this._scarcesContract;

    if (canClientBuild) {
      const { mediaCid, mediaHash } = await resolveScarceMedia(
        opts,
        this._storage
      );
      createAction = buildCreateCollectionAction({
        ...opts,
        ...(mediaCid ? { mediaCid } : {}),
        ...(mediaCid
          ? {
              mediaUrl: walletMediaUrl(
                mediaCid,
                this._storage,
                this._http.network
              ),
            }
          : {}),
        ...(mediaHash ? { mediaHash } : {}),
      }) as Record<string, unknown>;
    } else {
      const form = this._buildCreateForm(opts);
      if (batchAllowlist || priceUsd) {
        const prepared = await prepareComposeForm(
          this._http,
          SCARCES_VERBS.CREATE_COLLECTION,
          form
        );
        createAction = prepared.action as Record<string, unknown>;
        createTarget = prepared.target_account || this._scarcesContract;
        if (createDeposit === undefined) {
          const fromPrepared = (prepared as { deposit_yocto?: string })
            .deposit_yocto;
          if (typeof fromPrepared === 'string') createDeposit = fromPrepared;
        }
      } else {
        const result = await composeFormAndSign(
          this._http,
          this._getSession(),
          SCARCES_VERBS.CREATE_COLLECTION,
          form,
          'scarces.collections.create',
          relayOpts
        );
        return result.relay;
      }
    }

    const calls: Array<{
      action: Record<string, unknown>;
      targetContract: string;
      depositYocto?: string;
    }> = [
      {
        action: createAction,
        targetContract: createTarget,
        depositYocto: createDeposit,
      },
    ];

    if (priceUsd) {
      calls.push({
        action: buildUpdateCollectionPriceAction({
          collectionId: opts.collectionId,
          priceUsd,
          ...(opts.minNear?.trim() ? { minNear: opts.minNear.trim() } : {}),
        }) as Record<string, unknown>,
        targetContract: createTarget,
        depositYocto: ONE_YOCTO_NEAR,
      });
    }

    if (batchAllowlist) {
      const preparedAllowlist = await prepareCompose(
        this._http,
        SCARCES_VERBS.SET_ALLOWLIST,
        {
          collectionId: opts.collectionId,
          entries: allowlist,
        }
      );
      const allowlistTarget =
        preparedAllowlist.target_account || this._scarcesContract;
      if (allowlistTarget !== createTarget) {
        throw new Error('Create and allowlist must target the same contract');
      }
      calls.push({
        action: preparedAllowlist.action as Record<string, unknown>,
        targetContract: allowlistTarget,
        depositYocto: ONE_YOCTO_NEAR,
      });
    }

    if (calls.length === 1) {
      return signAndRelay(
        this._http,
        this._getSession(),
        createAction,
        createTarget,
        'scarces.collections.create',
        relayOpts
      );
    }

    if (typeof broadcast !== 'object' || broadcast.kind !== 'wallet') {
      throw new Error(
        'create with a dollar price or allowlist requires wallet broadcast (one confirmation)'
      );
    }

    return broadcastViaWalletBatch(calls, broadcast);
  }

  private _buildCreateForm(opts: CollectionOptions): FormData {
    const form = new FormData();
    form.append('collectionId', opts.collectionId);
    form.append('totalSupply', String(opts.totalSupply));
    form.append('title', opts.title);
    if (opts.priceNear) form.append('priceNear', opts.priceNear);
    if (opts.description) form.append('description', opts.description);
    if (opts.royalty) form.append('royalty', JSON.stringify(opts.royalty));
    if (opts.extra) form.append('extra', JSON.stringify(opts.extra));
    if (opts.startTime) form.append('startTime', opts.startTime);
    if (opts.endTime) form.append('endTime', opts.endTime);
    if (opts.expiresAtMs != null)
      form.append('expiresAtMs', String(opts.expiresAtMs));
    if (opts.appId) form.append('appId', opts.appId);
    if (opts.mintMode) form.append('mintMode', opts.mintMode);
    if (opts.maxPerWallet)
      form.append('maxPerWallet', String(opts.maxPerWallet));
    if (opts.renewable !== undefined)
      form.append('renewable', String(opts.renewable));
    if (opts.transferable !== undefined)
      form.append('transferable', String(opts.transferable));
    if (opts.burnable !== undefined)
      form.append('burnable', String(opts.burnable));
    if (opts.uncancellable !== undefined)
      form.append('uncancellable', String(opts.uncancellable));
    if (opts.maxRedeems != null)
      form.append('maxRedeems', String(opts.maxRedeems));
    if (opts.metadata) form.append('metadata', JSON.stringify(opts.metadata));
    if (opts.mediaCid) form.append('mediaCid', opts.mediaCid);
    if (opts.mediaHash) form.append('mediaHash', opts.mediaHash);
    if (opts.variationsCid) form.append('variationsCid', opts.variationsCid);
    if (opts.variationsExt) form.append('variationsExt', opts.variationsExt);
    if (opts.referenceCid) form.append('referenceCid', opts.referenceCid);
    if (opts.referenceExt) form.append('referenceExt', opts.referenceExt);
    if (opts.randomAssignment !== undefined)
      form.append('randomAssignment', String(opts.randomAssignment));
    if (opts.skipAutoMedia) form.append('skipAutoMedia', 'true');
    if (opts.creator) form.append('creator', JSON.stringify(opts.creator));
    if (opts.cardBg) form.append('cardBg', opts.cardBg);
    if (opts.cardFormat) form.append('cardFormat', opts.cardFormat);
    if (opts.cardPalette) form.append('cardPalette', opts.cardPalette);
    if (opts.cardFont) form.append('cardFont', opts.cardFont);
    if (opts.cardMarkColor) form.append('cardMarkColor', opts.cardMarkColor);
    if (opts.cardMarkShape) form.append('cardMarkShape', opts.cardMarkShape);
    if (opts.cardTitleAlign) form.append('cardTitleAlign', opts.cardTitleAlign);
    if (opts.cardPhotoCid) form.append('cardPhotoCid', opts.cardPhotoCid);
    if (opts.image) form.append('image', opts.image);
    for (const file of opts.images ?? []) {
      form.append('images', file);
    }
    return form;
  }

  /**
   * Pin a zipped variation set (art + optional traits) before creating the
   * drop. Archive files must be seat-named — `1.png` … `N.png` (and
   * `1.json` … `N.json` for traits). The gateway unpacks each archive and
   * pins it as one IPFS directory on the platform pinning account.
   *
   * ```ts
   * const set = await os.scarces.collections.uploadVariationSet({
   *   imagesZip, traitsZip,
   * });
   * await os.scarces.collections.create({
   *   collectionId: 'punks',
   *   totalSupply: set.variations.count,
   *   title: 'Punks',
   *   variationsCid: set.variations.cid,
   *   variationsExt: set.variations.ext,
   *   referenceCid: set.reference?.cid,
   *   randomAssignment: true,
   * });
   * ```
   */
  async uploadVariationSet(opts: {
    imagesZip: Blob | File;
    traitsZip?: Blob | File;
    signal?: AbortSignal;
  }): Promise<VariationSetUpload> {
    const form = new FormData();
    form.append('images', opts.imagesZip, 'images.zip');
    if (opts.traitsZip) form.append('traits', opts.traitsZip, 'traits.zip');
    return this._http.requestForm<VariationSetUpload>(
      'POST',
      '/compose/upload/variation-set',
      form,
      undefined,
      opts.signal
    );
  }

  /**
   * Start a server-side generative render — the 10k-scale path. Uploads only
   * the trait layer images plus a recipe (layer order, rarity weights,
   * supply); the gateway composites every piece natively and pins art +
   * trait JSON as IPFS directories. Returns immediately with a job to poll
   * via `generateVariationSetStatus`.
   *
   * ```ts
   * let job = await os.scarces.collections.generateVariationSet({
   *   supply: 10_000,
   *   layers: [
   *     { name: 'Background', traits: [{ name: 'Red', weight: 9, image: red }] },
   *     { name: 'Hat', noneWeight: 1, traits: [{ name: 'Crown', weight: 1, image: crown }] },
   *   ],
   * });
   * while (job.state !== 'done' && job.state !== 'failed') {
   *   await sleep(2_500);
   *   job = await os.scarces.collections.generateVariationSetStatus(job.jobId);
   * }
   * ```
   */
  async generateVariationSet(opts: {
    supply: number;
    layers: GenerativeLayerSpec[];
  }): Promise<GenerateSetJob> {
    const form = new FormData();
    let imageIndex = 0;
    const recipeLayers = opts.layers.map((layer) => ({
      name: layer.name,
      noneWeight: layer.noneWeight ?? 0,
      traits: layer.traits.map((trait) => {
        form.append('layerImages', trait.image, `trait-${imageIndex}.png`);
        return { name: trait.name, weight: trait.weight, image: imageIndex++ };
      }),
    }));
    form.append(
      'recipe',
      JSON.stringify({ supply: opts.supply, layers: recipeLayers })
    );

    const raw = await this._http.requestForm<RawGenerateJob>(
      'POST',
      '/compose/generate/variation-set',
      form
    );
    return mapGenerateJob(raw);
  }

  /** Poll a server-side render job started by `generateVariationSet`. */
  async generateVariationSetStatus(jobId: string): Promise<GenerateSetJob> {
    const raw = await this._http.get<RawGenerateJob>(
      `/compose/generate/variation-set/${encodeURIComponent(jobId)}`
    );
    return mapGenerateJob(raw);
  }

  /** Mint from an existing collection. */
  async mintFrom(
    collectionId: string,
    quantity = 1,
    receiverId?: string
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.MINT_FROM_COLLECTION,
      {
        collectionId,
        quantity,
        receiverId,
      },
      'scarces.mintFromCollection',
      this._relayOpts()
    );
  }

  /**
   * Purchase from a collection (pay priceNear per token).
   *
   * Attach `depositYocto` equal to `price × quantity` (wallet broadcast) —
   * session FunctionCall keys cannot pay value deposits, and the gateway
   * relayer only allows 0 / 1 yocto. `maxPricePerTokenNear` guards against a
   * price bump between quote and mint.
   */
  async purchaseFrom(
    collectionId: string,
    maxPricePerTokenNear: string,
    quantityOrOpts: number | { quantity?: number; depositYocto?: string } = 1
  ): Promise<RelayResponse> {
    const opts =
      typeof quantityOrOpts === 'number'
        ? { quantity: quantityOrOpts }
        : quantityOrOpts;
    const quantity = opts.quantity ?? 1;
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.PURCHASE_FROM_COLLECTION,
      {
        collectionId,
        quantity,
        maxPricePerTokenNear,
      },
      'scarces.purchaseFromCollection',
      this._relayOpts(
        opts.depositYocto !== undefined
          ? { depositYocto: opts.depositYocto }
          : undefined
      )
    );
  }

  /** Airdrop scarces from a collection to multiple receivers. */
  async airdrop(
    collectionId: string,
    receivers: string[]
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.AIRDROP_FROM_COLLECTION,
      {
        collectionId,
        receivers,
      },
      'scarces.airdropFromCollection',
      this._relayOpts()
    );
  }

  /** Pause minting on a collection. */
  async pause(collectionId: string): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.PAUSE_COLLECTION,
      {
        collectionId,
      },
      'scarces.pauseCollection',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Resume minting on a collection. */
  async resume(collectionId: string): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.RESUME_COLLECTION,
      {
        collectionId,
      },
      'scarces.resumeCollection',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Delete a collection (must be empty). */
  async delete(collectionId: string): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.DELETE_COLLECTION,
      {
        collectionId,
      },
      'scarces.deleteCollection',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Update the per-token price of a collection (creator only). */
  async updatePrice(
    collectionId: string,
    newPriceNear: string
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.UPDATE_COLLECTION_PRICE,
      {
        collectionId,
        newPriceNear,
      },
      'scarces.updateCollectionPrice',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Update collection start/end timestamps (ns). */
  async updateTiming(
    collectionId: string,
    opts: { startTime?: number; endTime?: number }
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.UPDATE_COLLECTION_TIMING,
      {
        collectionId,
        startTime: opts.startTime,
        endTime: opts.endTime,
      },
      'scarces.updateCollectionTiming',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Replace the collection allowlist with `entries`. */
  async setAllowlist(
    collectionId: string,
    entries: AllowlistEntry[]
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.SET_ALLOWLIST,
      {
        collectionId,
        entries,
      },
      'scarces.setAllowlist',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Remove specific accounts from the collection allowlist. */
  async removeFromAllowlist(
    collectionId: string,
    accounts: string[]
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.REMOVE_FROM_ALLOWLIST,
      {
        collectionId,
        accounts,
      },
      'scarces.removeFromAllowlist',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Add a door-staff redeemer for this collection (creator only). */
  async addRedeemer(
    collectionId: string,
    accountId: string
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.ADD_REDEEMER,
      {
        collectionId,
        accountId,
      },
      'scarces.addRedeemer',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Remove a door-staff redeemer from this collection (creator only). */
  async removeRedeemer(
    collectionId: string,
    accountId: string
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.REMOVE_REDEEMER,
      {
        collectionId,
        accountId,
      },
      'scarces.removeRedeemer',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Replace the door-staff redeemer roster (empty clears). */
  async setRedeemers(
    collectionId: string,
    accountIds: string[]
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.SET_REDEEMERS,
      {
        collectionId,
        accountIds,
      },
      'scarces.setRedeemers',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Set or clear the collection's freeform metadata blob. */
  async setMetadata(
    collectionId: string,
    metadata: string | null
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.SET_COLLECTION_METADATA,
      {
        collectionId,
        metadata,
      },
      'scarces.setCollectionMetadata',
      this._relayOpts({ confirmation: true })
    );
  }

  /**
   * Rain-day postpone: move the mint template's expiry (NEP-177 ms) so
   * tokens minted after a date change match renewed ones. Renewable
   * collections only.
   */
  async updateTemplateExpiry(
    collectionId: string,
    expiresAtMs: number,
    startsAtMs?: number
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.UPDATE_COLLECTION_TEMPLATE_EXPIRY,
      {
        collectionId,
        expiresAtMs,
        ...(startsAtMs != null ? { startsAtMs } : {}),
      },
      'scarces.updateCollectionTemplateExpiry',
      this._relayOpts({ confirmation: true })
    );
  }

  /**
   * One wallet confirmation: postpone, then move the sale close to
   * `saleEndTime` (ns). The timing action replaces both sale clocks, so
   * `saleStartTime` must be the current open (omit when there is none).
   * Two separate signs leave the second popup unopened.
   */
  async postponeWithSale(
    collectionId: string,
    opts: {
      expiresAtMs: number;
      startsAtMs?: number;
      saleStartTime?: number;
      saleEndTime: number;
    }
  ): Promise<RelayResponse> {
    const timing = {
      startTime: opts.saleStartTime,
      endTime: opts.saleEndTime,
    };
    const broadcast = this._getBroadcast?.();
    if (typeof broadcast !== 'object' || broadcast.kind !== 'wallet') {
      await this.updateTemplateExpiry(
        collectionId,
        opts.expiresAtMs,
        opts.startsAtMs
      );
      return this.updateTiming(collectionId, timing);
    }

    const [expiry, sale] = await Promise.all([
      prepareCompose(
        this._http,
        SCARCES_VERBS.UPDATE_COLLECTION_TEMPLATE_EXPIRY,
        {
          collectionId,
          expiresAtMs: opts.expiresAtMs,
          ...(opts.startsAtMs != null ? { startsAtMs: opts.startsAtMs } : {}),
        }
      ),
      prepareCompose(this._http, SCARCES_VERBS.UPDATE_COLLECTION_TIMING, {
        collectionId,
        ...timing,
      }),
    ]);
    const expiryTarget = expiry.target_account || this._scarcesContract;
    const saleTarget = sale.target_account || this._scarcesContract;
    if (expiryTarget !== saleTarget) {
      throw new Error('Postpone actions must target the same contract');
    }

    return broadcastViaWalletBatch(
      [
        {
          action: expiry.action,
          targetContract: expiryTarget,
          depositYocto: ONE_YOCTO_NEAR,
        },
        {
          action: sale.action,
          targetContract: saleTarget,
          depositYocto: ONE_YOCTO_NEAR,
        },
      ],
      // Two calls at the 300 TGas default would pass the per-tx prepaid cap.
      { ...broadcast, gas: POSTPONE_WITH_SALE_GAS_PER_CALL }
    );
  }

  /** Set or clear the per-app metadata for a collection (app owner). */
  async setAppMetadata(
    appId: string,
    collectionId: string,
    metadata: string | null
  ): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.SET_COLLECTION_APP_METADATA,
      { appId, collectionId, metadata },
      'scarces.setCollectionAppMetadata',
      this._relayOpts({ confirmation: true })
    );
  }

  /** Cancel a collection and fund per-token refunds until the claim window ends.
   *
   * Attach `depositYocto` = `refundPerToken × (minted − fullyRedeemed)` so the
   * refund pool is funded (wallet broadcast). Excess stays in the pool.
   */
  async cancel(
    collectionId: string,
    refundPerTokenNear: string,
    opts?: {
      refundDeadlineNs?: number;
      depositYocto?: string;
    }
  ): Promise<RelayResponse> {
    const depositYocto = opts?.depositYocto;
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.CANCEL_COLLECTION,
      {
        collectionId,
        refundPerTokenNear,
        refundDeadlineNs: opts?.refundDeadlineNs,
      },
      'scarces.cancelCollection',
      this._relayOpts(
        depositYocto !== undefined ? { depositYocto } : { confirmation: true }
      )
    );
  }

  /** After the refund window, reclaim unclaimed refund balances (creator). */
  async withdrawUnclaimedRefunds(collectionId: string): Promise<RelayResponse> {
    return composeAndSign(
      this._http,
      this._getSession(),
      SCARCES_VERBS.WITHDRAW_UNCLAIMED_REFUNDS,
      { collectionId },
      'scarces.withdrawUnclaimedRefunds',
      this._relayOpts({ confirmation: true })
    );
  }
}
