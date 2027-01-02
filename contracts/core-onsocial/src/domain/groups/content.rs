use crate::SocialError;
use crate::domain::groups::config::GroupConfig;
use crate::events::{EventBatch, EventBuilder};
use crate::state::models::{DataEntry, DataValue, SocialPlatform};
use crate::validation::validate_json_value_simple;
use near_sdk::{
    AccountId,
    serde_json::{self, Value},
};

pub struct GroupContentManager;

impl GroupContentManager {
    /// Creates, updates, or deletes group content under `{author}/groups/{group_id}/...`.
    pub fn create_group_content(
        platform: &mut SocialPlatform,
        group_path: &str,
        content: &Value,
        author: &AccountId,
        attached_balance: Option<&mut u128>,
        event_batch: &mut EventBatch,
    ) -> Result<String, SocialError> {
        let info = crate::domain::groups::permissions::kv::classify_group_path(group_path)
            .ok_or_else(|| crate::invalid_input!("Invalid group path format"))?;

        if info.kind == crate::domain::groups::permissions::kv::GroupPathKind::Config {
            return Err(crate::invalid_input!("Group config namespace is reserved"));
        }

        let normalized_path = info.normalized.as_str();
        let (group_id, content_path) = crate::validation::require_groups_path(normalized_path)?;

        let config_path = format!("groups/{}/config", group_id);
        let config = platform
            .storage_get(&config_path)
            .ok_or_else(|| crate::invalid_input!("Group does not exist"))?;
        GroupConfig::try_from_value(&config)
            .map_err(|_| crate::invalid_input!("Group has no valid owner"))?;

        let post_author = content_author_from_path(group_path).unwrap_or_else(|| author.clone());
        let user_storage_path = format!("{}/groups/{}/{}", post_author, group_id, content_path);

        if content.is_null() {
            let is_own_post = author == &post_author;
            let is_moderator =
                crate::domain::groups::permissions::kv::has_group_moderate_permission(
                    platform, group_id, author,
                );
            if !is_own_post && !is_moderator {
                return Err(crate::permission_denied!("delete", normalized_path));
            }

            if let Some(entry) = platform.get_entry(&user_storage_path) {
                let deleted = platform.soft_delete_indexed_entry(&user_storage_path, entry)?;

                if deleted {
                    let mut builder = EventBuilder::new(
                        crate::constants::EVENT_TYPE_GROUP_UPDATE,
                        "delete",
                        post_author.clone(),
                    )
                    .with_path(&user_storage_path)
                    .with_value(Value::Null);
                    if author != &post_author {
                        builder = builder.with_field("removed_by", author.to_string());
                    }
                    builder.emit(event_batch);
                }
            }
            return Ok(user_storage_path);
        }

        if post_author != *author {
            return Err(crate::permission_denied!("write", normalized_path));
        }

        let can_write = crate::domain::groups::permissions::kv::can_write(
            platform,
            group_id,
            author.as_str(),
            normalized_path,
        );
        if !can_write {
            return Err(crate::permission_denied!("write", normalized_path));
        }

        validate_json_value_simple(content)?;

        if crate::domain::groups::structure::is_feed_post_content_path(content_path) {
            crate::domain::groups::structure::enforce_space_post_policy(
                platform, group_id, author, &config, content,
            )?;
        }

        let is_update = platform.get_entry(&user_storage_path).is_some();

        let serialized_content = serde_json::to_vec(content)
            .map_err(|e| crate::invalid_input!(format!("Failed to serialize content: {}", e)))?;

        if serialized_content.len() > platform.config.max_value_bytes as usize {
            return Err(crate::invalid_input!("Value payload too large"));
        }

        let data_entry = DataEntry {
            value: DataValue::Value(serialized_content),
            block_height: near_sdk::env::block_height(),
        };

        let sponsor_outcome = platform
            .insert_indexed_entry_with_fallback(&user_storage_path, data_entry, attached_balance)?
            .1;

        if let Some(crate::state::operations::SponsorOutcome::GroupSpend {
            group_id,
            payer,
            bytes,
            remaining_allowance,
        }) = sponsor_outcome
        {
            let mut builder = EventBuilder::new(
                crate::constants::EVENT_TYPE_STORAGE_UPDATE,
                "group_sponsor_spend",
                payer.clone(),
            )
            .with_field("group_id", group_id)
            .with_field("payer", payer.to_string())
            .with_field("bytes", bytes.to_string());

            if let Some(remaining_allowance) = remaining_allowance {
                builder =
                    builder.with_field("remaining_allowance", remaining_allowance.to_string());
            }

            builder.emit(event_batch);
        }

        let operation = if is_update { "update" } else { "create" };
        EventBuilder::new(
            crate::constants::EVENT_TYPE_GROUP_UPDATE,
            operation,
            author.clone(),
        )
        .with_path(&user_storage_path)
        .with_value(content.clone())
        .emit(event_batch);

        Ok(user_storage_path)
    }
}

fn content_author_from_path(group_path: &str) -> Option<AccountId> {
    let idx = group_path.find("/groups/")?;
    if idx == 0 {
        return None;
    }
    group_path[..idx].parse().ok()
}
