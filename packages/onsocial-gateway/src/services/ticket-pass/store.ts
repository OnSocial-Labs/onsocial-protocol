import { randomBytes } from 'crypto';
import { logger } from '../../logger.js';
import { config } from '../../config/index.js';

export interface StoredTicketPassPresentation {
  passId: string;
  collectionId: string;
  tokenId: string;
  ownerId: string;
  expMs: number;
  signedPayload: string;
  sessionPublicKey: string;
  createdAtMs: number;
  revokedAtMs: number | null;
}

export interface TicketPassPresentationStoreApi {
  generatePassId(): string;
  revokeForToken(
    tokenId: string,
    ownerId: string,
    nowMs: number
  ): Promise<void>;
  put(row: StoredTicketPassPresentation): Promise<void>;
  get(passId: string): Promise<StoredTicketPassPresentation | null>;
  revoke(passId: string, ownerId: string, nowMs: number): Promise<boolean>;
}

const MAX_ACTIVE = 2048;
const REDIS_KEY_PREFIX = 'onsocial:ticket-pass:';

function normalizeOwner(ownerId: string): string {
  return ownerId.trim().toLowerCase();
}

function tokenOwnerKey(tokenId: string, ownerId: string): string {
  return `${tokenId.trim()}\0${normalizeOwner(ownerId)}`;
}

function ttlSeconds(expMs: number, nowMs: number = Date.now()): number {
  return Math.max(1, Math.ceil((expMs - nowMs) / 1000));
}

function parseRow(raw: string): StoredTicketPassPresentation | null {
  try {
    const row = JSON.parse(raw) as StoredTicketPassPresentation;
    if (!row?.passId?.trim() || !row.signedPayload?.trim()) return null;
    return row;
  } catch {
    return null;
  }
}

function rowIsActive(
  row: StoredTicketPassPresentation,
  nowMs: number
): boolean {
  if (row.revokedAtMs != null) return false;
  return row.expMs > nowMs;
}

class MemoryTicketPassPresentationStore
  implements TicketPassPresentationStoreApi
{
  private readonly byId = new Map<string, StoredTicketPassPresentation>();
  private readonly activeByToken = new Map<string, string>();

  generatePassId(): string {
    return randomBytes(24).toString('base64url');
  }

  async revokeForToken(
    tokenId: string,
    ownerId: string,
    nowMs: number
  ): Promise<void> {
    const key = tokenOwnerKey(tokenId, ownerId);
    const existingId = this.activeByToken.get(key);
    if (!existingId) return;
    const row = this.byId.get(existingId);
    if (row && row.revokedAtMs == null) {
      row.revokedAtMs = nowMs;
    }
    this.activeByToken.delete(key);
  }

  async put(row: StoredTicketPassPresentation): Promise<void> {
    this.purgeExpired(Date.now());
    this.byId.set(row.passId, row);
    this.activeByToken.set(tokenOwnerKey(row.tokenId, row.ownerId), row.passId);
    while (this.byId.size > MAX_ACTIVE) {
      const first = this.byId.keys().next().value;
      if (!first) break;
      const victim = this.byId.get(first);
      this.byId.delete(first);
      if (victim) {
        const key = tokenOwnerKey(victim.tokenId, victim.ownerId);
        if (this.activeByToken.get(key) === first) {
          this.activeByToken.delete(key);
        }
      }
    }
  }

  async get(passId: string): Promise<StoredTicketPassPresentation | null> {
    const nowMs = Date.now();
    const row = this.byId.get(passId.trim());
    if (!row) return null;
    if (!rowIsActive(row, nowMs)) {
      this.byId.delete(row.passId);
      const key = tokenOwnerKey(row.tokenId, row.ownerId);
      if (this.activeByToken.get(key) === row.passId) {
        this.activeByToken.delete(key);
      }
      return null;
    }
    return row;
  }

  async revoke(
    passId: string,
    ownerId: string,
    nowMs: number
  ): Promise<boolean> {
    const row = this.byId.get(passId.trim());
    if (!row) return false;
    if (normalizeOwner(row.ownerId) !== normalizeOwner(ownerId)) return false;
    if (row.revokedAtMs != null) return true;
    row.revokedAtMs = nowMs;
    const key = tokenOwnerKey(row.tokenId, row.ownerId);
    if (this.activeByToken.get(key) === row.passId) {
      this.activeByToken.delete(key);
    }
    return true;
  }

  purgeExpired(nowMs: number = Date.now()): void {
    for (const [id, row] of this.byId) {
      if (!rowIsActive(row, nowMs)) {
        this.byId.delete(id);
        const key = tokenOwnerKey(row.tokenId, row.ownerId);
        if (this.activeByToken.get(key) === id) {
          this.activeByToken.delete(key);
        }
      }
    }
  }
}

class RedisTicketPassPresentationStore
  implements TicketPassPresentationStoreApi
{
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(private readonly client: any) {}

  generatePassId(): string {
    return randomBytes(24).toString('base64url');
  }

  private idKey(passId: string): string {
    return `${REDIS_KEY_PREFIX}id:${passId.trim()}`;
  }

  private activeKey(tokenId: string, ownerId: string): string {
    return `${REDIS_KEY_PREFIX}active:${tokenId.trim()}:${normalizeOwner(ownerId)}`;
  }

  async revokeForToken(
    tokenId: string,
    ownerId: string,
    nowMs: number
  ): Promise<void> {
    const active = await this.client.get(this.activeKey(tokenId, ownerId));
    if (!active?.trim()) return;
    const raw = await this.client.get(this.idKey(active));
    if (raw) {
      const row = parseRow(raw);
      if (row && row.revokedAtMs == null) {
        row.revokedAtMs = nowMs;
        await this.client.setex(this.idKey(active), 60, JSON.stringify(row));
      }
    }
    await this.client.del(this.activeKey(tokenId, ownerId));
  }

  async put(row: StoredTicketPassPresentation): Promise<void> {
    const ttl = ttlSeconds(row.expMs);
    await this.client.setex(this.idKey(row.passId), ttl, JSON.stringify(row));
    await this.client.setex(
      this.activeKey(row.tokenId, row.ownerId),
      ttl,
      row.passId
    );
  }

  async get(passId: string): Promise<StoredTicketPassPresentation | null> {
    const raw = await this.client.get(this.idKey(passId));
    if (!raw) return null;
    const row = parseRow(raw);
    if (!row) return null;
    if (!rowIsActive(row, Date.now())) {
      await this.client.del(this.idKey(passId));
      const active = await this.client.get(
        this.activeKey(row.tokenId, row.ownerId)
      );
      if (active === row.passId) {
        await this.client.del(this.activeKey(row.tokenId, row.ownerId));
      }
      return null;
    }
    return row;
  }

  async revoke(
    passId: string,
    ownerId: string,
    nowMs: number
  ): Promise<boolean> {
    const raw = await this.client.get(this.idKey(passId));
    if (!raw) return false;
    const row = parseRow(raw);
    if (!row) return false;
    if (normalizeOwner(row.ownerId) !== normalizeOwner(ownerId)) return false;
    if (row.revokedAtMs != null) return true;
    row.revokedAtMs = nowMs;
    await this.client.setex(this.idKey(passId), 60, JSON.stringify(row));
    const active = await this.client.get(
      this.activeKey(row.tokenId, row.ownerId)
    );
    if (active === row.passId) {
      await this.client.del(this.activeKey(row.tokenId, row.ownerId));
    }
    return true;
  }
}

let memoryBackend: MemoryTicketPassPresentationStore =
  new MemoryTicketPassPresentationStore();
let backend: TicketPassPresentationStoreApi = memoryBackend;

export function initTicketPassPresentationStore(
  redisClient: unknown | null
): void {
  if (redisClient) {
    backend = new RedisTicketPassPresentationStore(redisClient);
    logger.info('Ticket pass presentation: using Redis');
    return;
  }
  backend = memoryBackend;
  if (config.nodeEnv === 'production') {
    logger.warn(
      'Ticket pass presentation: in-memory store (set REDIS_URL for shared passes)'
    );
  }
}

/** Test hook — reset to in-memory store. */
export function resetTicketPassPresentationStoreForTests(): void {
  memoryBackend = new MemoryTicketPassPresentationStore();
  backend = memoryBackend;
}

export const ticketPassPresentationStore: TicketPassPresentationStoreApi = {
  generatePassId: () => backend.generatePassId(),
  revokeForToken: (tokenId, ownerId, nowMs) =>
    backend.revokeForToken(tokenId, ownerId, nowMs),
  put: (row) => backend.put(row),
  get: (passId) => backend.get(passId),
  revoke: (passId, ownerId, nowMs) => backend.revoke(passId, ownerId, nowMs),
};

setInterval(() => {
  if (backend === memoryBackend) {
    memoryBackend.purgeExpired();
  }
}, 60_000).unref?.();
