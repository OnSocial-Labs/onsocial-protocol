// ---------------------------------------------------------------------------
// Notifications module — list, count, mark-read, send custom events, rules
// ---------------------------------------------------------------------------

import type { HttpClient } from '../internal/http.js';

/**
 * Your own money taps. The toast and the wallet or boost sheet already
 * confirmed them, so Activity and Web Push leave them out.
 */
export const SELF_CONFIRMED_NOTIFICATION_TYPES = [
  'reward_claimed',
  'boost_locked',
  'boost_extended',
  'boost_unlocked',
  'boost_reward_claimed',
  'boost_credits_purchased',
  'boost_storage_deposited',
] as const;

/** Activity list, count, and mark-all skip mailbox DMs and self-confirmed taps. */
export const ACTIVITY_EXCLUDE_TYPES = [
  'dm',
  ...SELF_CONFIRMED_NOTIFICATION_TYPES,
] as const;

// ── Types ──────────────────────────────────────────────────────────────────

export interface Notification {
  id: string;
  recipient: string;
  actor: string | null;
  type: string;
  dedupeKey: string | null;
  read: boolean;
  source: {
    contract: string | null;
    receiptId: string | null;
    blockHeight: number | null;
  };
  context: Record<string, unknown> | null;
  createdAt: string;
}

export interface ListNotificationsParams {
  /** App namespace. Falls back to the SDK-level `appId` (default: `'default'`). */
  appId?: string;
  recipient: string;
  limit?: number;
  cursor?: string;
  read?: boolean;
  type?: string;
  eventType?: string;
  /** Omit a kind from the list (e.g. `dm` when Messages owns that surface). */
  excludeType?: string;
}

export interface ListNotificationsResult {
  notifications: Notification[];
  nextCursor: string | null;
}

export interface NotificationEvent {
  recipient: string;
  eventType: string;
  dedupeKey: string;
  actor?: string;
  objectId?: string;
  groupId?: string;
  sourceContract?: string;
  sourceReceiptId?: string;
  sourceBlockHeight?: string | number;
  createdAt?: string;
  context?: Record<string, unknown>;
}

export interface SendEventsParams {
  /** App namespace. Falls back to the SDK-level `appId` (default: `'default'`). */
  appId?: string;
  events: NotificationEvent[];
}

export interface NotificationRule {
  id: string;
  ownerAccountId: string;
  appId: string;
  ruleType: 'recipient' | 'group';
  recipientAccountId: string | null;
  groupId: string | null;
  notificationTypes: string[] | null;
  createdAt: string;
}

export interface CreateRuleParams {
  /** App namespace. Falls back to the SDK-level `appId` (default: `'default'`). */
  appId?: string;
  ruleType: 'recipient' | 'group';
  recipientAccountId?: string;
  groupId?: string;
  notificationTypes?: string[];
}

// ── Module ─────────────────────────────────────────────────────────────────

export class NotificationsModule {
  private readonly defaultAppId: string;

  constructor(
    private readonly http: HttpClient,
    appId?: string
  ) {
    this.defaultAppId = appId ?? 'default';
  }

  private appId(override?: string): string {
    return override ?? this.defaultAppId;
  }

  /** List notifications for a recipient. */
  async list(
    params: ListNotificationsParams
  ): Promise<ListNotificationsResult> {
    const qs = new URLSearchParams();
    qs.set('appId', this.appId(params.appId));
    qs.set('recipient', params.recipient);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.cursor) qs.set('cursor', params.cursor);
    if (params.read !== undefined) qs.set('read', String(params.read));
    if (params.type) qs.set('type', params.type);
    if (params.eventType) qs.set('eventType', params.eventType);
    if (params.excludeType) qs.set('excludeType', params.excludeType);
    return this.http.get<ListNotificationsResult>(
      `/developer/notifications?${qs.toString()}`
    );
  }

  /** Get unread notification count. */
  async unreadCount(
    recipient: string,
    opts?: {
      appId?: string;
      eventType?: string;
      excludeType?: string;
      /** Only these kinds (`mention,reply`). */
      type?: string;
      /** `Date.getTimezoneOffset()` so the bell day matches the Activity list. */
      tzOffsetMinutes?: number;
    }
  ): Promise<number> {
    const qs = new URLSearchParams({
      appId: this.appId(opts?.appId),
      recipient,
    });
    if (opts?.eventType) qs.set('eventType', opts.eventType);
    if (opts?.excludeType) qs.set('excludeType', opts.excludeType);
    if (opts?.type) qs.set('type', opts.type);
    if (
      opts?.tzOffsetMinutes != null &&
      Number.isFinite(opts.tzOffsetMinutes)
    ) {
      qs.set('tzOffset', String(Math.trunc(opts.tzOffsetMinutes)));
    }
    const res = await this.http.get<{ recipient: string; unread: number }>(
      `/developer/notifications/count?${qs.toString()}`
    );
    return res.unread;
  }

  /** Mark notifications as read. Pass ids or `all: true`. */
  async markRead(
    recipient: string,
    opts: {
      ids?: string[];
      all?: boolean;
      appId?: string;
      /** When set with `all`, leave this kind unread. */
      excludeType?: string;
      /** When set with `all`, only these kinds (`mention,reply`). */
      type?: string;
    }
  ): Promise<number> {
    const res = await this.http.post<{ updated: number }>(
      '/developer/notifications/read',
      {
        appId: this.appId(opts.appId),
        recipient,
        ids: opts.ids,
        all: opts.all,
        ...(opts.excludeType ? { excludeType: opts.excludeType } : {}),
        ...(opts.type ? { type: opts.type } : {}),
      }
    );
    return res.updated;
  }

  /**
   * Send custom notification events (app_event type). Requires pro tier+.
   * These are picked up by the notification worker and delivered via
   * webhooks if configured.
   */
  async sendEvents(params: SendEventsParams): Promise<unknown[]> {
    const res = await this.http.post<{ results: unknown[] }>(
      '/developer/notifications/events',
      { appId: this.appId(params.appId), events: params.events }
    );
    return res.results;
  }

  /** List notification rules. */
  async listRules(): Promise<NotificationRule[]> {
    const res = await this.http.get<{ rules: NotificationRule[] }>(
      '/developer/notifications/rules'
    );
    return res.rules;
  }

  /** Create a notification rule. Requires pro tier+. */
  async createRule(params: CreateRuleParams): Promise<NotificationRule> {
    const res = await this.http.post<{ rule: NotificationRule }>(
      '/developer/notifications/rules',
      { ...params, appId: this.appId(params.appId) }
    );
    return res.rule;
  }

  /** Delete a notification rule by ID. */
  async deleteRule(id: string): Promise<void> {
    await this.http.delete<{ status: string }>(
      `/developer/notifications/rules/${id}`
    );
  }

  /** List available notification types. */
  async types(): Promise<string[]> {
    const res = await this.http.get<{ types: string[] }>(
      '/developer/notifications/types'
    );
    return res.types;
  }

  /** Public VAPID key for PushManager.subscribe. */
  async getVapidPublicKey(): Promise<string | null> {
    try {
      const res = await this.http.get<{
        publicKey?: string;
        configured?: boolean;
      }>('/developer/notifications/push/vapid-public-key');
      return res.publicKey ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Whether this account has an enabled Web Push subscription. Pass this
   * browser's endpoint to learn whether this device is on.
   */
  async getPushStatus(endpoint?: string | null): Promise<PushStatus> {
    const qs = endpoint ? `?${new URLSearchParams({ endpoint })}` : '';
    return this.http.get<PushStatus>(
      `/developer/notifications/push/status${qs}`
    );
  }

  /** Upsert a browser PushSubscription for Activity alerts. */
  async subscribePush(params: SubscribePushParams): Promise<{
    id: string;
    endpoint: string;
    enabled: boolean;
    createdAt: string;
  }> {
    const res = await this.http.post<{
      subscription: {
        id: string;
        endpoint: string;
        enabled: boolean;
        createdAt: string;
      };
    }>('/developer/notifications/push/subscribe', {
      endpoint: params.endpoint,
      keys: { p256dh: params.p256dh, auth: params.auth },
      userAgent: params.userAgent,
    });
    return res.subscription;
  }

  /** Remove a PushSubscription by endpoint. */
  async unsubscribePush(endpoint: string): Promise<void> {
    const qs = new URLSearchParams({ endpoint });
    await this.http.delete<{ status: string }>(
      `/developer/notifications/push/subscribe?${qs.toString()}`
    );
  }

  /** Soft-disable or re-enable all subscriptions for this account. */
  async setPushEnabled(enabled: boolean): Promise<void> {
    await this.http.post<{ enabled: boolean; updated: number }>(
      '/developer/notifications/push/enabled',
      { enabled }
    );
  }
}

export interface PushStatus {
  configured: boolean;
  enabled: boolean;
  subscriptionCount: number;
  /** The endpoint passed to `getPushStatus` is on for this account. */
  deviceEnabled: boolean;
}

export interface SubscribePushParams {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}
