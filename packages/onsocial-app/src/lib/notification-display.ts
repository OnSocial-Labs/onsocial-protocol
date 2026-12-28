import {
  ACTIVITY_EXCLUDE_TYPES,
  REACTION_KINDS,
  type Notification,
} from '@onsocial/sdk';
import { nearExplorerTxHref } from '@/lib/app-config';
import {
  APP_COLLECTIBLES_PATH,
  APP_GROUPS_PATH,
  APP_HOME_PATH,
  collectionPath,
  daoPortfolioPath,
  homeWalletPath,
  messagesPath,
  type ProtocolFeedStatusFilter,
} from '@/lib/app-routes';
import { parsePostText } from '@/lib/post-display';
import { formatNearCompact, formatSocialCompact } from '@onsocial/sdk/amount';
import {
  homeRallyPath,
  portfolioBoostPath,
  portfolioEndorsementPath,
  portfolioPath,
} from '@/lib/overlay-routes';
import { appendThreadFocusReply, postThreadPath } from '@/lib/post-routes';

/** `excludeType` for Activity reads. The gateway badges pushes with the same list. */
export const ACTIVITY_EXCLUDE_TYPE = ACTIVITY_EXCLUDE_TYPES.join(',');

export type ActivityInboxTab = 'all' | 'mentions';

/** Mentions tab = direct-address kinds (mentions + replies), X-style. */
export const MENTIONS_ACTIVITY_TYPES = 'mention,reply';

export function activityTabTypeParam(
  tab: ActivityInboxTab
): string | undefined {
  return tab === 'mentions' ? MENTIONS_ACTIVITY_TYPES : undefined;
}

function textField(
  context: Record<string, unknown> | null | undefined,
  key: string
): string | null {
  const value = context?.[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function numberField(
  context: Record<string, unknown> | null | undefined,
  key: string
): number | null {
  const value = context?.[key];
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

function daoStatusFilter(
  status: string | null | undefined
): ProtocolFeedStatusFilter | null {
  switch ((status ?? '').trim()) {
    case 'Approved':
      return 'approved';
    case 'Rejected':
      return 'rejected';
    case 'Removed':
      return 'removed';
    case 'Expired':
      return 'expired';
    case 'Failed':
      return 'failed';
    case 'Moved':
      return 'moved';
    case 'InProgress':
      return 'open';
    default:
      return null;
  }
}

function daoResolvedVerb(status: string | null | undefined): string {
  switch ((status ?? '').trim()) {
    case 'Approved':
      return 'Proposal approved';
    case 'Rejected':
      return 'Proposal rejected';
    case 'Removed':
      return 'Proposal removed';
    case 'Expired':
      return 'Proposal expired';
    case 'Failed':
      return 'Proposal failed';
    case 'Moved':
      return 'Proposal moved';
    default:
      return 'Proposal resolved';
  }
}

function daoVoteVerb(vote: string | null | undefined): string {
  switch ((vote ?? '').trim()) {
    case 'Approve':
      return 'approved your proposal';
    case 'Reject':
      return 'rejected your proposal';
    case 'Remove':
      return 'voted to remove your proposal';
    default:
      return 'voted on your proposal';
  }
}

export function isDaoActivityType(type: string): boolean {
  return (
    type === 'dao_proposal' ||
    type === 'dao_proposal_resolved' ||
    type === 'dao_proposal_vote'
  );
}

export function notificationDaoAccountId(
  notification: Pick<Notification, 'context'>
): string | null {
  return textField(notification.context, 'daoAccountId');
}

/** Who the Activity row should paint as the standing lead. */
export function notificationLeadAccountId(
  notification: Pick<Notification, 'actor' | 'context'> &
    Partial<Pick<Notification, 'type' | 'recipient'>>
): string | null {
  if (
    notification.type === 'royalty_paid' &&
    notification.context?.buyback === true
  ) {
    return null;
  }
  if (notification.type === 'profile_anniversary') {
    return (
      textField(notification.context, 'accountId') ??
      notification.recipient?.trim() ??
      notification.actor?.trim() ??
      null
    );
  }
  // A reward is OnSocial crediting SOCIAL. The signer is often the relayer.
  if (notification.type?.startsWith('reward_')) return null;
  if (notification.type === 'dao_proposal_resolved') {
    return (
      notificationDaoAccountId(notification) ??
      notification.actor?.trim() ??
      null
    );
  }
  return notification.actor?.trim() || null;
}

/** Actor plus DAO / anniversary leads — so Activity can resolve names. */
export function notificationProfileAccountIds(
  items: readonly (Pick<Notification, 'actor' | 'context'> &
    Partial<Pick<Notification, 'type' | 'recipient'>>)[]
): string[] {
  const ids = new Set<string>();
  for (const item of items) {
    const lead = notificationLeadAccountId(item);
    if (lead) ids.add(lead);
    const actor = item.actor?.trim();
    if (actor && !item.type?.startsWith('reward_')) ids.add(actor);
    const dao = notificationDaoAccountId(item);
    if (dao) ids.add(dao);
  }
  return [...ids];
}

export function notificationPlaceGroupId(
  notification: Pick<Notification, 'type' | 'context'>
): string | null {
  const type = notification.type;
  if (
    type === 'group_invite' ||
    type === 'group_proposal' ||
    type === 'reply' ||
    type === 'quote' ||
    type === 'repost' ||
    type === 'mention' ||
    type === 'reaction'
  ) {
    return textField(notification.context, 'groupId');
  }
  return null;
}

export function notificationPlaceCollectionId(
  notification: Pick<Notification, 'type' | 'context'>
): string | null {
  if (
    notification.type === 'scarces_sold' ||
    notification.type === 'royalty_paid' ||
    notification.type === 'scarces_offer' ||
    notification.type === 'scarces_received'
  ) {
    const tokenId = textField(notification.context, 'tokenId');
    if (tokenId?.startsWith('s:')) return null;
    return textField(notification.context, 'collectionId');
  }
  return null;
}

export function notificationGroupIds(
  items: readonly Pick<Notification, 'type' | 'context'>[]
): string[] {
  const ids = new Set<string>();
  for (const item of items) {
    const groupId = notificationPlaceGroupId(item);
    if (groupId) ids.add(groupId);
  }
  return [...ids];
}

export function notificationCollectionIds(
  items: readonly Pick<Notification, 'type' | 'context'>[]
): string[] {
  const ids = new Set<string>();
  for (const item of items) {
    const collectionId = notificationPlaceCollectionId(item);
    if (collectionId) ids.add(collectionId);
  }
  return [...ids];
}

const SNIPPET_CHARS = 72;

const SOCIAL_SNIPPET_TYPES = new Set([
  'reply',
  'quote',
  'repost',
  'mention',
  'reaction',
]);

function firstLineSnippet(raw: string | null): string | null {
  if (!raw) return null;
  const first = raw.replace(/\s+/g, ' ').trim();
  if (!first) return null;
  if (first.length <= SNIPPET_CHARS) return first;
  return `${first.slice(0, SNIPPET_CHARS - 1).trimEnd()}…`;
}

export function snippetFromPostValue(
  value: string | null | undefined
): string | null {
  if (!value) return null;
  return firstLineSnippet(parsePostText(value));
}

export function notificationSnippetKey(author: string, postId: string): string {
  return `${author}\0${postId}`;
}

/** Post to fetch when context has no snippet yet (old social rows + reactions). */
export function notificationSnippetPostRef(
  notification: Pick<Notification, 'type' | 'actor' | 'context'>
): { author: string; postId: string } | null {
  const type = notification.type;
  if (!SOCIAL_SNIPPET_TYPES.has(type)) return null;
  if (
    firstLineSnippet(
      textField(notification.context, 'snippet') ??
        textField(notification.context, 'text')
    )
  ) {
    return null;
  }
  const context = notification.context;
  if (type === 'reaction') {
    return notificationReactionPostRef(context);
  }
  const fromPath = parseNotificationPostPath(textField(context, 'path'));
  if (fromPath) return fromPath;
  const postId = textField(context, 'postId');
  const actor = notification.actor?.trim() || null;
  if (actor && postId) return { author: actor, postId };
  return null;
}

export function notificationSnippetPostRefs(
  items: readonly Pick<Notification, 'type' | 'actor' | 'context'>[]
): Array<{ author: string; postId: string }> {
  const seen = new Set<string>();
  const refs: Array<{ author: string; postId: string }> = [];
  for (const item of items) {
    const ref = notificationSnippetPostRef(item);
    if (!ref) continue;
    const key = notificationSnippetKey(ref.author, ref.postId);
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }
  return refs;
}

export function isCollectActivityType(type: string): boolean {
  return type.startsWith('reward_');
}

function socialAmountSnippet(
  context: Record<string, unknown> | null | undefined
): string | null {
  const hasTarget = context != null && Object.hasOwn(context, 'targetAmount');
  const raw = hasTarget
    ? textField(context, 'targetAmount')
    : (textField(context, 'amount') ??
      textField(context, 'price') ??
      textField(context, 'bidAmount'));
  if (!raw) return null;
  if (/^\d+$/.test(raw) && raw.length >= 16) {
    const label = formatSocialCompact(raw);
    return label ? `${label} SOCIAL` : null;
  }
  if (hasTarget) return null;
  return `${raw} SOCIAL`;
}

/**
 * Scarce prices and royalty shares are yoctoNEAR. Stored rows keep the
 * raw yocto string, so old Activity rows pick up NEAR without a backfill.
 * A value that rounds to zero at the printed precision is omitted.
 */
function nearAmountSnippet(
  context: Record<string, unknown> | null | undefined,
  fields: readonly string[] = ['amount']
): string | null {
  let raw: string | null = null;
  for (const field of fields) {
    raw = textField(context, field);
    if (raw) break;
  }
  if (!raw || !/^\d+$/.test(raw)) return null;
  const label = formatNearCompact(raw);
  return label ? `${label} NEAR` : null;
}

const NOTIFICATION_POST_REF_REACTION_AUTHORS = new Set<string>([
  ...REACTION_KINDS,
  'bookmark',
]);

const GROUP_POST_CONTENT_PATH =
  /^([^/]+)\/groups\/([^/]+)\/content\/post\/(.+)$/;
const PERSONAL_POST_CONTENT_PATH = /^([^/]+)\/post\/(.+)$/;
const REACTION_V1_PATH =
  /^[^/]+\/reaction\/([^/]+)\/[^/]+\/((?:groups\/[^/]+\/content\/)?post\/.+)$/;
const REACTION_LEGACY_PATH =
  /^[^/]+\/reaction\/([^/]+)\/((?:groups\/[^/]+\/content\/)?post\/.+)$/;

export type NotificationPostRef = {
  author: string;
  postId: string;
  groupId?: string;
};

/**
 * Parse a personal (`author/post/{id}`) or guild
 * (`author/groups/{g}/content/post/{id}`) content path.
 * Rejects greedy leftovers (`like/post/1`, `author/groups/g/content/post/1`
 * parsed as author `…/content`).
 */
export function parseNotificationPostPath(
  path: string | null | undefined
): NotificationPostRef | null {
  if (!path?.trim()) return null;
  const trimmed = path.trim();
  const group = trimmed.match(GROUP_POST_CONTENT_PATH);
  if (group?.[1] && group[2] && group[3]) {
    return {
      author: group[1],
      postId: group[3],
      groupId: group[2],
    };
  }
  const personal = trimmed.match(PERSONAL_POST_CONTENT_PATH);
  if (!personal?.[1] || !personal[2]) return null;
  if (NOTIFICATION_POST_REF_REACTION_AUTHORS.has(personal[1])) return null;
  if (personal[1].includes('/')) return null;
  return { author: personal[1], postId: personal[2] };
}

/** v1 `{actor}/reaction/{owner}/{kind}/{contentPath}` or legacy without kind. */
export function parseNotificationReactionPath(
  path: string | null | undefined
): NotificationPostRef | null {
  if (!path?.trim()) return null;
  const trimmed = path.trim();
  const v1 = trimmed.match(REACTION_V1_PATH);
  if (v1?.[1] && v1[2]) {
    return parseNotificationPostPath(`${v1[1]}/${v1[2]}`);
  }
  const legacy = trimmed.match(REACTION_LEGACY_PATH);
  if (legacy?.[1] && legacy[2]) {
    return parseNotificationPostPath(`${legacy[1]}/${legacy[2]}`);
  }
  return null;
}

function notificationReactionPostRef(
  context: Record<string, unknown> | null | undefined
): NotificationPostRef | null {
  return (
    parseNotificationPostPath(textField(context, 'reactionTargetPath')) ??
    parseNotificationReactionPath(textField(context, 'path'))
  );
}

function reactionVerb(
  context: Record<string, unknown> | null | undefined
): string {
  const raw = textField(context, 'reactionValue');
  if (!raw) return 'reacted to your post';
  try {
    const parsed = JSON.parse(raw) as { type?: unknown };
    if (parsed?.type === 'like') return 'liked your post';
  } catch {
    // Plain emoji / short token from older writers.
    if (raw.length <= 8 && !raw.includes('{')) {
      return `reacted ${raw} to your post`;
    }
  }
  return 'reacted to your post';
}

function scarceCount(
  context: Record<string, unknown> | null | undefined
): number {
  const value = context?.count;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (parsed >= 1) return parsed;
  }
  return 1;
}

const SCARCE_RECEIVED_NOUNS: Record<string, { one: string; many: string }> = {
  ticket: { one: 'ticket', many: 'tickets' },
  postcard: { one: 'postcard', many: 'postcards' },
  coupon: { one: 'coupon', many: 'coupons' },
  membership: { one: 'pass', many: 'passes' },
  pass: { one: 'pass', many: 'passes' },
  art: { one: 'edition', many: 'editions' },
  writing: { one: 'copy', many: 'copies' },
  audio: { one: 'edition', many: 'editions' },
  music: { one: 'edition', many: 'editions' },
  video: { one: 'edition', many: 'editions' },
  thought: { one: 'copy', many: 'copies' },
  custom: { one: 'edition', many: 'editions' },
};

function scarceReceivedNoun(mediumKind: string | null, count: number): string {
  const entry = mediumKind ? SCARCE_RECEIVED_NOUNS[mediumKind] : undefined;
  if (!entry) return count === 1 ? 'scarce' : 'scarces';
  return count === 1 ? entry.one : entry.many;
}

function scarceReceivedArticle(noun: string): string {
  return /^[aeiou]/i.test(noun) ? 'an' : 'a';
}

/** One scarce arrival, or a same-sender group summed into one line. */
export function scarcesReceivedVerb(
  context: Record<string, unknown> | null | undefined,
  count = scarceCount(context)
): string {
  const mediumKind = textField(context, 'mediumKind')?.toLowerCase() ?? null;
  const noun = scarceReceivedNoun(mediumKind, count);
  if (context?.gift === true) {
    return `gifted you ${count} ${noun}`;
  }
  return count === 1
    ? `sent you ${scarceReceivedArticle(noun)} ${noun}`
    : `sent you ${count} ${noun}`;
}

export function scarcesReceivedGroupVerb(
  items: readonly { context?: Record<string, unknown> | null }[]
): string {
  let total = 0;
  let gift = items.length > 0;
  const kinds = new Set<string>();
  for (const item of items) {
    total += scarceCount(item.context);
    if (item.context?.gift !== true) gift = false;
    const kind = textField(item.context, 'mediumKind')?.toLowerCase();
    if (kind) kinds.add(kind);
    else kinds.add('');
  }
  if (total < 1) total = 1;
  const mediumKind = kinds.size === 1 ? [...kinds][0] || undefined : undefined;
  return scarcesReceivedVerb(
    gift ? { gift: true, mediumKind } : { mediumKind },
    total
  );
}

function scarceCollectionHref(
  context: Record<string, unknown> | null | undefined
): string | null {
  const collectionId = textField(context, 'collectionId');
  if (!collectionId) return null;
  return collectionPath(collectionId, {
    tokenId: textField(context, 'tokenId'),
  });
}

/**
 * Post scarces are `s:{id}` and have no collection seat.
 * A known source post opens that thread (same as a holding or a Market row).
 * Without one, Collectibles is the token home.
 */
function scarceActivityHref(
  context: Record<string, unknown> | null | undefined
): string | null {
  const tokenId = textField(context, 'tokenId');
  if (tokenId?.startsWith('s:')) {
    const ref =
      parseNotificationPostPath(textField(context, 'sourcePostPath')) ??
      parseNotificationPostPath(textField(context, 'postPath')) ??
      parseNotificationPostPath(textField(context, 'path'));
    if (ref) {
      return postThreadPath({
        accountId: ref.author,
        postId: ref.postId,
        groupId: ref.groupId,
      });
    }
    return APP_COLLECTIBLES_PATH;
  }
  return scarceCollectionHref(context);
}

export function notificationVerb(
  type: string,
  context?: Record<string, unknown> | null
): string {
  switch (type) {
    case 'reply':
      return 'replied to your post';
    case 'quote':
      return 'quoted your post';
    case 'repost':
      return 'reposted your post';
    case 'reaction':
      return reactionVerb(context);
    case 'mention':
      return 'mentioned you';
    case 'standing_new':
      return 'stood with you';
    case 'endorsement_new':
      return 'endorsed you';
    case 'endorsement_supported':
      return 'supported your endorsement';
    case 'profile_supported':
      return 'supported you';
    case 'signal_profile':
      return 'signaled you';
    case 'boost_post':
      return 'amplified your post';
    case 'dm':
      return 'sent a private message';
    case 'group_invite':
      return 'invited you';
    case 'group_proposal':
      return 'opened a proposal';
    case 'dao_proposal':
      return 'opened a proposal';
    case 'dao_proposal_resolved':
      return daoResolvedVerb(textField(context, 'status'));
    case 'dao_proposal_vote':
      return daoVoteVerb(textField(context, 'vote'));
    case 'scarces_sold':
      return 'bought this';
    case 'royalty_paid':
      return context?.buyback === true
        ? 'royalty on your purchase'
        : 'paid you a royalty';
    case 'scarces_offer':
      return 'made an offer';
    case 'scarces_received':
      return scarcesReceivedVerb(context);
    case 'reward_credited':
      return 'SOCIAL credited';
    case 'reward_claimed':
      return 'SOCIAL collected';
    case 'season_claim_open':
      return 'rally rewards ready';
    case 'boost_locked':
      return 'your boost is locked';
    case 'boost_extended':
      return 'your boost was extended';
    case 'boost_unlocked':
      return 'your boost unlocked';
    case 'boost_reward_claimed':
      return 'boost collected';
    case 'boost_credits_purchased':
      return 'credits bought';
    case 'boost_storage_deposited':
      return 'storage deposited';
    case 'app_event':
      return 'app update';
    case 'profile_anniversary': {
      const years = numberField(context, 'years');
      if (years === 1) return '1 year on OnSocial';
      if (years != null && years > 1) return `${years} years on OnSocial`;
      return 'anniversary on OnSocial';
    }
    default:
      return 'activity';
  }
}

function postHrefFromContext(
  context: Record<string, unknown> | null,
  actor: string | null,
  type?: string
): string | null {
  const groupId = textField(context, 'groupId');
  const fromPath =
    type === 'reaction'
      ? notificationReactionPostRef(context)
      : (parseNotificationPostPath(textField(context, 'parentPath')) ??
        parseNotificationPostPath(textField(context, 'refPath')) ??
        parseNotificationPostPath(textField(context, 'path')));
  if (fromPath) {
    const href = postThreadPath({
      accountId: fromPath.author,
      postId: fromPath.postId,
      groupId: fromPath.groupId ?? groupId,
    });
    if (type === 'reply') {
      const replyId = textField(context, 'postId');
      if (replyId && replyId !== fromPath.postId) {
        return appendThreadFocusReply(href, replyId);
      }
    }
    return href;
  }
  if (type === 'reaction') return null;
  const postId = textField(context, 'postId');
  if (actor && postId) {
    return postThreadPath({
      accountId: actor,
      postId,
      groupId,
    });
  }
  return null;
}

/**
 * Resolve a deep link for a notification. Prefer concrete targets;
 * fall back to home when context is incomplete.
 */
export function notificationHref(
  notification: Pick<Notification, 'type' | 'actor' | 'context'> & {
    recipient?: string;
  }
): string {
  const context = notification.context ?? null;
  const type = notification.type;
  const actor = notification.actor?.trim() || null;

  if (type === 'profile_anniversary') {
    const accountId =
      textField(context, 'accountId') ??
      (notification.recipient?.trim() || null);
    if (accountId) return portfolioPath(accountId);
    return APP_HOME_PATH;
  }

  if (type === 'dm') {
    const threadId = textField(context, 'threadId');
    const peer =
      textField(context, 'peerAccountId') ??
      textField(context, 'peer') ??
      actor;
    return messagesPath({
      threadId,
      peer: threadId ? null : peer,
    });
  }

  if (
    type === 'reply' ||
    type === 'quote' ||
    type === 'repost' ||
    type === 'mention' ||
    type === 'reaction'
  ) {
    const postHref = postHrefFromContext(context, actor, type);
    if (postHref) return postHref;
    if (actor) return portfolioPath(actor);
  }

  if (
    type === 'standing_new' ||
    type === 'profile_supported' ||
    type === 'signal_profile'
  ) {
    if (actor) return portfolioPath(actor);
  }

  if (type === 'boost_post') {
    const ref =
      parseNotificationPostPath(textField(context, 'path')) ??
      parseNotificationPostPath(textField(context, 'targetId'));
    if (ref) {
      return postThreadPath({
        accountId: ref.author,
        postId: ref.postId,
        groupId: ref.groupId,
      });
    }
    if (actor) return portfolioPath(actor);
  }

  if (type === 'endorsement_new' || type === 'endorsement_supported') {
    const target =
      textField(context, 'targetAccount') ??
      (notification.recipient?.trim() || null);
    const topic = textField(context, 'topic');
    const id = textField(context, 'targetId');
    const issuer =
      type === 'endorsement_new'
        ? actor
        : (textField(context, 'issuer') ?? null);
    if (target && (id || issuer)) {
      return portfolioEndorsementPath(target, { id, issuer, topic });
    }
    if (target) return portfolioPath(target);
    if (actor) return portfolioPath(actor);
  }

  if (type === 'group_invite' || type === 'group_proposal') {
    const groupId = textField(context, 'groupId');
    if (groupId) {
      if (type === 'group_proposal') {
        return `${APP_GROUPS_PATH}/${encodeURIComponent(groupId)}?sheet=proposals`;
      }
      return `${APP_GROUPS_PATH}/${encodeURIComponent(groupId)}`;
    }
    return APP_GROUPS_PATH;
  }

  if (
    type === 'dao_proposal' ||
    type === 'dao_proposal_resolved' ||
    type === 'dao_proposal_vote'
  ) {
    const daoAccountId = textField(context, 'daoAccountId');
    if (daoAccountId) {
      const proposalId = numberField(context, 'proposalId');
      const status = daoStatusFilter(textField(context, 'status'));
      return daoPortfolioPath(daoAccountId, {
        proposal: proposalId,
        status: type === 'dao_proposal_resolved' ? status : 'open',
      });
    }
  }

  if (
    type === 'scarces_sold' ||
    type === 'royalty_paid' ||
    type === 'scarces_offer' ||
    type === 'scarces_received'
  ) {
    const href = scarceActivityHref(context);
    if (href) return href;
  }

  if (type.startsWith('boost_')) {
    const recipient = notification.recipient?.trim();
    if (recipient) return portfolioBoostPath(recipient);
    return APP_HOME_PATH;
  }

  if (type.startsWith('reward_')) {
    return homeWalletPath();
  }

  if (type === 'season_claim_open') {
    return homeRallyPath(textField(context, 'seasonId'));
  }

  if (actor) return portfolioPath(actor);
  return APP_HOME_PATH;
}

const NOTIFICATION_TIME_LOCALE = 'en-US';

function notificationLocalDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatNotificationClock(date: Date): string {
  return new Intl.DateTimeFormat(NOTIFICATION_TIME_LOCALE, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function formatNotificationAbsolute(date: Date): string {
  return new Intl.DateTimeFormat(NOTIFICATION_TIME_LOCALE, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

/**
 * Activity row stamp. Day headers already name the calendar day, so this
 * is recency on Today (`now` / `5m` / `2h`) and clock time on older days.
 * `title` is the full datetime for hover / assistive precision.
 */
export function formatNotificationTime(
  iso: string,
  now: Date = new Date()
): {
  label: string;
  title: string;
} {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { label: '', title: '' };
  const title = formatNotificationAbsolute(date);
  if (notificationLocalDayKey(date) === notificationLocalDayKey(now)) {
    const diff = Math.max(0, now.getTime() - date.getTime());
    const minutes = Math.floor(diff / 60_000);
    if (minutes < 1) return { label: 'now', title };
    if (minutes < 60) return { label: `${minutes}m`, title };
    return { label: `${Math.floor(minutes / 60)}h`, title };
  }
  return { label: formatNotificationClock(date), title };
}

/** Verb + place + object line (time lives in the row aside). */
export function notificationDetail(
  notification: Pick<Notification, 'type' | 'context'>
): {
  verb: string;
  placeAccountId: string | null;
  placeGroupId: string | null;
  placeCollectionId: string | null;
  snippet: string | null;
} {
  const type = notification.type;
  const context = notification.context;
  const verb = notificationVerb(type, context);
  const daoAccountId = notificationDaoAccountId(notification);
  const placeAccountId =
    type === 'dao_proposal' || type === 'dao_proposal_vote'
      ? daoAccountId
      : null;
  const placeGroupId = notificationPlaceGroupId(notification);
  const placeCollectionId = notificationPlaceCollectionId(notification);

  let snippet: string | null = null;
  if (isDaoActivityType(type)) {
    snippet = firstLineSnippet(textField(context, 'description'));
  } else if (type === 'group_proposal') {
    snippet = firstLineSnippet(
      textField(context, 'title') ?? textField(context, 'description')
    );
  } else if (type === 'royalty_paid') {
    snippet = nearAmountSnippet(context);
  } else if (type === 'scarces_sold' || type === 'scarces_offer') {
    snippet = nearAmountSnippet(context, ['price', 'bidAmount', 'amount']);
  } else if (
    type === 'endorsement_supported' ||
    type === 'profile_supported' ||
    type === 'signal_profile' ||
    type === 'season_claim_open' ||
    type.startsWith('boost_') ||
    type.startsWith('reward_')
  ) {
    snippet = socialAmountSnippet(context);
  } else {
    snippet = firstLineSnippet(
      textField(context, 'snippet') ?? textField(context, 'text')
    );
  }

  return {
    verb,
    placeAccountId,
    placeGroupId,
    placeCollectionId,
    snippet,
  };
}

export type NotificationSystemFamily =
  | 'boost'
  | 'collect'
  | 'dao'
  | 'scarces'
  | 'guild'
  | 'app'
  | 'onsocial'
  | 'activity';

export interface NotificationSystemChrome {
  family: NotificationSystemFamily;
  familyLabel: string;
  action: string;
}

/**
 * System / protocol events — Mage mark + family title (not a person avatar).
 * Social events with an actor stay on StandingIdentity.
 */
export function isSystemNotification(
  notification: Pick<Notification, 'type' | 'actor'> & {
    context?: Record<string, unknown> | null;
  }
): boolean {
  const type = notification.type;
  if (type === 'royalty_paid' && notification.context?.buyback === true) {
    return true;
  }
  if (
    type === 'boost_post' ||
    type === 'signal_profile' ||
    type === 'royalty_paid'
  ) {
    return !notification.actor?.trim();
  }
  if (
    type.startsWith('boost_') ||
    type.startsWith('reward_') ||
    type === 'app_event' ||
    type === 'profile_anniversary'
  ) {
    return true;
  }
  return !notification.actor?.trim();
}

/**
 * Type glyph on the standing lead. Anniversary uses the member avatar +
 * StarsC — same implementer disc as a like. Protocol-only rows keep the family mark.
 */
export type NotificationActivityBadgeKind =
  | 'like'
  | 'mention'
  | 'reply'
  | 'quote'
  | 'repost'
  | 'stand'
  | 'endorse'
  | 'support'
  | 'invite'
  | 'proposal'
  | 'sale'
  | 'boost'
  | 'anniversary';

export function notificationActivityBadgeKind(
  notification: Pick<Notification, 'type' | 'actor' | 'context'>
): NotificationActivityBadgeKind | null {
  if (notification.type === 'profile_anniversary') return 'anniversary';
  if (isSystemNotification(notification)) return null;
  switch (notification.type) {
    case 'reaction':
      return 'like';
    case 'mention':
      return 'mention';
    case 'reply':
      return 'reply';
    case 'quote':
      return 'quote';
    case 'repost':
      return 'repost';
    case 'standing_new':
      return 'stand';
    case 'endorsement_new':
      return 'endorse';
    case 'endorsement_supported':
    case 'profile_supported':
    case 'signal_profile':
      return 'support';
    case 'group_invite':
      return 'invite';
    case 'group_proposal':
    case 'dao_proposal':
    case 'dao_proposal_vote':
    case 'dao_proposal_resolved':
      return 'proposal';
    case 'scarces_sold':
    case 'royalty_paid':
    case 'scarces_offer':
    case 'scarces_received':
      return 'sale';
    case 'boost_post':
      return 'boost';
    default:
      return null;
  }
}

function systemFamily(type: string): NotificationSystemFamily {
  if (type.startsWith('boost_')) return 'boost';
  if (type.startsWith('reward_')) return 'collect';
  if (type.startsWith('season_')) return 'collect';
  if (type.startsWith('dao_')) return 'dao';
  if (type === 'royalty_paid' || type.startsWith('scarces_')) return 'scarces';
  if (type.startsWith('group_')) return 'guild';
  if (type === 'app_event') return 'app';
  if (type === 'profile_anniversary') return 'onsocial';
  return 'activity';
}

const SYSTEM_FAMILY_LABEL: Record<NotificationSystemFamily, string> = {
  boost: 'Boost',
  collect: 'Collect',
  dao: 'DAO',
  scarces: 'Scarces',
  guild: 'Guild',
  app: 'App',
  onsocial: 'OnSocial',
  activity: 'Activity',
};

function systemAction(
  type: string,
  context?: Record<string, unknown> | null
): string {
  switch (type) {
    case 'boost_reward_claimed':
      return 'Boost collected';
    case 'boost_locked':
      return 'Your boost is locked';
    case 'boost_extended':
      return 'Your boost was extended';
    case 'boost_unlocked':
      return 'Your boost unlocked';
    case 'boost_credits_purchased':
      return 'Credits bought';
    case 'boost_storage_deposited':
      return 'Storage deposited';
    case 'reward_credited':
      return 'SOCIAL credited';
    case 'reward_claimed':
      return 'SOCIAL collected';
    case 'season_claim_open':
      return 'Rally rewards ready';
    case 'profile_anniversary': {
      const years = numberField(context, 'years');
      if (years === 1) return '1 year on OnSocial';
      if (years != null && years > 1) return `${years} years on OnSocial`;
      return 'Anniversary';
    }
    case 'dao_proposal_resolved':
      return daoResolvedVerb(textField(context, 'status'));
    case 'app_event':
      return 'Update';
    default: {
      const verb = notificationVerb(type, context);
      return verb.charAt(0).toUpperCase() + verb.slice(1);
    }
  }
}

export function notificationSystemChrome(
  notification: Pick<Notification, 'type' | 'context'>
): NotificationSystemChrome {
  const family = systemFamily(notification.type);
  return {
    family,
    familyLabel: SYSTEM_FAMILY_LABEL[family],
    action: systemAction(notification.type, notification.context),
  };
}

/**
 * Nearblocks txn URL when context has a transaction hash.
 * Receipt ids are not txn hashes — do not put them on `/txns/`.
 */
export function notificationExplorerHref(
  notification: Pick<Notification, 'context'>
): string | null {
  const fromContext =
    textField(notification.context, 'txHash') ??
    textField(notification.context, 'transactionHash');
  return nearExplorerTxHref(fromContext);
}

/** @deprecated Prefer `notificationDetail` + aside time; kept for tests. */
export function notificationDescription(
  notification: Pick<Notification, 'type' | 'context' | 'createdAt'>
): string {
  const { verb, placeAccountId, placeGroupId, placeCollectionId, snippet } =
    notificationDetail(notification);
  const when = formatNotificationTime(notification.createdAt).label;
  const parts = [
    verb,
    placeAccountId,
    placeGroupId,
    placeCollectionId,
    snippet,
    when || null,
  ].filter((part): part is string => Boolean(part));
  return parts.join(' · ');
}
