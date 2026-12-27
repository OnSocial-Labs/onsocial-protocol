//! Database changes writer for core-onsocial events.

use crate::pb::core_onsocial::v1::{DataUpdate, Output};
use substreams_database_change::pb::database::DatabaseChanges;
use substreams_database_change::tables::Tables;

#[substreams::handlers::map]
pub fn core_db_out(output: Output) -> Result<DatabaseChanges, substreams::errors::Error> {
    Ok(core_db_out_impl(output))
}

pub(crate) fn core_db_out_impl(output: Output) -> DatabaseChanges {
    let mut tables = Tables::new();

    // Process DataUpdates
    for update in output.data_updates {
        {
            let row = tables.create_row("data_updates", &update.id);

            row.set("block_height", update.block_height);
            row.set("block_timestamp", update.block_timestamp);
            row.set("receipt_id", &update.receipt_id);
            row.set("operation", &update.operation);
            row.set("author", &update.author);
            row.set("partition_id", update.partition_id);
            row.set("path", &update.path);
            row.set("value", &update.value);
            row.set("account_id", &update.account_id);
            row.set("data_type", &update.data_type);
            row.set("data_id", &update.data_id);
            row.set("group_id", &update.group_id);
            row.set("group_path", &update.group_path);
            row.set("is_group_content", update.is_group_content);
            row.set("target_account", &update.target_account);
            row.set("parent_path", &update.parent_path);
            row.set("parent_author", &update.parent_author);
            row.set("parent_type", &update.parent_type);
            row.set("ref_path", &update.ref_path);
            row.set("ref_author", &update.ref_author);
            row.set("ref_type", &update.ref_type);
            row.set("refs", update.refs.join(","));
            row.set("ref_authors", update.ref_authors.join(","));
            row.set("derived_id", &update.derived_id);
            row.set("derived_type", &update.derived_type);
            row.set("writes", &update.writes);
            row.set("extra_data", &update.extra_data);
            row.set("reaction_kind", &update.reaction_kind);
            row.set("channel", &update.channel);
            row.set("kind", &update.kind);
            row.set("audiences", &update.audiences);
            row.set("actor_id", &update.actor_id);
            row.set("payer_id", &update.payer_id);
        }

        match update.data_type.as_str() {
            "post" => apply_posts_current(&mut tables, &update),
            "reaction" => apply_reactions_current(&mut tables, &update),
            "saved" => apply_saves_current(&mut tables, &update),
            _ => {}
        }
    }

    // Process StorageUpdates
    for update in output.storage_updates {
        let row = tables.create_row("storage_updates", &update.id);

        row.set("block_height", update.block_height);
        row.set("block_timestamp", update.block_timestamp);
        row.set("receipt_id", &update.receipt_id);
        row.set("operation", &update.operation);
        row.set("author", &update.author);
        row.set("partition_id", update.partition_id);
        row.set("amount", &update.amount);
        row.set("previous_balance", &update.previous_balance);
        row.set("new_balance", &update.new_balance);
        row.set("pool_id", &update.pool_id);
        row.set("pool_key", &update.pool_key);
        row.set("group_id", &update.group_id);
        row.set("reason", &update.reason);
        row.set("actor_id", &update.actor_id);
        row.set("payer_id", &update.payer_id);
        row.set("target_id", &update.target_id);
        row.set("available_balance", &update.available_balance);
        row.set("donor", &update.donor);
        row.set("payer", &update.payer);
        row.set("previous_pool_balance", &update.previous_pool_balance);
        row.set("new_pool_balance", &update.new_pool_balance);
        row.set("bytes", &update.bytes);
        row.set("remaining_allowance", &update.remaining_allowance);
        row.set("pool_account", &update.pool_account);
        row.set("max_bytes", &update.max_bytes);
        row.set("new_shared_bytes", &update.new_shared_bytes);
        row.set("new_used_bytes", &update.new_used_bytes);
        row.set("pool_available_bytes", &update.pool_available_bytes);
        row.set("used_bytes", &update.used_bytes);
        row.set("extra_data", &update.extra_data);
    }

    // Process GroupUpdates
    for update in output.group_updates {
        let row = tables.create_row("group_updates", &update.id);

        row.set("block_height", update.block_height);
        row.set("block_timestamp", update.block_timestamp);
        row.set("receipt_id", &update.receipt_id);
        row.set("operation", &update.operation);
        row.set("author", &update.author);
        row.set("partition_id", update.partition_id);
        // Group identification
        row.set("group_id", &update.group_id);

        // Member fields
        row.set("member_id", &update.member_id);
        row.set("member_nonce", update.member_nonce);
        row.set("member_nonce_path", &update.member_nonce_path);
        row.set("role", &update.role);
        row.set("level", update.level);

        // Path and value
        row.set("path", &update.path);
        row.set("value", &update.value);

        // Pool fields
        row.set("pool_key", &update.pool_key);
        row.set("amount", &update.amount);
        row.set("previous_pool_balance", &update.previous_pool_balance);
        row.set("new_pool_balance", &update.new_pool_balance);

        // Sponsor quota
        row.set("quota_bytes", &update.quota_bytes);
        row.set("quota_used", &update.quota_used);
        row.set("daily_limit", &update.daily_limit);
        row.set("previously_enabled", update.previously_enabled);

        // Proposal fields
        row.set("proposal_id", &update.proposal_id);
        row.set("proposal_type", &update.proposal_type);
        row.set("status", &update.status);
        row.set("sequence_number", update.sequence_number);
        row.set("title", &update.title);
        row.set("description", &update.description);
        row.set("auto_vote", update.auto_vote);
        row.set("created_at", update.created_at);
        row.set("locked_member_count", update.locked_member_count);
        row.set("locked_deposit", &update.locked_deposit);
        row.set("expires_at", update.expires_at);
        row.set("tally_path", &update.tally_path);
        row.set("counter_path", &update.counter_path);

        // Voting fields
        row.set("voter", &update.voter);
        row.set("approve", update.approve);
        row.set("total_votes", update.total_votes);
        row.set("yes_votes", update.yes_votes);
        row.set("no_votes", update.no_votes);
        row.set("should_execute", update.should_execute);
        row.set("should_reject", update.should_reject);
        row.set("voted_at", update.voted_at);

        // Voting config
        row.set("voting_period", update.voting_period);
        row.set("participation_quorum", update.participation_quorum);
        row.set("approval_threshold", update.approval_threshold);

        // Permission fields
        row.set("permission_key", &update.permission_key);
        row.set("permission_value", &update.permission_value);
        row.set("permission_target", &update.permission_target);

        // Create group fields
        row.set("name", &update.name);
        row.set("is_public", update.is_public);
        row.set("creator_role", &update.creator_role);
        row.set("storage_allocation", &update.storage_allocation);

        // Full JSON catch-all
        row.set("extra_data", &update.extra_data);
    }

    for update in output.contract_updates {
        let row = tables.create_row("contract_updates", &update.id);

        row.set("block_height", update.block_height);
        row.set("block_timestamp", update.block_timestamp);
        row.set("receipt_id", &update.receipt_id);
        row.set("operation", &update.operation);
        row.set("author", &update.author);
        row.set("partition_id", update.partition_id);
        row.set("path", &update.path);
        row.set("derived_id", &update.derived_id);
        row.set("derived_type", &update.derived_type);
        row.set("target_id", &update.target_id);
        row.set("actor_id", &update.actor_id);
        row.set("payer_id", &update.payer_id);
        row.set("extra_data", &update.extra_data);
    }

    for update in output.permission_updates {
        let row = tables.create_row("permission_updates", &update.id);

        row.set("block_height", update.block_height);
        row.set("block_timestamp", update.block_timestamp);
        row.set("receipt_id", &update.receipt_id);
        row.set("operation", &update.operation);
        row.set("author", &update.author);
        row.set("partition_id", update.partition_id);
        row.set("path", &update.path);
        row.set("target_id", &update.target_id);
        row.set("public_key", &update.public_key);
        row.set("level", update.level);
        row.set("expires_at", update.expires_at);
        row.set("value", &update.value);
        row.set("deleted", update.deleted);
        row.set("derived_id", &update.derived_id);
        row.set("derived_type", &update.derived_type);
        row.set("permission_nonce", update.permission_nonce);
        row.set("receipt_index", update.receipt_index);
        row.set("log_index", update.log_index);
        row.set("data_index", update.data_index);
    }

    tables.to_database_changes()
}

/// Strip `account/saved/` or leading `saved/` — matches saves_current SQL COALESCE.
pub(crate) fn bare_save_content_path(path: &str) -> String {
    // COALESCE(
    //   SUBSTRING(path FROM '^[^/]+/saved/(.+)$'),
    //   SUBSTRING(path FROM '^saved/(.+)$'),
    //   path
    // )
    if let Some((prefix, rest)) = path.split_once("/saved/")
        && !prefix.is_empty()
        && !prefix.contains('/')
        && !rest.is_empty()
    {
        return rest.to_string();
    }
    if let Some(rest) = path.strip_prefix("saved/")
        && !rest.is_empty()
    {
        return rest.to_string();
    }
    path.to_string()
}

pub(crate) fn apply_posts_current(tables: &mut Tables, update: &DataUpdate) {
    let pk = [
        ("account_id", update.account_id.clone()),
        ("post_id", update.data_id.clone()),
    ];
    if update.operation == "remove" {
        tables.delete_row("posts_current", pk);
        return;
    }
    if update.operation != "set" {
        return;
    }
    let row = tables.upsert_row("posts_current", pk);
    row.set("account_id", &update.account_id);
    row.set("post_id", &update.data_id);
    row.set("value", &update.value);
    row.set("block_height", update.block_height);
    row.set("block_timestamp", update.block_timestamp);
    row.set("receipt_id", &update.receipt_id);
    row.set("parent_path", &update.parent_path);
    row.set("parent_author", &update.parent_author);
    row.set("parent_type", &update.parent_type);
    row.set("ref_path", &update.ref_path);
    row.set("ref_author", &update.ref_author);
    row.set("ref_type", &update.ref_type);
    row.set("channel", &update.channel);
    row.set("kind", &update.kind);
    row.set("audiences", &update.audiences);
    row.set("group_id", &update.group_id);
    row.set("is_group_content", update.is_group_content);
    row.set("actor_id", &update.actor_id);
}

pub(crate) fn apply_reactions_current(tables: &mut Tables, update: &DataUpdate) {
    let pk = [
        ("account_id", update.account_id.clone()),
        ("path", update.path.clone()),
    ];
    let row = tables.upsert_row("reactions_current", pk);
    row.set("account_id", &update.account_id);
    row.set("path", &update.path);
    row.set("post_owner", &update.target_account);
    row.set("reaction_kind", &update.reaction_kind);
    row.set("value", &update.value);
    row.set("block_height", update.block_height);
    row.set("block_timestamp", update.block_timestamp);
    row.set("operation", &update.operation);
}

pub(crate) fn apply_saves_current(tables: &mut Tables, update: &DataUpdate) {
    let content_path = bare_save_content_path(&update.path);
    let pk = [
        ("account_id", update.account_id.clone()),
        ("content_path", content_path.clone()),
    ];
    let row = tables.upsert_row("saves_current", pk);
    row.set("account_id", &update.account_id);
    row.set("content_path", content_path);
    row.set("value", &update.value);
    row.set("block_height", update.block_height);
    row.set("block_timestamp", update.block_timestamp);
    row.set("operation", &update.operation);
}
