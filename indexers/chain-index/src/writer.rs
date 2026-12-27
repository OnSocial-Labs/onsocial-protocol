//! Shared Postgres writer for every native block source.
//!
//! Extracted from `neardata_reader` so the reader and the node indexer apply
//! blocks through ONE writer — never two writers to keep in sync. The writer
//! is schema-aware (DatabaseChanges carries every value as a string; Postgres
//! will not implicitly cast text into BIGINT/BOOLEAN), upserts always (replay
//! from an old cursor must not crash), and advances the caller's cursor row
//! inside the same transaction as the block's rows, which is what makes every
//! source crash-safe.
//!
//! Cursor convention: each source owns one row in the shared `cursors` table
//! (`id` = source name, e.g. "neardata_reader" / "indexer"), so either
//! source can resume where the other stopped.

use std::collections::BTreeMap;

use anyhow::{Context, Result, bail};
use substreams_database_change::pb::database::table_change::{Operation, PrimaryKey};
use substreams_database_change::pb::database::{DatabaseChanges, TableChange};
use tokio_postgres::Client;
use tracing::warn;

/// Highest block any source recorded in the shared `cursors` table. Used as
/// the fallback resume point when neither source has its own cursor row.
pub async fn read_sink_cursor(client: &Client) -> Result<Option<u64>> {
    let row = client
        .query_opt("SELECT MAX(block_num) AS h FROM cursors", &[])
        .await
        .context("read cursors")?;
    Ok(row
        .and_then(|r| r.get::<_, Option<i64>>("h"))
        .map(|h| h as u64))
}

/// One source's own cursor row, if it has run before.
pub async fn read_cursor(client: &Client, cursor_id: &str) -> Result<Option<u64>> {
    let row = client
        .query_opt("SELECT block_num FROM cursors WHERE id = $1", &[&cursor_id])
        .await
        .context("read source cursor")?;
    Ok(row.map(|r| r.get::<_, i64>(0) as u64))
}

/// Live picture of the public schema, loaded once at startup from
/// information_schema. Needed because `DatabaseChanges` carries every value
/// as a string — Postgres will not implicitly cast a text parameter into a
/// BIGINT/BOOLEAN column, so the writer must cast explicitly per column type.
pub struct Schema {
    /// table -> column -> information_schema data_type (e.g. "bigint", "ARRAY")
    tables: BTreeMap<String, BTreeMap<String, String>>,
    /// udt name per array column, e.g. "_text" -> cast target "text[]"
    array_udts: BTreeMap<(String, String), String>,
}

impl Schema {
    pub async fn load(client: &Client) -> Result<Self> {
        let rows = client
            .query(
                "SELECT table_name, column_name, data_type, udt_name
                 FROM information_schema.columns
                 WHERE table_schema = 'public'",
                &[],
            )
            .await
            .context("load information_schema")?;
        let mut tables: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
        let mut array_udts = BTreeMap::new();
        for r in rows {
            let table: String = r.get(0);
            let column: String = r.get(1);
            let data_type: String = r.get(2);
            let udt: String = r.get(3);
            if data_type == "ARRAY" {
                // "_text" -> "text[]"
                let target = format!("{}[]", udt.trim_start_matches('_'));
                array_udts.insert((table.clone(), column.clone()), target);
            }
            tables.entry(table).or_default().insert(column, data_type);
        }
        Ok(Self { tables, array_udts })
    }

    /// Number of tables discovered in the live schema (startup log line).
    pub fn tables_len(&self) -> usize {
        self.tables.len()
    }

    fn column_type(&self, table: &str, column: &str) -> Option<&str> {
        self.tables
            .get(table)
            .and_then(|t| t.get(column))
            .map(String::as_str)
    }
}

/// SQL placeholder expression for one field, with the cast Postgres needs.
/// `NULLIF($n,'')` turns empty strings into NULL for non-text columns — the
/// decoders only set present fields, so '' on a numeric/bool column means
/// "no value", while '' on a text column is a real empty string.
fn value_expr(schema: &Schema, table: &str, column: &str, idx: usize) -> String {
    match schema.column_type(table, column) {
        Some("bigint") => format!("NULLIF(${idx}, '')::bigint"),
        Some("integer") | Some("smallint") => format!("NULLIF(${idx}, '')::integer"),
        Some("boolean") => format!("NULLIF(${idx}, '')::boolean"),
        Some("numeric") | Some("double precision") | Some("real") => {
            format!("NULLIF(${idx}, '')::numeric")
        }
        Some("ARRAY") => {
            let target = schema
                .array_udts
                .get(&(table.to_string(), column.to_string()))
                .cloned()
                .unwrap_or_else(|| "text[]".to_string());
            format!("NULLIF(${idx}, '')::{target}")
        }
        _ => format!("${idx}"),
    }
}

/// Field values arrive as strings; array columns arrive as a psql literal
/// wrapped in single quotes by `set_psql_array` (`'{a,b}'`). Strip those
/// outer quotes so the `::text[]` cast sees a bare literal.
fn normalize_value(schema: &Schema, table: &str, column: &str, value: &str) -> String {
    if matches!(schema.column_type(table, column), Some("ARRAY")) {
        value
            .strip_prefix('\'')
            .and_then(|v| v.strip_suffix('\''))
            .unwrap_or(value)
            .to_string()
    } else if table == "permission_updates" && column == "expires_at" {
        crate::permissions_current::clamp_bigint_decimal(value)
    } else {
        value.to_string()
    }
}

/// PK column for the tables that use a *single-column* primary key.
/// (Composite-PK tables — posts_current, reactions_current, saves_current —
/// carry their key columns inside the TableChange itself.)
fn single_pk_column(table: &str) -> Result<&'static str> {
    Ok(match table {
        "booster_state" | "user_reward_state" | "token_balances" => "account_id",
        "scarces_active_listings" => "listing_key",
        "scarces_active_offers" => "offer_key",
        "scarces_apps" => "app_id",
        "scarces_collections_current" => "collection_id",
        "scarces_tokens_current" => "token_id",
        "data_updates"
        | "storage_updates"
        | "group_updates"
        | "contract_updates"
        | "permission_updates"
        | "boost_events"
        | "boost_credit_purchases"
        | "rewards_events"
        | "token_events"
        | "scarces_events"
        | "scarces_app_creators"
        | "scarces_allowlist"
        | "scarces_publish_requests"
        | "social_spend_events" => "id",
        other => bail!("no single-pk mapping for table {other}"),
    })
}

/// Resolve a TableChange's primary key to concrete (column, value) pairs.
fn pk_pairs(change: &TableChange) -> Result<Vec<(String, String)>> {
    match &change.primary_key {
        Some(PrimaryKey::Pk(s)) => Ok(vec![(
            single_pk_column(&change.table)?.to_string(),
            s.clone(),
        )]),
        Some(PrimaryKey::CompositePk(c)) => {
            let mut pairs: Vec<(String, String)> =
                c.keys.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
            pairs.sort();
            Ok(pairs)
        }
        None => bail!("missing primary key on {}", change.table),
    }
}

/// Quote a bare identifier that is known to be a simple [a-z_][a-z0-9_]* name.
fn ident(name: &str) -> Result<String> {
    if name
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
        && !name.is_empty()
    {
        Ok(format!("\"{name}\""))
    } else {
        bail!("unsafe identifier {name:?}")
    }
}

async fn apply_change(
    client: &impl tokio_postgres::GenericClient,
    schema: &Schema,
    change: &TableChange,
) -> Result<()> {
    let table = ident(&change.table)?;
    let pk = pk_pairs(change)?;

    let op = Operation::try_from(change.operation).unwrap_or(Operation::Unspecified);
    if op == Operation::Delete {
        let mut where_clause: Vec<String> = Vec::new();
        for (i, (col, _)) in pk.iter().enumerate() {
            where_clause.push(format!("{} = ${}", ident(col)?, i + 1));
        }
        let sql = format!("DELETE FROM {table} WHERE {}", where_clause.join(" AND "));
        let params: Vec<&(dyn tokio_postgres::types::ToSql + Sync)> = pk
            .iter()
            .map(|(_, v)| v as &(dyn tokio_postgres::types::ToSql + Sync))
            .collect();
        client.execute(sql.as_str(), &params).await?;
        return Ok(());
    }

    // Keep only fields that exist in the live schema. A field for an unknown
    // column means the deployed schema lags the decoders — warn loudly and
    // skip that field rather than crash-loop the block (the deploy workflow
    // applies schema first, so this should never fire).
    //
    // `Tables` does not emit the primary key as a field (the sink inserts the
    // pk itself), so merge any missing pk pair into the column list —
    // otherwise NOT NULL pk columns (id, listing_key, ...) insert as NULL.
    let mut cols: Vec<String> = Vec::new();
    let mut col_names: Vec<String> = Vec::new();
    let mut values: Vec<String> = Vec::new();
    for f in &change.fields {
        if schema.column_type(&change.table, &f.name).is_none() {
            warn!(table = %change.table, column = %f.name, "field not in live schema, skipped");
            continue;
        }
        cols.push(ident(&f.name)?);
        col_names.push(f.name.clone());
        values.push(normalize_value(
            schema,
            &change.table,
            &f.name,
            &f.new_value,
        ));
    }
    for (pk_col, pk_val) in &pk {
        if !col_names.contains(pk_col) {
            if schema.column_type(&change.table, pk_col).is_none() {
                bail!("pk column {pk_col} not in live schema for {}", change.table);
            }
            cols.push(ident(pk_col)?);
            col_names.push(pk_col.clone());
            values.push(normalize_value(schema, &change.table, pk_col, pk_val));
        }
    }
    if cols.is_empty() {
        return Ok(());
    }

    let col_list = cols.join(", ");
    let placeholders: Vec<String> = col_names
        .iter()
        .enumerate()
        .map(|(i, name)| value_expr(schema, &change.table, name, i + 1))
        .collect();
    // ON CONFLICT updates never touch pk columns.
    let pk_cols: Vec<&str> = pk.iter().map(|(c, _)| c.as_str()).collect();
    let updates: Vec<String> = col_names
        .iter()
        .enumerate()
        .filter(|(_, name)| !pk_cols.contains(&name.as_str()))
        .map(|(i, name)| {
            Ok(format!(
                "{} = {}",
                ident(name)?,
                value_expr(schema, &change.table, name, i + 1)
            ))
        })
        .collect::<Result<_>>()?;
    let conflict: Vec<String> = pk
        .iter()
        .map(|(col, _)| ident(col))
        .collect::<Result<_>>()?;

    // Always upsert: a Create that hits an existing row (replay from an old
    // cursor) must not crash the writer.
    let sql = format!(
        "INSERT INTO {table} ({col_list}) VALUES ({}) {}",
        placeholders.join(", "),
        conflict_action(&conflict.join(", "), &updates)
    );
    let params: Vec<&(dyn tokio_postgres::types::ToSql + Sync)> = values
        .iter()
        .map(|v| v as &(dyn tokio_postgres::types::ToSql + Sync))
        .collect();
    client.execute(sql.as_str(), &params).await?;
    Ok(())
}

/// Apply all rows for one block and advance the source's cursor in a single
/// transaction. If any row fails, nothing from this block is committed and
/// the cursor does not move, so a restart replays the block cleanly. This is
/// what makes every source crash-safe.
///
/// The cursor upsert adapts to the shared `cursors` table shape: when the
/// table has a `block_id` column, the block hash is stored too.
/// `cursor_id` / `cursor_token` identify the writing source
/// (e.g. "neardata_reader"/"neardata", "indexer"/"node").
pub async fn apply_block(
    client: &mut Client,
    schema: &Schema,
    changes: &DatabaseChanges,
    height: u64,
    block_hash: &str,
    cursor_id: &str,
    cursor_token: &str,
) -> Result<usize> {
    let tx = client.transaction().await.context("begin tx")?;
    let mut applied = 0;
    for change in &changes.table_changes {
        apply_change(&tx, schema, change)
            .await
            .with_context(|| format!("table {}", change.table))?;
        if change.table == "permission_updates" {
            apply_permissions_current(&tx, schema, change)
                .await
                .context("permissions_current")?;
        }
        applied += 1;
    }

    let has_block_id = schema.column_type("cursors", "block_id").is_some();
    let cursor_sql = if has_block_id {
        "INSERT INTO cursors (id, block_num, cursor, block_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET block_num = EXCLUDED.block_num, block_id = EXCLUDED.block_id, cursor = EXCLUDED.cursor"
    } else {
        "INSERT INTO cursors (id, block_num, cursor) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET block_num = EXCLUDED.block_num, cursor = EXCLUDED.cursor"
    };
    tx.execute(
        cursor_sql,
        &[
            &cursor_id as &(dyn tokio_postgres::types::ToSql + Sync),
            &(height as i64),
            &cursor_token,
            &block_hash,
        ],
    )
    .await
    .context("write cursor")?;
    tx.commit().await.context("commit block")?;
    Ok(applied)
}

fn change_field<'a>(change: &'a TableChange, name: &str) -> &'a str {
    change
        .fields
        .iter()
        .find(|field| field.name == name)
        .map(|field| field.new_value.as_str())
        .unwrap_or("")
}

fn parse_u32_field(raw: &str) -> u32 {
    raw.parse().unwrap_or(0)
}

fn parse_i32_field(raw: &str) -> i32 {
    raw.parse().unwrap_or(0)
}

fn parse_u64_field(raw: &str) -> u64 {
    raw.parse().unwrap_or(0)
}

fn parse_bool_field(raw: &str) -> bool {
    matches!(raw, "true" | "t" | "1")
}

/// Materialize personal current grants from a permission_updates row.
/// Grant upserts the raw path. Revoke tombstones the raw path and its twin.
#[allow(clippy::too_many_arguments)]
async fn apply_permissions_current(
    client: &impl tokio_postgres::GenericClient,
    schema: &Schema,
    change: &TableChange,
) -> Result<()> {
    if schema.column_type("permissions_current", "owner").is_none() {
        bail!("permissions_current missing from live schema");
    }
    let op = Operation::try_from(change.operation).unwrap_or(Operation::Unspecified);
    if op == Operation::Delete {
        return Ok(());
    }

    let operation = change_field(change, "operation");
    let target_id = change_field(change, "target_id");
    let public_key = change_field(change, "public_key");
    let path = change_field(change, "path");
    if !crate::permissions_current::is_personal_account_event(
        operation, target_id, public_key, path,
    ) {
        return Ok(());
    }

    let owner = crate::permissions_current::owner_from_path(path);
    if owner.is_empty() {
        return Ok(());
    }

    let id = match &change.primary_key {
        Some(PrimaryKey::Pk(id)) => id.as_str(),
        _ => change_field(change, "id"),
    };
    let (parsed_log, parsed_data) = crate::permissions_current::parse_permission_id_indexes(id);
    let receipt_index = {
        let raw = change_field(change, "receipt_index");
        if raw.is_empty() {
            bail!("permission_updates row {id} is missing receipt_index");
        }
        parse_u32_field(raw)
    };
    let log_index = {
        let raw = change_field(change, "log_index");
        if raw.is_empty() {
            parsed_log
        } else {
            parse_u32_field(raw)
        }
    };
    let data_index = {
        let raw = change_field(change, "data_index");
        if raw.is_empty() {
            parsed_data
        } else {
            parse_u32_field(raw)
        }
    };
    let block_height = parse_u64_field(change_field(change, "block_height"));
    let block_timestamp = parse_u64_field(change_field(change, "block_timestamp"));
    let receipt_id = change_field(change, "receipt_id");
    let level = parse_i32_field(change_field(change, "level"));
    let deleted = parse_bool_field(change_field(change, "deleted"));
    let expires_at = {
        let raw = change_field(change, "expires_at");
        if raw.is_empty() { "0" } else { raw }
    };
    let permission_nonce = change_field(change, "permission_nonce");
    let ordinal = crate::permissions_current::exec_ordinal(receipt_index, log_index, data_index);
    let revoke = crate::permissions_current::is_revoke_event(operation, deleted, level);

    if revoke {
        upsert_permissions_current_row(
            client,
            owner,
            target_id,
            path,
            0,
            "0",
            true,
            block_height,
            block_timestamp,
            receipt_id,
            receipt_index,
            log_index,
            data_index,
            &ordinal,
            permission_nonce,
        )
        .await?;
        let twin = crate::permissions_current::path_twin(path);
        if twin != path {
            upsert_permissions_current_row(
                client,
                owner,
                target_id,
                &twin,
                0,
                "0",
                true,
                block_height,
                block_timestamp,
                receipt_id,
                receipt_index,
                log_index,
                data_index,
                &ordinal,
                permission_nonce,
            )
            .await?;
        }
    } else {
        upsert_permissions_current_row(
            client,
            owner,
            target_id,
            path,
            level,
            expires_at,
            false,
            block_height,
            block_timestamp,
            receipt_id,
            receipt_index,
            log_index,
            data_index,
            &ordinal,
            permission_nonce,
        )
        .await?;
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
async fn upsert_permissions_current_row(
    client: &impl tokio_postgres::GenericClient,
    owner: &str,
    grantee: &str,
    path: &str,
    level: i32,
    expires_at: &str,
    deleted: bool,
    block_height: u64,
    block_timestamp: u64,
    receipt_id: &str,
    receipt_index: u32,
    log_index: u32,
    data_index: u32,
    exec_ordinal: &str,
    permission_nonce: &str,
) -> Result<()> {
    client
        .execute(
            "INSERT INTO permissions_current (
                owner, grantee, path, level, expires_at, deleted,
                block_height, block_timestamp, receipt_id,
                receipt_index, log_index, data_index, exec_ordinal, permission_nonce
             ) VALUES (
                $1, $2, $3, $4, NULLIF($5, '')::numeric, $6,
                $7, $8, $9,
                $10, $11, $12, $13, NULLIF($14, '')::bigint
             )
             ON CONFLICT (owner, grantee, path) DO UPDATE SET
                level = EXCLUDED.level,
                expires_at = EXCLUDED.expires_at,
                deleted = EXCLUDED.deleted,
                block_height = EXCLUDED.block_height,
                block_timestamp = EXCLUDED.block_timestamp,
                receipt_id = EXCLUDED.receipt_id,
                receipt_index = EXCLUDED.receipt_index,
                log_index = EXCLUDED.log_index,
                data_index = EXCLUDED.data_index,
                exec_ordinal = EXCLUDED.exec_ordinal,
                permission_nonce = EXCLUDED.permission_nonce
             WHERE permissions_event_is_newer(
                permissions_current.block_height,
                permissions_current.exec_ordinal,
                EXCLUDED.block_height,
                EXCLUDED.exec_ordinal
             )",
            &[
                &owner as &(dyn tokio_postgres::types::ToSql + Sync),
                &grantee as &(dyn tokio_postgres::types::ToSql + Sync),
                &path as &(dyn tokio_postgres::types::ToSql + Sync),
                &level as &(dyn tokio_postgres::types::ToSql + Sync),
                &expires_at as &(dyn tokio_postgres::types::ToSql + Sync),
                &deleted as &(dyn tokio_postgres::types::ToSql + Sync),
                &(block_height as i64) as &(dyn tokio_postgres::types::ToSql + Sync),
                &(block_timestamp as i64) as &(dyn tokio_postgres::types::ToSql + Sync),
                &receipt_id as &(dyn tokio_postgres::types::ToSql + Sync),
                &(receipt_index as i32) as &(dyn tokio_postgres::types::ToSql + Sync),
                &(log_index as i32) as &(dyn tokio_postgres::types::ToSql + Sync),
                &(data_index as i32) as &(dyn tokio_postgres::types::ToSql + Sync),
                &exec_ordinal as &(dyn tokio_postgres::types::ToSql + Sync),
                &permission_nonce as &(dyn tokio_postgres::types::ToSql + Sync),
            ],
        )
        .await
        .context("upsert permissions_current")?;
    Ok(())
}

/// Conflict clause for an upsert. Primary-key columns are never updated.
/// A row that carries only those columns has an empty update list, and
/// Postgres rejects `DO UPDATE SET` with nothing after `SET`.
fn conflict_action(conflict: &str, updates: &[String]) -> String {
    if updates.is_empty() {
        format!("ON CONFLICT ({conflict}) DO NOTHING")
    } else {
        format!(
            "ON CONFLICT ({conflict}) DO UPDATE SET {}",
            updates.join(", ")
        )
    }
}

#[cfg(test)]
mod tests {
    use super::conflict_action;

    #[test]
    fn pk_only_upsert_does_nothing() {
        assert_eq!(
            conflict_action("\"token_id\"", &[]),
            "ON CONFLICT (\"token_id\") DO NOTHING"
        );
    }

    #[test]
    fn field_upsert_updates_non_key_columns() {
        let updates = vec!["\"title\" = $2".to_string()];
        assert_eq!(
            conflict_action("\"token_id\"", &updates),
            "ON CONFLICT (\"token_id\") DO UPDATE SET \"title\" = $2"
        );
    }

    /// A quick_mint with no face fields writes only `token_id`. Replaying
    /// that row used to emit `DO UPDATE SET` with an empty assignment list.
    #[tokio::test]
    async fn pk_only_quick_mint_upsert_survives_replay() {
        let Ok(url) = std::env::var("INDEXER_TEST_DATABASE_URL") else {
            // The dedicated CI script sets the URL and requires this test to run.
            eprintln!("skipping writer postgres test: INDEXER_TEST_DATABASE_URL is unset");
            return;
        };
        let (mut client, connection) = tokio_postgres::connect(&url, tokio_postgres::NoTls)
            .await
            .expect("connect writer test database");
        tokio::spawn(async move {
            let _ = connection.await;
        });
        let schema = crate::writer::Schema::load(&client)
            .await
            .expect("load schema");
        let changes = pk_only_token_change("s:writer-pk");
        crate::writer::apply_block(
            &mut client,
            &schema,
            &changes,
            1,
            "hash-1",
            "writer_test",
            "test",
        )
        .await
        .expect("first pk-only upsert");
        crate::writer::apply_block(
            &mut client,
            &schema,
            &changes,
            2,
            "hash-2",
            "writer_test",
            "test",
        )
        .await
        .expect("replay pk-only upsert");
        let row = client
            .query_one(
                "SELECT token_id FROM scarces_tokens_current WHERE token_id = $1",
                &[&"s:writer-pk"],
            )
            .await
            .expect("pk-only row");
        assert_eq!(row.get::<_, String>(0), "s:writer-pk");
        let cursor = crate::writer::read_cursor(&client, "writer_test")
            .await
            .expect("read cursor");
        assert_eq!(cursor, Some(2));
    }

    fn pk_only_token_change(
        token_id: &str,
    ) -> substreams_database_change::pb::database::DatabaseChanges {
        use substreams_database_change::pb::database::table_change::{Operation, PrimaryKey};
        use substreams_database_change::pb::database::{DatabaseChanges, Field, TableChange};
        DatabaseChanges {
            table_changes: vec![TableChange {
                table: "scarces_tokens_current".into(),
                ordinal: 1,
                operation: Operation::Upsert as i32,
                fields: vec![Field {
                    name: "token_id".into(),
                    new_value: token_id.into(),
                    old_value: String::new(),
                }],
                primary_key: Some(PrimaryKey::Pk(token_id.into())),
            }],
        }
    }
}

#[cfg(test)]
#[path = "writer_postgres_tests.rs"]
mod postgres_tests;
