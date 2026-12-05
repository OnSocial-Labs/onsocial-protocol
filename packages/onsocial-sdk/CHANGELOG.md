# Changelog

## Unreleased

Removed the v2 direct-message module (`DmModule`, `os.dm`, `os.platform.dm`): `listThreads`, `listMessages`, `send`, `markRead`, `unreadCount`, and the `DmMediaRef`, `DmMessageRecord`, `DmThreadSummary`, and `SendDmInput` types.

Indexer `bigint` and `numeric` values can arrive as JSON strings. Row clocks and wide integers are typed `string | number` (nullable where they already were). `POST /graph/query` returns that JSON unchanged, so direct callers see strings while numeric stringify is on.

Helpers that read either shape: `coerceHasuraResponse`, `compareHasuraInt`, `hasuraFloat`, `hasuraIntegerString`, `hasuraSafeInt`, `hasuraTimestamp`, `indexerTimestampMs`, `stringifyHasuraScalars`.

### Turning numeric stringify off

`HASURA_GRAPHQL_STRINGIFY_NUMERIC_TYPES` is set on the indexer service in the compose files and in gateway CI. The live engine environment is outside this repo. Mainnet data deploys stay manual.

To serve JSON numbers again, set the variable to `"false"` (or remove it) on the running indexer service and recreate that service (`docker compose up -d` for that service). No database change. These helpers read both shapes, so a bundle built with them still works after the flag is off. Flip the engine back before reverting this code. Code rollback is reverting the commit that introduced the helpers. The feed shell migration is `CREATE OR REPLACE` and does not depend on the flag.
