// =============================================================================
// Scarces-OnSocial Integration Tests
// =============================================================================
// Modular integration test suite for the scarces-onsocial NFT contract.
// Each sub-module covers a specific business domain.
//
// Run all:   make test-integration-contract-scarces-onsocial
// Run one:   make test-integration-contract-scarces-onsocial TEST=test_name
// Verbose:   make test-integration-contract-scarces-onsocial VERBOSE=1

pub mod helpers;

#[cfg(test)]
pub mod test_auctions;
#[cfg(test)]
pub mod test_collections;
#[cfg(test)]
pub mod test_deploy_and_admin;
#[cfg(test)]
pub mod test_dollar;
#[cfg(test)]
pub mod test_dollar_testnet;
#[cfg(test)]
pub mod test_lazy_listings;
#[cfg(test)]
pub mod test_native_sales;
#[cfg(test)]
pub mod test_offers;
#[cfg(test)]
pub mod test_quick_mint;
#[cfg(test)]
pub mod test_storage;

pub mod test_refunds;

pub mod test_ticket_lifecycle;

pub mod test_execute_coverage;

pub mod test_revocation;

pub mod test_app_pools;

pub mod test_app_relations;

pub mod test_approvals;

pub mod test_withdrawals;

pub mod test_transfer_call;

pub mod test_payout;

pub mod test_moderation;

pub mod test_allowlists;

pub mod test_collection_views;

pub mod test_enumeration;

pub mod test_sale_views;

pub mod test_app_pool_views;

pub mod test_lazy_listing_views;

pub mod test_ft_receiver;

pub mod test_upgrade;

pub mod test_waterfall;

pub mod test_lifecycle;

pub mod test_external_nft;

pub mod test_edge_cases;

pub mod test_hardening;

pub mod test_rollback;

pub mod test_audit_fixes;
