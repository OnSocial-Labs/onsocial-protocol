// Parse the pinned nearcore `near-indexer` rev and resolved commit.
//
// Shared by `build.rs` (emits `ONSOCIAL_NEARCORE_*`) and unit tests. Keep
// this free of crate dependencies so the build script can `include!` it.

/// `near-indexer` git pin from Cargo.toml, ignoring comments and
/// `near-indexer-primitives`.
pub fn parse_near_indexer_rev(cargo_toml: &str) -> Option<String> {
    for raw in cargo_toml.lines() {
        let line = strip_toml_comment(raw).trim();
        if line.is_empty() {
            continue;
        }
        let Some(rest) = dependency_table(line, "near-indexer") else {
            continue;
        };
        if let Some(rev) = quoted_assignment(rest, "rev") {
            if !rev.is_empty() {
                return Some(rev);
            }
        }
    }
    None
}

/// Resolved git commit for the `near-indexer` `[[package]]` block.
/// Reads the SHA after `#` on `source = "git+...#<sha>"`.
pub fn parse_near_indexer_commit(cargo_lock: &str) -> Option<String> {
    let mut in_near_indexer = false;
    for raw in cargo_lock.lines() {
        let line = raw.trim();
        if line == "[[package]]" {
            in_near_indexer = false;
            continue;
        }
        if let Some(name) = quoted_assignment(line, "name") {
            in_near_indexer = name == "near-indexer";
            continue;
        }
        if !in_near_indexer {
            continue;
        }
        if let Some(source) = quoted_assignment(line, "source") {
            if let Some((_, commit)) = source.rsplit_once('#') {
                let commit = commit.trim();
                if is_git_sha(commit) {
                    return Some(commit.to_string());
                }
            }
        }
    }
    None
}

fn strip_toml_comment(line: &str) -> &str {
    let mut in_string = false;
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'"' => in_string = !in_string,
            b'#' if !in_string => return &line[..i],
            _ => {}
        }
        i += 1;
    }
    line
}

fn dependency_table<'a>(line: &'a str, name: &str) -> Option<&'a str> {
    let rest = line.strip_prefix(name)?;
    let rest = rest.trim_start();
    let rest = rest.strip_prefix('=')?;
    Some(rest.trim_start())
}

fn quoted_assignment(line: &str, key: &str) -> Option<String> {
    let mut search = line;
    while let Some(idx) = search.find(key) {
        let before_ok = idx == 0
            || !search.as_bytes()[idx - 1].is_ascii_alphanumeric()
                && search.as_bytes()[idx - 1] != b'-'
                && search.as_bytes()[idx - 1] != b'_';
        let after = &search[idx + key.len()..];
        let after_trim = after.trim_start();
        if before_ok {
            if let Some(value) = after_trim.strip_prefix('=') {
                let value = value.trim_start();
                if let Some(stripped) = value.strip_prefix('"') {
                    if let Some(end) = stripped.find('"') {
                        return Some(stripped[..end].to_string());
                    }
                }
            }
        }
        search = &search[idx + key.len()..];
    }
    None
}

fn is_git_sha(value: &str) -> bool {
    (7..=40).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_hexdigit())
}
