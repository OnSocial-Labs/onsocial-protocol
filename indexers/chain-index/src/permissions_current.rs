//! Current personal-grant helpers shared by the native writer and tests.
//!
//! Personal account grants only: `grant`/`revoke`, non-empty `target_id`,
//! empty `public_key`, and no `groups/` segment. The primary key keeps the
//! raw path (no `rtrim`); `path` and `path/` are twins for active/revoke
//! evaluation.

/// Zero-padded live ordinal: receipt-outcome index, log, data. Always `>= 0`.
pub fn exec_ordinal(receipt_index: u32, log_index: u32, data_index: u32) -> String {
    format!("{receipt_index:010}-{log_index:010}-{data_index:010}")
}

/// Historical rows have no receipt_index. Revoke (`-1`) beats grant (`-2`).
#[cfg(test)]
pub fn historical_exec_ordinal(operation: &str) -> &'static str {
    if operation == "grant" { "-2" } else { "-1" }
}

/// Twin path with the trailing slash toggled. Empty stays empty.
pub fn path_twin(path: &str) -> String {
    if path.is_empty() {
        return String::new();
    }
    if let Some(stripped) = path.strip_suffix('/') {
        stripped.to_string()
    } else {
        format!("{path}/")
    }
}

/// Owner is the first path segment. Matches `split_part(path, '/', 1)`.
pub fn owner_from_path(path: &str) -> &str {
    path.split('/').next().unwrap_or("")
}

/// Postgres `path !~ '(^|/)groups/[^/]'`.
pub fn path_has_groups_segment(path: &str) -> bool {
    if let Some(rest) = path.strip_prefix("groups/") {
        return rest.chars().next().is_some_and(|c| c != '/');
    }
    let mut search = path;
    while let Some(idx) = search.find("/groups/") {
        let rest = &search[idx + "/groups/".len()..];
        if rest.chars().next().is_some_and(|c| c != '/') {
            return true;
        }
        search = &search[idx + 1..];
    }
    false
}

/// Locked personal-grant filter.
pub fn is_personal_account_event(
    operation: &str,
    target_id: &str,
    public_key: &str,
    path: &str,
) -> bool {
    matches!(operation, "grant" | "revoke")
        && !target_id.is_empty()
        && public_key.is_empty()
        && !path.is_empty()
        && !path_has_groups_segment(path)
}

pub fn is_revoke_event(operation: &str, deleted: bool, level: i32) -> bool {
    operation == "revoke" || deleted || level == 0
}

/// Clamp a decimal integer that does not fit in signed BIGINT.
/// `u64` values above `i64::MAX` must not abort ingestion on a `::bigint` cast.
pub fn clamp_bigint_decimal(value: &str) -> String {
    if value.is_empty() {
        return String::new();
    }
    if let Ok(n) = value.parse::<u128>()
        && n > i64::MAX as u128
    {
        return i64::MAX.to_string();
    }
    value.to_string()
}

/// Parse `log_index` / `data_index` from `{receipt}-{log}-{data}-permission`.
pub fn parse_permission_id_indexes(id: &str) -> (u32, u32) {
    let Some(stripped) = id.strip_suffix("-permission") else {
        return (0, 0);
    };
    let mut parts = stripped.rsplitn(3, '-');
    let data_index = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let log_index = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    (log_index, data_index)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ordinal_orders_same_block_grant_then_revoke() {
        let grant = exec_ordinal(0, 0, 0);
        let revoke = exec_ordinal(0, 1, 0);
        assert!(grant < revoke);
        let later_receipt = exec_ordinal(1, 0, 0);
        assert!(revoke < later_receipt);
        assert_eq!(historical_exec_ordinal("grant"), "-2");
        assert_eq!(historical_exec_ordinal("revoke"), "-1");
        assert!(
            historical_exec_ordinal("grant").parse::<i32>().unwrap()
                < historical_exec_ordinal("revoke").parse::<i32>().unwrap()
        );
    }

    #[test]
    fn path_twin_toggles_trailing_slash_without_rtrim_pk() {
        assert_eq!(path_twin("alice.near/post/"), "alice.near/post");
        assert_eq!(path_twin("alice.near/post"), "alice.near/post/");
        assert_eq!(path_twin(""), "");
    }

    #[test]
    fn personal_filter_excludes_keys_and_groups_and_derives_owner() {
        assert!(is_personal_account_event(
            "grant",
            "bob.near",
            "",
            "alice.near/post/"
        ));
        assert!(is_personal_account_event(
            "revoke",
            "bob.near",
            "",
            "alice.near/post"
        ));
        assert!(!is_personal_account_event(
            "grant_key",
            "",
            "ed25519:abc",
            "alice.near/post/"
        ));
        assert!(!is_personal_account_event(
            "grant",
            "bob.near",
            "ed25519:abc",
            "alice.near/post/"
        ));
        assert!(!is_personal_account_event(
            "grant",
            "bob.near",
            "",
            "alice.near/groups/dao/content/"
        ));
        assert!(!is_personal_account_event(
            "grant",
            "bob.near",
            "",
            "groups/dao/content/"
        ));
        assert_eq!(owner_from_path("alice.near/post/"), "alice.near");
        assert_eq!(owner_from_path("alice.near"), "alice.near");
    }

    #[test]
    fn expires_at_u64_max_clamps_for_bigint_and_keeps_decimal() {
        let raw = u64::MAX.to_string();
        assert_eq!(raw, "18446744073709551615");
        assert_eq!(clamp_bigint_decimal(&raw), i64::MAX.to_string());
        assert_eq!(clamp_bigint_decimal("0"), "0");
        assert_eq!(
            clamp_bigint_decimal("1700000000000000000"),
            "1700000000000000000"
        );
    }

    #[test]
    fn parse_permission_id_reads_log_and_data_index() {
        assert_eq!(
            parse_permission_id_indexes("RcptTwinParse-3-1-permission"),
            (3, 1)
        );
        assert_eq!(parse_permission_id_indexes("nope"), (0, 0));
    }
}
