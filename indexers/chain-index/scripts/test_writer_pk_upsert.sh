#!/usr/bin/env bash
# Apply a primary-key-only scarces_tokens_current upsert through the writer.
# The SQL schema check never executes this statement.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CRATE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DOCKER_BIN="${DOCKER:-docker}"
POSTGRES_IMAGE="${SUBSTREAMS_SQL_IMAGE:-postgres:16-alpine}"
CONTAINER="onsocial-writer-pk-$$"
PORT="${WRITER_TEST_PG_PORT:-55432}"

if ! command -v "${DOCKER_BIN}" >/dev/null 2>&1; then
  echo "error: docker is required for the writer upsert test" >&2
  exit 1
fi
if ! "${DOCKER_BIN}" info >/dev/null 2>&1; then
  echo "error: docker is not running or is not accessible" >&2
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

"${DOCKER_BIN}" exec -i "${CONTAINER}" psql -U postgres -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
CREATE TABLE cursors (
  id TEXT PRIMARY KEY,
  block_num BIGINT NOT NULL,
  cursor TEXT NOT NULL,
  block_id TEXT
);
CREATE TABLE scarces_tokens_current (
  token_id TEXT PRIMARY KEY,
  source_post_path TEXT,
  medium_kind TEXT,
  title TEXT,
  media TEXT,
  metadata TEXT
);
SQL

export INDEXER_TEST_DATABASE_URL="postgres://postgres:writer@127.0.0.1:${PORT}/postgres"
cd "${CRATE_DIR}"
output="$(cargo test --lib writer::tests::pk_only_quick_mint_upsert_survives_replay -- --exact --nocapture)"
printf '%s\n' "$output"
printf '%s\n' "$output" | grep -F "writer::tests::pk_only_quick_mint_upsert_survives_replay ... ok" >/dev/null
