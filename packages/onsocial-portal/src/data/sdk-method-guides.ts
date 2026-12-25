import type { PortalAccent } from '@/lib/portal-colors';

export type SdkMethodGuideExample = {
  title: string;
  description: string;
  code: string;
};

export type SdkMethodGuide = {
  slug: string;
  title: string;
  badge: string;
  accent: PortalAccent;
  summary: string;
  bestFor: string[];
  buildOrder: string[];
  primaryMethods: string[];
  readMethods: string[];
  transactionModel: string[];
  examples: SdkMethodGuideExample[];
  notes: string[];
  playgroundHref?: string;
};

export const SDK_METHOD_GUIDES: SdkMethodGuide[] = [
  {
    slug: 'identity-content',
    title: 'Profiles and posts',
    badge: 'Content',
    accent: 'blue',
    summary:
      'Build profiles, posts, replies, quotes, reactions, saves, standings, endorsements, and attestations using the high-level social modules first.',
    bestFor: [
      'Profile setup and account identity surfaces.',
      'Feeds, thread composers, reactions, bookmarks, and social proof.',
      'Apps that need immediate post readback plus indexed discovery later.',
    ],
    buildOrder: [
      'Auth: os.auth.completeAppHandoff for a listed community site, or wallet + os.auth.setToken for a first-party app.',
      'Write through os.profiles, os.posts, os.reactions, os.saves, os.standings, os.endorsements, or os.attestations.',
      'Read the exact path back with os.social.getOne or os.social.get immediately after the write.',
      'Use os.query.feed, os.query.threads, or other indexed helpers for product lists once the indexer catches up.',
    ],
    primaryMethods: [
      'os.profiles.update(profile)',
      'os.profiles.get(accountId) and os.profiles.getMany(accountIds)',
      'os.profiles.avatarMedia/bannerMedia/resolveMedia for media objects',
      'os.posts.create(post, postId?)',
      'os.posts.reply(parent, reply, replyId?)',
      'os.posts.quote(ref, quote, quoteId?)',
      'os.posts.repost(ref) and os.posts.groupPost/groupReply/groupQuote/groupRepost',
      'os.reactions.add/remove/toggle/summary',
      'os.saves.add/remove/toggle/list/get/has',
      'os.standings.add/remove/toggle/has/counts',
      'os.standings.listOutgoing/listIncoming (+Detailed) and mutualCount/mutualList',
      'os.standings.networkSample for orbit-map samples: viewer-known first, then endorsed, then newest',
      'os.standings.* — viewerStandsWith, profilePreview, listPage, enrichPeers, and the rest',
      'os.blocks.add/remove/toggle/has/eitherWay and listOutgoing/listIncoming',
      'os.blocks.* — Detailed list variants and viewerBlocks',
      'os.endorsements.* and os.attestations.*',
    ],
    readMethods: [
      'os.social.getOne("post/" + postId, authorId) for fresh source-of-truth reads.',
      'os.query.feed.recent/fromAccounts/pulse/byHashtag/byTicker/byPlace',
      'os.query.threads.replies/tree',
      'os.query.feed.recent({ author, limit }) for indexed feed surfaces.',
      'os.query.threads.replies(author, postId) and os.query.threads.tree(author, postId) for thread views.',
      'os.query.reactions.counts(author, path) for aggregate reaction counts.',
      'os.query.standings.* and os.query.endorsements.* for indexed social-graph reads.',
    ],
    transactionModel: [
      'Each high-level write is one contract action and therefore one wallet modal when defaultBroadcast is wallet.',
      'Use deterministic postId or replyId values when the UI may retry a write.',
      'When one user intent writes multiple paths, use os.social.set with builders so it becomes one atomic transaction.',
    ],
    examples: [
      {
        title: 'Create a profile, post, reply, and read the thread',
        description:
          'This assumes the client already has wallet broadcast configured for browser writes.',
        code: `const postId = Date.now().toString();

await os.profiles.update({
  name: 'Ada',
  bio: 'Building on OnSocial',
});

await os.posts.create(
  { text: 'gm OnSocial', access: 'public' },
  postId
);

const replyId = 'reply_' + Date.now().toString(36);
await os.posts.reply(
  { author: accountId, postId },
  { text: 'First reply on the thread', access: 'public' },
  replyId
);

const freshPost = await os.social.getOne('post/' + postId, accountId);
const indexedThread = await os.query.threads.tree(accountId, postId, {
  depth: 2,
  replyLimit: 20,
});`,
      },
    ],
    notes: [
      'Use os.posts.create/reply/quote for ordinary composers; they normalize schema fields for you.',
      'Direct social reads should drive immediate write confirmation because indexed reads can lag.',
      'Use os.social.set only when you intentionally need multiple canonical paths in the same transaction.',
    ],
    playgroundHref: '/playground?example=reply-to-post',
  },
  {
    slug: 'groups-governance',
    title: 'Groups',
    badge: 'Spaces',
    accent: 'purple',
    summary:
      'Create group spaces, manage membership, write group content, and route member-driven changes through governance instead of direct admin mutation.',
    bestFor: [
      'Communities, clubs, teams, or app-owned content spaces.',
      'Group feeds with membership checks and moderation paths.',
      'Member-driven groups where permission changes should become proposals.',
    ],
    buildOrder: [
      'Create the group with os.groups.create and a v: 1 config.',
      'Add or approve members with os.groups.addMember, approveJoin, rejectJoin, join, and leave.',
      'Write group content with os.posts.groupPost, groupReply, or groupQuote.',
      'Read group config and membership directly, then read feeds through os.query.groups.',
      'For member-driven groups, use os.permissions.grantOrPropose or revokeOrPropose for group paths.',
    ],
    primaryMethods: [
      'os.groups.create(groupId, config)',
      'os.groups.join(groupId) and os.groups.leave(groupId)',
      'os.groups.addMember/removeMember/approveJoin/rejectJoin',
      'os.groups.getConfig/getStats/getMember/isMember/isMemberDriven',
      'os.posts.groupPost/groupReply/groupQuote',
      'os.groups.post/reply/quote/repost for group-content writes on the groups module',
      'os.groups.propose/vote/listProposals/getProposal',
      'os.groups.proposeBan/proposeInviteMember/proposeMetadataUpdate and other propose* variants',
      'os.groups.blacklist/unblacklist, transferOwnership, setPrivacy, updateMetadata',
      'os.groups.* — the full group surface, including proposal tally and vote reads',
      'os.permissions.grantOrPropose and os.permissions.revokeOrPropose',
    ],
    readMethods: [
      'os.groups.getConfig(groupId) for current group settings.',
      'os.groups.isMember(groupId, accountId) before showing member-only actions.',
      'os.query.groups.feed({ groupId, limit }) for indexed group timelines.',
      'os.query.groups.post({ author, groupId, postId }) for indexed group post rows.',
      'os.query.groups.membersOf(groupId) and os.query.groups.memberCountsFor(groupIds).',
    ],
    transactionModel: [
      'Group lifecycle and member management writes are wallet or session signed contract actions.',
      'Direct admin grants require authority over the path; member-driven groups should file proposals.',
      'Group posts are social writes under group content paths and can be read directly after the transaction.',
    ],
    examples: [
      {
        title: 'Create a group and post into it',
        description:
          'Use deterministic group and post IDs if you need retry-safe setup flows.',
        code: `const groupId = 'builders_' + accountId.replace(/[^a-z0-9_-]/g, '_');
const postId = 'post_' + Date.now().toString(36);

await os.groups.create(groupId, {
  v: 1,
  name: 'Builder Room',
  description: 'A testnet group for app builders.',
  isPrivate: false,
  memberDriven: false,
  topics: ['dev'],
});

await os.groups.addMember(groupId, accountId);

await os.posts.groupPost(
  groupId,
  { text: 'Hello from the group feed', access: 'public' },
  postId
);

const config = await os.groups.getConfig(groupId);
const isMember = await os.groups.isMember(groupId, accountId);
const feed = await os.query.groups.feed({ groupId, limit: 20 });`,
      },
    ],
    notes: [
      'Treat group IDs as public namespace IDs; generate predictable, app-safe names.',
      'Member-driven governance changes are slower by design because they go through proposals.',
      'Keep group content reads split between direct confirmation and indexed timeline UI.',
    ],
    playgroundHref: '/playground?example=create-group',
  },
  {
    slug: 'permissions-storage',
    title: 'Permissions and storage',
    badge: 'Access',
    accent: 'green',
    summary:
      'Manage path-scoped permissions, key grants, IPFS uploads, and storage balances that keep write-heavy apps reliable.',
    bestFor: [
      'Delegating account-owned paths to another account or app key.',
      'Preflighting storage balance before writes, uploads, and group setup.',
      'Auditing grant history and explaining why an action is available.',
    ],
    buildOrder: [
      'Check os.storageAccount.balance before write-heavy flows.',
      'Top up with os.storageAccount.deposit when the account needs more storage.',
      'Grant account or key access with os.permissions.grant or grantKey.',
      'Check current access with os.permissions.has or os.permissions.get before showing privileged UI.',
      'Use os.query.permissions.* for history and audit screens, not current authority.',
    ],
    primaryMethods: [
      'PERMISSION.WRITE, PERMISSION.MODERATE, PERMISSION.MANAGE',
      'os.permissions.grant(grantee, path, level, expiresAt?)',
      'os.permissions.revoke(grantee, path)',
      'os.permissions.grantKey(publicKey, path, level, expiresAt?)',
      'os.permissions.revokeKey(publicKey, path)',
      'os.permissions.has(owner, grantee, path, level)',
      'os.permissions.get(owner, grantee, path)',
      'os.permissions.* — key-permission and group-admin checks (hasKeyPermission, hasGroupAdmin, …)',
      'os.storage.upload/uploadJson/uploadMany/url',
      'os.storage.* — getJson, health, and provider introspection',
      'os.dm.* — encrypted DM v1 device registration, mailbox, and media',
      'os.storageAccount.balance/deposit/withdraw/tip/sponsor',
      'os.storageAccount.* — pool funding, sponsor quotas, and sponsorship reads',
    ],
    readMethods: [
      'os.permissions.has(owner, grantee, path, level) for current on-chain authority.',
      'os.permissions.get(owner, grantee, path) for the current permission level.',
      'os.query.permissions.history(accountId) for indexed grant/revoke timelines.',
      'os.query.permissions.grantsBy/grantsTo/keyGrantsBy for audit tables.',
      'os.storageAccount.balance(accountId) for live storage balance checks.',
    ],
    transactionModel: [
      'Storage deposits attach value, so browser flows should use wallet broadcast.',
      'Direct permission grants are admin-style writes; use wait: true or confirmation in critical flows when available.',
      'Permission query helpers are indexed history and can lag; use os.permissions.has/get for decisions.',
    ],
    examples: [
      {
        title: 'Top up storage, grant a path, and verify access',
        description:
          'Use relative paths for grants, then use the current-state helpers for authorization checks.',
        code: `import { NEAR, PERMISSION } from '@onsocial/sdk';

const path = 'playground/permissions/write/';
const grantee = 'app.' + accountId;

const before = await os.storageAccount.balance(accountId);
if (!before || before.balance === '0') {
  await os.storageAccount.deposit(NEAR('0.1'));
}

await os.permissions.grant(grantee, path, PERMISSION.WRITE);

const canWrite = await os.permissions.has(
  accountId,
  grantee,
  path,
  PERMISSION.WRITE
);

const level = await os.permissions.get(accountId, grantee, path);
const history = await os.query.permissions.history(accountId, { limit: 20 });`,
      },
    ],
    notes: [
      'Never put API keys in public browser code; storage uploads through the gateway should use user auth or server mediation.',
      'Grant the narrowest path that lets the app work.',
      'Keep permission checks separate from indexed audit history in UI copy and code.',
    ],
    playgroundHref: '/playground?example=grant-permission',
  },
  {
    slug: 'indexed-reads',
    title: 'Indexed reads',
    badge: 'Queries',
    accent: 'gold',
    summary:
      'Use typed query modules for feeds, threads, group timelines, reactions, permissions, storage events, discovery, and analytics once indexer lag is acceptable.',
    bestFor: [
      'Feed screens, search/discovery surfaces, history tables, and dashboards.',
      'Thread trees and reply lists that need aggregation or pagination.',
      'Server-side reporting and app analytics using GraphQL helpers.',
    ],
    buildOrder: [
      'Use direct reads for immediate confirmation after writes.',
      'Use the typed os.query helpers for list and history views.',
      'Show a pending state when a direct read succeeds but the indexed read has not caught up.',
      'Use os.query.graphql or os.query.raw only when typed helpers do not cover the surface yet.',
    ],
    primaryMethods: [
      'os.query.feed.recent(opts)',
      'os.query.feed.* — recent, fromAccounts, pulse, byHashtag, byTicker, byPlace',
      'os.query.threads.replies(author, postId, opts)',
      'os.query.threads.tree(author, postId, opts)',
      'os.query.threads.* — quotes, reposters, counts, and path-based variants',
      'os.query.groups.feed({ groupId, limit })',
      'os.query.groups.* — browse, membersOf, memberCountsFor, conversation, thread, quotes',
      'os.query.profiles.*',
      'os.query.reactions.counts(author, path)',
      'os.query.reactions.* — statesForPosts and other reaction reads',
      'os.query.getLimits() for server-enforced max page sizes per namespace',
      'os.query.graphql({ query, variables })',
      'os.subscribe.scarces.* — realtime mint/list/sale/transfer subscriptions',
    ],
    readMethods: [
      'os.social.getOne(path, accountId) when you need the current contract state.',
      'os.query.feed.recent for home, profile, or app feed lists.',
      'os.query.threads.tree for a full conversation shape.',
      'Social graph: os.query.graph.*, os.query.standings.*, os.query.blocks.*, os.query.saves.*, os.query.endorsements.*, os.query.attestations.*',
      'Discovery: os.query.hashtags.*, os.query.tickers.*, os.query.places.*, os.query.stats.*',
      'Economy: os.query.scarces.*, os.query.rewards.*, os.query.token.*, os.query.boost.*, os.query.socialSpend.*',
      'Platform: os.query.pages.*, os.query.jobs.*, os.query.offers.*, os.query.storage.*, os.query.permissions.*, os.query.governance.*',
      'Escape hatches: os.query.raw.* and os.query.graphql when typed helpers do not cover the surface yet.',
    ],
    transactionModel: [
      'Indexed reads do not sign transactions.',
      'API keys are appropriate on trusted servers for protected query lanes.',
      'A successful write does not guarantee the indexer has already produced the matching row.',
    ],
    examples: [
      {
        title: 'Read a post directly, then render indexed surfaces',
        description:
          'This is the pattern to use after any write that should appear in feeds or threads.',
        code: `const freshPost = await os.social.getOne('post/' + postId, authorId);

const [profileFeed, thread, reactions] = await Promise.all([
  os.query.feed.recent({ author: authorId, limit: 20 }),
  os.query.threads.tree(authorId, postId, {
    depth: 3,
    replyLimit: 20,
    quoteLimit: 20,
    includeQuotes: true,
  }),
  os.query.reactions.counts(authorId, 'post/' + postId),
]);

const pendingIndexer =
  Boolean(freshPost) &&
  !profileFeed.items.some((row) => row.postId === postId);`,
      },
    ],
    notes: [
      'Do not block write success on indexed rows appearing immediately.',
      'Keep direct and indexed result labels visible in developer tools and examples.',
      'Prefer typed helpers before raw GraphQL so method names stay teachable.',
    ],
    playgroundHref: '/playground?example=query-post-thread',
  },
  {
    slug: 'economy',
    title: 'Scarces',
    badge: 'Value',
    accent: 'pink',
    summary:
      'Mint scarces, run marketplace actions, inspect rewards, read token state, and connect social posts to collectible or reward flows.',
    bestFor: [
      'Collectible posts, scarce minting, marketplace listings, and receipts.',
      'Reward balances, partner credits, and claim surfaces.',
      'Token and boost state that needs read-only product UI.',
    ],
    buildOrder: [
      'Choose whether the asset starts as a post, uploaded media, or an existing IPFS CID.',
      'Use os.scarces.fromPost when the scarce should preserve source-post provenance.',
      'Use os.scarces.tokens for direct NFT mint, transfer, burn, renew, redeem, or refund flows.',
      'Use os.scarces.market, auctions, or offers for exchange flows.',
      'Use os.rewards, os.token, and os.boost for balances and related economy state.',
    ],
    primaryMethods: [
      'os.scarces.tokens.mint/get/transfer/batchTransfer/burn/renew/redeem',
      'os.scarces.tokens.* — renewMany, revoke, claimRefund, and the full token surface',
      'os.scarces.fromPost.mint(post, opts)',
      'os.scarces.fromPost.list(post, priceNear, opts)',
      'os.scarces.fromPost.* — createDrop, embed, and mintReceipt',
      'os.scarces.market.sell/delist/purchase',
      'os.scarces.market.* — delistExternal and updateSalePrice',
      'os.scarces.collections.create/mintFrom/purchaseFrom',
      'os.scarces.collections.* — allowlists, airdrops, variation sets, timing, and lifecycle',
      'os.scarces.auctions.* and os.scarces.offers.*',
      'os.scarces.lazy.* — gasless lazy-listing create/purchase/cancel and price updates',
      'os.scarces.approvals.* and os.scarces.storage.* for marketplace operator + storage management',
      'os.scarces.apps.* for app-owned collection pools and creator allowlists',
      'os.scarces.previewTextCard(card) to preview a text-card render before minting',
      'os.mintPost(postAuthor, postId, opts?) — mint a post as a scarce, optionally listed, in one call',
      'os.rewards.credit/claim/getBalance',
      'os.rewards.getAppConfig() for reward program configuration',
      'os.socialSpend.* — spend, boostPost, supportProfile/supportEndorsement, joinRally, unlockPageMood, season claims, and build*Transaction variants',
      'os.token.* and os.boost.* reads',
    ],
    readMethods: [
      'os.query.scarces.activeListings / activeOffers for Market browse (indexer catalog).',
      'os.query.scarces.recentSales / events / tokenHistory for activity and mint times.',
      'os.scarces.tokens.get(tokenId) for NEP-171 token metadata at sheet open when catalog omits fields.',
      'Contract views for buy/bid/cancel verify and owned inventory (`nft_tokens_for_owner`).',
      'os.rewards.getBalance(accountId) for partner reward balances.',
      'os.token.* and os.boost.* helpers for read-only token and boost state.',
    ],
    transactionModel: [
      'Minting, market, auction, offer, and reward claim flows are signed writes.',
      'Gateway upload flows may upload media before the signed transaction is relayed.',
      'Use wallet broadcast for browser flows that need user-paid deposits or wallet-native signing.',
    ],
    examples: [
      {
        title: 'Mint or lazy-list a post as a scarce',
        description:
          'fromPost can read the source post, reuse post media, and store source-post provenance in token metadata.',
        code: `const sourcePost = { author: accountId, postId };

const mint = await os.scarces.fromPost.mint(
  sourcePost,
  { copies: 10 }
);

const lazyListing = await os.scarces.fromPost.list(
  sourcePost,
  '5',
  { royalty: { [accountId]: 1000 } }
);

const recentMints = await os.query.scarces.mintsBy(accountId, {
  limit: 5,
});

const liveListings = await os.query.scarces.activeListings({ limit: 40 });
const recentSales = await os.query.scarces.recentSales({ limit: 20 });`,
      },
      {
        title: 'Mint directly from metadata and a CID',
        description:
          'Use direct minting when the scarce is not attached to an OnSocial post.',
        code: `await os.scarces.tokens.mint({
  title: 'Founders badge',
  description: 'A testnet collectible for early builders.',
  mediaCid: imageCid,
  mediaHash,
  copies: 100,
  appId: 'my-app',
});`,
      },
    ],
    notes: [
      'Use fromPost for provenance; use tokens.mint for standalone assets.',
      'Market browse is indexer-first (OnAPI catalog/events). RPC is for action-time verify, owned vault, and true catalog outage — not empty markets.',
      'Listed time comes from catalog listedBlockTimestamp; minted time from scarces_events via tokenHistory on detail sheets.',
      'Keep marketplace and reward flows behind explicit user confirmation.',
      'Server-side reward crediting should use trusted auth and should not expose API keys to browsers.',
    ],
    playgroundHref: '/playground?example=mint-scarce',
  },
  {
    slug: 'advanced-control',
    title: 'Low-level',
    badge: 'Low level',
    accent: 'neutral',
    summary:
      'Drop below noun modules when you need atomic multi-path social writes, custom contract actions, raw reads, or self-hosted broadcast control.',
    bestFor: [
      'Atomic writes where one user intent spans multiple social paths.',
      'Custom contract actions that do not yet have high-level SDK helpers.',
      'Infrastructure teams wiring gateway, relayer, or wallet broadcast explicitly.',
    ],
    buildOrder: [
      'Start with high-level modules and identify the exact behavior they cannot express.',
      'Use builders plus os.social.set for atomic social data composition.',
      'Use os.execute for custom contract actions and pass wait: true when finality matters.',
      'Use os.raw.* for diagnostics, escape hatches, or infrastructure integrations.',
      'Keep broadcast target choices explicit in code review.',
    ],
    primaryMethods: [
      'os.social.set(entries)',
      'os.social.get/getOne/listKeys/countKeys',
      'os.social.* — low-level verb helpers (post, reply, react, save, endorse, standWith, …) built on the same primitives',
      'Delete a path with os.social.set(path, null)',
      'buildPostSetData/buildReplySetData/buildGroupPostSetData',
      'os.execute(action, opts?)',
      'os.raw.social, os.raw.http, os.raw.execute',
      'os.chain.* — direct contract views (getStorageBalance, getContractInfo, listKeys, countKeys, …)',
      'os.rpc.* — NEAR JSON-RPC through the gateway (call, nearProvider, url). Same OnAPI key. Free reads recent chain state; a pinned block is a paid tier.',
      'os.query.raw.byAppId / byAppJsonContains',
      "defaultBroadcast: 'gateway' | { kind: 'relayer', url } | { kind: 'wallet', signer }",
      'os.auth.setToken(token) for browser gateway auth after NEP-413 login',
    ],
    readMethods: [
      'os.social.getOne for exact owner/path reads.',
      'os.social.get for multi-path social reads.',
      'os.raw.social when you need lower-level social contract access.',
      'os.query.graphql for custom indexed views after direct state is confirmed.',
    ],
    transactionModel: [
      'os.social.set batches many social entries into one Action::Set transaction.',
      'os.execute signs and relays a single custom action to the selected contract.',
      'Gateway/session writes require an attached session unless wallet broadcast is configured.',
      'Wallet broadcast keeps public browser writes user-signed and visible in the wallet modal.',
    ],
    examples: [
      {
        title: 'Batch root post and reply into one wallet transaction',
        description:
          'This batches the root post and the reply into one wallet transaction.',
        code: `import { buildPostSetData, buildReplySetData } from '@onsocial/sdk';

const rootPostId = 'root_' + Date.now().toString(36);
const replyId = 'reply_' + Date.now().toString(36);

await os.social.set({
  ...buildPostSetData(
    { text: 'Root post', access: 'public' },
    rootPostId
  ),
  ...buildReplySetData(
    accountId,
    rootPostId,
    { text: 'Reply in the same transaction', access: 'public' },
    replyId,
    Date.now() + 1
  ),
});

const root = await os.social.getOne('post/' + rootPostId, accountId);
const reply = await os.social.getOne('post/' + replyId, accountId);`,
      },
      {
        title: 'Write and query a custom app item',
        description:
          'No schema PR. List the tile, then os.auth.completeAppHandoff on the dapp origin. Catch AppHandoffRedirect.',
        code: `const appId = 'playground';
const itemId = Date.now().toString(36);
const path = 'apps/' + appId + '/item/' + itemId;

await os.social.set({
  [path]: { title: 'Ship the board', status: 'planned' },
});

const item = await os.social.getOne(path, accountId);
const rows = await os.query.raw.byAppId(appId, { accountId, limit: 10 });
const planned = await os.query.raw.byAppJsonContains(
  appId,
  { status: 'planned' },
  { accountId, limit: 10 }
);`,
      },
      {
        title: 'Execute a custom core action',
        description:
          'Use this when the contract supports an action before the SDK has a named module method.',
        code: `await os.execute(
  {
    type: 'create_group',
    group_id: 'builders',
    config: {
      v: 1,
      name: 'Builders',
      is_private: false,
      member_driven: false,
    },
  },
  { wait: true }
);`,
      },
    ],
    notes: [
      'Advanced APIs are powerful, but the high-level modules are the safer default for app teams.',
      'Batch only paths that belong to the same user intent and should succeed or fail together.',
      'There is no os.social.delete: set a path to null to tombstone it. Direct reads treat it as gone immediately; indexed rows catch up on the next indexer pass.',
      'Use wait: true for writes where an on-chain revert must immediately stop follow-up work.',
      'Custom app JSON under apps/<appId> is queryable via byAppId. List the public tile on /onapi/apps.',
      'Listed tiles and /handoff?app=&pk= grant apps/<appId>/ to the dapp-held key. Call os.auth.completeAppHandoff({ osOrigin, appId }) on the dapp origin. First visit throws AppHandoffRedirect. Later visits restore a stored refresh token.',
    ],
    playgroundHref: '/playground?example=app-item-and-query',
  },
  {
    slug: 'platform-services',
    title: 'Auth and services',
    badge: 'Platform',
    accent: 'amber',
    summary:
      'Sign-in and session auth, notifications and push, webhooks, mutes, pages, and jobs — the service layer around the social graph.',
    bestFor: [
      'Sign-in flows: listed-site handoff or first-party wallet challenge.',
      'Notification centers, browser push, and server event sinks.',
      'Mute lists, page moods/themes, and job boards.',
    ],
    buildOrder: [
      'Pick the auth lane: os.auth.completeAppHandoff for listed sites, or os.auth.login with a NEP-413 wallet signature.',
      'Call os.auth.me to confirm the session, then attach UI to the resolved account.',
      'Layer services on top: os.notifications, os.pages, os.jobs, os.mutes.',
      'Use os.webhooks on a trusted server when your backend needs event pushes.',
    ],
    primaryMethods: [
      'os.auth.login(request) and os.auth.refresh() for wallet-challenge auth',
      'os.auth.me() and os.auth.logout()',
      'os.auth.completeAppHandoff({ osOrigin, appId }) for listed community sites',
      'os.auth.startOnSocialHandoff/restoreAppSession/refreshAppAccess for app-managed sessions',
      'os.auth.setToken(token) when you already hold a gateway JWT',
      'os.notifications.list/unreadCount/markRead',
      'os.notifications.subscribePush/unsubscribePush(endpoint) to turn push on or off for this browser',
      "os.notifications.getVapidPublicKey/getPushStatus(endpoint) for push capability and this browser's state",
      'os.notifications.createRule/listRules/deleteRule',
      'os.notifications.sendEvents for app-driven alerts',
      'os.notifications.* — the full notification surface',
      'os.webhooks.create/list/delete for server event sinks',
      'os.mutes.add/remove/list/has',
      'os.pages.get/getConfig/getTemplates',
      'os.pages.setConfig/setMood/setTheme/setSections/setVisibility/setTemplate/setMoodTint/unlockMood',
      'os.jobs.create/remove/openFor/forAccount',
      'os.offers.list/create/remove',
    ],
    readMethods: [
      'os.auth.me() for the current session identity.',
      'os.notifications.list({ recipient, limit }) and os.notifications.unreadCount(...) for inbox surfaces.',
      'os.pages.get(accountId) and os.pages.getConfig() for page state.',
      'os.jobs.openFor(accountId) and os.jobs.forAccount(...) for job board reads.',
      'os.offers.list(accountId) for standing services on a profile.',
    ],
    transactionModel: [
      'Auth, notifications, webhooks, and mutes are gateway API calls — no wallet modal.',
      'Pages, jobs, and offers writes are relayed contract writes and follow the normal broadcast rules.',
      'Keep webhooks and sendEvents on trusted servers; never ship service credentials to the browser.',
    ],
    examples: [
      {
        title: 'Sign in with a wallet challenge',
        description:
          'First-party apps exchange a NEP-413 wallet signature for a gateway JWT. login stores the token on the client.',
        code: `const challengeRes = await fetch(gatewayUrl + '/auth/challenge', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ accountId }),
});
const { challenge } = await challengeRes.json();

const signed = await wallet.signMessage({
  message: challenge.message,
  recipient: challenge.recipient,
  nonce: Uint8Array.from(atob(challenge.nonce), (c) => c.charCodeAt(0)),
});

await os.auth.login({
  accountId,
  message: challenge.message,
  signature: signed.signature,
  publicKey: signed.publicKey,
});

const me = await os.auth.me();`,
      },
      {
        title: 'Inbox, unread badge, and browser push',
        description:
          'List notifications for the signed-in account and opt the browser into push.',
        code: `const inbox = await os.notifications.list({
  recipient: accountId,
  limit: 20,
});
const unread = await os.notifications.unreadCount(accountId);

const vapidKey = await os.notifications.getVapidPublicKey();
if (vapidKey) {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: vapidKey,
  });
  const keys = subscription.toJSON().keys;
  await os.notifications.subscribePush({
    endpoint: subscription.endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
  });

  const { deviceEnabled } = await os.notifications.getPushStatus(
    subscription.endpoint
  );

  // Off for this browser only:
  await os.notifications.unsubscribePush(subscription.endpoint);
  await subscription.unsubscribe();
}`,
      },
    ],
    notes: [
      'os.auth.login stores the JWT on the client automatically; os.auth.setToken is for tokens you already hold.',
      'os.auth.refresh rotates app refresh tokens after a community handoff without another OS bounce.',
      'Push needs a service worker; subscribePush takes the endpoint plus p256dh/auth keys from the browser subscription.',
      'Each browser endpoint belongs to one account; subscribing it again moves it to the signed-in account. setPushEnabled pauses every device on the account, so use unsubscribePush for a per-device switch.',
      'DMs and mutes are account-scoped gateway lanes, not contract writes.',
    ],
  },
];

export function getSdkMethodGuide(slug: string) {
  return SDK_METHOD_GUIDES.find((guide) => guide.slug === slug);
}
