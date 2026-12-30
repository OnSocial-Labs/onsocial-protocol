import { Pool, type PoolClient } from 'pg';
import { DM_BACKUP_DEVICE_ID } from '@onsocial/sdk';
import { logger } from '../../logger.js';
import { DmMailboxError } from './errors.js';

/** Active-device wraps purge 24h after that device acks. Backup wraps stay. */
export const DM_ACK_PURGE_MS = 24 * 60 * 60 * 1000;
const DM_POOL_MAX = 10;
const DM_POOL_CONNECT_MS = 5_000;
const DM_DELETE_PURGE_EVERY_MS = 60_000;
/** One mailbox read purges at most this many wraps, then empty messages. */
export const DM_PURGE_BATCH = 200;
/** One mailbox list returns at most this many unsend ids, newest first. */
export const DM_DELETE_LIST_MAX = 500;

export type DmDeletedIdCursor = {
  deletedAt: string;
  messageId: string;
};

export type DmDeletedIdPage = {
  ids: string[];
  next: DmDeletedIdCursor | null;
};

export interface StoredMessage {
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
}

export interface StoredWrap {
  messageId: string;
  recipientAccountId: string;
  recipientDeviceId: string;
  kemCiphertext: string;
  wrappedKey: string;
  wrapNonce: string;
}

export interface StoredAck {
  messageId: string;
  accountId: string;
  deviceId: string;
  ackedAt: string;
  signature: string;
  signatureDomain: string;
}

export interface MailboxEntry extends StoredMessage {
  wrap: StoredWrap;
}

export interface StoredBackupBlob {
  accountId: string;
  credentialId: string;
  seq: number;
  nonce: string;
  ciphertext: string;
  updatedAt: string;
}

export interface StoredHistoryGrant {
  id: string;
  accountId: string;
  senderDeviceId: string;
  targetDeviceId: string;
  token: string | null;
  expiresAt: string;
  messageId: string;
  kemCiphertext: string;
  wrappedKey: string;
  wrapNonce: string;
  signature: string;
  signatureDomain: string;
  createdAt: string;
  ackedAt: string | null;
  ciphertext: string | null;
  messageNonce: string | null;
  recipientAccountId: string | null;
  conversationId: string | null;
  messageCreatedAt: string | null;
  messageSenderAccountId: string | null;
  messageSenderDeviceId: string | null;
  messageSignature: string | null;
  messageWrapHashes: string[] | null;
  totalGrants: number | null;
}

export interface DmStore {
  insertMessage(
    message: StoredMessage,
    wraps: StoredWrap[]
  ): Promise<{ outcome: 'created' | 'replayed'; message: StoredMessage }>;
  listForDevice(
    accountId: string,
    deviceId: string,
    opts: { limit: number; before?: { createdAt: string; id: string } }
  ): Promise<MailboxEntry[]>;
  getForDevice(
    accountId: string,
    deviceId: string,
    messageId: string
  ): Promise<MailboxEntry | null>;
  listAcks(messageIds: string[]): Promise<StoredAck[]>;
  insertAck(ack: StoredAck): Promise<'created' | 'replayed'>;
  insertMedia(media: StoredMedia): Promise<void>;
  getMedia(id: string): Promise<StoredMedia | null>;
  purgeAckedEnvelopes(nowMs: number, accountId: string): Promise<number>;
  getBackupBlob(accountId: string): Promise<StoredBackupBlob | null>;
  putBackupBlob(blob: StoredBackupBlob): Promise<StoredBackupBlob>;
  deleteBackupBlob(accountId: string): Promise<boolean>;
  insertHistoryGrants(
    grants: StoredHistoryGrant[]
  ): Promise<StoredHistoryGrant[]>;
  listHistoryGrants(input: {
    accountId: string;
    targetDeviceId: string;
    token?: string;
    nowMs: number;
  }): Promise<StoredHistoryGrant[]>;
  ackHistoryGrants(input: {
    accountId: string;
    targetDeviceId: string;
    ids: string[];
    ackedAt: string;
  }): Promise<string[]>;
  /** Sender unsend. Returns false when the message is already gone. */
  deleteMessage(input: {
    messageId: string;
    accountId: string;
    deletedAt: string;
  }): Promise<boolean>;
  listDeletedIds(
    accountId: string,
    before?: DmDeletedIdCursor
  ): Promise<DmDeletedIdPage>;
  latestDeleteAt(accountId: string): Promise<string | null>;
  hasDeletedMessage(messageId: string): Promise<boolean>;
  purgeExpiredDeletes(nowMs: number): Promise<number>;
}

export interface StoredMedia {
  id: string;
  ownerAccountId: string;
  ownerDeviceId: string;
  contentType: string;
  byteLength: number;
  ciphertextSha256: string;
  nonce: string;
  objectKey: string;
  createdAt: string;
}

function sameGrant(a: StoredHistoryGrant, b: StoredHistoryGrant): boolean {
  return (
    a.accountId === b.accountId &&
    a.senderDeviceId === b.senderDeviceId &&
    a.targetDeviceId === b.targetDeviceId &&
    a.token === b.token &&
    a.messageId === b.messageId &&
    a.kemCiphertext === b.kemCiphertext &&
    a.wrappedKey === b.wrappedKey &&
    a.wrapNonce === b.wrapNonce &&
    a.signature === b.signature &&
    a.ciphertext === b.ciphertext &&
    a.messageNonce === b.messageNonce
  );
}

function sameMessage(a: StoredMessage, b: StoredMessage): boolean {
  return (
    a.senderAccountId === b.senderAccountId &&
    a.recipientAccountId === b.recipientAccountId &&
    a.senderDeviceId === b.senderDeviceId &&
    a.ciphertext === b.ciphertext &&
    a.nonce === b.nonce &&
    a.signature === b.signature &&
    a.signatureDomain === b.signatureDomain &&
    a.wrapHashes.join(',') === b.wrapHashes.join(',')
  );
}

function isBefore(
  row: { createdAt: string; id: string },
  cursor: { createdAt: string; id: string }
): boolean {
  if (row.createdAt < cursor.createdAt) return true;
  if (row.createdAt > cursor.createdAt) return false;
  return row.id < cursor.id;
}

class MemoryDmStore implements DmStore {
  private messages = new Map<string, StoredMessage>();
  private wraps = new Map<string, StoredWrap[]>();
  private acks = new Map<string, StoredAck>();
  private media = new Map<string, StoredMedia>();
  private blobs = new Map<string, StoredBackupBlob>();
  private grants = new Map<string, StoredHistoryGrant>();
  private deletes = new Map<
    string,
    {
      messageId: string;
      conversationId: string;
      senderAccountId: string;
      recipientAccountId: string;
      deletedAt: string;
    }
  >();

  async insertMessage(
    message: StoredMessage,
    wraps: StoredWrap[]
  ): Promise<{ outcome: 'created' | 'replayed'; message: StoredMessage }> {
    if (this.deletes.has(message.id)) {
      throw new DmMailboxError(409, 'DELETED', 'Message was unsent');
    }
    const existing = this.messages.get(message.id);
    if (existing) {
      if (!sameMessage(existing, message)) {
        throw new DmMailboxError(409, 'DUPLICATE', 'Message id already exists');
      }
      return { outcome: 'replayed', message: existing };
    }
    this.messages.set(message.id, message);
    this.wraps.set(message.id, wraps);
    return { outcome: 'created', message };
  }

  async listForDevice(
    accountId: string,
    deviceId: string,
    opts: { limit: number; before?: { createdAt: string; id: string } }
  ): Promise<MailboxEntry[]> {
    const rows: MailboxEntry[] = [];
    for (const message of this.messages.values()) {
      const wrap = (this.wraps.get(message.id) ?? []).find(
        (item) =>
          item.recipientAccountId === accountId &&
          item.recipientDeviceId === deviceId
      );
      if (!wrap) continue;
      if (opts.before && !isBefore(message, opts.before)) continue;
      rows.push({ ...message, wrap });
    }
    rows.sort((a, b) => {
      if (a.createdAt !== b.createdAt) {
        return a.createdAt < b.createdAt ? 1 : -1;
      }
      if (a.id === b.id) return 0;
      return a.id < b.id ? 1 : -1;
    });
    return rows.slice(0, opts.limit);
  }

  async getForDevice(
    accountId: string,
    deviceId: string,
    messageId: string
  ): Promise<MailboxEntry | null> {
    const message = this.messages.get(messageId);
    if (!message) return null;
    const wrap = (this.wraps.get(messageId) ?? []).find(
      (item) =>
        item.recipientAccountId === accountId &&
        item.recipientDeviceId === deviceId
    );
    if (!wrap) return null;
    return { ...message, wrap };
  }

  async listAcks(messageIds: string[]): Promise<StoredAck[]> {
    const wanted = new Set(messageIds);
    return [...this.acks.values()].filter((ack) => wanted.has(ack.messageId));
  }

  async insertAck(ack: StoredAck): Promise<'created' | 'replayed'> {
    const key = `${ack.messageId}:${ack.accountId}:${ack.deviceId}`;
    if (this.acks.has(key)) return 'replayed';
    this.acks.set(key, ack);
    return 'created';
  }

  async insertMedia(media: StoredMedia): Promise<void> {
    if (this.media.has(media.id)) {
      throw new DmMailboxError(409, 'DUPLICATE', 'Media id already exists');
    }
    this.media.set(media.id, media);
  }

  async getMedia(id: string): Promise<StoredMedia | null> {
    return this.media.get(id) ?? null;
  }

  async purgeAckedEnvelopes(nowMs: number, accountId: string): Promise<number> {
    const cutoff = nowMs - DM_ACK_PURGE_MS;
    let removed = 0;
    for (const [messageId, wraps] of [...this.wraps.entries()]) {
      if (removed >= DM_PURGE_BATCH) break;
      const kept: StoredWrap[] = [];
      for (const wrap of wraps) {
        if (
          removed < DM_PURGE_BATCH &&
          wrap.recipientAccountId === accountId &&
          wrap.recipientDeviceId !== DM_BACKUP_DEVICE_ID &&
          this.ackOlderThan(wrap, cutoff)
        ) {
          removed += 1;
          continue;
        }
        kept.push(wrap);
      }
      if (kept.length === 0) {
        this.messages.delete(messageId);
        this.wraps.delete(messageId);
        for (const key of [...this.acks.keys()]) {
          if (key.startsWith(`${messageId}:`)) this.acks.delete(key);
        }
      } else {
        this.wraps.set(messageId, kept);
      }
    }
    return removed;
  }

  private ackOlderThan(wrap: StoredWrap, cutoff: number): boolean {
    const ack = this.acks.get(
      `${wrap.messageId}:${wrap.recipientAccountId}:${wrap.recipientDeviceId}`
    );
    if (!ack) return false;
    const at = Date.parse(ack.ackedAt);
    return Number.isFinite(at) && at <= cutoff;
  }

  async getBackupBlob(accountId: string): Promise<StoredBackupBlob | null> {
    return this.blobs.get(accountId) ?? null;
  }

  async putBackupBlob(blob: StoredBackupBlob): Promise<StoredBackupBlob> {
    const existing = this.blobs.get(blob.accountId);
    const expected = existing ? existing.seq + 1 : 1;
    if (blob.seq !== expected) {
      throw new DmMailboxError(
        409,
        'BACKUP_SEQ',
        'Backup blob sequence must increase by one'
      );
    }
    this.blobs.set(blob.accountId, blob);
    return blob;
  }

  async deleteBackupBlob(accountId: string): Promise<boolean> {
    return this.blobs.delete(accountId);
  }

  async insertHistoryGrants(
    grants: StoredHistoryGrant[]
  ): Promise<StoredHistoryGrant[]> {
    const saved: StoredHistoryGrant[] = [];
    for (const grant of grants) {
      const existing = this.grants.get(grant.id);
      if (existing) {
        if (!sameGrant(existing, grant)) {
          throw new DmMailboxError(
            409,
            'DUPLICATE',
            'History grant id already exists'
          );
        }
        saved.push(existing);
        continue;
      }
      if (this.deletes.has(grant.messageId)) {
        throw new DmMailboxError(409, 'DELETED', 'Message was unsent');
      }
      this.grants.set(grant.id, grant);
      saved.push(grant);
    }
    return saved;
  }

  async listHistoryGrants(input: {
    accountId: string;
    targetDeviceId: string;
    token?: string;
    nowMs: number;
  }): Promise<StoredHistoryGrant[]> {
    return [...this.grants.values()].filter((grant) => {
      if (grant.accountId !== input.accountId) return false;
      if (grant.targetDeviceId !== input.targetDeviceId) return false;
      if (grant.ackedAt) return false;
      if (Date.parse(grant.expiresAt) <= input.nowMs) return false;
      if (input.token !== undefined && grant.token !== input.token)
        return false;
      if (this.deletes.has(grant.messageId)) return false;
      return true;
    });
  }

  async ackHistoryGrants(input: {
    accountId: string;
    targetDeviceId: string;
    ids: string[];
    ackedAt: string;
  }): Promise<string[]> {
    const acked: string[] = [];
    for (const id of input.ids) {
      const grant = this.grants.get(id);
      if (!grant) continue;
      if (
        grant.accountId !== input.accountId ||
        grant.targetDeviceId !== input.targetDeviceId
      ) {
        continue;
      }
      if (!grant.ackedAt) {
        this.grants.set(id, { ...grant, ackedAt: input.ackedAt });
      }
      acked.push(id);
    }
    return acked;
  }

  async deleteMessage(input: {
    messageId: string;
    accountId: string;
    deletedAt: string;
  }): Promise<boolean> {
    const message = this.messages.get(input.messageId);
    if (!message || message.senderAccountId !== input.accountId) return false;
    this.deletes.set(message.id, {
      messageId: message.id,
      conversationId: message.conversationId,
      senderAccountId: message.senderAccountId,
      recipientAccountId: message.recipientAccountId,
      deletedAt: input.deletedAt,
    });
    this.messages.delete(message.id);
    this.wraps.delete(message.id);
    for (const key of [...this.acks.keys()]) {
      if (key.startsWith(`${message.id}:`)) this.acks.delete(key);
    }
    for (const [grantId, grant] of [...this.grants.entries()]) {
      if (grant.messageId === message.id) this.grants.delete(grantId);
    }
    return true;
  }

  async listDeletedIds(
    accountId: string,
    before?: DmDeletedIdCursor
  ): Promise<DmDeletedIdPage> {
    const rows = [...this.deletes.values()]
      .filter(
        (row) =>
          row.senderAccountId === accountId ||
          row.recipientAccountId === accountId
      )
      .filter((row) => !before || deletedIdIsBefore(row, before))
      .sort(compareDeletedIds);
    return deletedIdPage(rows);
  }

  async hasDeletedMessage(messageId: string): Promise<boolean> {
    return this.deletes.has(messageId);
  }

  async purgeExpiredDeletes(_nowMs: number): Promise<number> {
    // Keep every unsend row. Dropping one would hide the id from a device
    // that was away and would let the same envelope be posted again.
    return 0;
  }

  async latestDeleteAt(accountId: string): Promise<string | null> {
    let latest: string | null = null;
    for (const row of this.deletes.values()) {
      if (
        row.senderAccountId !== accountId &&
        row.recipientAccountId !== accountId
      ) {
        continue;
      }
      if (!latest || row.deletedAt > latest) latest = row.deletedAt;
    }
    return latest;
  }
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function compareDeletedIds(
  a: { deletedAt: string; messageId: string },
  b: { deletedAt: string; messageId: string }
): number {
  if (a.deletedAt !== b.deletedAt) return a.deletedAt < b.deletedAt ? 1 : -1;
  if (a.messageId === b.messageId) return 0;
  return a.messageId < b.messageId ? 1 : -1;
}

function deletedIdIsBefore(
  row: { deletedAt: string; messageId: string },
  before: DmDeletedIdCursor
): boolean {
  if (row.deletedAt !== before.deletedAt)
    return row.deletedAt < before.deletedAt;
  return row.messageId < before.messageId;
}

function deletedIdPage(
  rows: Array<{ deletedAt: string; messageId: string }>
): DmDeletedIdPage {
  const extra = rows.length > DM_DELETE_LIST_MAX;
  const page = extra ? rows.slice(0, DM_DELETE_LIST_MAX) : rows;
  const last = page[page.length - 1];
  return {
    ids: page.map((row) => row.messageId),
    next:
      extra && last
        ? { deletedAt: last.deletedAt, messageId: last.messageId }
        : null,
  };
}

function parseWrapHashes(value: unknown): string[] {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  if (
    !Array.isArray(parsed) ||
    parsed.some((item) => typeof item !== 'string')
  ) {
    throw new Error('dm_v1.dm_messages.wrap_hashes is not a string array');
  }
  return parsed as string[];
}

function messageFromRow(row: Record<string, unknown>): StoredMessage {
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    senderAccountId: String(row.sender_account_id),
    recipientAccountId: String(row.recipient_account_id),
    senderDeviceId: String(row.sender_device_id),
    createdAt: iso(row.created_at),
    ciphertext: String(row.ciphertext),
    nonce: String(row.nonce),
    signature: String(row.signature),
    signatureDomain: String(row.signature_domain),
    wrapHashes: parseWrapHashes(row.wrap_hashes),
  };
}

class PostgresDmStore implements DmStore {
  constructor(private readonly pool: Pool) {}

  async insertMessage(
    message: StoredMessage,
    wraps: StoredWrap[]
  ): Promise<{ outcome: 'created' | 'replayed'; message: StoredMessage }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        message.id,
      ]);
      const deleted = await client.query(
        `SELECT 1 FROM dm_v1.dm_message_deletes WHERE message_id = $1`,
        [message.id]
      );
      if (deleted.rows[0]) {
        throw new DmMailboxError(409, 'DELETED', 'Message was unsent');
      }
      const existing = await client.query(
        `SELECT * FROM dm_v1.dm_messages WHERE id = $1`,
        [message.id]
      );
      if (existing.rows[0]) {
        await client.query('COMMIT');
        const stored = messageFromRow(
          existing.rows[0] as Record<string, unknown>
        );
        if (!sameMessage(stored, message)) {
          throw new DmMailboxError(
            409,
            'DUPLICATE',
            'Message id already exists'
          );
        }
        return { outcome: 'replayed', message: stored };
      }
      await client.query(
        `INSERT INTO dm_v1.dm_messages (
           id, conversation_id, sender_account_id, recipient_account_id,
           sender_device_id, created_at, ciphertext, nonce, signature,
           signature_domain, wrap_hashes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          message.id,
          message.conversationId,
          message.senderAccountId,
          message.recipientAccountId,
          message.senderDeviceId,
          message.createdAt,
          message.ciphertext,
          message.nonce,
          message.signature,
          message.signatureDomain,
          JSON.stringify(message.wrapHashes),
        ]
      );
      for (const wrap of wraps) {
        await insertWrap(client, wrap);
      }
      const deletedAfter = await client.query(
        `SELECT 1 FROM dm_v1.dm_message_deletes WHERE message_id = $1`,
        [message.id]
      );
      if (deletedAfter.rows[0]) {
        throw new DmMailboxError(409, 'DELETED', 'Message was unsent');
      }
      await client.query('COMMIT');
      return { outcome: 'created', message };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async listForDevice(
    accountId: string,
    deviceId: string,
    opts: { limit: number; before?: { createdAt: string; id: string } }
  ): Promise<MailboxEntry[]> {
    const params: unknown[] = [accountId, deviceId];
    let cursor = '';
    if (opts.before) {
      params.push(opts.before.createdAt, opts.before.id);
      cursor = `AND (m.created_at, m.id) < ($${params.length - 1}::timestamptz, $${params.length})`;
    }
    params.push(opts.limit);
    const result = await this.pool.query(
      `SELECT m.*, w.recipient_account_id AS wrap_account_id,
              w.recipient_device_id AS wrap_device_id,
              w.kem_ciphertext, w.wrapped_key, w.wrap_nonce
       FROM dm_v1.dm_messages m
       JOIN dm_v1.dm_wraps w
         ON w.message_id = m.id
        AND w.recipient_account_id = $1
        AND w.recipient_device_id = $2
       WHERE TRUE ${cursor}
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT $${params.length}`,
      params
    );
    return result.rows.map((row) =>
      entryFromJoin(row as Record<string, unknown>)
    );
  }

  async getForDevice(
    accountId: string,
    deviceId: string,
    messageId: string
  ): Promise<MailboxEntry | null> {
    const result = await this.pool.query(
      `SELECT m.*, w.recipient_account_id AS wrap_account_id,
              w.recipient_device_id AS wrap_device_id,
              w.kem_ciphertext, w.wrapped_key, w.wrap_nonce
       FROM dm_v1.dm_messages m
       JOIN dm_v1.dm_wraps w
         ON w.message_id = m.id
        AND w.recipient_account_id = $1
        AND w.recipient_device_id = $2
       WHERE m.id = $3`,
      [accountId, deviceId, messageId]
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? entryFromJoin(row) : null;
  }

  async listAcks(messageIds: string[]): Promise<StoredAck[]> {
    if (messageIds.length === 0) return [];
    const result = await this.pool.query(
      `SELECT * FROM dm_v1.dm_device_acks WHERE message_id = ANY($1::text[])`,
      [messageIds]
    );
    return result.rows.map((row) => ackFromRow(row as Record<string, unknown>));
  }

  async insertAck(ack: StoredAck): Promise<'created' | 'replayed'> {
    const result = await this.pool.query(
      `INSERT INTO dm_v1.dm_device_acks (
         message_id, account_id, device_id, acked_at, signature, signature_domain
       ) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (message_id, account_id, device_id) DO NOTHING
       RETURNING message_id`,
      [
        ack.messageId,
        ack.accountId,
        ack.deviceId,
        ack.ackedAt,
        ack.signature,
        ack.signatureDomain,
      ]
    );
    return result.rowCount ? 'created' : 'replayed';
  }

  async insertMedia(media: StoredMedia): Promise<void> {
    await this.pool.query(
      `INSERT INTO dm_v1.dm_media (
         id, owner_account_id, owner_device_id, content_type, byte_length,
         ciphertext_sha256, nonce, object_key, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        media.id,
        media.ownerAccountId,
        media.ownerDeviceId,
        media.contentType,
        media.byteLength,
        media.ciphertextSha256,
        media.nonce,
        media.objectKey,
        media.createdAt,
      ]
    );
  }

  async getMedia(id: string): Promise<StoredMedia | null> {
    const result = await this.pool.query(
      `SELECT * FROM dm_v1.dm_media WHERE id = $1`,
      [id]
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mediaFromRow(row) : null;
  }

  async purgeAckedEnvelopes(nowMs: number, accountId: string): Promise<number> {
    const cutoff = new Date(nowMs - DM_ACK_PURGE_MS).toISOString();
    const wraps = await this.pool.query(
      `WITH doomed AS (
         SELECT w.message_id, w.recipient_account_id, w.recipient_device_id
         FROM dm_v1.dm_wraps w
         JOIN dm_v1.dm_device_acks a
           ON a.message_id = w.message_id
          AND a.account_id = w.recipient_account_id
          AND a.device_id = w.recipient_device_id
         WHERE w.recipient_account_id = $1
           AND w.recipient_device_id <> $2
           AND a.acked_at <= $3::timestamptz
         LIMIT $4
       )
       DELETE FROM dm_v1.dm_wraps w
       USING doomed d
       WHERE w.message_id = d.message_id
         AND w.recipient_account_id = d.recipient_account_id
         AND w.recipient_device_id = d.recipient_device_id`,
      [accountId, DM_BACKUP_DEVICE_ID, cutoff, DM_PURGE_BATCH]
    );
    await this.pool.query(
      `WITH empty AS (
         SELECT m.id
         FROM dm_v1.dm_messages m
         WHERE (m.sender_account_id = $1 OR m.recipient_account_id = $1)
           AND NOT EXISTS (
             SELECT 1 FROM dm_v1.dm_wraps w WHERE w.message_id = m.id
           )
         LIMIT $2
       )
       DELETE FROM dm_v1.dm_messages m
       USING empty e
       WHERE m.id = e.id`,
      [accountId, DM_PURGE_BATCH]
    );
    return wraps.rowCount ?? 0;
  }

  async getBackupBlob(accountId: string): Promise<StoredBackupBlob | null> {
    const result = await this.pool.query(
      `SELECT * FROM dm_v1.dm_backup_blobs WHERE account_id = $1`,
      [accountId]
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? blobFromRow(row) : null;
  }

  async putBackupBlob(blob: StoredBackupBlob): Promise<StoredBackupBlob> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        `SELECT seq FROM dm_v1.dm_backup_blobs WHERE account_id = $1 FOR UPDATE`,
        [blob.accountId]
      );
      const current = existing.rows[0] as { seq?: number } | undefined;
      const expected = current ? Number(current.seq) + 1 : 1;
      if (blob.seq !== expected) {
        throw new DmMailboxError(
          409,
          'BACKUP_SEQ',
          'Backup blob sequence must increase by one'
        );
      }
      await client.query(
        `INSERT INTO dm_v1.dm_backup_blobs (
           account_id, credential_id, seq, nonce, ciphertext, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (account_id) DO UPDATE SET
           credential_id = EXCLUDED.credential_id,
           seq = EXCLUDED.seq,
           nonce = EXCLUDED.nonce,
           ciphertext = EXCLUDED.ciphertext,
           updated_at = EXCLUDED.updated_at`,
        [
          blob.accountId,
          blob.credentialId,
          blob.seq,
          blob.nonce,
          blob.ciphertext,
          blob.updatedAt,
        ]
      );
      await client.query('COMMIT');
      return blob;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async deleteBackupBlob(accountId: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM dm_v1.dm_backup_blobs WHERE account_id = $1`,
      [accountId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async insertHistoryGrants(
    grants: StoredHistoryGrant[]
  ): Promise<StoredHistoryGrant[]> {
    const saved: StoredHistoryGrant[] = [];
    for (const grant of grants) {
      const existing = await this.pool.query(
        `SELECT * FROM dm_v1.dm_history_grants WHERE id = $1`,
        [grant.id]
      );
      const row = existing.rows[0] as Record<string, unknown> | undefined;
      if (row) {
        const stored = grantFromRow(row);
        if (!sameGrant(stored, grant)) {
          throw new DmMailboxError(
            409,
            'DUPLICATE',
            'History grant id already exists'
          );
        }
        saved.push(stored);
        continue;
      }
      const deleted = await this.pool.query(
        `SELECT 1 FROM dm_v1.dm_message_deletes WHERE message_id = $1`,
        [grant.messageId]
      );
      if (deleted.rows[0]) {
        throw new DmMailboxError(409, 'DELETED', 'Message was unsent');
      }
      await this.pool.query(
        `INSERT INTO dm_v1.dm_history_grants (
           id, account_id, sender_device_id, target_device_id, token,
           expires_at, message_id, kem_ciphertext, wrapped_key, wrap_nonce,
           signature, signature_domain, created_at,
           ciphertext, message_nonce, recipient_account_id, conversation_id,
           message_created_at, message_sender_account_id,
           message_sender_device_id, message_signature, message_wrap_hashes,
           total_grants
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,
           $19,$20,$21,$22,$23
         )`,
        [
          grant.id,
          grant.accountId,
          grant.senderDeviceId,
          grant.targetDeviceId,
          grant.token,
          grant.expiresAt,
          grant.messageId,
          grant.kemCiphertext,
          grant.wrappedKey,
          grant.wrapNonce,
          grant.signature,
          grant.signatureDomain,
          grant.createdAt,
          grant.ciphertext,
          grant.messageNonce,
          grant.recipientAccountId,
          grant.conversationId,
          grant.messageCreatedAt,
          grant.messageSenderAccountId,
          grant.messageSenderDeviceId,
          grant.messageSignature,
          grant.messageWrapHashes
            ? JSON.stringify(grant.messageWrapHashes)
            : null,
          grant.totalGrants,
        ]
      );
      saved.push(grant);
    }
    return saved;
  }

  async listHistoryGrants(input: {
    accountId: string;
    targetDeviceId: string;
    token?: string;
    nowMs: number;
  }): Promise<StoredHistoryGrant[]> {
    const params: unknown[] = [
      input.accountId,
      input.targetDeviceId,
      new Date(input.nowMs).toISOString(),
    ];
    let tokenSql = '';
    if (input.token !== undefined) {
      params.push(input.token);
      tokenSql = `AND token IS NOT DISTINCT FROM $${params.length}`;
    }
    const result = await this.pool.query(
      `SELECT * FROM dm_v1.dm_history_grants
       WHERE account_id = $1
         AND target_device_id = $2
         AND acked_at IS NULL
         AND expires_at > $3::timestamptz
         AND NOT EXISTS (
           SELECT 1 FROM dm_v1.dm_message_deletes d
           WHERE d.message_id = dm_v1.dm_history_grants.message_id
         )
         ${tokenSql}
       ORDER BY created_at ASC, id ASC`,
      params
    );
    return result.rows.map((row) =>
      grantFromRow(row as Record<string, unknown>)
    );
  }

  async ackHistoryGrants(input: {
    accountId: string;
    targetDeviceId: string;
    ids: string[];
    ackedAt: string;
  }): Promise<string[]> {
    if (input.ids.length === 0) return [];
    const result = await this.pool.query(
      `UPDATE dm_v1.dm_history_grants
       SET acked_at = COALESCE(acked_at, $4::timestamptz)
       WHERE account_id = $1
         AND target_device_id = $2
         AND id = ANY($3::text[])
       RETURNING id`,
      [input.accountId, input.targetDeviceId, input.ids, input.ackedAt]
    );
    return result.rows.map((row) => String((row as { id: string }).id));
  }

  async deleteMessage(input: {
    messageId: string;
    accountId: string;
    deletedAt: string;
  }): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        input.messageId,
      ]);
      const found = await client.query(
        `SELECT conversation_id, sender_account_id, recipient_account_id
         FROM dm_v1.dm_messages WHERE id = $1`,
        [input.messageId]
      );
      const row = found.rows[0] as
        | {
            conversation_id: string;
            sender_account_id: string;
            recipient_account_id: string;
          }
        | undefined;
      if (!row || row.sender_account_id !== input.accountId) {
        await client.query('ROLLBACK');
        return false;
      }
      await client.query(
        `INSERT INTO dm_v1.dm_message_deletes (
           message_id, conversation_id, sender_account_id,
           recipient_account_id, deleted_at
         ) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (message_id) DO NOTHING`,
        [
          input.messageId,
          row.conversation_id,
          row.sender_account_id,
          row.recipient_account_id,
          input.deletedAt,
        ]
      );
      await client.query(
        `DELETE FROM dm_v1.dm_history_grants WHERE message_id = $1`,
        [input.messageId]
      );
      await client.query(`DELETE FROM dm_v1.dm_messages WHERE id = $1`, [
        input.messageId,
      ]);
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async listDeletedIds(
    accountId: string,
    before?: DmDeletedIdCursor
  ): Promise<DmDeletedIdPage> {
    const result = await this.pool.query(
      `SELECT message_id, deleted_at FROM dm_v1.dm_message_deletes
       WHERE (sender_account_id = $1 OR recipient_account_id = $1)
         AND (
           $2::timestamptz IS NULL
           OR deleted_at < $2
           OR (deleted_at = $2 AND message_id < $3)
         )
       ORDER BY deleted_at DESC, message_id DESC
       LIMIT $4`,
      [
        accountId,
        before?.deletedAt ?? null,
        before?.messageId ?? null,
        DM_DELETE_LIST_MAX + 1,
      ]
    );
    return deletedIdPage(
      result.rows.map((row) => ({
        messageId: String((row as { message_id: string }).message_id),
        deletedAt: iso((row as { deleted_at: unknown }).deleted_at),
      }))
    );
  }

  async hasDeletedMessage(messageId: string): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT 1 FROM dm_v1.dm_message_deletes WHERE message_id = $1`,
      [messageId]
    );
    return Boolean(result.rows[0]);
  }

  async purgeExpiredDeletes(_nowMs: number): Promise<number> {
    // Keep every unsend row. Dropping one would hide the id from a device
    // that was away and would let the same envelope be posted again.
    return 0;
  }

  async latestDeleteAt(accountId: string): Promise<string | null> {
    const result = await this.pool.query(
      `SELECT deleted_at FROM dm_v1.dm_message_deletes
       WHERE sender_account_id = $1 OR recipient_account_id = $1
       ORDER BY deleted_at DESC
       LIMIT 1`,
      [accountId]
    );
    const value = (result.rows[0] as { deleted_at?: unknown } | undefined)
      ?.deleted_at;
    return value == null ? null : iso(value);
  }
}

async function insertWrap(client: PoolClient, wrap: StoredWrap): Promise<void> {
  await client.query(
    `INSERT INTO dm_v1.dm_wraps (
       message_id, recipient_account_id, recipient_device_id,
       kem_ciphertext, wrapped_key, wrap_nonce
     ) VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      wrap.messageId,
      wrap.recipientAccountId,
      wrap.recipientDeviceId,
      wrap.kemCiphertext,
      wrap.wrappedKey,
      wrap.wrapNonce,
    ]
  );
}

function entryFromJoin(row: Record<string, unknown>): MailboxEntry {
  const message = messageFromRow(row);
  return {
    ...message,
    wrap: {
      messageId: message.id,
      recipientAccountId: String(row.wrap_account_id),
      recipientDeviceId: String(row.wrap_device_id),
      kemCiphertext: String(row.kem_ciphertext),
      wrappedKey: String(row.wrapped_key),
      wrapNonce: String(row.wrap_nonce),
    },
  };
}

function mediaFromRow(row: Record<string, unknown>): StoredMedia {
  return {
    id: String(row.id),
    ownerAccountId: String(row.owner_account_id),
    ownerDeviceId: String(row.owner_device_id),
    contentType: String(row.content_type),
    byteLength: Number(row.byte_length),
    ciphertextSha256: String(row.ciphertext_sha256),
    nonce: String(row.nonce),
    objectKey: String(row.object_key),
    createdAt: iso(row.created_at),
  };
}

function blobFromRow(row: Record<string, unknown>): StoredBackupBlob {
  return {
    accountId: String(row.account_id),
    credentialId: String(row.credential_id),
    seq: Number(row.seq),
    nonce: String(row.nonce),
    ciphertext: String(row.ciphertext),
    updatedAt: iso(row.updated_at),
  };
}

function grantFromRow(row: Record<string, unknown>): StoredHistoryGrant {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    senderDeviceId: String(row.sender_device_id),
    targetDeviceId: String(row.target_device_id),
    token: row.token == null ? null : String(row.token),
    expiresAt: iso(row.expires_at),
    messageId: String(row.message_id),
    kemCiphertext: String(row.kem_ciphertext),
    wrappedKey: String(row.wrapped_key),
    wrapNonce: String(row.wrap_nonce),
    signature: String(row.signature),
    signatureDomain: String(row.signature_domain),
    createdAt: iso(row.created_at),
    ackedAt: row.acked_at == null ? null : iso(row.acked_at),
    ciphertext: row.ciphertext == null ? null : String(row.ciphertext),
    messageNonce: row.message_nonce == null ? null : String(row.message_nonce),
    recipientAccountId:
      row.recipient_account_id == null
        ? null
        : String(row.recipient_account_id),
    conversationId:
      row.conversation_id == null ? null : String(row.conversation_id),
    messageCreatedAt:
      row.message_created_at == null ? null : String(row.message_created_at),
    messageSenderAccountId:
      row.message_sender_account_id == null
        ? null
        : String(row.message_sender_account_id),
    messageSenderDeviceId:
      row.message_sender_device_id == null
        ? null
        : String(row.message_sender_device_id),
    messageSignature:
      row.message_signature == null ? null : String(row.message_signature),
    messageWrapHashes: wrapHashesFromRow(row.message_wrap_hashes),
    totalGrants:
      row.total_grants == null || row.total_grants === ''
        ? null
        : Number(row.total_grants),
  };
}

function wrapHashesFromRow(value: unknown): string[] | null {
  if (value == null) return null;
  const parsed = typeof value === 'string' ? safeJson(value) : value;
  if (!Array.isArray(parsed)) return null;
  return parsed.map((item) => String(item));
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function ackFromRow(row: Record<string, unknown>): StoredAck {
  return {
    messageId: String(row.message_id),
    accountId: String(row.account_id),
    deviceId: String(row.device_id),
    ackedAt: iso(row.acked_at),
    signature: String(row.signature),
    signatureDomain: String(row.signature_domain),
  };
}

function createDmPool(databaseUrl: string): Pool {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: DM_POOL_MAX,
    connectionTimeoutMillis: DM_POOL_CONNECT_MS,
    idleTimeoutMillis: 10_000,
  });
  pool.on('error', (error) => {
    logger.error({ error }, 'DM mailbox pool idle client error');
  });
  return pool;
}

function createStore(): DmStore {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    logger.info('DM v1 mailbox: PostgreSQL');
    return new PostgresDmStore(createDmPool(databaseUrl));
  }
  return new MemoryDmStore();
}

let store: DmStore = createStore();

export function dmStore(): DmStore {
  return store;
}

/** Test-only. Unit tests must not touch a developer database. */
export function __resetDmMailboxForTests(): void {
  store = new MemoryDmStore();
}

/** Test-only. */
export function __setDmStoreForTests(next: DmStore): void {
  store = next;
}

/** Test-only. */
export function __createPostgresDmStoreForTests(pool: Pool): DmStore {
  return new PostgresDmStore(pool);
}

let lastDeletePurgeAt = 0;

/** Mailbox list may ask to purge at most once a minute. Rows stay. */
export async function maybePurgeExpiredDeletes(
  nowMs = Date.now()
): Promise<number> {
  if (
    lastDeletePurgeAt !== 0 &&
    nowMs - lastDeletePurgeAt < DM_DELETE_PURGE_EVERY_MS
  ) {
    return 0;
  }
  lastDeletePurgeAt = nowMs;
  return dmStore().purgeExpiredDeletes(nowMs);
}

/** Test-only. */
export function __dmDeletePurgeAtForTests(): number {
  return lastDeletePurgeAt;
}

/** Test-only. */
export function __resetDmDeletePurgeForTests(): void {
  lastDeletePurgeAt = 0;
}
