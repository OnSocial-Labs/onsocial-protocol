# Changelog

## Unreleased

Shared-storage offers: `storageAccount.acceptSharedStorage`, `declineSharedStorage`, and `withdrawOffer` send `execute_admin` with deposit `"1"`. `query.storage.sharesGranted` pages past newer offers, keeps accepted and pre-upgrade grants, then applies `limit`. `query.storage.pendingOffers` and `sharesOffered` confirm live offers on chain. `groups.proposeGroupSponsorQuotaSet` and `proposeGroupSponsorDefaultSet` create flat `group_update` proposals. `social.deleteGroupPost` and `social.removeGroupPost` null a guild post path. Existing `sponsor` signature is unchanged.

High-level social writes (`os.social.*`, `os.posts.create` / `reply` / `quote`) and `composeAndSign` accept optional `targetAccount`, the delegated namespace owner written to `request.target_account`. The core contract stays the FunctionCall receiver. Omitting `targetAccount` keeps the previous session-namespace default. `social.endorse` reads the existing endorsement from `opts.targetAccount` when that namespace owner is set.

Removed the `PAGE_MOOD_PICKER_STORE_SECTION` export. Use `PAGE_MOOD_PICKER_STORE_SECTIONS`.

`os.dm.open` and `os.dm.openText` still return the plaintext bytes and the UTF-8 string. `os.dm.openWithStatus` and `os.dm.openTextWithStatus` return `{ plaintext, senderUnverified }` and `{ text, senderUnverified }`. Pass `allowRevokedSender: true` to open a message after its sender device was deleted: the public key is the historical 64-hex `senderDeviceId`, and `senderUnverified` is `true`. A device that still verifies on chain has `senderUnverified: false`. Without `allowRevokedSender`, a missing sender device still throws.

A history grant signs the original envelope author (`messageSenderAccountId`, `messageSenderDeviceId`, `messageSignature`, `messageWrapHashes`) and `totalGrants`, the number of grants in that transfer.

`os.dm.listDevices` returns `dm_device/backup` with the other device records. That record uses `device_id: "backup"`, `role: "backup"`, and `kdf` (`alg`, `m`, `t`, `p`). The account signature covers `role` and `kdf` when they are present, so a later edit of those fields no longer verifies. A normal device record omits both fields and keeps the previous account-signature bytes.

Gateway mailbox reads drop a device wrap 24 hours after that device acks it. Wraps addressed to `device_id: "backup"` stay. A message row is removed only after every wrap is gone. Each read purges at most 200 wraps for the caller account.

`os.dm.listDevices` reads `dm_device/*` from core and keeps a record only when its account key is FullAccess. A list past 1000 keys, or more than 32 distinct account keys, throws instead of returning a partial set. Access-key lookups are cached for 30 seconds. `os.dm.revokeDevice` deletes `dm_device/<id>` with a 1-yoctoNEAR deposit on the delegate path and on the wallet fallback. The wallet path requires the signer account to match `accountId`.

`grantOrPropose` and `groups.proposePermissionGrant` pass `expiresAt` (Unix milliseconds) through on a member-driven `path_permission_grant` as `expires_at`, a nanosecond decimal string. Omit `expiresAt`, or pass `0`, for a grant that does not expire. A negative, `NaN`, or non-finite `expiresAt` throws. `level: 0` still files `path_permission_revoke` and ignores `expiresAt`. Core must be upgraded before a release of this SDK relies on the field. Until that upgrade, an older core ignores `expires_at` and the grant is permanent.

`grant`, `grantKey`, and `buildSetPermissionAction` write `expires_at` in nanoseconds. The input stays milliseconds (`expiresAt` / `expiresAtMs`). Only the wire `expires_at` changes. `0` and an omitted expiry stay the no-expiry sentinel. Callers must re-grant expiries that `buildSetPermissionAction` and `buildSetKeyPermissionAction` stored on older SDK builds. There is no migration of stored values.

`buildSetKeyPermissionAction` writes `set_key_permission` `expires_at` in nanoseconds. `buildSessionKeyGrantAction` and `buildSessionGrant` / `bootstrapSession` (via `buildSessionOnboardingActions`) use that builder. The input stays `expiresAtMs` in milliseconds. Only the wire `expires_at` becomes nanoseconds. Re-grant app and session keys issued by older SDK builds. There is no migration of stored values.

Core session keys no longer default to `methodNames: ['execute']`. `buildSessionGrant` for `contract: 'core'` now defaults to `['execute_app']`. `['execute_session']` is rejected unless `{ firstParty: true }` is passed (the app and portal connect sheets do). New exports: `FIRST_PARTY_METHOD_NAMES`, `COMMUNITY_APP_METHOD_NAMES`, `methodForSessionKey`, `walletProofDepositYocto`. Wallet `execute` and `execute_admin` on the resolved core contract attach at least 1 yoctoNEAR when the caller attached nothing; scarces and rewards stay at 0. A stored core session whose `methodNames` is missing or is not exactly `['execute_session']` is cleared so connect can add a new key. Legacy `['execute']` keys are inert on the new core.

Removed the v2 direct-message module (`DmModule`, `os.dm`, `os.platform.dm`): `listThreads`, `listMessages`, `send`, `markRead`, `unreadCount`, and the `DmMediaRef`, `DmMessageRecord`, `DmThreadSummary`, and `SendDmInput` types.

Indexer `bigint` and `numeric` values can arrive as JSON strings. Row clocks and wide integers are typed `string | number` (nullable where they already were). `POST /graph/query` returns that JSON unchanged, so direct callers see strings while numeric stringify is on.

Helpers that read either shape: `coerceHasuraResponse`, `compareHasuraInt`, `hasuraFloat`, `hasuraIntegerString`, `hasuraSafeInt`, `hasuraTimestamp`, `indexerTimestampMs`, `stringifyHasuraScalars`.

### Turning numeric stringify off

`HASURA_GRAPHQL_STRINGIFY_NUMERIC_TYPES` is set on the indexer service in the compose files and in gateway CI. The live engine environment is outside this repo. Mainnet data deploys stay manual.

To serve JSON numbers again, set the variable to `"false"` (or remove it) on the running indexer service and recreate that service (`docker compose up -d` for that service). No database change. These helpers read both shapes, so a bundle built with them still works after the flag is off. Flip the engine back before reverting this code. Code rollback is reverting the commit that introduced the helpers. The feed shell migration is `CREATE OR REPLACE` and does not depend on the flag.
