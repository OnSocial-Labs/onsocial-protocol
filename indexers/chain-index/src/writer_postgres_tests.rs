//! Postgres coverage for every table and write path `writer.rs` supports.
//!
//! Ordinary `cargo test` skips these when `INDEXER_TEST_DATABASE_URL` is unset.
//! `scripts/test_writer_schema.sh` sets the URL and fails if a test skips.

use std::collections::HashMap;

use substreams_database_change::pb::database::table_change::{Operation, PrimaryKey};
use substreams_database_change::pb::database::{
    CompositePrimaryKey, DatabaseChanges, Field, TableChange,
};
use tokio_postgres::Client;

use super::{Schema, apply_block, read_cursor, single_pk_column};

struct WriterTable {
    name: &'static str,
    pk: &'static [&'static str],
    delete: bool,
}

/// Tables `db_out` writes, plus the cursor row `apply_block` always updates.
/// Delete is listed only where a decoder emits `Operation::Delete`.
const WRITER_TABLES: &[WriterTable] = &[
    WriterTable {
        name: "data_updates",
        pk: &["id"],
        delete: false,
    },
    WriterTable {
        name: "storage_updates",
        pk: &["id"],
        delete: false,
    },
    WriterTable {
        name: "group_updates",
        pk: &["id"],
        delete: false,
    },
    WriterTable {
        name: "contract_updates",
        pk: &["id"],
        delete: false,
    },
    WriterTable {
        name: "permission_updates",
        pk: &["id"],
        delete: false,
    },
    WriterTable {
        name: "posts_current",
        pk: &["account_id", "post_id"],
        delete: true,
    },
    WriterTable {
        name: "reactions_current",
        pk: &["account_id", "path"],
        delete: false,
    },
    WriterTable {
        name: "saves_current",
        pk: &["account_id", "content_path"],
        delete: false,
    },
    WriterTable {
        name: "boost_events",
        pk: &["id"],
        delete: false,
    },
    WriterTable {
        name: "booster_state",
        pk: &["account_id"],
        delete: false,
    },
    WriterTable {
        name: "boost_credit_purchases",
        pk: &["id"],
        delete: false,
    },
    WriterTable {
        name: "rewards_events",
        pk: &["id"],
        delete: false,
    },
    WriterTable {
        name: "user_reward_state",
        pk: &["account_id"],
        delete: false,
    },
    WriterTable {
        name: "token_events",
        pk: &["id"],
        delete: false,
    },
    WriterTable {
        name: "token_balances",
        pk: &["account_id"],
        delete: false,
    },
    WriterTable {
        name: "scarces_events",
        pk: &["id"],
        delete: false,
    },
    WriterTable {
        name: "scarces_active_listings",
        pk: &["listing_key"],
        delete: true,
    },
    WriterTable {
        name: "scarces_active_offers",
        pk: &["offer_key"],
        delete: true,
    },
    WriterTable {
        name: "scarces_apps",
        pk: &["app_id"],
        delete: false,
    },
    WriterTable {
        name: "scarces_app_creators",
        pk: &["id"],
        delete: true,
    },
    WriterTable {
        name: "scarces_allowlist",
        pk: &["id"],
        delete: true,
    },
    WriterTable {
        name: "scarces_publish_requests",
        pk: &["id"],
        delete: true,
    },
    WriterTable {
        name: "scarces_collections_current",
        pk: &["collection_id"],
        delete: true,
    },
    WriterTable {
        name: "scarces_tokens_current",
        pk: &["token_id"],
        delete: false,
    },
    WriterTable {
        name: "social_spend_events",
        pk: &["id"],
        delete: false,
    },
];

struct Column {
    name: String,
    data_type: String,
    nullable: bool,
    has_default: bool,
    generated: bool,
}

#[test]
fn writer_table_catalog_matches_pk_mapping() {
    for table in WRITER_TABLES {
        if table.pk.len() == 1 {
            let mapped = single_pk_column(table.name).expect(table.name);
            assert_eq!(mapped, table.pk[0], "{}", table.name);
        } else {
            assert!(
                single_pk_column(table.name).is_err(),
                "{} uses a composite primary key",
                table.name
            );
        }
    }
}

#[tokio::test]
async fn writer_postgres_covers_every_supported_table() {
    let Ok(url) = std::env::var("INDEXER_TEST_DATABASE_URL") else {
        eprintln!("skipping writer postgres test: INDEXER_TEST_DATABASE_URL is unset");
        return;
    };
    let (mut client, connection) = tokio_postgres::connect(&url, tokio_postgres::NoTls)
        .await
        .expect("connect writer test database");
    tokio::spawn(async move {
        let _ = connection.await;
    });
    let schema = Schema::load(&client).await.expect("load schema");
    assert!(
        schema.column_type("cursors", "block_id").is_some(),
        "cursors.block_id must exist so the writer stores the block hash"
    );

    let mut height = 10_u64;
    let mut saw_bigint = false;
    let mut saw_boolean = false;
    let mut saw_integer = false;
    let mut saw_array = false;

    for table in WRITER_TABLES {
        let columns = load_columns(&client, table.name).await;
        assert!(
            !columns.is_empty(),
            "{} is missing from the loaded schema",
            table.name
        );
        for column in writable_columns(table.name, &columns) {
            match column.data_type.as_str() {
                "bigint" => saw_bigint = true,
                "boolean" => saw_boolean = true,
                "integer" | "smallint" => saw_integer = true,
                "ARRAY" => saw_array = true,
                _ => {}
            }
        }

        let pk_values = pk_values(table);
        let full = row_values(&columns, table, &pk_values, "full");
        let minimal = minimal_values(&columns, table, &pk_values);
        let updated = row_values(&columns, table, &pk_values, "updated");

        height += 1;
        apply(
            &mut client,
            &schema,
            change(table, &pk_values, &full, Operation::Upsert),
            height,
        )
        .await;
        assert_row(&client, table, &pk_values, &full, &columns).await;
        if table.name == "posts_current" {
            let root: String = client
                .query_one(
                    "SELECT root_path FROM posts_current WHERE account_id = $1 AND post_id = $2",
                    &[&pk_values["account_id"], &pk_values["post_id"]],
                )
                .await
                .expect("posts_current root_path")
                .get(0);
            assert!(
                !root.is_empty(),
                "posts_current trigger must fill root_path"
            );
        }

        height += 1;
        apply(
            &mut client,
            &schema,
            change(table, &pk_values, &updated, Operation::Upsert),
            height,
        )
        .await;
        assert_row(&client, table, &pk_values, &updated, &columns).await;

        // A later sparse replay must not null or overwrite fields the sparse
        // row omitted. Primary-key-only is used only when the schema allows it.
        height += 1;
        apply(
            &mut client,
            &schema,
            change(table, &pk_values, &minimal, Operation::Upsert),
            height,
        )
        .await;
        let mut preserved = updated.clone();
        for (name, value) in &minimal {
            preserved.insert(name.clone(), value.clone());
        }
        assert_row(&client, table, &pk_values, &preserved, &columns).await;

        height += 1;
        apply(
            &mut client,
            &schema,
            change(table, &pk_values, &updated, Operation::Upsert),
            height,
        )
        .await;
        assert_row(&client, table, &pk_values, &updated, &columns).await;

        if table.delete {
            height += 1;
            apply(
                &mut client,
                &schema,
                change(table, &pk_values, &HashMap::new(), Operation::Delete),
                height,
            )
            .await;
            assert_missing(&client, table, &pk_values).await;
        }
    }

    assert!(saw_bigint, "suite never wrote a bigint column");
    assert!(saw_boolean, "suite never wrote a boolean column");
    assert!(saw_integer, "suite never wrote an integer column");
    assert!(saw_array, "suite never wrote a text[] column");

    height += 1;
    apply_block(
        &mut client,
        &schema,
        &DatabaseChanges {
            table_changes: vec![],
        },
        height,
        "suite-hash",
        "writer_suite",
        "suite",
    )
    .await
    .expect("cursor-only block");
    let cursor = read_cursor(&client, "writer_suite")
        .await
        .expect("read suite cursor");
    assert_eq!(cursor, Some(height));
    let block_id: String = client
        .query_one(
            "SELECT block_id FROM cursors WHERE id = $1",
            &[&"writer_suite"],
        )
        .await
        .expect("cursor block_id")
        .get(0);
    assert_eq!(block_id, "suite-hash");
}

async fn load_columns(client: &Client, table: &str) -> Vec<Column> {
    let rows = client
        .query(
            "SELECT column_name, data_type, is_nullable, column_default, is_generated
             FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = $1
             ORDER BY ordinal_position",
            &[&table],
        )
        .await
        .unwrap_or_else(|err| panic!("columns for {table}: {err}"));
    rows.into_iter()
        .map(|row| Column {
            name: row.get(0),
            data_type: row.get(1),
            nullable: row.get::<_, String>(2) == "YES",
            has_default: row.get::<_, Option<String>>(3).is_some(),
            generated: row.get::<_, String>(4) != "NEVER",
        })
        .collect()
}

fn pk_values(table: &WriterTable) -> HashMap<String, String> {
    table
        .pk
        .iter()
        .map(|column| {
            (
                (*column).to_string(),
                format!("suite-{}-{column}", table.name),
            )
        })
        .collect()
}

fn schema_owned(table: &str, column: &str) -> bool {
    // posts_current triggers derive the thread root. The writer may send
    // these columns, and the schema replaces them.
    table == "posts_current" && matches!(column, "root_path" | "root_author")
}

fn writable_columns<'a>(table: &'a str, columns: &'a [Column]) -> impl Iterator<Item = &'a Column> {
    columns
        .iter()
        .filter(move |column| !column.generated && !schema_owned(table, &column.name))
}

fn row_values(
    columns: &[Column],
    table: &WriterTable,
    pk_values: &HashMap<String, String>,
    label: &str,
) -> HashMap<String, String> {
    let mut values = HashMap::new();
    for column in writable_columns(table.name, columns) {
        let value = pk_values
            .get(&column.name)
            .cloned()
            .unwrap_or_else(|| sample_value(&column.data_type, label, table.name, &column.name));
        values.insert(column.name.clone(), value);
    }
    values
}

fn minimal_values(
    columns: &[Column],
    table: &WriterTable,
    pk_values: &HashMap<String, String>,
) -> HashMap<String, String> {
    let mut values = pk_values.clone();
    for column in writable_columns(table.name, columns) {
        if table.pk.contains(&column.name.as_str()) {
            continue;
        }
        if !column.nullable && !column.has_default {
            values.insert(
                column.name.clone(),
                sample_value(&column.data_type, "minimal", table.name, &column.name),
            );
        }
    }
    values
}

fn sample_value(data_type: &str, label: &str, table: &str, column: &str) -> String {
    match data_type {
        "bigint" | "integer" | "smallint" => {
            if label == "updated" {
                "9".to_string()
            } else {
                "7".to_string()
            }
        }
        "boolean" => {
            if label == "updated" {
                "false".to_string()
            } else {
                "true".to_string()
            }
        }
        "numeric" | "double precision" | "real" => {
            if label == "updated" {
                "2.5".to_string()
            } else {
                "1.5".to_string()
            }
        }
        "ARRAY" => {
            if label == "updated" {
                "'{updated,suite}'".to_string()
            } else {
                "'{writer,suite}'".to_string()
            }
        }
        _ => format!("{label}-{table}-{column}"),
    }
}

fn change(
    table: &WriterTable,
    pk_values: &HashMap<String, String>,
    fields: &HashMap<String, String>,
    operation: Operation,
) -> DatabaseChanges {
    let primary_key = if table.pk.len() == 1 {
        PrimaryKey::Pk(pk_values[table.pk[0]].clone())
    } else {
        let mut keys = HashMap::new();
        for column in table.pk {
            keys.insert((*column).to_string(), pk_values[*column].clone());
        }
        PrimaryKey::CompositePk(CompositePrimaryKey { keys })
    };
    let mut field_rows: Vec<Field> = fields
        .iter()
        .map(|(name, value)| Field {
            name: name.clone(),
            new_value: value.clone(),
            old_value: String::new(),
        })
        .collect();
    field_rows.sort_by(|a, b| a.name.cmp(&b.name));
    DatabaseChanges {
        table_changes: vec![TableChange {
            table: table.name.to_string(),
            ordinal: 1,
            operation: operation as i32,
            fields: field_rows,
            primary_key: Some(primary_key),
        }],
    }
}

async fn apply(client: &mut Client, schema: &Schema, changes: DatabaseChanges, height: u64) {
    apply_block(
        client,
        schema,
        &changes,
        height,
        &format!("hash-{height}"),
        "writer_suite",
        "suite",
    )
    .await
    .unwrap_or_else(|err| {
        panic!(
            "write {} at height {height}: {err:#}",
            changes.table_changes[0].table
        )
    });
    let cursor = read_cursor(client, "writer_suite")
        .await
        .expect("read cursor");
    assert_eq!(cursor, Some(height));
}

async fn assert_row(
    client: &Client,
    table: &WriterTable,
    pk_values: &HashMap<String, String>,
    expected: &HashMap<String, String>,
    columns: &[Column],
) {
    let mut sql = "SELECT ".to_string();
    let readable: Vec<&Column> = writable_columns(table.name, columns).collect();
    for (index, column) in readable.iter().enumerate() {
        if index > 0 {
            sql.push_str(", ");
        }
        sql.push_str(&format!("\"{}\"::text", column.name));
    }
    sql.push_str(&format!(" FROM \"{}\" WHERE ", table.name));
    let mut params: Vec<&(dyn tokio_postgres::types::ToSql + Sync)> = Vec::new();
    let pk_owned: Vec<String> = table
        .pk
        .iter()
        .map(|column| pk_values[*column].clone())
        .collect();
    for (index, column) in table.pk.iter().enumerate() {
        if index > 0 {
            sql.push_str(" AND ");
        }
        sql.push_str(&format!("\"{column}\" = ${}", index + 1));
        params.push(&pk_owned[index]);
    }
    let row = client
        .query_one(sql.as_str(), &params)
        .await
        .unwrap_or_else(|err| panic!("read {}: {err}", table.name));
    for (index, column) in readable.iter().enumerate() {
        let actual: Option<String> = row.get(index);
        let expected_value = expected.get(&column.name).map(|value| {
            if column.data_type == "ARRAY" {
                value
                    .strip_prefix('\'')
                    .and_then(|inner| inner.strip_suffix('\''))
                    .unwrap_or(value)
                    .to_string()
            } else if column.data_type == "boolean" {
                match value.as_str() {
                    "true" => "true".to_string(),
                    "false" => "false".to_string(),
                    other => other.to_string(),
                }
            } else {
                value.clone()
            }
        });
        assert_eq!(
            actual, expected_value,
            "{}.{} after write",
            table.name, column.name
        );
    }
}

async fn assert_missing(client: &Client, table: &WriterTable, pk_values: &HashMap<String, String>) {
    let mut sql = format!("SELECT 1 FROM \"{}\" WHERE ", table.name);
    let pk_owned: Vec<String> = table
        .pk
        .iter()
        .map(|column| pk_values[*column].clone())
        .collect();
    let mut params: Vec<&(dyn tokio_postgres::types::ToSql + Sync)> = Vec::new();
    for (index, column) in table.pk.iter().enumerate() {
        if index > 0 {
            sql.push_str(" AND ");
        }
        sql.push_str(&format!("\"{column}\" = ${}", index + 1));
        params.push(&pk_owned[index]);
    }
    let row = client
        .query_opt(sql.as_str(), &params)
        .await
        .unwrap_or_else(|err| panic!("delete check {}: {err}", table.name));
    assert!(
        row.is_none(),
        "{} row still present after delete",
        table.name
    );
}

struct PermissionChange<'a> {
    id: &'a str,
    operation: &'a str,
    path: &'a str,
    target_id: &'a str,
    public_key: &'a str,
    level: &'a str,
    expires_at: &'a str,
    deleted: &'a str,
    block_height: &'a str,
    receipt_index: &'a str,
    log_index: &'a str,
    data_index: &'a str,
}

fn permission_change(input: PermissionChange<'_>) -> DatabaseChanges {
    let PermissionChange {
        id,
        operation,
        path,
        target_id,
        public_key,
        level,
        expires_at,
        deleted,
        block_height,
        receipt_index,
        log_index,
        data_index,
    } = input;
    let fields = [
        ("block_height", block_height),
        ("block_timestamp", "1"),
        ("receipt_id", "receipt"),
        ("operation", operation),
        ("author", "alice.near"),
        ("path", path),
        ("target_id", target_id),
        ("public_key", public_key),
        ("level", level),
        ("expires_at", expires_at),
        ("deleted", deleted),
        ("permission_nonce", "1"),
        ("receipt_index", receipt_index),
        ("log_index", log_index),
        ("data_index", data_index),
    ]
    .into_iter()
    .map(|(name, value)| Field {
        name: name.into(),
        new_value: value.into(),
        old_value: String::new(),
    })
    .collect();
    DatabaseChanges {
        table_changes: vec![TableChange {
            table: "permission_updates".into(),
            ordinal: 1,
            operation: Operation::Upsert as i32,
            fields,
            primary_key: Some(PrimaryKey::Pk(id.into())),
        }],
    }
}

async fn current_row(
    client: &Client,
    owner: &str,
    grantee: &str,
    path: &str,
) -> Option<(i32, bool, String, String)> {
    client
        .query_opt(
            "SELECT level, deleted, expires_at::text, exec_ordinal
             FROM permissions_current
             WHERE owner = $1 AND grantee = $2 AND path = $3",
            &[&owner, &grantee, &path],
        )
        .await
        .expect("permissions_current row")
        .map(|row| (row.get(0), row.get(1), row.get(2), row.get(3)))
}

#[tokio::test]
async fn writer_permissions_current_orders_twins_replay_and_u64_expiry() {
    let Ok(url) = std::env::var("INDEXER_TEST_DATABASE_URL") else {
        eprintln!("skipping writer postgres test: INDEXER_TEST_DATABASE_URL is unset");
        return;
    };
    let (mut client, connection) = tokio_postgres::connect(&url, tokio_postgres::NoTls)
        .await
        .expect("connect writer test database");
    tokio::spawn(async move {
        let _ = connection.await;
    });
    let schema = Schema::load(&client).await.expect("load schema");

    async fn apply_permission(
        client: &mut Client,
        schema: &Schema,
        changes: DatabaseChanges,
        height: u64,
    ) {
        apply_block(
            client,
            schema,
            &changes,
            height,
            &format!("hash-perm-{height}"),
            "writer_permissions_current",
            "suite",
        )
        .await
        .unwrap_or_else(|err| panic!("write permissions_current at {height}: {err:#}"));
    }

    client
        .execute(
            "DELETE FROM permissions_current WHERE owner = 'wpc.near'",
            &[],
        )
        .await
        .expect("cleanup current");
    client
        .execute("DELETE FROM permission_updates WHERE id LIKE 'wpc-%'", &[])
        .await
        .expect("cleanup events");

    // Same-block grant then revoke: later log_index wins.
    apply_permission(
        &mut client,
        &schema,
        permission_change(PermissionChange {
            id: "wpc-grant-permission",
            operation: "grant",
            path: "wpc.near/post/",
            target_id: "bob.near",
            public_key: "",
            level: "2",
            expires_at: "0",
            deleted: "false",
            block_height: "80",
            receipt_index: "0",
            log_index: "0",
            data_index: "0",
        }),
        80,
    )
    .await;
    apply_permission(
        &mut client,
        &schema,
        permission_change(PermissionChange {
            id: "wpc-revoke-permission",
            operation: "revoke",
            path: "wpc.near/post/",
            target_id: "bob.near",
            public_key: "",
            level: "0",
            expires_at: "0",
            deleted: "true",
            block_height: "80",
            receipt_index: "0",
            log_index: "1",
            data_index: "0",
        }),
        80,
    )
    .await;
    let revoked = current_row(&client, "wpc.near", "bob.near", "wpc.near/post/")
        .await
        .expect("revoked raw path");
    assert!(revoked.1, "same-block revoke must clear the raw path");
    let twin = current_row(&client, "wpc.near", "bob.near", "wpc.near/post")
        .await
        .expect("revoked twin path");
    assert!(twin.1, "revoke must clear the path/path twin");

    // Live grant keeps the raw trailing slash as PK.
    apply_permission(
        &mut client,
        &schema,
        permission_change(PermissionChange {
            id: "wpc-raw-permission",
            operation: "grant",
            path: "wpc.near/profile/",
            target_id: "carol.near",
            public_key: "",
            level: "1",
            expires_at: "0",
            deleted: "false",
            block_height: "81",
            receipt_index: "1",
            log_index: "0",
            data_index: "0",
        }),
        81,
    )
    .await;
    let granted = current_row(&client, "wpc.near", "carol.near", "wpc.near/profile/")
        .await
        .expect("raw path grant");
    assert_eq!(granted.0, 1);
    assert!(!granted.1);
    assert!(
        current_row(&client, "wpc.near", "carol.near", "wpc.near/profile")
            .await
            .is_none(),
        "grant PK must keep the raw path and not rtrim"
    );

    // Twin revoke of the unsashed form clears the slashed grant.
    apply_permission(
        &mut client,
        &schema,
        permission_change(PermissionChange {
            id: "wpc-twin-revoke-permission",
            operation: "revoke",
            path: "wpc.near/profile",
            target_id: "carol.near",
            public_key: "",
            level: "0",
            expires_at: "0",
            deleted: "true",
            block_height: "82",
            receipt_index: "2",
            log_index: "0",
            data_index: "0",
        }),
        82,
    )
    .await;
    let twin_cleared = current_row(&client, "wpc.near", "carol.near", "wpc.near/profile/")
        .await
        .expect("twin revoke");
    assert!(twin_cleared.1, "revoke of path must clear path/");

    // Older-cursor replay must not resurrect the grant.
    apply_permission(
        &mut client,
        &schema,
        permission_change(PermissionChange {
            id: "wpc-raw-permission",
            operation: "grant",
            path: "wpc.near/profile/",
            target_id: "carol.near",
            public_key: "",
            level: "1",
            expires_at: "0",
            deleted: "false",
            block_height: "81",
            receipt_index: "1",
            log_index: "0",
            data_index: "0",
        }),
        81,
    )
    .await;
    let after_replay = current_row(&client, "wpc.near", "carol.near", "wpc.near/profile/")
        .await
        .expect("row after older replay");
    assert!(
        after_replay.1,
        "older-cursor replay must not overwrite newer revoke state"
    );

    // Key grants and groups/ paths stay out of permissions_current.
    apply_permission(
        &mut client,
        &schema,
        permission_change(PermissionChange {
            id: "wpc-key-permission",
            operation: "grant_key",
            path: "wpc.near/post/",
            target_id: "",
            public_key: "ed25519:abc",
            level: "1",
            expires_at: "0",
            deleted: "false",
            block_height: "83",
            receipt_index: "3",
            log_index: "0",
            data_index: "0",
        }),
        83,
    )
    .await;
    apply_permission(
        &mut client,
        &schema,
        permission_change(PermissionChange {
            id: "wpc-group-permission",
            operation: "grant",
            path: "wpc.near/groups/dao/content/",
            target_id: "erin.near",
            public_key: "",
            level: "1",
            expires_at: "0",
            deleted: "false",
            block_height: "84",
            receipt_index: "4",
            log_index: "0",
            data_index: "0",
        }),
        84,
    )
    .await;
    let excluded: i64 = client
        .query_one(
            "SELECT COUNT(*) FROM permissions_current
             WHERE owner = 'wpc.near' AND (grantee = 'erin.near' OR path LIKE '%/groups/%')",
            &[],
        )
        .await
        .expect("excluded count")
        .get(0);
    assert_eq!(excluded, 0);

    // u64::MAX expires_at must not abort the ::bigint permission_updates write
    // and must land intact on NUMERIC permissions_current.expires_at.
    apply_permission(
        &mut client,
        &schema,
        permission_change(PermissionChange {
            id: "wpc-exp-permission",
            operation: "grant",
            path: "wpc.near/expires",
            target_id: "gina.near",
            public_key: "",
            level: "1",
            expires_at: "18446744073709551615",
            deleted: "false",
            block_height: "85",
            receipt_index: "5",
            log_index: "0",
            data_index: "0",
        }),
        85,
    )
    .await;
    let expiry = current_row(&client, "wpc.near", "gina.near", "wpc.near/expires")
        .await
        .expect("u64 expiry row");
    assert_eq!(expiry.2, "18446744073709551615");
    let stored_event: i64 = client
        .query_one(
            "SELECT expires_at FROM permission_updates WHERE id = 'wpc-exp-permission'",
            &[],
        )
        .await
        .expect("permission_updates expiry")
        .get(0);
    assert_eq!(stored_event, i64::MAX);

    client
        .execute(
            "DELETE FROM permissions_current WHERE owner = 'wpc.near'",
            &[],
        )
        .await
        .ok();
    client
        .execute("DELETE FROM permission_updates WHERE id LIKE 'wpc-%'", &[])
        .await
        .ok();
}
