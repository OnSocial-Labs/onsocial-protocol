//! Schema coverage for `actor_id` on current-state feeds.
//!
//! These tests read the SQL files shipped with this crate via `include_str!`,
//! so they stay CI-runner clean and fail until the schema/views expose the
//! column.

const CORE_SCHEMA: &str = include_str!("../../core_schema.sql");
const COMBINED_SCHEMA: &str = include_str!("../../combined_schema.sql");
const CORE_SCHEMA_VIEWS: &str = include_str!("../../core_schema_views.sql");

fn posts_current_table_body(sql: &str) -> &str {
    let start = sql
        .find("CREATE TABLE IF NOT EXISTS posts_current (")
        .expect("posts_current CREATE TABLE");
    let rest = &sql[start..];
    let end = rest
        .find("PRIMARY KEY (account_id, post_id)")
        .expect("posts_current primary key");
    &rest[..end]
}

fn posts_current_adds_actor_id(sql: &str) -> bool {
    sql.contains("ALTER TABLE posts_current ADD COLUMN IF NOT EXISTS actor_id")
}

fn view_select_list<'a>(sql: &'a str, view_name: &str) -> &'a str {
    let marker = format!("CREATE OR REPLACE VIEW {view_name} AS");
    let start = sql
        .find(&marker)
        .unwrap_or_else(|| panic!("missing view {view_name}"));
    let rest = &sql[start + marker.len()..];
    let from = rest
        .find("FROM data_updates")
        .unwrap_or_else(|| panic!("{view_name} must select from data_updates"));
    &rest[..from]
}

fn select_list_has_column(select_list: &str, column: &str) -> bool {
    select_list.lines().any(|line| {
        let trimmed = line.trim().trim_end_matches(',');
        trimmed == column || trimmed.starts_with(&format!("{column} "))
    })
}

#[test]
fn posts_current_schema_defines_actor_id() {
    for (name, sql) in [
        ("core_schema.sql", CORE_SCHEMA),
        ("combined_schema.sql", COMBINED_SCHEMA),
    ] {
        let body = posts_current_table_body(sql);
        assert!(
            body.lines()
                .any(|line| line.trim().starts_with("actor_id ")),
            "{name}: posts_current CREATE TABLE must include actor_id"
        );
        assert!(
            posts_current_adds_actor_id(sql),
            "{name}: existing posts_current tables must gain actor_id via ALTER TABLE ADD COLUMN IF NOT EXISTS"
        );
    }
}

#[test]
fn profiles_current_selects_actor_id() {
    let select_list = view_select_list(CORE_SCHEMA_VIEWS, "profiles_current");
    assert!(
        select_list_has_column(select_list, "actor_id"),
        "profiles_current must select actor_id so consumers can show delegate attribution"
    );
    assert!(
        select_list_has_column(select_list, "account_id"),
        "profiles_current must keep account_id as the profile owner"
    );
}

#[test]
fn pages_current_selects_actor_id() {
    let select_list = view_select_list(CORE_SCHEMA_VIEWS, "pages_current");
    assert!(
        select_list_has_column(select_list, "actor_id"),
        "pages_current must select actor_id so consumers can show delegate attribution"
    );
    assert!(
        select_list_has_column(select_list, "account_id"),
        "pages_current must keep account_id as the page owner"
    );
}

#[test]
fn apps_current_already_selects_actor_id() {
    let select_list = view_select_list(CORE_SCHEMA_VIEWS, "apps_current");
    assert!(
        select_list_has_column(select_list, "actor_id"),
        "apps_current is the existing actor_id pattern profiles_current and pages_current must match"
    );
}
