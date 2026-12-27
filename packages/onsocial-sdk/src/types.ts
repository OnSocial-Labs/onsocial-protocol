// ---------------------------------------------------------------------------
// OnSocial SDK — shared types
// ---------------------------------------------------------------------------

import type { ProfileKind } from './schema/v1.js';

/** NEAR network identifier. */
export type Network = 'mainnet' | 'testnet';

/** Gateway tier. */
export type Tier = 'free' | 'pro' | 'scale';

// ── SDK Configuration ──────────────────────────────────────────────────────

export interface OnSocialConfig {
  /** NEAR network (default: mainnet). */
  network?: Network;
  /** Gateway base URL override. Derived from network when omitted. */
  gatewayUrl?: string;
  /** OnAPI key for gateway auth (sent as X-API-Key). */
  apiKey?: string;
  /**
   * Actor ID for API-key auth — the end-user account that owns the data.
   *
   * When set, the SDK injects `actor_id` into every compose/relay POST body
   * so the gateway writes data under this account's namespace instead of the
   * API-key owner's. Only effective with API-key auth.
   */
  actorId?: string;
  /**
   * Default app namespace for notifications.
   *
   * When set, all notification calls use this appId unless overridden per-call.
   * Defaults to `'default'` if omitted.
   */
  appId?: string;
  /** Custom fetch implementation (default: globalThis.fetch). */
  fetch?: typeof globalThis.fetch;
  /**
   * Optional signer for deposit-funded operations on `os.storageAccount`
   * (`deposit`, `fundPlatform`, `fundGroupPool`, `fundSharedPool`). Without
   * a signer those methods throw `SignerRequiredError` carrying a
   * wallet-ready payload the caller can hand to any wallet adapter.
   *
   * The shape is intentionally minimal so any wallet (MyNearWallet, Meteor,
   * Sender, HERE, near-api-js KeyPair) can implement it without a hard
   * dependency on `@onsocial/sdk`.
   */
  signer?: import('./modules/storage-account.js').TransactionSigner;
  /**
   * Storage provider for media uploads. Accepts:
   *   • `undefined` (default) — uploads go via `/storage/upload` on the gateway.
   *   • `{ provider: 'gateway' }` — same as default, explicit.
   *   • `{ provider: 'lighthouse', apiKey }` — direct upload to Lighthouse,
   *     bypassing the OnAPI gateway. Partner-billed.
   *   • `{ provider: 'custom', impl }` — any object implementing StorageProvider.
   *   • An inline StorageProvider instance.
   *
   * See `@onsocial/sdk/storage` for the provider interface.
   */
  storage?:
    | { provider: 'gateway' }
    | { provider: 'lighthouse'; apiKey: string }
    | { provider: 'custom'; impl: unknown }
    | unknown;
  /**
   * Advanced broadcast override for `os.execute()` and other write paths.
   * Leave unset for the canonical OnSocial path: SDK signs a NEP-366
   * `SignedDelegateAction`, posts it to the authenticated gateway
   * `/relay/delegate` endpoint, and the gateway forwards it to the private
   * relayer.
   *
   * The gateway relayer is for 0-deposit calls and 1 yoctoNEAR confirmation
   * calls. Use wallet broadcast for storage top-ups, direct value deposits,
   * and admin flows that must be paid or confirmed by the user's wallet.
   *
   * Direct relayer and wallet broadcasts are for self-hosted, diagnostics, or
   * explicit wallet-paid/admin flows. They are not the normal OnAPI path.
   */
  defaultBroadcast?: BroadcastTarget;
  /**
   * Optional override for the finality block-height lookup used when signing
   * NEP-366 delegate actions. Defaults to GET `${gatewayUrl}/relay/latest-block`.
   * Provide a function (e.g. one that hits a public NEAR RPC's `block`
   * method) when running fully self-hosted with no OnSocial gateway.
   */
  latestBlockHeightProvider?: () => Promise<bigint | number | string>;
  /**
   * Optional override for syncing the session access-key nonce before a
   * delegate nonce retry. Defaults to NEAR RPC `view_access_key`.
   */
  accessKeyNonceProvider?: (
    accountId: string,
    publicKey: string
  ) => Promise<number>;
  /**
   * DM device-read overrides. Unset keeps the public RPC list.
   * Callers that have an OnSocial RPC pass that URL first.
   */
  dm?: import('./modules/dm/module.js').DmModuleOptions;
}

// ── Auth ────────────────────────────────────────────────────────────────────

export interface LoginRequest {
  accountId: string;
  message: string;
  signature: string;
  publicKey: string;
}

export interface LoginResponse {
  token: string;
  expiresIn: string;
  tier: Tier;
  rateLimit: number;
}

export interface AppSessionResponse extends LoginResponse {
  accountId: string;
  appId: string;
  /**
   * App-scoped refresh JWT from the JSON body (never a cookie). Stored on
   * the dapp origin so graph reads continue after the 15-minute access TTL.
   */
  refreshToken?: string;
  /** True when completeAppHandoff attached the dapp-held session key. */
  sessionAttached?: boolean;
}

export interface AuthInfo {
  accountId: string;
  tier: Tier;
  rateLimit: number;
  /** Present when this JWT was issued for a community dapp handoff. */
  appId?: string;
}

// ── Relay / Compose ─────────────────────────────────────────────────────────

/**
 * Wallet-broadcast signer — for `BroadcastTarget` `kind: 'wallet'`. Builds a
 * regular NEAR `SignedTransaction` with the wallet's account as signer (so the
 * **user pays gas**, no relayer involved). The signature shape is
 * `signAndSendTransaction({ receiverId, actions })`
 * so any wallet adapter can satisfy it without an extra adapter layer.
 *
 * Implementations should:
 *   • sign + broadcast the transaction with the user's wallet,
 *   • return at least `{ txHash }` if a hash is available (any other fields
 *     are passed through into the resulting `RelayResponse.raw`).
 */
export type WalletBroadcastSigner = (req: {
  receiverId: string;
  actions: Array<{
    type: 'FunctionCall';
    methodName: string;
    args: Record<string, unknown>;
    gas: string;
    deposit: string;
  }>;
}) => Promise<{
  txHash?: string;
  transaction?: { hash?: string };
  [k: string]: unknown;
}>;

/**
 * Signs a NEP-366 delegate with the wallet's FullAccess key and returns the
 * base64 `SignedDelegateAction`. The SDK submits that blob to the relayer.
 * Leave unset when the wallet cannot sign a delegate.
 */
export type WalletDelegateSigner = (req: {
  receiverId: string;
  actions: Array<{
    type: 'FunctionCall';
    methodName: string;
    args: Record<string, unknown>;
    gas: string;
    deposit: string;
  }>;
}) => Promise<{
  signedDelegate: string;
}>;

/**
 * Advanced broadcast target for a write.
 *
 * Normal OnSocial apps should leave this unset. The SDK then uses `'gateway'`:
 * it signs a NEP-366 `SignedDelegateAction`, POSTs it to
 * `${gatewayUrl}/relay/delegate` with gateway auth, and the gateway forwards it
 * to the private relayer.
 *
 *   • `'gateway'` (default) — canonical OnAPI path. Authenticated, metered,
 *     indexed, and billed by the OnSocial gateway. Supports 0-deposit calls
 *     plus 1 yoctoNEAR confirmation deposits when the delegate signer can
 *     attach deposits.
 *
 *   • `{ kind: 'relayer', url, apiKey?, headers? }` — advanced/self-hosted
 *     mode. POST the same payload directly to a NEP-366-compatible relayer
 *     endpoint. The signed delegate bytes are standard NEP-366; only the
 *     transport changes. `apiKey` is sent as `X-Api-Key`; `headers` are merged
 *     after.
 *
 *   • `{ kind: 'wallet', signer, gas?, deposit? }` — explicit wallet-paid
 *     fallback/admin mode. The action is wrapped as a contract FunctionCall
 *     (`execute` by default, or `execute_admin` for admin modules) and handed
 *     to the wallet. The user pays gas and no relayer/session is involved.
 *     Use this for storage top-ups and attached NEAR value transfers.
 *
 * Set per-call via `ExecuteOptions.broadcast` or globally via
 * `OnSocialConfig.defaultBroadcast`.
 */
export type BroadcastTarget =
  | 'gateway'
  | {
      kind: 'relayer';
      /** Absolute URL of the upstream relayer's `/execute_delegate` endpoint. */
      url: string;
      /** Optional `X-Api-Key` for the upstream relayer. */
      apiKey?: string;
      /** Extra request headers (merged after `X-Api-Key`). */
      headers?: Record<string, string>;
    }
  | {
      kind: 'wallet';
      /** User-pays signer; see `WalletBroadcastSigner`. */
      signer: WalletBroadcastSigner;
      /** Override gas (yoctoGas, default 300 TGas). */
      gas?: bigint | string;
      /** Override attached deposit (yoctoNEAR, default 0). */
      deposit?: bigint | string;
    };

export interface RelayResponse {
  /** Present when the backend returns a transaction or receipt hash. */
  txHash?: string;
  /** Present on normalized successful write responses that do not include a txHash. */
  ok?: boolean;
  /** Raw backend payload when no canonical txHash field was available. */
  raw?: unknown;
  [key: string]: unknown;
}

export interface PrepareResponse {
  action: Record<string, unknown>;
  target_account: string;
  [key: string]: unknown;
}

export interface UploadResult {
  cid: string;
  url: string;
  size: number;
  hash: string;
}

// ── Social ──────────────────────────────────────────────────────────────────

export interface EntryView {
  requested_key: string;
  full_key: string;
  value?: unknown;
  block_height?: string;
  deleted: boolean;
  corrupted: boolean;
}

export interface KeyEntry {
  key: string;
  block_height: string;
  value?: unknown;
}

export interface ListKeysOptions {
  prefix: string;
  fromKey?: string;
  limit?: number;
  withValues?: boolean;
}

export interface ProfileData {
  name?: string;
  /**
   * Page / face bio (`profile/bio`). Short line shown on the portfolio face.
   * Longer About copy belongs in `about` (`profile/about`).
   */
  bio?: string;
  /**
   * About continuation (`profile/about`) — More for About under the film.
   * Pass `null` to clear. Independent of `bio`.
   */
  about?: string | null;
  /**
   * Quiet About lead above the print (`profile/lead`).
   * Short plain line — not an in-body heading. Pass `null` to clear.
   */
  lead?: string | null;
  /**
   * More for About essay alignment (`profile/aboutAlign`).
   * `left` (default) | `center` | `justify`. Pass `null` to clear → left.
   */
  aboutAlign?: 'left' | 'center' | 'justify' | null;
  /**
   * Coarse public “based in” label (city / region). Not GPS.
   * Prefer post `places[]` for event/venue tags.
   */
  location?: string | null;
  /**
   * User-curated org line (`profile/industry`). Shown next to the org mark.
   * Pass `null` to clear. Ignored when kind is not `org`.
   */
  industry?: string | null;
  /**
   * Optional face kind on the same `profile/` object (`profile/kind`).
   * Omit / `person` is an individual. Pass `null` to clear.
   */
  kind?: ProfileKind | null;
  /**
   * Profile avatar. Accepts a CID/URL string, OR a `File`/`Blob` which the
   * SDK uploads to IPFS via the gateway and replaces with `ipfs://<cid>`
   * before writing to the contract. Pass `null` to clear.
   */
  avatar?: string | Blob | File | null;
  /**
   * Profile banner / cover image. Same semantics as `avatar` — accepts a
   * URL/CID string or a `File`/`Blob` (auto-uploaded by `os.profiles.update`).
   * Pass `null` to clear the stored banner.
   */
  banner?: string | Blob | File | null;
  links?: Record<string, string>;
  /** Freeform tags for third-party apps; OnSocial prefers bio-derived tokens. */
  tags?: string[];
  /**
   * About gallery (`profile/photos`). Up to 3 `ipfs://` / URL strings.
   * Pass `null` or `[]` to clear.
   */
  photos?: string[] | null;
  /** Lowercase hashtags from bio/about (`#near` → `near`). Written when either updates. */
  hashtags?: string[];
  /** Lowercase tickers from bio/about (`$SOCIAL` → `social`). Written when either updates. */
  tickers?: string[];
  /** Account ids from bio/about (`@alice.near`). Written when either updates. */
  mentions?: string[];
  /**
   * Custom profile fields are written under `profile/<key>`. File-like values
   * are uploaded by `os.profiles.update` and replaced with `ipfs://<cid>`.
   */
  [key: string]: unknown;
}

export interface PostData {
  text: string;
  /**
   * Existing media refs. Accepts:
   *   • `string` — a pre-resolved URL or `ipfs://<cid>` convenience.
   *   • `MediaRef` — a fully-populated `{ cid, mime, size?, width?, height?, ... }`.
   * `files` (below) produce MediaRef entries and are merged into this array.
   */
  media?: Array<string | import('./schema/v1.js').MediaRef>;
  /**
   * Files or Blobs to auto-upload via the configured StorageProvider. Each
   * upload produces a `MediaRef` ({cid, mime, size}) which is appended to
   * `media[]`. Works with any provider — gateway, direct Lighthouse, or a
   * custom implementation — so contract-direct devs can use this path too.
   * Removed from the stored post body.
   */
  files?: Array<Blob | File>;
  /**
   * Single-file attachment. The SDK uploads it to IPFS via the configured
   * StorageProvider and prepends `ipfs://<cid>` to `media[]`. Prefer
   * `files: [...]` for new code.
   */
  image?: Blob | File;
  tags?: string[];
  access?: 'public' | 'private' | 'group';
  [key: string]: unknown;
}

export interface ReactionData {
  type: string;
  [key: string]: unknown;
}

export interface PostRef {
  author: string;
  postId: string;
}

export interface GroupPostRef {
  author: string;
  groupId: string;
  postId: string;
}

export interface SaveRecord {
  contentPath: string;
  v: number;
  timestamp: number;
  folder?: string;
  note?: string;
  [key: string]: unknown;
}

export interface EndorsementRecord {
  target: string;
  v: number;
  since: number;
  topic?: string;
  note?: string;
  expiresAt?: number;
  [key: string]: unknown;
}

export interface AttestationRecord {
  claimId: string;
  type: string;
  subject: string;
  v: number;
  issuedAt: number;
  scope?: string;
  expiresAt?: number;
  evidence?: Array<Record<string, unknown>>;
  metadata?: Record<string, unknown>;
  signature?: {
    alg: string;
    sig: string;
    signer?: string;
  };
  x?: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}

// ── Scarces (NFTs) ──────────────────────────────────────────────────────────

export interface MintOptions {
  title: string;
  description?: string;
  /** Optional file — uploaded by gateway (counts against tier quota). */
  image?: Blob | File;
  /** Pre-uploaded IPFS CID — bypasses gateway upload (BYO storage). */
  mediaCid?: string;
  /** Fetchable NEP-177 `media` URL. When set, this is stored instead of `ipfs://`. */
  mediaUrl?: string;
  /** NEP-177 `media_hash` (raw sha256 of the media bytes, base64). Required with `mediaCid`; upload flows compute it automatically. */
  mediaHash?: string;
  copies?: number;
  collectionId?: string;
  royalty?: Record<string, number>;
  extra?: Record<string, unknown>;
  appId?: string;
  receiverId?: string;
  /**
   * Skip the gateway's auto-generated branded text-card image when no
   * media is supplied. Default: false (auto-card is generated and uploaded
   * so wallets render an actual image instead of an empty placeholder).
   */
  skipAutoMedia?: boolean;
  /**
   * Author profile rendered onto the auto-generated text card (avatar +
   * display name + @handle). When omitted, the gateway falls back to the
   * caller's accountId so author attribution is always present.
   */
  creator?: {
    accountId: string;
    displayName?: string;
  };
  /**
   * Auto-card background theme key (e.g. 'midnight', 'paper', 'mist',
   * 'aurora', 'mono', 'sand'). Unknown values fall back to the default.
   * Ignored when `image` or `mediaCid` is supplied.
   */
  cardBg?: string;
  /** Locked curated layout: thought, poster, letter, receipt, or proof. */
  cardFormat?:
    | 'thought'
    | 'poster'
    | 'letter'
    | 'journal'
    | 'mono'
    | 'receipt'
    | 'proof';
  /** Curated finish selected for `cardFormat`. */
  cardPalette?: string;
  /**
   * Auto-card typography key ('quote', 'statement', 'mono'). Unknown
   * values fall back to the default. Ignored when `image` or `mediaCid`
   * is supplied.
   */
  cardFont?: string;
  /**
   * Lock the per-account author mark to a named palette colour.
   * One of: violet, green, orange, pink, cyan, amber, purple, emerald,
   * rose, blue, lime, tangerine. Default: deterministic per-account hash.
   */
  cardMarkColor?: string;
  /** Author-mark shape: 'rule' (default), 'dot', 'square', or 'bar'. */
  cardMarkShape?: string;
  /** Title alignment on the auto-card: 'left' (default) or 'center'. */
  cardTitleAlign?: string;
  /**
   * Optional photo CID rendered as a small inset chip in the bottom-
   * right corner of the auto-generated text-card. Use this when minting
   * a text-card variant for a post that has its own image — the photo
   * survives as a chip without being composited under the type. The
   * gateway resolves the CID to a stable public URL.
   */
  cardPhotoCid?: string;
}

export interface MintResponse extends RelayResponse {
  media?: UploadResult;
  metadata?: { cid: string; url: string; size: number };
}

export interface CollectionOptions {
  collectionId: string;
  totalSupply: number;
  title: string;
  /** Optional file — uploaded by gateway (counts against tier quota). */
  image?: Blob | File;
  /**
   * Variation set — exactly one image per token (`images.length ===
   * totalSupply`). The gateway pins them as a single IPFS directory and each
   * minted token resolves its own art by seat number. Mutually exclusive
   * with `image` / `mediaCid`.
   */
  images?: (Blob | File)[];
  /**
   * Variation set, BYO storage: pre-pinned IPFS directory CID whose files
   * are named `1.<ext>` … `<totalSupply>.<ext>` (large / generative sets).
   */
  variationsCid?: string;
  /** File extension inside the `variationsCid` directory (default `png`). */
  variationsExt?: string;
  /**
   * Per-token trait metadata, BYO storage: pre-pinned IPFS directory CID
   * whose files are named `1.json` … `<totalSupply>.json` (OpenSea-style
   * `attributes`). Templated into NEP-177 `reference` by seat number.
   */
  referenceCid?: string;
  /** File extension inside the `referenceCid` directory (default `json`). */
  referenceExt?: string;
  /**
   * Random seat assignment: each mint draws a uniformly random unminted
   * piece so rare variations cannot be sniped. Requires a variation set or
   * `referenceCid`.
   */
  randomAssignment?: boolean;
  /** Pre-uploaded IPFS CID — bypasses gateway upload (BYO storage). */
  mediaCid?: string;
  /** Fetchable NEP-177 `media` URL. When set, this is stored instead of `ipfs://`. */
  mediaUrl?: string;
  /** NEP-177 `media_hash` (raw sha256 of the media bytes, base64). Required with `mediaCid`; upload flows compute it automatically. */
  mediaHash?: string;
  /** Collection-level metadata blob (e.g. `{ series: { id, title } }`). */
  metadata?: Record<string, unknown>;
  priceNear?: string;
  /**
   * Dollar sticker, for example `50` or `12.50`. Settled in NEAR at purchase.
   * Create stores it with `update_collection_price` in the same wallet
   * confirmation — `create_collection` itself only carries a NEAR price.
   */
  priceUsd?: string;
  /** Least NEAR the creator will accept when the sticker is in dollars. */
  minNear?: string;
  description?: string;
  royalty?: Record<string, number>;
  extra?: Record<string, unknown>;
  startTime?: string;
  endTime?: string;
  /**
   * Absolute access end for every minted edition (NEP-177 `expires_at`,
   * milliseconds since epoch). Same timestamp on all seats — not relative
   * to mint time.
   */
  expiresAtMs?: number;
  appId?: string;
  mintMode?: string;
  maxPerWallet?: number;
  /** Max tokens per purchase call (1–10). Default: 10 (MAX_BATCH_MINT). */
  maxPerPurchase?: number;
  renewable?: boolean;
  transferable?: boolean;
  /** Holder can destroy. Omitted → false on the contract. */
  burnable?: boolean;
  /**
   * Creator cannot cancel this drop. Omitted → cancellable.
   * Cancelling a cancellable drop still lets the creator choose a refund, including 0.
   */
  uncancellable?: boolean;
  /** Max times each token may be redeemed (music / pass-style drops). */
  maxRedeems?: number;
  /**
   * Skip gateway auto text-card when no cover media is supplied.
   * Default: false (text Drops get a permanent Letter/Thought PNG cover).
   */
  skipAutoMedia?: boolean;
  /** Author profile rendered on the auto-generated cover card. */
  creator?: {
    accountId: string;
    displayName?: string;
  };
  /** Auto-card background theme key. */
  cardBg?: string;
  /** Locked curated layout: thought, poster, letter, receipt, or proof. */
  cardFormat?:
    | 'thought'
    | 'poster'
    | 'letter'
    | 'journal'
    | 'mono'
    | 'receipt'
    | 'proof';
  /** Curated finish selected for `cardFormat`. */
  cardPalette?: string;
  /** Auto-card typography key. */
  cardFont?: string;
  /** Lock the author-mark colour (named palette colour). */
  cardMarkColor?: string;
  /** Author-mark shape: 'rule' | 'dot' | 'square' | 'bar'. */
  cardMarkShape?: string;
  /** Title alignment on the auto-card: 'left' | 'center'. */
  cardTitleAlign?: string;
  /** Photo CID embedded in Receipt / Proof card layouts. */
  cardPhotoCid?: string;
}

/** One pinned IPFS directory of seat-named files (`1.<ext>` … `N.<ext>`). */
export interface VariationSetDir {
  cid: string;
  count: number;
  ext: string;
  /** Gateway URL template with the `{seat_number}` placeholder. */
  url_template: string;
}

/**
 * Result of `scarces.collections.uploadVariationSet` — directory CIDs ready
 * to pass to `collections.create` as `variationsCid` / `referenceCid`.
 */
export interface VariationSetUpload {
  variations: VariationSetDir;
  reference?: VariationSetDir;
}

/** One weighted trait image in a generative layer (server-side rendering). */
export interface GenerativeTraitSpec {
  name: string;
  /** Relative rarity weight (>= 0). Higher = more common. */
  weight: number;
  image: Blob | File;
}

export interface GenerativeLayerSpec {
  name: string;
  /** Weight for skipping this layer entirely (default 0 = always present). */
  noneWeight?: number;
  traits: GenerativeTraitSpec[];
}

export type GenerateSetJobState =
  | 'queued'
  | 'rendering'
  | 'pinning'
  | 'done'
  | 'failed';

/**
 * A server-side generative render job. Poll with
 * `scarces.collections.generateVariationSetStatus` until `state` is `done`
 * (result carries the pinned CIDs) or `failed`.
 */
export interface GenerateSetJob {
  jobId: string;
  state: GenerateSetJobState;
  progress: { done: number; total: number };
  result?: VariationSetUpload;
  error?: string;
}

export interface ListingOptions {
  tokenId: string;
  /** NEAR ask. Omitted when `priceUsd` is the sticker. */
  priceNear?: string;
  /** Dollar sticker, for example `50` or `12.50`. Settled in NEAR at purchase. */
  priceUsd?: string;
  /** Least NEAR the seller will accept when the sticker is in dollars. */
  minNear?: string;
  expiresAt?: string;
}

export interface AuctionOptions {
  tokenId: string;
  reservePriceNear: string;
  minBidIncrementNear: string;
  /** Absolute end time (ns since epoch), when set. */
  expiresAt?: string;
  /**
   * Relative duration in nanoseconds. When set without `expiresAt`, the
   * auction clock starts on the first qualifying bid.
   */
  auctionDurationNs?: number;
  /** Extend end time when bids land near expiry (ns). */
  antiSnipeExtensionNs?: number;
  buyNowPriceNear?: string;
}

export interface LazyListingOptions {
  title: string;
  priceNear: string;
  image?: Blob | File;
  mediaCid?: string;
  /** Fetchable NEP-177 `media` URL. When set, this is stored instead of `ipfs://`. */
  mediaUrl?: string;
  /** NEP-177 `media_hash` (raw sha256 of the media bytes, base64). Required with `mediaCid`; upload flows compute it automatically. */
  mediaHash?: string;
  description?: string;
  /** Edition size (1–100). Each purchase mints one copy until sold out. */
  copies?: number;
  /** Max editions per purchase call (1–10). Default: 1 (social). */
  maxPerPurchase?: number;
  royalty?: Record<string, number>;
  extra?: Record<string, unknown>;
  appId?: string;
  transferable?: boolean;
  /** Holder can destroy. Omitted → false on the contract. */
  burnable?: boolean;
  expiresAt?: string;
  /**
   * Skip the gateway's auto-generated branded text-card image when no
   * media is supplied. Default: false.
   */
  skipAutoMedia?: boolean;
  /** Author profile rendered on the auto-generated card. */
  creator?: {
    accountId: string;
    displayName?: string;
  };
  /** Auto-card background theme key. */
  cardBg?: string;
  /** Locked curated layout: thought, poster, letter, receipt, or proof. */
  cardFormat?:
    | 'thought'
    | 'poster'
    | 'letter'
    | 'journal'
    | 'mono'
    | 'receipt'
    | 'proof';
  /** Curated finish selected for `cardFormat`. */
  cardPalette?: string;
  /** Auto-card typography key. */
  cardFont?: string;
  /** Lock the author-mark colour (named palette colour). */
  cardMarkColor?: string;
  /** Author-mark shape: 'rule' | 'dot' | 'square' | 'bar'. */
  cardMarkShape?: string;
  /** Title alignment: 'left' | 'center'. */
  cardTitleAlign?: string;
  /** Optional photo CID rendered as an inset chip on the auto-card. */
  cardPhotoCid?: string;
}

export interface OfferOptions {
  tokenId: string;
  amountNear: string;
  expiresAt?: string;
}

export interface CollectionOfferOptions {
  collectionId: string;
  amountNear: string;
  expiresAt?: string;
}

// ── Rewards ─────────────────────────────────────────────────────────────────

export interface CreditRequest {
  accountId: string;
  amount?: string;
  source?: string;
  appId?: string;
}

export type CreditResponse = RelayResponse;

export interface ClaimResponse extends RelayResponse {
  claimed?: string;
}

export interface RewardBalance {
  claimable: string;
  totalEarned: string;
  totalClaimed: string;
  [key: string]: unknown;
}

// ── Query (GraphQL) ─────────────────────────────────────────────────────────

export interface GraphQLRequest {
  query: string;
  variables?: Record<string, unknown>;
  operationName?: string;
}

export interface GraphQLResponse<T = unknown> {
  data?: T;
  errors?: Array<{ message: string; [key: string]: unknown }>;
}

export interface QueryLimits {
  tier: Tier;
  limits: {
    maxDepth: number;
    maxComplexity: number;
    maxRowLimit: number;
    allowAggregations: boolean;
  };
}

// ── Storage ─────────────────────────────────────────────────────────────────

export interface StorageUploadResponse {
  cid: string;
  mime: string;
  size: number;
}

// ── Errors ──────────────────────────────────────────────────────────────────

export interface ApiError {
  /**
   * A limiter rejection is a string. A broadcast failure keeps the JSON-RPC
   * error object and puts `retryAfter` beside it.
   */
  error: string | { code?: number; message?: string; data?: unknown };
  /** Machine-readable gateway code when present (e.g. MUTED, BLOCKED). */
  code?: string;
  details?: string;
  tier?: Tier;
  limit?: number;
  retryAfter?: number;
}

// ── Groups ──────────────────────────────────────────────────────────────────

export interface GroupMemberData {
  role?: string;
  permissions?: number;
  joined_at?: string;
  [key: string]: unknown;
}

export interface GroupStats {
  /** On-chain counter from `get_group_stats`. */
  total_members?: number;
  total_join_requests?: number;
  /** Legacy alias — prefer `total_members`. */
  member_count?: number;
  proposal_count?: number;
  [key: string]: unknown;
}

export interface JoinRequest {
  status: 'pending' | 'approved' | 'rejected';
  requested_at: string;
  requester_id: string;
  approved_at?: string;
  approved_by?: string;
  granted_permissions?: number;
  [key: string]: unknown;
}

// ── Governance ──────────────────────────────────────────────────────────────

export type ProposalStatus =
  | 'active'
  | 'executed'
  | 'executed_skipped'
  | 'rejected'
  | 'cancelled';

export interface VotingConfig {
  participation_quorum_bps: number;
  majority_threshold_bps: number;
  voting_period: string;
}

export interface Proposal {
  id: string;
  sequence_number: number;
  title: string;
  description: string;
  type: string;
  proposer: string;
  target?: string;
  data: Record<string, unknown>;
  created_at: string;
  status: ProposalStatus;
  voting_config: VotingConfig;
  locked_deposit?: string;
  [key: string]: unknown;
}

export interface ProposalTally {
  yes_votes: number;
  total_votes: number;
  created_at: string;
  locked_member_count: number;
}

export interface Vote {
  voter: string;
  approve: boolean;
  timestamp: string;
}

export interface ListProposalsOptions {
  fromSequence?: number;
  limit?: number;
}

export interface ProposalCreateOptions {
  autoVote?: boolean;
  description?: string;
}

export interface CustomProposalInput {
  title: string;
  description?: string;
  customData?: Record<string, unknown>;
}

export interface TransferOwnershipProposalOptions
  extends ProposalCreateOptions {
  removeOldOwner?: boolean;
}

// ── Permissions ─────────────────────────────────────────────────────────────

export type PermissionLevel = 0 | 1 | 2 | 3 | 4;

/**
 * Live grant row from `list_grants` / `GET /data/grants`.
 *
 * `key` is the exact `fromKey` pagination cursor for the next page.
 * U64 fields (`expires_at`, `byte_cap`, `bytes_used`) are decimal strings
 * (or null), never JS numbers.
 */
export interface GrantView {
  key: string;
  grantee: string | null;
  public_key: string | null;
  path: string;
  level: PermissionLevel;
  expires_at: string;
  byte_cap?: string | null;
  bytes_used?: string | null;
}

// ── On-chain Storage ────────────────────────────────────────────────────────

export interface AccountSharedStorage {
  max_bytes: number;
  used_bytes: number;
  pool_id: string;
}

export interface OnChainStorageBalance {
  balance: string;
  used_bytes: number;
  shared_storage?: AccountSharedStorage;
  group_pool_used_bytes: number;
  platform_pool_used_bytes: number;
  platform_sponsored: boolean;
  platform_first_write_ns?: number;
  platform_allowance: number;
  platform_last_refill_ns: number;
  locked_balance: string;
}

export interface PlatformPoolInfo {
  storage_balance: string;
  total_bytes: number;
  used_bytes: number;
  shared_bytes: number;
  available_bytes: number;
}

export interface PlatformAllowanceInfo {
  current_allowance: number;
  first_write_ns: number | null;
  is_platform_sponsored: boolean;
  config: {
    onboarding_bytes: number;
    daily_refill_bytes: number;
    max_allowance_bytes: number;
  };
}

// ── Contract Info ───────────────────────────────────────────────────────────

export type ContractStatus = 'Genesis' | 'Live' | 'ReadOnly';

export interface GovernanceConfig {
  max_key_length: number;
  max_path_depth: number;
  max_batch_size: number;
  max_value_bytes: number;
  platform_onboarding_bytes: number;
  platform_daily_refill_bytes: number;
  platform_allowance_max_bytes: number;
}

export interface ContractInfo {
  manager: string;
  version: string;
  status: ContractStatus;
  config: GovernanceConfig;
}

// ── Pages ───────────────────────────────────────────────────────────────────

/** Sections that can appear on a user's page. */
export type PageSection =
  | 'profile'
  | 'links'
  | 'support'
  | 'posts'
  | 'events'
  | 'store'
  | 'created'
  | 'collectibles'
  | 'badges'
  | 'groups';

/** Theme customisation stored in `page/main`. */
export interface PageTheme {
  primary?: string;
  background?: string;
  text?: string;
  accent?: string;
  /** Per-mood ink hue (0–359) — preserved when switching moods. */
  moodTints?: Record<string, number>;
}

/** Active mood broadcast stored in `page/main.mood`. */
export interface PageMoodConfig {
  id?: string;
  since?: number;
  note?: string;
}

/** Premium mood unlock receipts stored in `page/main.moodUnlocks`. */
export interface PageMoodUnlockRecord {
  since: number;
  /** Boost credits or future spend tx hash. */
  purchaseTxHash?: string;
}

export type PageMoodUnlocks = Record<string, PageMoodUnlockRecord>;

/** Which profile field drives the top hero on the page face. */
export type PageHeroSource = 'banner' | 'avatar' | 'none';

/** Visual layout options stored in `page/main.face`. */
export interface PageFaceConfig {
  avatarMode?: 'standard' | 'cover';
  /** Profile field for the top hero. Defaults from `avatarMode` when unset. */
  heroSource?: PageHeroSource;
  /** One audio drop pinned on the portfolio. */
  songId?: string;
  /**
   * Track that plays first, counting from 0. Omitted starts at the first track.
   * Only stored when it is later than the first.
   */
  songStart?: number;
  /** One book or issue pinned on the portfolio. */
  bookId?: string;
}

/** Page configuration stored at `{account}/page/main`. */
export interface PageConfig {
  /** Template identifier — e.g. "minimal", "creator", "business". */
  template?: string;
  /** Color theme overrides. */
  theme?: PageTheme;
  /** Visual layout options. */
  face?: PageFaceConfig;
  /** Ordered list of visible Launch chapters (omit to hide). */
  sections?: PageSection[];
  /**
   * Featured peek ids per chapter (max 3) — post ids, guild ids, token ids,
   * store `drop:`/`listing:` keys, collectibles token ids.
   * Missing / unknown ids are ignored; remaining peeks fill after pins.
   */
  sectionPins?: Partial<Record<PageSection, string[]>>;
  /**
   * Optional names for profile link keys (`website`, `site_2`, `x`, …).
   */
  linkNotes?: Record<string, string>;
  /**
   * Optional quiet lines for website keys (`website`, `site_2`, …).
   * Same length cap as {@link PageConfig.linkNotes}.
   */
  linkLines?: Record<string, string>;
  /**
   * Optional photos for website keys (`website`, `site_2`, …).
   * An `ipfs://` ref or https URL. Omitted keys stay the globe.
   */
  linkImages?: Record<string, string>;
  /** Custom tagline (overrides bio on page). */
  tagline?: string;
  /** Active mood — id, timestamp, optional note. */
  mood?: PageMoodConfig;
  /** Premium mood unlock receipts — keyed by mood id. */
  moodUnlocks?: PageMoodUnlocks;
}

/** Aggregated page data returned by the gateway `/data/page` endpoint. */
export interface PageData {
  accountId: string;
  activated?: boolean;
  profile: {
    name?: string;
    bio?: string;
    avatar?: string;
    links?: Array<{ label: string; url: string }>;
    tags?: string[];
  };
  config: PageConfig;
  stats: {
    standingCount?: number;
    postCount?: number;
    badgeCount?: number;
    groupCount?: number;
  };
  recentPosts?: Array<{
    id: string;
    text: string;
    createdAt: string;
  }>;
  badges?: Array<{
    name: string;
    value: unknown;
  }>;
}
