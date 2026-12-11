import { Pool, type PoolClient } from 'pg';
import { logger } from '../../logger.js';
import { DmMailboxError } from './errors.js';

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

  async insertMessage(
    message: StoredMessage,
    wraps: StoredWrap[]
  ): Promise<{ outcome: 'created' | 'replayed'; message: StoredMessage }> {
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
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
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

function createStore(): DmStore {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    logger.info('DM v1 mailbox: PostgreSQL');
    return new PostgresDmStore(new Pool({ connectionString: databaseUrl }));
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
