// ---------------------------------------------------------------------------
// @onsocial/sdk — public API
// ---------------------------------------------------------------------------

export { OnSocial } from './client.js';
export type {
  ExecuteAction,
  ExecuteOptions,
  MintPostOptions,
  MintPostResult,
} from './client.js';
export { OnSocialError, RelayExecutionError } from './internal/http.js';
export { SessionRequiredError } from './internal/session-bridge.js';

// Modules (for advanced composition)
export { AuthModule } from './internal/auth.js';
export {
  APP_HANDOFF_APP_PARAM,
  APP_HANDOFF_CODE_PARAM,
  APP_ID_RE,
  AppHandoffRedirect,
  OS_HANDOFF_APP_PARAM,
  OS_HANDOFF_PATH,
  OS_HANDOFF_PK_PARAM,
  buildAppHandoffUrl,
  buildOsAppHandoffUrl,
  communityAppSessionPath,
  isAppHandoffRedirect,
  normalizeAppId,
  parseAppHandoffFromUrl,
  stripAppHandoffFromUrl,
} from './auth-handoff.js';
export type { AppHandoffParams } from './auth-handoff.js';
export {
  SocialModule,
  resolvePostMedia,
  buildPostSetData,
  buildProfileSetData,
  profileMetaFromBio,
  PROFILE_LOCATION_MAX,
  normalizeProfileLocationInput,
  profileLocationFromMaterialised,
  sanitizeProfileLocationDraft,
  PROFILE_LEAD_MAX,
  normalizeProfileLeadInput,
  profileLeadFromMaterialised,
  sanitizeProfileLeadDraft,
  PROFILE_ABOUT_ALIGN_DEFAULT,
  PROFILE_ABOUT_ALIGN_OPTIONS,
  normalizeProfileAboutAlign,
  profileAboutAlignFromMaterialised,
  PROFILE_INDUSTRY_MAX,
  PROFILE_INDUSTRY_OPTIONS,
  PROFILE_INDUSTRY_WRITE_IN,
  isProfileIndustryWriteIn,
  isProfileIndustryWriteInMode,
  matchProfileIndustryOption,
  normalizeProfileIndustryInput,
  discoverIndustryChoiceOptions,
  profileIndustryChoiceOptions,
  profileIndustryDrawerValue,
  profileIndustryFromMaterialised,
  profileOrgLineLabel,
  sanitizeProfileIndustryDraft,
  PROFILE_FACE_KIND_OPTIONS,
  PROFILE_KIND_OPTIONS,
  editorFaceKind,
  normalizeProfileKindInput,
  parseProfileKind,
  profileAvatarShapeForFace,
  profileAvatarShapeFromKind,
  profileKindFaceLabel,
  profileKindFromMaterialised,
  profileKindShowsCrafts,
  profileKindShowsIndustry,
  resolveDisplayProfileKind,
  splitRichText,
  normalizeAutolinkUrl,
  autolinkDisplayHost,
  OS_RICH_CHIP_ATTR,
  decorateRichTextChips,
  getRichTextCaretOffset,
  getRichTextSelectionOffsets,
  richTextSegmentsToChipHtml,
  setRichTextCaretOffset,
  setRichTextSelectionOffsets,
  unwrapRichTextChips,
  PROFILE_BIO_LIST_PREFIX,
  continueProfileBioListOnEnter,
  isProfileBioHashtagLine,
  isProfileBioHeadingLine,
  isProfileBioListLine,
  isProfileBioRangeBold,
  isProfileBioRangeHeading,
  isProfileBioRangeItalic,
  isProfileBioRangeList,
  profileAboutBlocks,
  profileBioClipboardAsMarkdown,
  profileBioBoldRanges,
  profileBioHtmlToMarkdown,
  profileBioItalicRanges,
  profileBioLineSpansTouching,
  profileBioMarkdownToHtml,
  profileBioMarkRanges,
  profileBioPlainPreview,
  profileBioWordBounds,
  splitProfileBioBoldDisplayRuns,
  splitProfileBioBoldEditorRuns,
  splitProfileBioInlineDisplayRuns,
  splitProfileBioItalicDisplayRuns,
  splitProfileBioItalicEditorRuns,
  stripProfileBioListPrefix,
  toggleProfileBioBold,
  toggleProfileBioHeading,
  toggleProfileBioItalic,
  toggleProfileBioList,
  buildReactionSetData,
  buildReactionRemoveData,
  buildReplySetData,
  buildQuoteSetData,
  buildRepostSetData,
  buildGroupPostSetData,
  buildGroupPostPath,
  buildGroupReplySetData,
  buildGroupQuoteSetData,
  buildGroupRepostSetData,
  buildStandingRemoveData,
  buildStandingSetData,
  buildSaveSetData,
  buildSaveRemoveData,
  JOB_DESCRIPTION_MAX,
  JOB_TITLE_MAX,
  JOB_URL_MAX,
  buildJobRemoveData,
  buildJobSetData,
  createJobId,
  formatJobEndsLabel,
  formatJobClosesLabel,
  formatJobListingMetaLabel,
  hiringLineAriaLabel,
  hiringLineLabel,
  isJobOpen,
  jobDateInputFromEnds,
  jobEndsFromDateInput,
  jobPath,
  normalizeJobDescription,
  normalizeJobTitle,
  normalizeJobUrl,
  sortAccountJobs,
  todayDateInput,
  OFFER_DESCRIPTION_MAX,
  OFFER_MAX,
  OFFER_TITLE_MAX,
  OFFER_URL_MAX,
  buildOfferRemoveData,
  buildOfferSetData,
  createOfferId,
  normalizeOfferDescription,
  normalizeOfferTitle,
  normalizeOfferUrl,
  offerLineAriaLabel,
  offerLineLabel,
  offerMaxForKind,
  offerPath,
  parseOfferKeyEntry,
  sortOffers,
  buildEndorsementSetData,
  buildEndorsementRemoveData,
  normalizeEndorsementTopic,
  buildAttestationSetData,
  buildAttestationRemoveData,
} from './modules/social.js';
export type {
  SaveBuildInput,
  EndorsementBuildInput,
  JobBuildInput,
  OfferBuildInput,
  OfferRecord,
  AttestationBuildInput,
  AttestationSignatureInput,
  ProfileBioMeta,
  ProfileAvatarShape,
  ProfileAboutAlign,
  ProfileIndustryChoice,
  ProfileIndustryOption,
  ProfileIndustrySection,
  RichTextSegment,
  ProfileAboutBlock,
  ProfileBioBoldRange,
  ProfileBioBoldRun,
  ProfileBioInlineRun,
  ProfileBioItalicRange,
  ProfileBioItalicRun,
  ProfileBioMarkRange,
  ProfileBioMarkRun,
} from './modules/social.js';
export { ScarcesModule } from './modules/scarces/index.js';
export {
  ScarcesTokensApi,
  ScarcesCollectionsApi,
  ScarcesMarketApi,
  ScarcesAuctionsApi,
  ScarcesOffersApi,
  ScarcesLazyApi,
  ScarcesFromPostApi,
  ScarcesAppsApi,
} from './modules/scarces/index.js';
export type { PostScarceEmbed } from './modules/scarces/from-post.js';
export { derivePostScarceStatus } from './modules/scarces/from-post.js';
export type {
  AppConfigInput,
  AllowlistEntry,
  ScarceTokenMetadata,
  ScarceTokenView,
} from './modules/scarces/index.js';
export {
  buildQuickMintAction,
  buildTransferScarceAction,
  buildBatchTransferAction,
  buildBurnScarceAction,
  buildCreateCollectionAction,
  buildMintFromCollectionAction,
  buildPurchaseFromCollectionAction,
  buildAirdropAction,
  buildPauseCollectionAction,
  buildResumeCollectionAction,
  buildDeleteCollectionAction,
  buildListNativeScarceAction,
  buildDelistNativeScarceAction,
  buildPurchaseNativeScarceAction,
  buildListAuctionAction,
  buildPlaceBidAction,
  buildSettleAuctionAction,
  buildCancelAuctionAction,
  buildMakeOfferAction,
  buildCancelOfferAction,
  buildAcceptOfferAction,
  buildMakeCollectionOfferAction,
  buildCancelCollectionOfferAction,
  buildAcceptCollectionOfferAction,
  buildCreateLazyListingAction,
  buildPurchaseLazyListingAction,
  extractPostMedia,
  inferPostScarceKind,
  nearToYocto,
} from './builders/scarces/index.js';
export type {
  ExtractedPost,
  MintFromPostOptions,
  PlayableMediaRef,
  PostScarceKind,
  PostSource,
  BatchTransferEntry,
  TokenMetadata,
} from './builders/scarces/index.js';
export { RewardsModule } from './modules/rewards.js';
export {
  buildClaimAction,
  buildCreditRewardAction,
} from './modules/rewards.js';
export {
  PLATFORM_REWARD_ACTIONS,
  PLATFORM_REWARD_ACTIONS_SET,
  isPlatformRewardAction,
} from './platform-reward-actions.js';
export type {
  PlatformRewardAction,
  SocialPlatformRewardAction,
} from './platform-reward-actions.js';
export {
  PLATFORM_REWARD_ELIGIBILITY_RETRY_MS,
  normalizePlatformRewardAccountId,
  normalizePlatformRewardTopic,
  hasPlatformRewardOnChainProof,
  hasPlatformRewardAuthShape,
  verifyPlatformRewardEligibility,
  platformRewardActionRequiresTarget,
} from './platform-reward-action-server.js';
export {
  creditPlatformReward,
  creditPlatformRewardSafe,
  creditPlatformSocialReward,
} from './platform-rewards-credit.js';
export type {
  CreditPlatformRewardInput,
  PlatformRewardCreditEvent,
} from './platform-rewards-credit.js';
export { QueryModule, groupTopicsFromRow } from './query/index.js';
export {
  coerceHasuraResponse,
  compareHasuraInt,
  hasuraFloat,
  hasuraIntegerString,
  hasuraSafeInt,
  hasuraTimestamp,
  indexerTimestampMs,
  stringifyHasuraScalars,
} from './query/hasura-numeric.js';
export {
  SubscribeModule,
  ScarcesSubscribeApi,
} from './modules/subscribe/index.js';
export type {
  Unsubscribe,
  SubscriptionInfo,
  SubscriptionHandler,
  SubscribeOptions,
} from './modules/subscribe/index.js';
export type {
  PostRow,
  ReactionRow,
  Paginated,
  HashtagCount,
  TickerCount,
  PlaceCount,
  GroupConversation,
  GroupCurrentRow,
  GroupMembershipCurrentRow,
  GroupMemberRow,
  GroupBannedRow,
  ThreadCounts,
  ViewerRepostRow,
  ReposterRow,
  ThreadEdge,
  ThreadNode,
  ThreadTree,
  ThreadTreeOptions,
  PostReactionState,
  ReactionPostRef,
  FeedFilter,
  GroupFeedFilter,
  StorageEventRow,
  GroupSponsorQuotaEventRow,
  GroupSponsorDefaultEventRow,
  GroupSponsorSpendEventRow,
  PermissionEventRow,
  GovernanceEventRow,
  RewardsEventRow,
  UserRewardStateRow,
  TokenEventRow,
  TokenAccountActivityRow,
  BoostEventRow,
  BoosterStateRow,
  BoostCreditPurchaseRow,
  ScarcesActiveListingRow,
  ScarcesActiveOfferRow,
  ScarcesCollectionCurrentRow,
  ScarcesEventRow,
  ScarcesOwnedTokenRow,
} from './query/index.js';
export {
  parseLegacyEndorsementSpendTargetId,
  aggregateEndorsementSupportRows,
  postContentPath,
} from './query/index.js';
export type { FeedSection, FeedSort } from './query/index.js';
export type {
  EndorsementSupporterAggregate,
  EndorsementSupportGivenRow,
  EndorsementSupportSummaryResult,
  SupportPotAction,
  SupportReceivedRow,
} from './query/index.js';
export { SUPPORT_POT_ACTIONS } from './query/index.js';
export {
  LEADERBOARD_PAGE_SIZE,
  LEADERBOARD_TRACKS,
  REPUTATION_BOARD_GRAPHQL_FIELDS,
  REPUTATION_SCORES_GRAPHQL_FIELDS,
  canonicalLeaderboardAccountId,
  computeLeaderboardRankPresentation,
  commitmentAccent,
  commitmentLabel,
  filterLeaderboardEarnerRows,
  findViewerEntry,
  isLeaderboardEarnerRanked,
  leaderboardRankLabel,
  formatReputation,
  formatReputationComponent,
  formatReputationScore,
  formatScore,
  leaderboardPrimaryUnit,
  leaderboardTrackSubtitle,
  leaderboardShareCopy,
  leaderboardViewerLine,
  pctOfLeader,
  influenceBoardMeta,
  reputationBoardMeta,
  reputationConfidenceLabel,
  reputationTier,
  reputationTierLabel,
  truncateAccountId,
} from './leaderboard.js';
export type {
  EarnerEntry,
  InfluenceEntry,
  LeaderboardTrack,
  ReputationEntry,
} from './leaderboard.js';
export {
  PERMISSION_OPERATIONS,
  GOVERNANCE_OPERATIONS,
  REWARDS_EVENT_TYPES,
  TOKEN_EVENT_TYPES,
  BOOST_EVENT_TYPES,
  SCARCES_OPERATIONS,
  SCARCES_EVENT_TYPES,
} from './query/index.js';
export { StorageModule } from './storage/module.js';
export {
  GatewayProvider,
  LighthouseProvider,
  probeFile,
  resolveStorageProvider,
} from './storage/provider.js';
export type {
  StorageProvider,
  StorageConfig,
  UploadedMedia,
  UploadedJson,
  UploadOptions,
} from './storage/provider.js';
export { WebhooksModule, verifyWebhookSignature } from './modules/webhooks.js';
export type {
  WebhookEndpoint,
  CreateWebhookParams,
} from './modules/webhooks.js';
export { NotificationsModule } from './modules/notifications.js';
export type {
  Notification,
  ListNotificationsParams,
  ListNotificationsResult,
  NotificationEvent,
  SendEventsParams,
  NotificationRule,
  CreateRuleParams,
  PushStatus,
  SubscribePushParams,
} from './modules/notifications.js';
export { GroupsModule } from './modules/groups.js';
export { PostsModule } from './modules/posts.js';
export { ProfilesModule } from './modules/profiles.js';
export type {
  MaterialisedProfile,
  ResolvedProfileMedia,
} from './modules/profiles.js';
export {
  formatProfileMediaRef,
  resolveProfileMediaField,
} from './modules/profile-media.js';
export type { ProfileMediaKind } from './modules/profile-media.js';
export { materialiseProfileFromRows } from './modules/profiles.js';
export type {
  ProfileDiscoverPageOptions,
  ProfileDiscoverPageResult,
  ProfileDiscoverStandingRow,
  ProfileDiscoverViewerContext,
  DiscoverFaceCounts,
  DiscoverFaceFilter,
  DiscoverFaceKind,
  ProfileSearchOptions,
  ProfileSearchRow,
  ProfileSocialPreviewOptions,
  ProfileSocialPreviewResult,
} from './query/profiles.js';
export {
  DISCOVER_FACE_COUNT_FACES,
  discoverFaceAggregateAlias,
  discoverFaceSearchOptions,
  emptyDiscoverFaceCounts,
  parseDiscoverFaceFilter,
} from './query/profiles.js';
export type { JobSearchOptions, JobSearchRow } from './query/jobs.js';
export type {
  OfferSearchOptions,
  OfferSearchRow,
} from './query/offers-search.js';
export type { ProtocolPulse, ProtocolTotals } from './query/stats.js';
export { ReactionsModule } from './modules/reactions.js';
export type {
  ReactionInput,
  ReactionTarget,
  ReactionSummary,
  ToggleOptions as ReactionToggleOptions,
} from './modules/reactions.js';
export { SavesModule } from './modules/saves.js';
export type { SaveTarget } from './modules/saves.js';
export {
  EndorsementsModule,
  EndorsementTopicConflictError,
} from './modules/endorsements.js';
export type { EndorsementListItem } from './modules/endorsements.js';
export { AttestationsModule } from './modules/attestations.js';
export type { AttestationListItem } from './modules/attestations.js';
export { PermissionsModule } from './modules/permissions.js';
export { PERMISSION, type PermissionName } from './modules/permissions.js';
export { ChainModule } from './modules/chain.js';
export { RpcModule, RpcError } from './modules/rpc.js';
export type { NearProviderOptions, RpcResponse } from './modules/rpc.js';
export { TokenModule } from './modules/token.js';
export type { FtMetadata, FtStorageBalance } from './modules/token.js';
export { BoostModule } from './modules/boost.js';
export type {
  BoostAccountView,
  BoostContractStats,
  BoostLockStatus,
  BoostRewardRate,
  BoostRewardsLiveSnapshot,
} from './modules/boost.js';
export {
  SocialSpendModule,
  SocialSpendSignerRequiredError,
  buildSocialSpendClaimSeasonRewardTransaction,
  buildSocialSpendClaimTargetBalanceTransaction,
  buildSocialSpendFtTransferCallArgs,
  buildSocialSpendMsg,
  buildSocialSpendTransaction,
} from './modules/social-spend.js';
export type {
  SocialSpendAction,
  SocialSpendAmount,
  SocialSpendClaimSeasonRewardInput,
  SocialSpendClaimTargetBalanceInput,
  SocialSpendDefaultAction,
  SocialSpendFtTransferCallArgs,
  SocialSpendInput,
  SocialSpendMsg,
  SocialSpendSendOptions,
} from './modules/social-spend.js';
export { PagesModule } from './modules/pages.js';
export {
  BUILT_IN_PAGE_MOOD_IDS,
  MOOD_FONT_STACKS,
  MOOD_PAGE_TYPOGRAPHY,
  PAGE_MOOD_CATALOG,
  PAGE_MOOD_PICKER_SECTIONS,
  PAGE_MOOD_PRESETS,
  PREMIUM_PAGE_MOOD_PRESETS,
  buildPageMoodPatch,
  isBuiltInPageMoodId,
  mergeMoodIntoPageConfig,
  mergePageMoodTheme,
  mergePageMoodThemeForPicker,
  moodSurfaceFromAccent,
  moodThemeFromPreset,
  moodTypographyToCssVars,
  normalizePageMoodId,
  pageMoodPresetForId,
  pageMoodPreviewCssVars,
  pageMoodTypographyFor,
  resolvePageMoodId,
} from './modules/pages/moods.js';
export {
  accentFromHue,
  accentHueFromColor,
  effectiveMoodTintHue,
  mergePageMoodTintIntoPageConfig,
  moodMutedFromAccent,
  normalizeMoodHue,
  resolveMoodTintHue,
} from './modules/pages/mood-hue.js';
export type {
  BuiltInPageMoodId,
  PageMoodId,
  PageMoodPreset,
  PageMoodThemeTokens,
  PageMoodTypography,
  PremiumPageMoodId,
} from './modules/pages/moods.js';
export {
  PAGE_MOOD_PICKER_STORE_SECTION,
  PAGE_MOOD_PICKER_STORE_SECTIONS,
  PREMIUM_PAGE_MOOD_IDS,
  FINISH_MOOD_PRICE_SOCIAL,
  HOLOGRAPHIC_MOOD_PRICE_SOCIAL,
  SEASONAL_MOOD_PRICE_SOCIAL,
  SIGNATURE_MOOD_PRICE_SOCIAL,
  SOCIAL_DECIMALS,
  SPRING_MOOD_PRICE_SOCIAL,
  SUMMER_MOOD_PRICE_SOCIAL,
  VOICE_MOOD_PRICE_SOCIAL,
  WINTER_MOOD_PRICE_SOCIAL,
  ONPAGE_SOCIAL_SPEND_APP_ID,
  PAGE_MOOD_UNLOCK_SPEND_ACTION,
  PAGE_MOOD_UNLOCK_TARGET_TYPE,
  assertCanApplyPageMood,
  isPageMoodUnlocked,
  isPremiumMoodAvailable,
  isPremiumPageMoodId,
  mergePageMoodUnlockIntoPageConfig,
  parsePageMoodUnlocks,
  premiumMoodPriceYocto,
} from './modules/pages/premium-moods.js';
export type {
  PageMoodCatalogEntry,
  PageMoodPackKind,
  PageMoodTier,
} from './modules/pages/premium-moods.js';
export { StandingsModule } from './modules/standings.js';
export { BlocksModule } from './modules/blocks.js';
export { MutesModule } from './modules/mutes.js';
export { DmModule } from './modules/dm.js';
export type {
  DmMediaRef,
  DmMessageRecord,
  DmThreadSummary,
  SendDmInput,
} from './modules/dm.js';
export type { MuteRecord, ListMutesResult } from './modules/mutes.js';
export {
  StorageAccountModule,
  type AmountInput,
  type DepositWriteOptions,
  type GroupSponsorDefaultInfo,
  type GroupSponsorQuotaInfo,
  type TransactionSigner,
  type TxObserver,
  type WriteOptions,
} from './modules/storage-account.js';
export { NEAR, nearMath, type NearAmount } from './near-amount.js';
export { PROTOCOL_COLORS, type ProtocolColorKey } from './protocol-colors.js';
export {
  MOOD_SIGNAL_PROTOCOL_WEIGHT,
  PROTOCOL_SIGNAL_COLORS,
  blendProtocolSignalWithMood,
  moodSignalTokensToCssVars,
  pageMoodSignalsFor,
  parseColorToRgb,
} from './mood-signals.js';
export type {
  PageMoodSignalTokenKey,
  PageMoodSignalTokens,
} from './mood-signals.js';
export {
  StorageAccountError,
  InsufficientStorageBalanceError,
  PermissionDeniedError,
  SignerRequiredError,
} from './errors.js';
export type {
  ContentNamespace,
  EconomyNamespace,
  PlatformNamespace,
  RawNamespace,
} from './internal/namespaces.js';

// Base Social Schema v1 — promotable shared spec
export {
  SCHEMA_VERSION,
  REACTION_KINDS,
  POST_KINDS,
  PROFILE_KINDS,
  AUDIENCES,
  inferKind,
  normalizeChannel,
  normalizeAudiences,
  validateProfileV1,
  validateGroupFeedMetaV1,
  validatePostV1,
  validateReactionV1,
  validateStandingV1,
  validateBlockV1,
  validateGroupConfigV1,
  validateSaveV1,
  validateEndorsementV1,
  validateAttestationV1,
  assertProfileV1,
  assertPostV1,
  assertReactionV1,
  assertStandingV1,
  assertBlockV1,
  assertGroupConfigV1,
  assertSaveV1,
  assertEndorsementV1,
  assertAttestationV1,
  profileV1,
  groupFeedMetaV1,
  postV1,
  reactionV1,
  standingV1,
  blockV1,
  groupConfigV1,
  saveV1,
  endorsementV1,
  attestationV1,
} from './schema/v1.js';
export type {
  MediaRef,
  ProfileV1,
  ProfileKind,
  ProfileLink,
  GroupFeedMetaV1,
  PostV1,
  PostKind,
  Embed,
  ParentType,
  RefType,
  AccessLevel,
  ContentType,
  ReactionV1,
  ReactionKind,
  StandingV1,
  BlockV1,
  GroupConfigV1,
  SaveV1,
  EndorsementV1,
  AttestationV1,
  AttestationSignature,
} from './schema/v1.js';

// Types
export type {
  Network,
  Tier,
  OnSocialConfig,
  LoginRequest,
  LoginResponse,
  AppSessionResponse,
  AuthInfo,
  BroadcastTarget,
  WalletBroadcastSigner,
  RelayResponse,
  PrepareResponse,
  UploadResult,
  ProfileData,
  PostData,
  ReactionData,
  EntryView,
  KeyEntry,
  ListKeysOptions,
  PostRef,
  GroupPostRef,
  SaveRecord,
  EndorsementRecord,
  AttestationRecord,
  MintOptions,
  MintResponse,
  CollectionOptions,
  VariationSetDir,
  VariationSetUpload,
  GenerativeTraitSpec,
  GenerativeLayerSpec,
  GenerateSetJobState,
  GenerateSetJob,
  ListingOptions,
  AuctionOptions,
  LazyListingOptions,
  OfferOptions,
  CollectionOfferOptions,
  CreditRequest,
  CreditResponse,
  ClaimResponse,
  RewardBalance,
  GraphQLRequest,
  GraphQLResponse,
  QueryLimits,
  StorageUploadResponse,
  ApiError,
  GroupMemberData,
  GroupStats,
  JoinRequest,
  ProposalStatus,
  VotingConfig,
  Proposal,
  ProposalTally,
  Vote,
  ListProposalsOptions,
  ProposalCreateOptions,
  CustomProposalInput,
  TransferOwnershipProposalOptions,
  PermissionLevel,
  AccountSharedStorage,
  OnChainStorageBalance,
  PlatformPoolInfo,
  PlatformAllowanceInfo,
  ContractStatus,
  GovernanceConfig,
  ContractInfo,
  PageSection,
  PageTheme,
  PageFaceConfig,
  PageHeroSource,
  PageConfig,
  PageMoodUnlockRecord,
  PageMoodUnlocks,
  PageData,
} from './types.js';

// ── Text-card preview (live preview for scarce mint UIs) ───────────────────
// Re-exported from the shared @onsocial/text-card package so client UIs can
// render byte-identical previews of what the gateway will produce at mint
// time. Use `previewTextCard({ title, creator, theme: { bg } })` to get
// `{ svg, dataUri }` and bind to an <img src> for a live preview.
export {
  previewTextCard,
  generateTextCardSvg,
  resolveMood,
  isMoodKey,
  THEME_MANIFEST,
  MOODS,
  type MoodKey,
  type Mood,
  type TextCardOptions,

  // v0.3.1 customisation
  MARK_COLORS,
  MARK_SHAPES,
  isMarkColor,
  isMarkShape,
  isTitleAlign,
  type MarkColor,
  type MarkShape,
  type TitleAlign,
} from '@onsocial/text-card';
