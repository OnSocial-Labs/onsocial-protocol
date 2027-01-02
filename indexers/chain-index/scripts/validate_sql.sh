#!/usr/bin/env bash
# Validate indexer SQL schemas and views against a clean PostgreSQL 16 database.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUBSTREAMS_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DOCKER_BIN="${DOCKER:-docker}"
POSTGRES_IMAGE="${SUBSTREAMS_SQL_IMAGE:-postgres:16-alpine}"

if ! command -v "${DOCKER_BIN}" >/dev/null 2>&1; then
  echo "error: docker is required for SQL validation" >&2
  exit 1
fi

if ! "${DOCKER_BIN}" info >/dev/null 2>&1; then
  echo "error: docker is not running or is not accessible" >&2
  exit 1
fi

# Deploy pipes used to hide \ir. Schema views that include a sibling file
# must be applied with psql -f from the upload directory.
assert_view_includes_apply_like_deploy() {
  local apply="${SUBSTREAMS_DIR}/../../scripts/ci-apply-indexer-schema.sh"
  local view include raw uses_ir=0
  for view in "${SUBSTREAMS_DIR}"/*_schema_views.sql; do
    [ -f "$view" ] || continue
    while IFS= read -r raw; do
      [ -n "$raw" ] || continue
      uses_ir=1
      include="${raw#*\\ir }"
      include="${include%%;*}"
      include="$(printf '%s' "$include" | sed "s/^[[:space:]]*//;s/[[:space:]]*$//;s/^['\"]//;s/['\"]$//")"
      case "$include" in
        */*)
          echo "error: $(basename "$view") \\ir ${include} is not a sibling file." >&2
          echo "error: schema apply copies only *.sql next to the view file." >&2
          exit 1
          ;;
      esac
      if [ ! -f "${SUBSTREAMS_DIR}/${include}" ]; then
        echo "error: $(basename "$view") includes missing file: ${include}" >&2
        exit 1
      fi
    done < <(grep -E '^[[:space:]]*\\ir[[:space:]]+' "$view" || true)
  done
  if [ "$uses_ir" -eq 0 ]; then
    return 0
  fi
  if ! grep -F -- '-f "$file"' "$apply" >/dev/null; then
    echo "error: schema views use \\ir but ci-apply-indexer-schema.sh does not apply them with psql -f." >&2
    exit 1
  fi
}

assert_view_includes_apply_like_deploy

# Deploy Testnet must bring an existing DB up with additive schema SQL.
# Replaying historical migrations can DROP VIEW posts_feed while live
# feed_* functions still depend on it, and the deploy then never reaches
# Hasura. Require combined_schema.sql before permission sync, keep the
# concurrent keyset files, and fail if the workflow applies drop migrations.
assert_testnet_deploy_applies_indexer_schema() {
  local repo_root deploy hasura_line schema_line migration drop_file
  repo_root="$(cd "${SUBSTREAMS_DIR}/../.." && pwd)"
  deploy="${repo_root}/.github/workflows/deploy-testnet.yml"
  if [ ! -f "$deploy" ]; then
    echo "error: missing ${deploy}" >&2
    exit 1
  fi
  if ! grep -F 'indexers/chain-index/combined_schema.sql' "$deploy" >/dev/null; then
    echo "error: Deploy Testnet does not copy combined_schema.sql." >&2
    exit 1
  fi
  if ! grep -F 'apply_sql_file' "$deploy" >/dev/null \
    || ! grep -F '"$VIEW_DIR/combined_schema.sql"' "$deploy" >/dev/null; then
    echo "error: Deploy Testnet does not apply combined_schema.sql." >&2
    exit 1
  fi
  if grep -F 'indexers/chain-index/migrations/*.sql' "$deploy" >/dev/null \
    || grep -F '"$VIEW_DIR"/migrations/*.sql' "$deploy" >/dev/null \
    || grep -F 'Applying indexer table migrations' "$deploy" >/dev/null; then
    echo "error: Deploy Testnet must not replay every indexer migration." >&2
    exit 1
  fi
  for migration in \
    20261124_feed_keyset_indexes.sql \
    20261125_saves_feed_keyset_index.sql \
    20270101_profile_face_indexes.sql
  do
    if ! grep -F "indexers/chain-index/migrations/${migration}" "$deploy" >/dev/null; then
      echo "error: Deploy Testnet does not copy ${migration}." >&2
      exit 1
    fi
    if ! grep -F "$migration" "$deploy" >/dev/null; then
      echo "error: Deploy Testnet does not apply ${migration}." >&2
      exit 1
    fi
  done
  for drop_file in "${SUBSTREAMS_DIR}"/migrations/*.sql; do
    [ -f "$drop_file" ] || continue
    if grep -Eq '^[[:space:]]*DROP[[:space:]]+(VIEW|FUNCTION)\b' "$drop_file"; then
      if grep -F "$(basename "$drop_file")" "$deploy" >/dev/null; then
        echo "error: Deploy Testnet applies $(basename "$drop_file"), which drops views or functions." >&2
        exit 1
      fi
    fi
  done
  hasura_line="$(grep -n 'apply-hasura-permissions.js sync' "$deploy" | head -1 | cut -d: -f1)"
  schema_line="$(grep -n 'Applying combined schema' "$deploy" | head -1 | cut -d: -f1)"
  if [ -z "$hasura_line" ] || [ -z "$schema_line" ]; then
    echo "error: Deploy Testnet is missing schema apply or Hasura permission sync markers." >&2
    exit 1
  fi
  if [ "$schema_line" -ge "$hasura_line" ]; then
    echo "error: Deploy Testnet must apply combined_schema.sql before Hasura permission sync." >&2
    exit 1
  fi
}

assert_testnet_deploy_applies_indexer_schema

echo ">>> Validating indexer SQL with ${POSTGRES_IMAGE}"

"${DOCKER_BIN}" run --rm \
  --user postgres \
  -v "${SUBSTREAMS_DIR}:/work:ro" \
  "${POSTGRES_IMAGE}" \
  sh -lc '
    set -eu

    initdb -D /tmp/pgdata >/dev/null
    pg_ctl -D /tmp/pgdata -o "-k /tmp -c listen_addresses='"'"''"'"'" -w start >/dev/null
    trap "pg_ctl -D /tmp/pgdata -m fast -w stop >/dev/null 2>&1 || true" EXIT

    apply_sql() {
      db="$1"
      sql="$2"
      if [ -f "$sql" ]; then
        echo "    ${db}: $(basename "$sql")"
        psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -f "$sql" >/dev/null
      fi
    }

    apply_migrations() {
      db="$1"
      for migration in /work/migrations/*.sql; do
        [ -e "$migration" ] || continue
        apply_sql "$db" "$migration"
      done
    }

    apply_views() {
      db="$1"
      apply_sql "$db" /work/core_schema_views.sql
      apply_sql "$db" /work/leaderboard_schema_views.sql
      apply_sql "$db" /work/scarces_schema_views.sql
      # Real amplify heat (replaces stub) when social-spend table is present.
      has_spend="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT to_regclass('"'"'public.social_spend_events'"'"') IS NOT NULL;
      ")"
      if [ "$has_spend" = "t" ] && [ -f /work/social_spend_schema_views.sql ]; then
        apply_sql "$db" /work/social_spend_schema_views.sql
        heat_fn="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT to_regprocedure('"'"'public.refresh_post_amplify_heat()'"'"') IS NOT NULL;
        ")"
        if [ "$heat_fn" != "t" ]; then
          echo "error: expected refresh_post_amplify_heat() in $db" >&2
          exit 1
        fi
        apply_sql "$db" /work/tests/fixtures/post_amplify_heat_state_check.sql
      fi
    }

    validate_expected_objects() {
      db="$1"
      view_count="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT '"'"'views='"'"' || COUNT(*)
        FROM information_schema.views
        WHERE table_schema = '"'"'public'"'"';
      ")"
      snapshot_count="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT '"'"'snapshot_leaderboard_functions='"'"' || COUNT(*)
        FROM pg_proc
        WHERE proname = '"'"'snapshot_leaderboard'"'"';
      ")"
      echo "$view_count"
      echo "$snapshot_count"

      views_num="${view_count#views=}"
      snapshots_num="${snapshot_count#snapshot_leaderboard_functions=}"
      if [ "$views_num" -lt 20 ]; then
        echo "error: expected at least 20 public views in $db, found $views_num" >&2
        exit 1
      fi
      if [ "$snapshots_num" -ne 1 ]; then
        echo "error: expected snapshot_leaderboard() in $db" >&2
        exit 1
      fi

      for view_name in apps_current posts_feed standing_counts thread_reply_counts quote_counts repost_counts leaderboard_rewards reputation_scores leaderboard_agent_features app_reputation scarces_token_owners scarces_app_stats scarces_app_stats_hot scarces_collections_trade_stats scarces_creator_earning_events scarces_creator_earnings group_member_counts groups_by_member_count scarce_album_love_fans scarce_album_love_fan_ids scarce_collection_love_fans scarce_collection_love_fan_ids jobs_current jobs_search offers_current offers_search articles_search; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT to_regclass('"'"'public.${view_name}'"'"') IS NOT NULL;
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected view public.${view_name} in $db" >&2
          exit 1
        fi
      done

      apply_sql "$db" /work/tests/fixtures/scarces_creator_earnings_check.sql
      earnings_rows="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/scarces_creator_earnings_assert.sql)"
      earnings_plan="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -f /work/tests/fixtures/scarces_creator_earnings_explain.sql)"
      earnings_page="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/scarces_creator_earnings_page_assert.sql)"
      apply_sql "$db" /work/tests/fixtures/scarces_creator_earnings_cleanup.sql
      expected_page="earn-fixture-page-paid-b
earn-fixture-page-paid-a
earn-fixture-page-paid-c
earn-fixture-busy-41
earn-fixture-busy-40
earn-fixture-busy-39"
      if [ "$earnings_page" != "$expected_page" ]; then
        echo "error: unexpected scarces_creator_earning_events page in $db" >&2
        echo "  expected: $expected_page" >&2
        echo "  actual:   ${earnings_page:-missing}" >&2
        exit 1
      fi
      case "$earnings_plan" in
        *idx_scarces_events_creator*) ;;
        *)
          echo "error: scarces_creator_earnings creator lookup did not use idx_scarces_events_creator in $db" >&2
          echo "$earnings_plan" >&2
          exit 1
          ;;
      esac
      case "$earnings_plan" in
        *"Seq Scan on scarces_events"*)
          echo "error: scarces_creator_earnings creator lookup seq-scanned scarces_events in $db" >&2
          echo "$earnings_plan" >&2
          exit 1
          ;;
      esac
      expected_earnings="busy.near|41|41|0
edge.near|2000000000000000000000002|2000000000000000000000000|2
royalty.near|7|5|2
small.near|6|6|0"
      if [ "$earnings_rows" != "$expected_earnings" ]; then
        echo "error: unexpected scarces_creator_earnings rows in $db" >&2
        echo "  expected: $expected_earnings" >&2
        echo "  actual:   ${earnings_rows:-missing}" >&2
        exit 1
      fi

      apply_sql "$db" /work/tests/fixtures/scarces_token_owners_note_check.sql
      note_rows="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/scarces_token_owners_note_assert.sql)"
      apply_sql "$db" /work/tests/fixtures/scarces_token_owners_note_cleanup.sql
      expected_notes="note-drop:1|Wish you were here|maya.near|2000
note-drop:2|||
note-drop:3|||
note-drop:4|||"
      if [ "$note_rows" != "$expected_notes" ]; then
        echo "error: unexpected scarces_token_owners note rows in $db" >&2
        echo "  expected: $expected_notes" >&2
        echo "  actual:   ${note_rows:-missing}" >&2
        exit 1
      fi

      apply_sql "$db" /work/tests/fixtures/articles_search_check.sql
      article_rows="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/articles_search_assert.sql)"
      apply_sql "$db" /work/tests/fixtures/articles_search_cleanup.sql
      expected_articles="Night drive|Lisbon
0"
      if [ "$article_rows" != "$expected_articles" ]; then
        echo "error: unexpected articles_search rows in $db" >&2
        echo "  expected: $expected_articles" >&2
        echo "  actual:   ${article_rows:-missing}" >&2
        exit 1
      fi

      for table_name in posts_current reactions_current saves_current; do
        is_table="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT EXISTS (
            SELECT 1
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = '"'"'public'"'"'
              AND c.relname = '"'"'${table_name}'"'"'
              AND c.relkind = '"'"'r'"'"'
          );
        ")"
        if [ "$is_table" != "t" ]; then
          echo "error: expected base table public.${table_name} in $db" >&2
          exit 1
        fi
      done

      for column_name in mutual_standing endorsements_received confidence_score; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = '"'"'public'"'"'
              AND table_name = '"'"'reputation_scores'"'"'
              AND column_name = '"'"'${column_name}'"'"'
          );
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected reputation_scores.${column_name} in $db" >&2
          exit 1
        fi
      done

      unlock_at_exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = '"'"'public'"'"'
            AND table_name = '"'"'booster_state'"'"'
            AND column_name = '"'"'unlock_at'"'"'
        );
      ")"
      if [ "$unlock_at_exists" != "t" ]; then
        echo "error: expected booster_state.unlock_at in $db" >&2
        exit 1
      fi

      validate_guild_view_columns "$db"
      validate_profile_search_jobs_columns "$db"
      validate_posts_current_root "$db"
      validate_current_actor_id "$db"
      validate_profile_face_delete "$db"
      validate_permissions_current "$db"
      validate_apps_relpath "$db"
    }

    validate_boost_live_weight() {
      db="$1"
      echo "    ${db}: boost expiry live weight"
      apply_sql "$db" /work/tests/fixtures/boost_expiry_live.sql
      actual="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/boost_expiry_live_assert.sql)"
      expected="boost-live-fixture.near"
      if [ "$actual" != "$expected" ]; then
        echo "error: unexpected leaderboard_boost expiry rows in $db" >&2
        echo "  expected: $expected" >&2
        echo "  actual:   ${actual:-missing}" >&2
        exit 1
      fi
    }

    validate_apps_relpath() {
      db="$1"
      exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = '"'"'public'"'"'
            AND table_name = '"'"'data_updates'"'"'
            AND column_name = '"'"'app_relpath'"'"'
        );
      ")"
      if [ "$exists" != "t" ]; then
        echo "error: expected data_updates.app_relpath in $db" >&2
        exit 1
      fi

      for index_name in idx_data_updates_app_relpath idx_data_updates_apps_id_block; do
        idx_exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT to_regclass('"'"'public.${index_name}'"'"') IS NOT NULL;
        ")"
        if [ "$idx_exists" != "t" ]; then
          echo "error: expected index public.${index_name} in $db" >&2
          exit 1
        fi
      done

      apply_sql "$db" /work/tests/fixtures/apps_relpath_check.sql
      relpaths="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/apps_relpath_assert.sql)"
      expected_relpaths="apps-relpath-fixture-1=lot/lot_123
apps-relpath-fixture-2=
apps-relpath-fixture-3=
apps-relpath-fixture-4=<null>
apps-relpath-fixture-5=lottery/x"
      if [ "$relpaths" != "$expected_relpaths" ]; then
        echo "error: unexpected app_relpath values in $db" >&2
        echo "  expected: $expected_relpaths" >&2
        echo "  actual:   ${relpaths:-missing}" >&2
        exit 1
      fi

      prefix_count="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT COUNT(*)
        FROM apps_current
        WHERE data_id = '"'"'acme-track'"'"'
          AND (app_relpath = '"'"'lot'"'"' OR app_relpath LIKE '"'"'lot/%'"'"');
      ")"
      if [ "$prefix_count" != "1" ]; then
        echo "error: expected apps_current prefix 'lot' to match 1 row in $db, found ${prefix_count:-missing}" >&2
        exit 1
      fi
    }

    validate_current_actor_id() {
      db="$1"
      for relation_name in posts_current profiles_current pages_current; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = '"'"'public'"'"'
              AND table_name = '"'"'${relation_name}'"'"'
              AND column_name = '"'"'actor_id'"'"'
          );
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected ${relation_name}.actor_id in $db" >&2
          exit 1
        fi
      done

      apply_sql "$db" /work/tests/fixtures/current_actor_id_check.sql
      actor_rows="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/current_actor_id_assert.sql)"
      apply_sql "$db" /work/tests/fixtures/current_actor_id_cleanup.sql
      expected_actor_rows="page|actor-id-fixture.near|delegate.near
post|actor-id-fixture.near|delegate.near
profile|actor-id-fixture.near|delegate.near"
      if [ "$actor_rows" != "$expected_actor_rows" ]; then
        echo "error: unexpected current-state actor_id rows in $db" >&2
        echo "  expected: $expected_actor_rows" >&2
        echo "  actual:   ${actor_rows:-missing}" >&2
        exit 1
      fi
    }

    validate_profile_face_delete() {
      db="$1"
      apply_sql "$db" /work/tests/fixtures/profile_face_delete_check.sql
      apply_sql "$db" /work/tests/fixtures/profile_face_trigger_filter_check.sql
      assert_profile_face_trigger_set "$db"
    }

    assert_profile_face_trigger_set() {
      db="$1"
      triggers="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/profile_face_trigger_set_assert.sql)"
      expected_triggers="trg_profile_faces_current_delete
trg_profile_faces_current_insert
trg_profile_faces_current_update"
      if [ "$triggers" != "$expected_triggers" ]; then
        echo "error: unexpected profile face trigger set in $db" >&2
        echo "  expected: $expected_triggers" >&2
        echo "  actual:   ${triggers:-missing}" >&2
        exit 1
      fi
      old_trigger="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT COUNT(*)
        FROM pg_trigger
        WHERE tgname = '"'"'trg_profile_faces_current_sync'"'"'
          AND NOT tgisinternal;
      ")"
      if [ "$old_trigger" != "0" ]; then
        echo "error: unfiltered trg_profile_faces_current_sync still present in $db" >&2
        exit 1
      fi
    }

    validate_profile_face_trigger_migration() {
      db="$1"
      echo "    ${db}: profile face trigger migration reapply"
      apply_sql "$db" /work/tests/fixtures/profile_face_trigger_restore_unfiltered.sql
      apply_sql "$db" /work/migrations/20270102_profile_face_trigger_filters.sql
      apply_sql "$db" /work/migrations/20270102_profile_face_trigger_filters.sql
      assert_profile_face_trigger_set "$db"
      apply_sql "$db" /work/tests/fixtures/profile_face_trigger_filter_check.sql
      apply_views "$db"
      assert_profile_face_trigger_set "$db"
    }

    validate_permissions_current() {
      db="$1"
      is_table="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT EXISTS (
          SELECT 1
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = '"'"'public'"'"'
            AND c.relname = '"'"'permissions_current'"'"'
            AND c.relkind = '"'"'r'"'"'
        );
      ")"
      if [ "$is_table" != "t" ]; then
        echo "error: expected base table public.permissions_current in $db" >&2
        exit 1
      fi
      expires_type="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT data_type
        FROM information_schema.columns
        WHERE table_schema = '"'"'public'"'"'
          AND table_name = '"'"'permissions_current'"'"'
          AND column_name = '"'"'expires_at'"'"';
      ")"
      expires_precision="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT numeric_precision
        FROM information_schema.columns
        WHERE table_schema = '"'"'public'"'"'
          AND table_name = '"'"'permissions_current'"'"'
          AND column_name = '"'"'expires_at'"'"';
      ")"
      if [ "$expires_type" != "numeric" ] || [ "$expires_precision" != "20" ]; then
        echo "error: expected permissions_current.expires_at NUMERIC(20,0) in $db, found ${expires_type:-missing}/${expires_precision:-missing}" >&2
        exit 1
      fi
      trigger_count="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT COUNT(*)
        FROM pg_trigger
        WHERE tgname = '"'"'trg_permissions_current_monotonic'"'"';
      ")"
      if [ "$trigger_count" != "1" ]; then
        echo "error: expected trg_permissions_current_monotonic in $db" >&2
        exit 1
      fi

      apply_sql "$db" /work/tests/fixtures/permissions_current_check.sql
      current_rows="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/permissions_current_assert.sql)"
      apply_sql "$db" /work/tests/fixtures/permissions_current_cleanup.sql
      expected_current_rows="pcfix-alice.near|pcfix-bob.near|pcfix-alice.near/post|0|true|0|0000000000-0000000001-0000000000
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
      if [ "$current_rows" != "$expected_current_rows" ]; then
        echo "error: unexpected permissions_current rows in $db" >&2
        echo "  expected: $expected_current_rows" >&2
        echo "  actual:   ${current_rows:-missing}" >&2
        exit 1
      fi
    }

    validate_posts_current_root() {
      db="$1"
      for column_name in root_path root_author; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = '"'"'public'"'"'
              AND table_name = '"'"'posts_current'"'"'
              AND column_name = '"'"'${column_name}'"'"'
          );
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected posts_current.${column_name} in $db" >&2
          exit 1
        fi
      done

      trigger_exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT EXISTS (
          SELECT 1 FROM pg_trigger
          WHERE tgname = '"'"'trg_posts_current_set_root'"'"'
        );
      ")"
      if [ "$trigger_exists" != "t" ]; then
        echo "error: expected trg_posts_current_set_root in $db" >&2
        exit 1
      fi

      cascade_exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT EXISTS (
          SELECT 1 FROM pg_trigger
          WHERE tgname = '"'"'trg_posts_current_cascade_root'"'"'
        );
      ")"
      if [ "$cascade_exists" != "t" ]; then
        echo "error: expected trg_posts_current_cascade_root in $db" >&2
        exit 1
      fi

      apply_sql "$db" /work/tests/fixtures/posts_current_root_check.sql

      roots="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT concat(post_id, chr(61), root_path)
        FROM posts_current
        WHERE post_id IN ('"'"'root'"'"', '"'"'mid'"'"', '"'"'nested'"'"')
        ORDER BY post_id;
      ")"
      expected_roots="mid=bob.near/post/root
nested=bob.near/post/root
root=bob.near/post/root"
      if [ "$roots" != "$expected_roots" ]; then
        echo "error: unexpected posts_current roots in $db" >&2
        echo "  expected: $expected_roots" >&2
        echo "  actual:   ${roots:-missing}" >&2
        exit 1
      fi

      feed_has_root="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = '"'"'public'"'"'
            AND table_name = '"'"'posts_feed'"'"'
            AND column_name = '"'"'root_path'"'"'
        );
      ")"
      if [ "$feed_has_root" != "t" ]; then
        echo "error: expected posts_feed.root_path in $db" >&2
        exit 1
      fi

      apply_sql "$db" /work/tests/fixtures/posts_current_root_late_parent.sql
      late_roots="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT concat(post_id, chr(61), root_path)
        FROM posts_current
        WHERE post_id IN ('"'"'late_root'"'"', '"'"'late_mid'"'"', '"'"'late_nested'"'"')
        ORDER BY post_id;
      ")"
      expected_late="late_mid=bob.near/post/late_root
late_nested=bob.near/post/late_root
late_root=bob.near/post/late_root"
      if [ "$late_roots" != "$expected_late" ]; then
        echo "error: late-parent cascade failed in $db" >&2
        echo "  expected: $expected_late" >&2
        echo "  actual:   ${late_roots:-missing}" >&2
        exit 1
      fi

      pulse_fn="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT COUNT(*) FROM pg_proc WHERE proname = '"'"'feed_pulse'"'"';
      ")"
      if [ "$pulse_fn" -lt 1 ]; then
        echo "error: expected feed_pulse() in $db" >&2
        exit 1
      fi

      apply_sql "$db" /work/tests/fixtures/feed_pulse_check.sql
      pulse_ids="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/feed_pulse_assert.sql)"
      expected_pulse="summer
late
hello
note
root
nested"
      if [ "$pulse_ids" != "$expected_pulse" ]; then
        echo "error: unexpected feed_pulse cards in $db" >&2
        echo "  expected: $expected_pulse" >&2
        echo "  actual:   ${pulse_ids:-missing}" >&2
        exit 1
      fi

      heat_served="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT EXISTS (
          SELECT 1
          FROM pg_views
          WHERE schemaname = '"'"'public'"'"'
            AND viewname = '"'"'post_amplify_heat'"'"'
            AND definition LIKE '"'"'%post_amplify_heat_state%'"'"'
        );
      ")"
      if [ "$heat_served" = "t" ]; then
        apply_sql "$db" /work/tests/fixtures/feed_pulse_hot_rank_check.sql
        hot_ids="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/feed_pulse_hot_rank_assert.sql)"
        apply_sql "$db" /work/tests/fixtures/feed_pulse_hot_rank_cleanup.sql
        expected_hot="boosted
note
fresh"
        if [ "$hot_ids" != "$expected_hot" ]; then
          echo "error: unexpected feed_pulse hot rank in $db" >&2
          echo "  expected: $expected_hot" >&2
          echo "  actual:   ${hot_ids:-missing}" >&2
          exit 1
        fi
      fi

      hot_fn="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT COUNT(*) FROM pg_proc WHERE proname = '"'"'feed_hot'"'"';
      ")"
      if [ "$hot_fn" -lt 1 ]; then
        echo "error: expected feed_hot() in $db" >&2
        exit 1
      fi

      apply_sql "$db" /work/tests/fixtures/feed_hot_check.sql
      hot_ok="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/feed_hot_assert.sql)"
      if [ "$hot_ok" != "ok" ]; then
        echo "error: feed_hot did not match posts_feed hot order in $db" >&2
        echo "  actual: ${hot_ok:-missing}" >&2
        exit 1
      fi

      # Same-block siblings survive feed_recent composite keyset (height+path).
      apply_sql "$db" /work/tests/fixtures/feed_recent_composite_keyset.sql

      # Incomplete Hot keysets must not coalesce missing heat to +Infinity.
      apply_sql "$db" /work/tests/fixtures/feed_hot_incomplete_keyset.sql

      # Incomplete chrono keysets must not COALESCE(path,'') on feed_recent.
      apply_sql "$db" /work/tests/fixtures/feed_recent_incomplete_keyset.sql

      # Counts stay on the returned page. Aggregate loops above the page
      # size mean the laterals ran for the whole ranking set.
      hot_plan="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc \
        "EXPLAIN (ANALYZE, FORMAT TEXT) SELECT * FROM feed_hot(24, 0);")"
      hot_max=0
      hot_seen=0
      hot_bad=0
      hot_ifs=$IFS
      IFS="
"
      set -f
      for hot_line in $hot_plan; do
        case "$hot_line" in
          *Aggregate*)
            hot_seen=1
            hot_loops=${hot_line##*loops=}
            hot_loops=${hot_loops%%[!0-9]*}
            if [ -n "$hot_loops" ] && [ "$hot_loops" -gt "$hot_max" ]; then
              hot_max=$hot_loops
            fi
            if [ -n "$hot_loops" ] && [ "$hot_loops" -gt 24 ]; then
              echo "error: feed_hot count aggregate loops=$hot_loops (page is 24)" >&2
              hot_bad=1
            fi
            ;;
        esac
      done
      set +f
      IFS=$hot_ifs
      if [ "$hot_seen" -ne 1 ]; then
        echo "error: feed_hot plan has no Aggregate (counts missing) in $db" >&2
        exit 1
      fi
      if [ "$hot_bad" -ne 0 ]; then
        exit 1
      fi
      echo "feed_hot count aggregate max loops=$hot_max"
      apply_sql "$db" /work/tests/fixtures/feed_hot_cleanup.sql

      # Pulse pages match the pre-fix function, and count aggregates stay on
      # the page. The unfenced copy must still exceed the page, or this check
      # is not catching the flatten.
      apply_sql "$db" /work/tests/fixtures/feed_pulse_page_check.sql
      pulse_page="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/feed_pulse_page_assert.sql)"
      if [ "$pulse_page" != "ok" ]; then
        echo "error: feed_pulse page did not match the pre-fix rows in $db" >&2
        echo "  actual: ${pulse_page:-missing}" >&2
        apply_sql "$db" /work/tests/fixtures/feed_pulse_page_cleanup.sql
        exit 1
      fi

      apply_sql "$db" /work/tests/fixtures/feed_pulse_page_plan.sql
      apply_sql "$db" /work/tests/fixtures/feed_pulse_page_cleanup.sql

      visible_fn="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT COUNT(*) FROM pg_proc WHERE proname = '"'"'thread_visible_replies'"'"';
      ")"
      if [ "$visible_fn" -lt 1 ]; then
        echo "error: expected thread_visible_replies() in $db" >&2
        exit 1
      fi

      apply_sql "$db" /work/tests/fixtures/thread_visible_replies_check.sql
      visible_ids="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/thread_visible_replies_assert.sql)"
      expected_visible="vis_bob
vis_eve_self
vis_frank_carol"
      if [ "$visible_ids" != "$expected_visible" ]; then
        echo "error: unexpected thread_visible_replies rows in $db" >&2
        echo "  expected: $expected_visible" >&2
        echo "  actual:   ${visible_ids:-missing}" >&2
        exit 1
      fi

      page_ids="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atf /work/tests/fixtures/thread_page_assert.sql)"
      expected_page="page:vis_carol,vis_dave,vis_eve,vis_eve_self,vis_root
next:vis_frank,vis_frank_carol
newest:vis_frank
top:vis_eve
up:vis_dave,vis_dave_self,vis_root"
      if [ "$page_ids" != "$expected_page" ]; then
        echo "error: unexpected thread_page rows in $db" >&2
        echo "  expected: $expected_page" >&2
        echo "  actual:   ${page_ids:-missing}" >&2
        exit 1
      fi
    }

    validate_profile_search_jobs_columns() {
      db="$1"
      for column_name in kind industry open_jobs_count offer_count; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = '"'"'public'"'"'
              AND table_name = '"'"'profile_search'"'"'
              AND column_name = '"'"'${column_name}'"'"'
          );
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected profile_search.${column_name} in $db" >&2
          exit 1
        fi
      done
      for column_name in org_account_id job_id org_industry ends; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = '"'"'public'"'"'
              AND table_name = '"'"'jobs_search'"'"'
              AND column_name = '"'"'${column_name}'"'"'
          );
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected jobs_search.${column_name} in $db" >&2
          exit 1
        fi
      done
    }

    validate_guild_view_columns() {
      db="$1"
      groups_columns="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT string_agg(column_name, '"'"','"'"' ORDER BY ordinal_position)
        FROM information_schema.columns
        WHERE table_schema = '"'"'public'"'"'
          AND table_name = '"'"'groups_current'"'"';
      ")"
      expected_groups_columns="group_id,owner_id,group_name,is_public,creator_role,storage_allocation,block_height,block_timestamp,operation,group_description,group_banner_cid,group_badge_cid,is_member_driven,group_topics"
      if [ "$groups_columns" != "$expected_groups_columns" ]; then
        echo "error: unexpected groups_current column order in $db" >&2
        echo "  expected: $expected_groups_columns" >&2
        echo "  actual:   ${groups_columns:-missing}" >&2
        exit 1
      fi

      members_columns="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT string_agg(column_name, '"'"','"'"' ORDER BY ordinal_position)
        FROM information_schema.columns
        WHERE table_schema = '"'"'public'"'"'
          AND table_name = '"'"'group_members_current'"'"';
      ")"
      expected_members_columns="group_id,member_id,role,level,is_owner,is_admin,can_moderate,group_name,is_public,block_height,block_timestamp,group_description,group_banner_cid,group_badge_cid,is_member_driven,group_topics"
      if [ "$members_columns" != "$expected_members_columns" ]; then
        echo "error: unexpected group_members_current column order in $db" >&2
        echo "  expected: $expected_members_columns" >&2
        echo "  actual:   ${members_columns:-missing}" >&2
        exit 1
      fi

      blacklist_columns="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT string_agg(column_name, '"'"','"'"' ORDER BY ordinal_position)
        FROM information_schema.columns
        WHERE table_schema = '"'"'public'"'"'
          AND table_name = '"'"'group_blacklist_current'"'"';
      ")"
      expected_blacklist_columns="group_id,member_id,block_height,block_timestamp,group_name,is_public,is_member_driven"
      if [ "$blacklist_columns" != "$expected_blacklist_columns" ]; then
        echo "error: unexpected group_blacklist_current column order in $db" >&2
        echo "  expected: $expected_blacklist_columns" >&2
        echo "  actual:   ${blacklist_columns:-missing}" >&2
        exit 1
      fi
    }

    validate_reputation_view_upgrade() {
      db="$1"
      echo ">>> Reputation view upgrade (column reorder)"
      psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 <<SQLEOF >/dev/null
DROP VIEW IF EXISTS app_reputation CASCADE;
DROP VIEW IF EXISTS leaderboard_agent_features CASCADE;
DROP VIEW IF EXISTS reputation_scores CASCADE;
CREATE VIEW reputation_scores AS
SELECT
  NULL::text AS account_id,
  0::bigint AS standing_with,
  0::bigint AS standing_out,
  0::numeric AS boost,
  0::integer AS lock_months,
  0::numeric AS rewards_earned,
  0::bigint AS total_posts,
  0::bigint AS reply_count,
  0::bigint AS reactions_received,
  0::numeric AS avg_reactions,
  0::bigint AS active_days,
  0::bigint AS unique_conversations,
  0::bigint AS scarces_created,
  0::bigint AS scarces_sold,
  0::numeric AS scarces_revenue_near,
  0::numeric AS social_score,
  0::numeric AS commitment_score,
  0::numeric AS quality_score,
  0::numeric AS consistency_score,
  0::numeric AS scarces_score,
  0::numeric AS reputation,
  1::bigint AS rank
WHERE false;
SQLEOF
      apply_sql "$db" /work/leaderboard_schema_views.sql
      validate_expected_objects "$db"
    }

    validate_guild_view_upgrade() {
      db="$1"
      echo ">>> Guild view upgrade (append-only columns)"
      psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 <<SQLEOF >/dev/null
-- Dependents of groups_current must drop first (posts_feed / members / bans / ranks).
DROP FUNCTION IF EXISTS feed_pulse(text[], integer, integer, text);
DROP FUNCTION IF EXISTS feed_pulse(text[], integer, integer, text, bigint, bigint, text);
DROP FUNCTION IF EXISTS feed_pulse(text[], integer, integer, text, bigint, double precision, text);
DROP FUNCTION IF EXISTS feed_hot(integer, integer, text, text, text, text[], boolean);
DROP FUNCTION IF EXISTS feed_hot(integer, integer, text, text, text, text[], boolean, double precision, bigint, text);
DROP FUNCTION IF EXISTS feed_recent(integer, integer, text, text, text, text[], boolean, text, text);
DROP FUNCTION IF EXISTS feed_recent(integer, integer, text, text, text, text[], boolean, text, text, bigint);
DROP FUNCTION IF EXISTS feed_recent(integer, integer, text, text, text, text[], boolean, text, text, bigint, text);
DROP FUNCTION IF EXISTS thread_page(text, integer, integer, text, bigint, text, text, boolean);
DROP VIEW IF EXISTS posts_feed;
DROP VIEW IF EXISTS posts_feed_rank;
DROP VIEW IF EXISTS groups_by_member_count;
DROP VIEW IF EXISTS group_member_counts;
DROP VIEW IF EXISTS group_members_current;
DROP VIEW IF EXISTS group_blacklist_current;
DROP VIEW IF EXISTS groups_current;
CREATE VIEW groups_current AS
SELECT
  NULL::text AS group_id,
  NULL::text AS owner_id,
  NULL::text AS group_name,
  NULL::boolean AS is_public,
  NULL::text AS creator_role,
  NULL::text AS storage_allocation,
  NULL::bigint AS block_height,
  NULL::bigint AS block_timestamp,
  NULL::text AS operation
WHERE false;
CREATE VIEW group_members_current AS
SELECT
  NULL::text AS group_id,
  NULL::text AS member_id,
  NULL::text AS role,
  NULL::integer AS level,
  NULL::boolean AS is_owner,
  NULL::boolean AS is_admin,
  NULL::boolean AS can_moderate,
  NULL::text AS group_name,
  NULL::boolean AS is_public,
  NULL::bigint AS block_height,
  NULL::bigint AS block_timestamp
WHERE false;
SQLEOF
      apply_sql "$db" /work/core_schema_views.sql
      # Core views install the empty heat stub. A full apply puts the
      # serving view back when social-spend is present.
      has_spend="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT to_regclass('"'"'public.social_spend_events'"'"') IS NOT NULL;
      ")"
      if [ "$has_spend" = "t" ] && [ -f /work/social_spend_schema_views.sql ]; then
        apply_sql "$db" /work/social_spend_schema_views.sql
      fi
      validate_expected_objects "$db"
    }

    validate_scarces_catalog_upgrade_shape() {
      db="$1"
      for column_name in price_numeric app_id medium_kind audio_format facets usd_e6; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = '"'"'public'"'"'
              AND table_name = '"'"'scarces_active_listings'"'"'
              AND column_name = '"'"'${column_name}'"'"'
          );
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected scarces_active_listings.${column_name} after upgrade in $db" >&2
          exit 1
        fi
      done

      for column_name in medium_kind source_post_path usd_e6 uncancellable burnable; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = '"'"'public'"'"'
              AND table_name = '"'"'scarces_collections_current'"'"'
              AND column_name = '"'"'${column_name}'"'"'
          );
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected scarces_collections_current.${column_name} after upgrade in $db" >&2
          exit 1
        fi
      done

      for column_name in source_post_path medium_kind title media metadata; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = '"'"'public'"'"'
              AND table_name = '"'"'scarces_tokens_current'"'"'
              AND column_name = '"'"'${column_name}'"'"'
          );
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected scarces_tokens_current.${column_name} after upgrade in $db" >&2
          exit 1
        fi
      done

      for relation in scarces_apps scarces_app_creators scarces_allowlist scarces_tokens_current; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT to_regclass('"'"'public.${relation}'"'"') IS NOT NULL;
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected relation public.${relation} after upgrade in $db" >&2
          exit 1
        fi
      done

      for index_name in \
        idx_scarces_active_listings_price \
        idx_scarces_active_listings_expires \
        idx_scarces_active_listings_kind_listed \
        idx_scarces_active_listings_app \
        idx_scarces_active_listings_medium_kind \
        idx_scarces_active_listings_audio_format \
        idx_scarces_active_listings_facets \
        idx_scarces_collections_current_medium_kind \
        idx_scarces_collections_current_source_post \
        idx_scarces_tokens_current_source_post \
        idx_scarces_tokens_current_medium_kind \
        idx_scarces_apps_owner \
        idx_scarces_app_creators_app_role \
        idx_scarces_allowlist_collection \
        idx_scarces_allowlist_account
      do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT to_regclass('"'"'public.${index_name}'"'"') IS NOT NULL;
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected index public.${index_name} after upgrade in $db" >&2
          exit 1
        fi
      done

      price_value="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT price_numeric::text
        FROM scarces_active_listings
        WHERE listing_key = '"'"'lazy:fixture-listing'"'"';
      ")"
      if [ "$price_value" != "1000000000000000000000000" ]; then
        echo "error: expected generated price_numeric on fixture row in $db, found ${price_value:-missing}" >&2
        exit 1
      fi
    }

    validate_notifications_schema() {
      db="$1"

      for relation in notifications notification_counts notification_cursors app_notification_events; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT to_regclass('"'"'public.${relation}'"'"') IS NOT NULL;
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected notification relation public.${relation} in $db" >&2
          exit 1
        fi
      done

      id_type="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT data_type
        FROM information_schema.columns
        WHERE table_schema = '"'"'public'"'"'
          AND table_name = '"'"'notifications'"'"'
          AND column_name = '"'"'id'"'"';
      ")"
      if [ "$id_type" != "uuid" ]; then
        echo "error: expected notifications.id to be uuid in $db, found ${id_type:-missing}" >&2
        exit 1
      fi

      for column_name in owner_account_id app_id dedupe_key; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = '"'"'public'"'"'
              AND table_name = '"'"'notifications'"'"'
              AND column_name = '"'"'${column_name}'"'"'
          );
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected notifications.${column_name} in $db" >&2
          exit 1
        fi
      done

      for index_name in idx_notifications_dedupe idx_app_notification_events_dedupe; do
        exists="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
          SELECT to_regclass('"'"'public.${index_name}'"'"') IS NOT NULL;
        ")"
        if [ "$exists" != "t" ]; then
          echo "error: expected index public.${index_name} in $db" >&2
          exit 1
        fi
      done

      cursor_count="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT COUNT(*)
        FROM notification_cursors
        WHERE source_table IN (
          '"'"'data_updates'"'"',
          '"'"'group_updates'"'"',
          '"'"'rewards_events'"'"',
          '"'"'boost_events'"'"',
          '"'"'scarces_events'"'"',
          '"'"'app_notification_events'"'"'
        );
      ")"
      if [ "$cursor_count" -ne 6 ]; then
        echo "error: expected six notification cursor seeds in $db, found $cursor_count" >&2
        exit 1
      fi

      read_function_count="$(psql -h /tmp -d "$db" -v ON_ERROR_STOP=1 -Atc "
        SELECT COUNT(*)
        FROM pg_proc
        WHERE proname = '"'"'mark_notifications_read'"'"'
          AND pronargs = 3;
      ")"
      if [ "$read_function_count" -ne 1 ]; then
        echo "error: expected mark_notifications_read(owner, app, recipient) in $db" >&2
        exit 1
      fi
    }

    echo ">>> Combined deploy schema"
    createdb -h /tmp combined_validate
    apply_sql combined_validate /work/combined_schema.sql
    apply_migrations combined_validate
    face_fn_ready="$(psql -h /tmp -d combined_validate -v ON_ERROR_STOP=1 -Atc "
      SELECT to_regprocedure('"'"'public.apply_profile_face_delta()'"'"') IS NOT NULL;
    ")"
    if [ "$face_fn_ready" != "f" ]; then
      echo "error: apply_profile_face_delta() should be absent before views on a fresh db" >&2
      exit 1
    fi
    echo "    combined_validate: fresh-db profile face trigger migration skipped"
    apply_sql combined_validate /work/migrations/20270102_profile_face_trigger_filters.sql
    apply_views combined_validate
    validate_expected_objects combined_validate
    validate_reputation_view_upgrade combined_validate
    validate_guild_view_upgrade combined_validate
    validate_boost_live_weight combined_validate
    validate_profile_face_trigger_migration combined_validate

    # Existing testnet DBs keep old CREATE TABLE shapes. Deploy Testnet applies
    # combined_schema (CREATE TABLE IF NOT EXISTS + ALTER ADD COLUMN) and does
    # not replay historical migrations. This path still applies migrations
    # after combined_schema so CI covers both the additive schema and the
    # dated upgrade files.
    echo ">>> Existing-DB upgrade (baseline → combined_schema → migrations)"
    createdb -h /tmp upgrade_validate
    apply_sql upgrade_validate /work/tests/fixtures/upgrade_baseline.sql
    apply_sql upgrade_validate /work/combined_schema.sql
    apply_migrations upgrade_validate
    apply_views upgrade_validate
    validate_expected_objects upgrade_validate
    validate_scarces_catalog_upgrade_shape upgrade_validate
    validate_boost_live_weight upgrade_validate
    validate_profile_face_trigger_migration upgrade_validate

    echo ">>> Standalone package schemas"
    createdb -h /tmp standalone_validate
    apply_sql standalone_validate /work/core_schema.sql
    apply_sql standalone_validate /work/boost_schema.sql
    apply_sql standalone_validate /work/rewards_schema.sql
    apply_sql standalone_validate /work/token_schema.sql
    apply_sql standalone_validate /work/scarces_schema.sql
    apply_sql standalone_validate /work/notifications_schema.sql
    apply_migrations standalone_validate
    apply_views standalone_validate
    validate_expected_objects standalone_validate
    validate_guild_view_upgrade standalone_validate
    validate_notifications_schema standalone_validate
    validate_boost_live_weight standalone_validate
    validate_profile_face_trigger_migration standalone_validate
  '

echo ">>> Indexer SQL validation passed"