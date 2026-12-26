use std::env;
use std::fs;
use std::path::PathBuf;

include!("nearcore_pin.rs");

fn main() {
    println!("cargo:rerun-if-changed=Cargo.toml");
    println!("cargo:rerun-if-changed=Cargo.lock");

    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let cargo_toml = fs::read_to_string(manifest_dir.join("Cargo.toml"))
        .unwrap_or_else(|err| panic!("read Cargo.toml: {err}"));
    let cargo_lock = fs::read_to_string(manifest_dir.join("Cargo.lock"))
        .unwrap_or_else(|err| panic!("read Cargo.lock: {err}"));

    let version = parse_near_indexer_rev(&cargo_toml)
        .unwrap_or_else(|| panic!("near-indexer rev pin not found in Cargo.toml"));
    let commit = parse_near_indexer_commit(&cargo_lock)
        .unwrap_or_else(|| panic!("near-indexer commit SHA not found in Cargo.lock"));

    println!("cargo:rustc-env=ONSOCIAL_NEARCORE_VERSION={version}");
    println!("cargo:rustc-env=ONSOCIAL_NEARCORE_COMMIT={commit}");
}
