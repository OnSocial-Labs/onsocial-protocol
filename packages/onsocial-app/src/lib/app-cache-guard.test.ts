import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');

/**
 * Module-level maps and sets that are not caches. A new cache uses
 * `createAppCache` (`app-ux-contract.mdc`, Memory). Add a line here only
 * for in-flight dedupe, drafts, viewer state cleared in
 * `resetViewerScopedClientState`, listeners, a one-frame layout batch, or a
 * constant — with the reason.
 */
const NOT_CACHES: Record<string, string> = {
  'lib/thread-session-cache.ts:pathGenerations': 'generation counters',
  'hooks/use-post-engagement.ts:EMPTY_LAST_GOOD': 'constant',
  'components/portfolio/page-drawer-collection.tsx:EMPTY_CREATOR_FACES':
    'constant',
  'features/boost/boost-position.ts:boostReadInflight': 'in-flight dedupe',
  'features/home/feed-read-reveal.ts:revealListeners': 'listeners',
  'features/market/owned-token-hide.ts:hiddenByOwner':
    'viewer hides until confirm',
  'features/protocol/protocol-proposal-ledger.ts:confirmedProposals':
    'confirm ledger',
  'features/scarces/collection-pass-deep-link.ts:passDeepLinkDropTimers':
    'timers',
  'features/scarces/collection-pass-deep-link.ts:passDeepLinkIntent':
    'one-shot intent',
  'features/scarces/collections-data.ts:collectionReadsInFlight':
    'in-flight dedupe',
  'features/scarces/scarce-embed-ledger.ts:batches': 'in-flight dedupe',
  'lib/account-key-posture.ts:signedCurveByAccount': 'signed-in accounts',
  'lib/app-gateway-auth.ts:silentAuthPromises': 'in-flight dedupe',
  'lib/app-gateway-auth.ts:walletAuthPromises': 'in-flight dedupe',
  'lib/app-social-session.ts:lifecycleInflight': 'in-flight dedupe',
  'lib/browser-storage.ts:memoryLocal': 'storage fallback',
  'lib/browser-storage.ts:memorySession': 'storage fallback',
  'lib/composer-thread-draft.ts:memoryFiles': 'drafts',
  'lib/composer-thread-draft.ts:storedBeats': 'drafts',
  'lib/guild-membership-action-pending.ts:pendingByKey': 'pending actions',
  'lib/near-query-dedupe.ts:inflight': 'in-flight dedupe',
  'lib/os-write-dock-draft.ts:storedTexts': 'drafts',
  'lib/post-engagement-global.ts:globalRows': 'viewer state',
  'lib/public-read-fetch-dedupe.ts:inflight': 'in-flight dedupe',
  'features/messages/dm-deleted-ids.ts:caches':
    'deleted-id walk for the signed-in mailbox',
  'lib/link-preview-guard.ts:hits': 'preview rate-limit window',
  'app/api/revalidate/profile/route.ts:lastRevalidatedAt':
    'revalidate rate-limit window',
  'lib/public-profile-face-idb.ts:pendingWrites':
    'debounced IndexedDB write batch',
  'lib/scarce-collection-saves-global.ts:overrides': 'viewer state',
  'lib/viewer-block-global.ts:globalOutgoingLedger': 'viewer state',
  'lib/viewer-endorsement-global.ts:globalLedger': 'viewer state',
  'lib/viewer-mute-global.ts:globalLedger': 'viewer state',
  'lib/viewer-standing-global.ts:globalLedger': 'viewer state',
};

/** Module-level sets that are not caches. Same bar as `NOT_CACHES`. */
const NOT_SET_CACHES: Record<string, string> = {
  'lib/compose-failure.ts:WALLET_LINES': 'constant',
  'lib/link-preview.ts:BLOCKED_HOSTS': 'constant',
  'lib/link-preview.ts:IMAGE_TYPES': 'constant',
  'lib/os-write-dock-draft.ts:listeners': 'listeners',
  'lib/place-history.ts:appHistoryListeners': 'listeners',
  'components/panels/network-standing-handoff.ts:listeners': 'listeners',
  'components/portfolio/portfolio-customize.tsx:SIGNATURE_HUE_PREVIEW_KEYS':
    'constant',
  'components/providers/notifications-host.tsx:listeners': 'listeners',
  'components/ui/os-text-fold.tsx:cappedFoldJobs': 'one-frame layout batch',
  'components/ui/rolling-number.tsx:reducedMotionListeners': 'listeners',
  'components/wallet/profile-links-editor.tsx:PHOTO_TYPES': 'constant',
  'features/collectibles/collectibles-page-panel.tsx:collectiblesVaultDirty':
    'dirty flags until the next vault fetch',
  'features/discover/discover-catalog.ts:NETWORK_ACCOUNT_LABELS': 'constant',
  'features/discover/discover-community-ranking.ts:PRIORITY_DAO_ACCOUNTS':
    'constant',
  'features/home/feed-read-bridge.ts:listeners': 'listeners',
  'features/market/market-listings.ts:SCARCE_MINT_OPS': 'constant',
  'features/protocol/dao-boost-lock.ts:VALID_MONTHS': 'constant',
  'features/protocol/dao-proposals-overlay-open.ts:listeners': 'listeners',
  'features/protocol/protocol-feed-filters.ts:PROTOCOL_DAO_VOTES': 'constant',
  'features/protocol/protocol-policy-presets.ts:EDITABLE_PERMISSION_IDS':
    'constant',
  'features/protocol/protocol-policy.ts:PROTOCOL_EDITABLE_PERMISSION_IDS':
    'constant',
  'features/protocol/protocol-proposal-events-client.ts:listeners': 'listeners',
  'features/scarces/collection-activity-map.ts:SEAT_LABELS': 'constant',
  'features/scarces/collection-page-panel.tsx:MINT_ACTIVITY_OPS': 'constant',
  'features/scarces/drop-audio.ts:DROP_AUDIO_MIMES': 'constant',
  'features/scarces/drop-compose-draft.ts:listeners': 'listeners',
  'features/scarces/drop-facets.ts:ART_IDS': 'constant',
  'features/scarces/drop-facets.ts:COUPON_IDS': 'constant',
  'features/scarces/drop-facets.ts:CUSTOM_IDS': 'constant',
  'features/scarces/drop-facets.ts:MEMBERSHIP_IDS': 'constant',
  'features/scarces/drop-facets.ts:MUSIC_IDS': 'constant',
  'features/scarces/drop-facets.ts:TICKET_IDS': 'constant',
  'features/scarces/drop-facets.ts:WRITING_IDS': 'constant',
  'features/scarces/drop-form-draft.ts:TEMPLATE_IDS': 'constant',
  'features/scarces/drop-writing.ts:DROP_WRITING_CHAPTER_TEXT_MIMES':
    'constant',
  'features/scarces/drop-writing.ts:DROP_WRITING_MIMES': 'constant',
  'features/scarces/held-postcard-return.ts:listeners': 'listeners',
  'features/scarces/hub-manage-sheets.tsx:HUB_IMAGE_TYPES': 'constant',
  'features/scarces/scarce-token-history.ts:HIDDEN_OPERATIONS': 'constant',
  'features/scarces/scarce-token-history.ts:NO_PRICE': 'constant',
  'features/scarces/scarce-transfer-note.ts:MARKETPLACE_MEMO_SET': 'constant',
  'features/scarces/use-scarce-transfer-copies.ts:listeners': 'listeners',
  'lib/account-key-posture.ts:explicitMlDsaWallet': 'signed-in accounts',
  'lib/activity-notification-groups.ts:GROUP_TYPES': 'constant',
  'lib/app-cache.ts:registry': 'cache registry',
  'lib/app-discover-tokens.ts:PROTOCOL_FT_IDS': 'constant',
  'lib/app-passkey-lock.ts:listeners': 'listeners',
  'lib/app-reward-burst-copy.ts:SOCIAL_STAND_BATCH_ACTIONS': 'constant',
  'lib/app-reward-events.ts:creditListeners': 'listeners',
  'lib/app-routes.ts:DROPS_KIND_VALUES': 'constant',
  'lib/app-routes.ts:DROPS_SORT_VALUES': 'constant',
  'lib/app-routes.ts:LEADERBOARD_TRACK_VALUES': 'constant',
  'lib/app-routes.ts:MARKET_SORT_VALUES': 'constant',
  'lib/browser-path.ts:listeners': 'listeners',
  'lib/browser-storage.ts:memoryOnlyLocal': 'storage fallback',
  'lib/browser-storage.ts:memoryOnlySession': 'storage fallback',
  'lib/catalog-trade.ts:collectiblesForgets': 'listeners',
  'lib/catalog-trade.ts:dropForgets': 'listeners',
  'lib/catalog-trade.ts:dropReprices': 'listeners',
  'lib/catalog-trade.ts:marketForgets': 'listeners',
  'lib/catalog-trade.ts:marketReprices': 'listeners',
  'lib/endorsement-media.ts:ENDORSEMENT_IMAGE_MIMES': 'constant',
  'lib/endorsement-media.ts:ENDORSEMENT_VIDEO_MIMES': 'constant',
  'lib/guild-membership-action-pending.ts:listeners': 'listeners',
  'lib/home-feed-amplify-epoch.ts:amplifyConfirmedListeners': 'listeners',
  'lib/media-face-history.ts:claimed': 'one-shot history claims',
  'lib/media-face-history.ts:seatPushedKeys': 'one-shot history claims',
  'lib/media-face-session.ts:mediaFaceHoldListeners': 'listeners',
  'lib/notification-display.ts:NOTIFICATION_POST_REF_REACTION_AUTHORS':
    'constant',
  'lib/notification-display.ts:SOCIAL_SNIPPET_TYPES': 'constant',
  'lib/overlay-routes.ts:FULL_PAGE_PORTFOLIO_PANELS': 'constant',
  'lib/page-drawer-meta.ts:PROFILE_UPDATE_FIELDS': 'constant',
  'lib/peer-messaging-reach.ts:REMOVE_OPERATIONS': 'constant',
  'lib/portfolio-shelf-hop.ts:listeners': 'listeners',
  'lib/post-engagement-global.ts:globalReactionPending': 'viewer state',
  'lib/post-engagement-global.ts:globalSavePending': 'viewer state',
  'lib/post-engagement-global.ts:globalSharePending': 'viewer state',
  'lib/post-engagement-global.ts:listeners': 'listeners',
  'lib/post-media.ts:POST_IMAGE_MIMES': 'constant',
  'lib/post-media.ts:POST_VIDEO_MIMES': 'constant',
  'lib/profile-about-photos.ts:PHOTO_ACCEPT': 'constant',
  'lib/profile-social-links.ts:LINKEDIN_PATH_PREFIXES': 'constant',
  'lib/profile-social-links.ts:YOUTUBE_PATH_PREFIXES': 'constant',
  'lib/profile-store-available.ts:BUYABLE_STORE_DROP_STATUSES': 'constant',
  'lib/resolve-account.ts:RESERVED_APP_SEGMENTS': 'constant',
  'lib/scarce-collection-saves-global.ts:baseSavedIds': 'viewer state',
  'lib/scarce-collection-saves-global.ts:listeners': 'listeners',
  'lib/scarce-collection-saves-global.ts:pendingIds': 'viewer state',
  'lib/sheet-z.ts:osDropSheetListeners': 'listeners',
  'lib/shelf-hop-article-park.ts:listeners': 'listeners',
  'lib/viewer-block-global.ts:globalApiIncoming': 'viewer state',
  'lib/viewer-block-global.ts:globalApiOutgoing': 'viewer state',
  'lib/viewer-block-global.ts:globalPendingTargets': 'viewer state',
  'lib/viewer-block-global.ts:listeners': 'listeners',
  'lib/viewer-endorsement-global.ts:globalPendingTargets': 'viewer state',
  'lib/viewer-endorsement-global.ts:listeners': 'listeners',
  'lib/viewer-mute-global.ts:globalApiMuted': 'viewer state',
  'lib/viewer-mute-global.ts:globalPendingTargets': 'viewer state',
  'lib/viewer-mute-global.ts:listeners': 'listeners',
  'lib/viewer-standing-global.ts:globalPendingTargets': 'viewer state',
  'lib/viewer-standing-global.ts:listeners': 'listeners',
  'lib/viewer-standing-global.ts:standConfirmedListeners': 'listeners',
  'lib/writing-shelf-warm.ts:listeners': 'listeners',
  'lib/profile-place-open.ts:placeListeners': 'listeners',
  'server/near-rpc-bff.ts:ONSOCIAL_RPC_METHODS': 'constant',
  'server/ref-swap.ts:appSwapDirectPoolIds': 'constant',
};

const MODULE_MAP = /^(?:export )?(?:const|let) (\w+)(?:: [^=]+)? = new Map\b/;
const MODULE_SET = /^(?:export )?(?:const|let) (\w+)(?:: [^=]+)? = new Set\b/;
const INNER_MAP = /(?:const|let) (\w+)(?:: [^=]+)? = new Map\b/;
const INNER_SET = /(?:const|let) (\w+)(?:: [^=]+)? = new Set\b/;
const MODULE_FN = /^(?:export )?(?:async )?function (\w+)/;
const MODULE_ARROW = /^(?:export )?(?:const|let) (\w+) = (?:async )?\(/;

/**
 * Maps and sets created inside a module factory. Call-local indexes die
 * with the call. A factory that keeps the collection must be listed here.
 */
const NOT_INNER_CACHES: Record<string, string> = {
  'components/providers/app-smooth-scroll-provider.tsx:instances':
    'live Lenis binds',
  'features/guilds/composer-drop-picker.tsx:byKey': 'call local',
  'features/market/market-page-panel.tsx:byKey': 'call local',
  'lib/discover-recommended.ts:sharedBy': 'call local',
  'lib/discover-recommended.ts:displayId': 'call local',
  'lib/feed-threads.ts:byPath': 'call local',
  'lib/feed-threads.ts:byRef': 'call local',
  'lib/rally-season.ts:merged': 'call local',
  'lib/variation-cover-collage.ts:bySeat': 'call local',
};

const NOT_INNER_SET_CACHES: Record<string, string> = {
  'components/providers/app-smooth-scroll-provider.tsx:live':
    'live Lenis binds',
  'features/collectibles/collectibles-holding-row.tsx:asks': 'call local',
  'features/home/home-feed-visible.ts:seen': 'call local',
  'features/home/home-hashtag-search.ts:seen': 'call local',
  'features/home/home-ticker-search.ts:seen': 'call local',
  'features/home/post-card.tsx:keys': 'call local',
  'features/home/post-mentions.ts:seen': 'call local',
  'features/home/profile-feed-client.tsx:seen': 'call local',
  'features/messages/dm-conversations.ts:seen': 'call local',
  'features/messages/messages-panel.tsx:seen': 'call local',
  'features/protocol/dao-group-roles.ts:seen': 'call local',
  'features/protocol/protocol-card-view.ts:voted': 'call local',
  'features/protocol/protocol-picker-sections.ts:commonIdSet': 'call local',
  'features/protocol/protocol-policy.ts:selected': 'call local',
  'features/scarces/app-roster-parse.ts:seen': 'call local',
  'features/scarces/hub-roster.ts:seen': 'call local',
  'features/scarces/scarce-lyrics-view.tsx:listeners': 'playhead clock',
  'features/scarces/scarce-transfer.ts:seenTokens': 'call local',
  'features/scarces/scarce-transfer.ts:seenAccounts': 'call local',
  'features/scarces/variation-set-traits.ts:seen': 'call local',
  'lib/app-near-rpc-auth.ts:origins': 'call local',
  'lib/app-near-rpc-auth.ts:allowedOrigins': 'call local',
  'lib/browser-storage.ts:keys': 'call local',
  'lib/composer-thread-draft.ts:keys': 'call local',
  'lib/discover-recommended.ts:excluded': 'call local',
  'lib/discover-recommended.ts:friendSet': 'call local',
  'lib/feed-threads.ts:members': 'call local',
  'lib/intent-prefetch.ts:seen': 'prefetch session',
  'lib/owned-holdings-refresh.ts:seen': 'call local',
  'lib/pinned-page-catalog.ts:releasedIds': 'call local',
  'lib/profile-tag-editor.ts:seen': 'call local',
  'lib/scarce-collection-saves-global.ts:next': 'call local',
  'lib/scarce-track-love.ts:viewerLoved': 'call local',
  'lib/scarce-track-love.ts:rollingLoved': 'call local',
  'lib/viewer-endorsement-ledger.ts:seen': 'call local',
  'lib/viewer-endorsement-ledger.ts:rightSet': 'call local',
  'lib/viewer-mute-block-filter.ts:set': 'call local',
  'lib/viewer-standing-ledger.ts:seen': 'call local',
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) {
      return [];
    }
    return [full];
  });
}

function moduleCollections(pattern: RegExp): string[] {
  const found: string[] = [];
  for (const file of sourceFiles(SRC)) {
    const path = relative(SRC, file).split(sep).join('/');
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const name = pattern.exec(line)?.[1];
      if (name) found.push(`${path}:${name}`);
    }
  }
  return found.sort();
}

function factoryCollections(kind: 'Map' | 'Set'): string[] {
  const pattern = kind === 'Map' ? INNER_MAP : INNER_SET;
  const found = new Set<string>();
  for (const file of sourceFiles(SRC)) {
    const path = relative(SRC, file).split(sep).join('/');
    let depth = 0;
    let fn: string | null = null;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (depth === 0) {
        fn = MODULE_FN.exec(line)?.[1] ?? MODULE_ARROW.exec(line)?.[1] ?? fn;
      }
      const skip =
        !fn ||
        fn.startsWith('use') ||
        /^[A-Z]/.test(fn) ||
        fn === 'createAppCache';
      if (!skip && depth > 0 && /^\s/.test(line)) {
        const name = pattern.exec(line)?.[1];
        if (name) found.add(`${path}:${name}`);
      }
      for (const ch of line) {
        if (ch === '{') depth += 1;
        if (ch === '}') depth -= 1;
      }
      if (depth <= 0) {
        depth = 0;
        fn = null;
      }
    }
  }
  return [...found].sort();
}

describe('module-level caches', () => {
  it('uses createAppCache instead of a new module Map', () => {
    const found = moduleCollections(MODULE_MAP);
    expect(found.filter((key) => !(key in NOT_CACHES))).toEqual([]);
    expect(
      Object.keys(NOT_CACHES).filter((key) => !found.includes(key))
    ).toEqual([]);
  });

  it('uses createAppCache instead of a new module Set', () => {
    const found = moduleCollections(MODULE_SET);
    expect(found.filter((key) => !(key in NOT_SET_CACHES))).toEqual([]);
    expect(
      Object.keys(NOT_SET_CACHES).filter((key) => !found.includes(key))
    ).toEqual([]);
  });

  it('scans Maps created inside a module factory', () => {
    const found = factoryCollections('Map');
    expect(found.filter((key) => !(key in NOT_INNER_CACHES))).toEqual([]);
    expect(
      Object.keys(NOT_INNER_CACHES).filter((key) => !found.includes(key))
    ).toEqual([]);
  });

  it('scans Sets created inside a module factory', () => {
    const found = factoryCollections('Set');
    expect(found.filter((key) => !(key in NOT_INNER_SET_CACHES))).toEqual([]);
    expect(
      Object.keys(NOT_INNER_SET_CACHES).filter((key) => !found.includes(key))
    ).toEqual([]);
  });
});
