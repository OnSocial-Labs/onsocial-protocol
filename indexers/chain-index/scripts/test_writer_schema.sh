#!/usr/bin/env bash
# Run writer.rs against the real combined schema in Docker Postgres.
# Schema validation never executes writer SQL.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CRATE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DOCKER_BIN="${DOCKER:-docker}"
POSTGRES_IMAGE="${SUBSTREAMS_SQL_IMAGE:-postgres:16-alpine}"
CONTAINER="onsocial-writer-schema-$$"
PORT="${WRITER_TEST_PG_PORT:-55432}"
SCHEMA_FILE="${CRATE_DIR}/combined_schema.sql"

if ! command -v "${DOCKER_BIN}" >/dev/null 2>&1; then
  echo "error: docker is required for the writer schema test" >&2
  exit 1
fi
if ! "${DOCKER_BIN}" info >/dev/null 2>&1; then
  echo "error: docker is not running or is not accessible" >&2
  exit 1
fi
if [ ! -f "${SCHEMA_FILE}" ]; then
  echo "error: missing ${SCHEMA_FILE}" >&2
  exit 1
fi

cleanup() {
  "${DOCKER_BIN}" rm -f "${CONTAINER}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

"${DOCKER_BIN}" run -d --name "${CONTAINER}" \
  -e POSTGRES_PASSWORD=writer \
  -p "127.0.0.1:${PORT}:5432" \
  "${POSTGRES_IMAGE}" >/dev/null

# postgres:16-alpine accepts connections, shuts down, then starts again.
# A single pg_isready can pass in that window and the next command fails.
ready=0
for _ in $(seq 1 40); do
  if "${DOCKER_BIN}" exec "${CONTAINER}" psql -U postgres -c 'SELECT 1' >/dev/null 2>&1; then
    sleep 1
    if "${DOCKER_BIN}" exec "${CONTAINER}" psql -U postgres -c 'SELECT 1' >/dev/null 2>&1; then
      ready=1
      break
    fi
  fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  echo "error: postgres did not become ready" >&2
  exit 1
fi

if ! "${DOCKER_BIN}" exec -i "${CONTAINER}" psql -U postgres -v ON_ERROR_STOP=1 >/dev/null < "${SCHEMA_FILE}"; then
  echo "error: failed to load combined_schema.sql" >&2
  exit 1
fi

# combined_schema.sql does not define the shared writer cursor table.
# Production already has this shape, including block_id. Schema edits stay
# out of this suite; the runner creates only that missing table.
"${DOCKER_BIN}" exec -i "${CONTAINER}" psql -U postgres -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
CREATE TABLE IF NOT EXISTS cursors (
  id TEXT PRIMARY KEY,
  cursor TEXT,
  block_num BIGINT,
  block_id TEXT
);
SQL

export INDEXER_TEST_DATABASE_URL="postgres://postgres:writer@127.0.0.1:${PORT}/postgres"
cd "${CRATE_DIR}"
output="$(cargo test --lib writer:: -- --nocapture --test-threads=1)"
printf '%s\n' "$output"

if printf '%s\n' "$output" | grep -F "skipping writer postgres test" >/dev/null; then
  echo "error: a writer postgres test skipped" >&2
  exit 1
fi

require_ok() {
  local name="$1"
  if ! printf '%s\n' "$output" | grep -F "${name} ... ok" >/dev/null; then
    echo "error: ${name} did not run and pass" >&2
    exit 1
  fi
}

require_ok "writer::tests::pk_only_upsert_does_nothing"
require_ok "writer::tests::field_upsert_updates_non_key_columns"
require_ok "writer::tests::pk_only_quick_mint_upsert_survives_replay"
require_ok "writer::postgres_tests::writer_table_catalog_matches_pk_mapping"
require_ok "writer::postgres_tests::writer_postgres_covers_every_supported_table"
require_ok "writer::postgres_tests::writer_permissions_current_orders_twins_replay_and_u64_expiry"
require_ok "writer::postgres_tests::writer_permissions_current_requires_receipt_index_and_table"
require_ok "writer::postgres_tests::writer_clamps_only_permission_expires_at"
require_ok "writer::postgres_tests::writer_historical_same_block_revoke_wins_then_live_replay_supersedes"

# Historical same-block fixtures: revoke wins without receipt_index, then a
# live replay with receipt_index >= 0 supersedes in receipt order.
"${DOCKER_BIN}" exec -i "${CONTAINER}" psql -U postgres -v ON_ERROR_STOP=1 >/dev/null \
  < "${CRATE_DIR}/tests/fixtures/permissions_current_check.sql"
hist_rows="$("${DOCKER_BIN}" exec -i "${CONTAINER}" psql -U postgres -v ON_ERROR_STOP=1 -At \
  < "${CRATE_DIR}/tests/fixtures/permissions_current_assert.sql")"
"${DOCKER_BIN}" exec -i "${CONTAINER}" psql -U postgres -v ON_ERROR_STOP=1 >/dev/null \
  < "${CRATE_DIR}/tests/fixtures/permissions_current_cleanup.sql"
expected_hist_rows="pcfix-alice.near|pcfix-bob.near|pcfix-alice.near/post|0|true|0|0000000000-0000000001-0000000000
pcfix-alice.near|pcfix-bob.near|pcfix-alice.near/post/|0|true|0|0000000000-0000000001-0000000000
pcfix-alice.near|pcfix-carol.near|pcfix-alice.near/profile|0|true|0|0000000000-0000000000-0000000000
pcfix-alice.near|pcfix-carol.near|pcfix-alice.near/profile/|0|true|0|0000000000-0000000000-0000000000
pcfix-alice.near|pcfix-dave.near|pcfix-alice.near/post/|4|false|0|0000000002-0000000000-0000000000
pcfix-alice.near|pcfix-frank.near|pcfix-alice.near/widget|1|false|0|-2
pcfix-alice.near|pcfix-gina.near|pcfix-alice.near/expires|1|false|18446744073709551615|0000000000-0000000000-0000000000
pcfix-alice.near|pcfix-hank.near|pcfix-alice.near/hist-a|0|true|0|-1
pcfix-alice.near|pcfix-hank.near|pcfix-alice.near/hist-a/|0|true|0|-1
pcfix-alice.near|pcfix-ivy.near|pcfix-alice.near/hist-b|0|true|0|-1
pcfix-alice.near|pcfix-ivy.near|pcfix-alice.near/hist-b/|0|true|0|-1
pcfix-alice.near|pcfix-jane.near|pcfix-alice.near/hist-c|0|true|0|0000000000-0000000000-0000000000
pcfix-alice.near|pcfix-jane.near|pcfix-alice.near/hist-c/|3|false|0|0000000001-0000000000-0000000000
pcfix-alice.near|pcfix-kate.near|pcfix-alice.near/hist-d/|4|false|1700000000000000000|-2
pcfix-alice.near|pcfix-liam.near|pcfix-alice.near/hist-e|0|true|0|-1
pcfix-alice.near|pcfix-liam.near|pcfix-alice.near/hist-e/|2|false|0|-2
active-dave|1
twin-carol-active|0
excluded|0
bigint-cast-u64-max|ok
hist-a-active|0
hist-b-active|0
live-c|3|false|0000000001-0000000000-0000000000
hist-d|4|false|1700000000000000000
hist-e|2|false"
if [ "$hist_rows" != "$expected_hist_rows" ]; then
  echo "error: unexpected permissions_current historical fixture rows" >&2
  echo "  expected: $expected_hist_rows" >&2
  echo "  actual:   ${hist_rows:-missing}" >&2
  exit 1
fi

if ! printf '%s\n' "$output" | grep -E "test result: ok\." >/dev/null; then
  echo "error: writer tests did not finish successfully" >&2
  exit 1
fi
