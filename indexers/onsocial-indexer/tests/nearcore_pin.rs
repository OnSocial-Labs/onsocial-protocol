include!("../nearcore_pin.rs");

const SAMPLE_TOML: &str = r#"
# near-indexer = { git = "https://github.com/near/nearcore", rev = "9.9.9" }
near-indexer-primitives = { git = "https://github.com/near/nearcore", rev = "2.14.0-rc.5", optional = true }
near-indexer = { git = "https://github.com/near/nearcore", rev = "2.15.0-rc.1", optional = true }
near-async = { git = "https://github.com/near/nearcore", rev = "2.15.0-rc.1", optional = true }
"#;

const SAMPLE_LOCK: &str = r#"
[[package]]
name = "near-indexer-primitives"
version = "2.15.0-rc.1"
source = "git+https://github.com/near/nearcore?rev=2.15.0-rc.1#aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

[[package]]
name = "near-indexer"
version = "2.15.0-rc.1"
source = "git+https://github.com/near/nearcore?rev=2.15.0-rc.1#e51199ed00b4a916e02cac7f54d062cffb2a62b7"

[[package]]
name = "near-async"
version = "2.15.0-rc.1"
source = "git+https://github.com/near/nearcore?rev=2.15.0-rc.1#bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
"#;

#[test]
fn parses_near_indexer_rev_not_primitives_or_comments() {
    assert_eq!(
        parse_near_indexer_rev(SAMPLE_TOML).as_deref(),
        Some("2.15.0-rc.1")
    );
    assert_eq!(
        parse_near_indexer_rev("near-indexer-primitives = { rev = \"1.0.0\" }\n"),
        None
    );
}

#[test]
fn parses_near_indexer_commit_from_lock_package_block() {
    assert_eq!(
        parse_near_indexer_commit(SAMPLE_LOCK).as_deref(),
        Some("e51199ed00b4a916e02cac7f54d062cffb2a62b7")
    );
}

#[test]
fn ignores_other_package_commits() {
    let lock = r#"
[[package]]
name = "near-async"
version = "2.15.0-rc.1"
source = "git+https://github.com/near/nearcore?rev=2.15.0-rc.1#bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
"#;
    assert_eq!(parse_near_indexer_commit(lock), None);
}

#[test]
fn reads_the_repo_pin() {
    let manifest = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let toml = std::fs::read_to_string(manifest.join("Cargo.toml")).expect("Cargo.toml");
    let lock = std::fs::read_to_string(manifest.join("Cargo.lock")).expect("Cargo.lock");
    let version = env!("ONSOCIAL_NEARCORE_VERSION");
    let commit = env!("ONSOCIAL_NEARCORE_COMMIT");
    assert!(!version.is_empty());
    assert_eq!(commit.len(), 40);
    assert!(commit.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(parse_near_indexer_rev(&toml).as_deref(), Some(version));
    assert_eq!(parse_near_indexer_commit(&lock).as_deref(), Some(commit));
}
