// ---------------------------------------------------------------------------
// OnSocial SDK — HTTP client core
// ---------------------------------------------------------------------------

import type { ApiError, OnSocialConfig, Network } from '../types.js';

const GATEWAY_URLS: Record<Network, string> = {
  mainnet: 'https://api.onsocial.id',
  testnet: 'https://testnet.onsocial.id',
};

/** Low-level HTTP client shared by all modules. */
export class HttpClient {
  readonly baseUrl: string;
  readonly network: Network;
  private _fetch: typeof globalThis.fetch;
  private _token: string | null = null;
  private _apiKey: string | null = null;
  private _actorId: string | null = null;
  private _onUnauthorized: (() => Promise<boolean>) | null = null;

  constructor(config: OnSocialConfig = {}) {
    this.network = config.network ?? 'mainnet';
    this.baseUrl = (config.gatewayUrl ?? GATEWAY_URLS[this.network]).replace(
      /\/$/,
      ''
    );
    this._fetch = config.fetch ?? globalThis.fetch.bind(globalThis);
    this._apiKey = config.apiKey ?? null;
    this._actorId = config.actorId ?? null;
  }

  /** Set the JWT obtained from login(). */
  setToken(token: string): void {
    this._token = token;
  }

  /** Clear the current JWT. */
  clearToken(): void {
    this._token = null;
  }

  /** True when we have a JWT or API key. */
  get isAuthenticated(): boolean {
    return this._token !== null || this._apiKey !== null;
  }

  /** Auth headers for a caller that posts to the gateway itself. */
  authHeaders(): Record<string, string> {
    return { ...this._headers() };
  }

  /** Current actor account injected for API-key write flows, if configured. */
  get actorId(): string | null {
    return this._actorId;
  }

  /**
   * Called once on HTTP 401 so community dapps can rotate an app-scoped
   * refresh token. Must not recurse into `/auth/app-refresh`.
   */
  setUnauthorizedHandler(handler: (() => Promise<boolean>) | null): void {
    this._onUnauthorized = handler;
  }

  // ── Request helpers ─────────────────────────────────────────────────────

  private _headers(extra?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = { ...extra };
    if (this._apiKey) {
      h['X-API-Key'] = this._apiKey;
    } else if (this._token) {
      h['Authorization'] = `Bearer ${this._token}`;
    }
    return h;
  }

  private _isMutationPath(method: string, path: string): boolean {
    return (
      method === 'POST' &&
      // Uploads and render jobs pin media without broadcasting — no relay
      // shape to normalize.
      !path.startsWith('/compose/upload/') &&
      !path.startsWith('/compose/generate/') &&
      (path.startsWith('/compose/') ||
        path.startsWith('/relay/') ||
        path.startsWith('/v1/reward') ||
        path.startsWith('/v1/claim'))
    );
  }

  private _normalizeMutationResponse<T>(
    path: string,
    method: string,
    payload: T
  ): T {
    if (!this._isMutationPath(method, path)) return payload;

    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      const response = { ...(payload as Record<string, unknown>) };

      // Surface on-chain reverts: when the relayer was called with
      // `wait=true` it returns `{ success: false, status: "failure", error,
      // tx_hash }`. Without this throw, callers (and integration tests) see a
      // plausible-looking object and never learn the chain rejected the tx.
      const explicitFailure =
        response.success === false || response.status === 'failure';
      if (explicitFailure) {
        const txHash =
          (typeof response.txHash === 'string' && response.txHash) ||
          (typeof response.tx_hash === 'string' && response.tx_hash) ||
          undefined;
        const message =
          (typeof response.error === 'string' && response.error) ||
          'Transaction reverted on-chain';
        throw new RelayExecutionError(message, txHash, payload);
      }

      if (typeof response.txHash === 'string') return response as T;
      if (typeof response.tx_hash === 'string') {
        response.txHash = response.tx_hash;
        return response as T;
      }
      if (typeof response.transactionHash === 'string') {
        response.txHash = response.transactionHash;
        return response as T;
      }
      if (typeof response.transaction_hash === 'string') {
        response.txHash = response.transaction_hash;
        return response as T;
      }

      const pathname = path.split('?')[0] ?? '';
      if (pathname.startsWith('/relay/')) {
        const txHash = readRelayTxHash(response);
        if (!txHash) {
          const message =
            typeof response.error === 'string' && response.error.trim()
              ? response.error
              : 'Transaction did not send.';
          throw new RelayExecutionError(message, undefined, payload);
        }
        response.txHash = txHash;
        return response as T;
      }

      if (response.ok === undefined) response.ok = true;
      if (response.raw === undefined) response.raw = payload;
      return response as T;
    }

    return { ok: true, raw: payload } as T;
  }

  private _skipUnauthorizedRetry(path: string): boolean {
    const pathname = path.split('?')[0] ?? '';
    return (
      pathname === '/auth/app-refresh' ||
      pathname === '/auth/app-session' ||
      pathname === '/auth/refresh' ||
      pathname === '/auth/login' ||
      pathname === '/auth/challenge'
    );
  }

  /** JSON request. */
  async request<T>(
    method: string,
    path: string,
    body?: unknown,
    retried = false,
    extraHeaders?: Record<string, string>,
    signal?: AbortSignal
  ): Promise<T> {
    // Auto-wait: compose writes inherently broadcast a transaction. Without
    // ?wait=true the relayer returns a tx_hash before the inner action runs,
    // so callers (and integration tests) treat on-chain panics as success.
    // Opting in by default makes RelayExecutionError fire on inner failures.
    const effectivePath =
      method === 'POST' &&
      path.startsWith('/compose/') &&
      !path.includes('wait=') &&
      !path.startsWith('/compose/prepare/') &&
      !path.startsWith('/compose/preview/') &&
      !path.startsWith('/compose/upload/') &&
      !path.startsWith('/compose/generate/')
        ? `${path}${path.includes('?') ? '&' : '?'}wait=true`
        : path;
    const url = `${this.baseUrl}${effectivePath}`;
    const headers = this._headers({
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...extraHeaders,
    });

    // Inject actor_id for compose/relay POSTs whenever configured. Browser
    // clients often have no local apiKey (the app proxy adds X-API-Key).
    let resolved = body;
    if (
      this._actorId &&
      method === 'POST' &&
      body &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      (path.startsWith('/compose/') || path.startsWith('/relay/'))
    ) {
      resolved = {
        ...(body as Record<string, unknown>),
        actor_id: this._actorId,
      };
    }

    const res = await this._fetch(url, {
      method,
      headers,
      body: resolved !== undefined ? JSON.stringify(resolved) : undefined,
      signal,
    });

    if (!res.ok) {
      if (
        res.status === 401 &&
        !retried &&
        !this._apiKey &&
        this._onUnauthorized &&
        !this._skipUnauthorizedRetry(effectivePath)
      ) {
        const refreshed = await this._onUnauthorized();
        if (refreshed) {
          return this.request<T>(
            method,
            path,
            body,
            true,
            extraHeaders,
            signal
          );
        }
      }
      const err: ApiError = await res.json().catch(() => ({
        error: `HTTP ${res.status}`,
      }));
      throw new OnSocialError(res.status, err);
    }

    const payload = (await res.json()) as T;
    return this._normalizeMutationResponse(path, method, payload);
  }

  /** Multipart form-data request (for file uploads). */
  async requestForm<T>(
    method: string,
    path: string,
    form: FormData,
    extraHeaders?: Record<string, string>,
    signal?: AbortSignal
  ): Promise<T> {
    // Auto-wait for compose POSTs (see request() for rationale).
    const effectivePath =
      method === 'POST' &&
      path.startsWith('/compose/') &&
      !path.includes('wait=') &&
      !path.startsWith('/compose/prepare/') &&
      !path.startsWith('/compose/preview/') &&
      !path.startsWith('/compose/upload/') &&
      !path.startsWith('/compose/generate/')
        ? `${path}${path.includes('?') ? '&' : '?'}wait=true`
        : path;
    const url = `${this.baseUrl}${effectivePath}`;
    // Don't set Content-Type — browser/node will add boundary automatically
    const headers = this._headers(extraHeaders);

    // Inject actor_id for compose/relay FormData POSTs whenever configured.
    // Browser clients often have no local apiKey (the app proxy adds X-API-Key).
    if (
      this._actorId &&
      method === 'POST' &&
      (path.startsWith('/compose/') || path.startsWith('/relay/')) &&
      !form.has('actor_id')
    ) {
      form.append('actor_id', this._actorId);
    }

    const res = await this._fetch(url, {
      method,
      headers,
      body: form,
      signal,
    });

    if (!res.ok) {
      const err: ApiError = await res.json().catch(() => ({
        error: `HTTP ${res.status}`,
      }));
      throw new OnSocialError(res.status, err);
    }

    const payload = (await res.json()) as T;
    return this._normalizeMutationResponse(path, method, payload);
  }

  /** GET shorthand. */
  get<T>(path: string, extraHeaders?: Record<string, string>): Promise<T> {
    return this.request<T>('GET', path, undefined, false, extraHeaders);
  }

  /** POST shorthand (JSON). */
  post<T>(
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
    signal?: AbortSignal
  ): Promise<T> {
    return this.request<T>('POST', path, body, false, extraHeaders, signal);
  }

  /** Binary GET. Used by the DM media download. */
  async getBytes(
    path: string,
    extraHeaders?: Record<string, string>
  ): Promise<{ body: Uint8Array; headers: Headers }> {
    const url = `${this.baseUrl}${path}`;
    const res = await this._fetch(url, {
      method: 'GET',
      headers: this._headers(extraHeaders),
    });
    if (!res.ok) {
      const err: ApiError = await res.json().catch(() => ({
        error: `HTTP ${res.status}`,
      }));
      throw new OnSocialError(res.status, err);
    }
    return {
      body: new Uint8Array(await res.arrayBuffer()),
      headers: res.headers,
    };
  }

  /** DELETE shorthand. */
  delete<T>(path: string): Promise<T> {
    return this.request<T>('DELETE', path);
  }
}

// ── Error class ─────────────────────────────────────────────────────────────

function apiErrorMessage(status: number, body: ApiError): string {
  const raw = body.error;
  if (typeof raw === 'string' && raw.trim()) return raw;
  if (
    raw &&
    typeof raw === 'object' &&
    typeof raw.message === 'string' &&
    raw.message.trim()
  ) {
    return raw.message;
  }
  return `HTTP ${status}`;
}

export class OnSocialError extends Error {
  status: number;
  code?: string;
  details?: string;
  /** Seconds to wait, when the body includes `retryAfter`. */
  retryAfter?: number;

  constructor(status: number, body: ApiError) {
    super(apiErrorMessage(status, body));
    this.name = 'OnSocialError';
    this.status = status;
    this.code = body.code;
    this.details = body.details;
    this.retryAfter = body.retryAfter;
  }
}

/** Hash from a relay body or a wallet execution outcome. */
export function readRelayTxHash(value: unknown, depth = 0): string | undefined {
  if (!value || typeof value !== 'object' || depth > 4) return undefined;
  const record = value as Record<string, unknown>;
  for (const key of [
    'txHash',
    'tx_hash',
    'transactionHash',
    'transaction_hash',
    'hash',
  ]) {
    const item = record[key];
    if (typeof item === 'string' && item.trim()) return item.trim();
  }
  const transaction = record.transaction;
  if (transaction && typeof transaction === 'object') {
    const hash = (transaction as Record<string, unknown>).hash;
    if (typeof hash === 'string' && hash.trim()) return hash.trim();
  }
  const outcome = record.transaction_outcome;
  if (outcome && typeof outcome === 'object') {
    const id = (outcome as Record<string, unknown>).id;
    if (typeof id === 'string' && id.trim()) return id.trim();
  }
  if (Array.isArray(record.transactions) && record.transactions[0]) {
    const nested = readRelayTxHash(record.transactions[0], depth + 1);
    if (nested) return nested;
  }
  if (record.raw && record.raw !== value) {
    return readRelayTxHash(record.raw, depth + 1);
  }
  return undefined;
}

const REVERT_MESSAGE = 'Transaction reverted on-chain';

/**
 * Execution error text from a failed outcome's `status.Failure` only.
 * Logs, receipts, and successful results are ignored.
 */
function executionErrorText(failure: unknown): string | null {
  if (typeof failure === 'string') {
    const trimmed = failure.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (!failure || typeof failure !== 'object') return null;
  if (Array.isArray(failure)) {
    for (const item of failure) {
      const text = executionErrorText(item);
      if (text) return text;
    }
    return null;
  }
  const record = failure as Record<string, unknown>;
  for (const key of ['error_message', 'ExecutionError']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  for (const value of Object.values(record)) {
    if (value && typeof value === 'object') {
      const text = executionErrorText(value);
      if (text) return text;
    }
  }
  return null;
}

function revertMessage(detail: string | null): string {
  if (!detail || detail === REVERT_MESSAGE) return REVERT_MESSAGE;
  return `${REVERT_MESSAGE}: ${detail}`;
}

/** Chain revert carried on a wallet execution outcome. */
export function executionFailureMessage(
  value: unknown,
  depth = 0
): string | null {
  if (!value || typeof value !== 'object' || depth > 4) return null;
  const record = value as Record<string, unknown>;
  const status = record.status;
  if (status && typeof status === 'object' && 'Failure' in status) {
    const failure = (status as { Failure: unknown }).Failure;
    return revertMessage(executionErrorText(failure));
  }
  if (Array.isArray(record.transactions) && record.transactions[0]) {
    const nested = executionFailureMessage(record.transactions[0], depth + 1);
    if (nested) return nested;
  }
  if (record.raw && record.raw !== value) {
    return executionFailureMessage(record.raw, depth + 1);
  }
  return null;
}

/**
 * Thrown when the relayer broadcasts a transaction with `wait=true` and the
 * on-chain receipt resolves to `Failure` (the transaction reverted).
 *
 * Distinct from `OnSocialError` (HTTP-level errors): `RelayExecutionError`
 * means the relay POST itself succeeded with HTTP 200 but the chain rejected
 * the transaction — for example, a contract assertion fired, gas ran out, or
 * a permission check failed.
 */
export class RelayExecutionError extends Error {
  txHash?: string;
  raw?: unknown;

  constructor(message: string, txHash?: string, raw?: unknown) {
    super(message);
    this.name = 'RelayExecutionError';
    this.txHash = txHash;
    this.raw = raw;
  }
}
