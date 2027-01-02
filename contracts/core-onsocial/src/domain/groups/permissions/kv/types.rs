use super::keys::{build_group_permission_key, build_permission_key};
use super::membership::{get_active_group_member_nonce, is_group_member};

use near_sdk::env;

use crate::state::models::SocialPlatform;

pub(crate) struct PermissionGrant<'a> {
    pub path: &'a str,
    pub level: u8,
    pub expires_at: Option<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub(crate) enum PermissionLevel {
    None = 0,
    Write = 1,
    Moderate = 2,
    Manage = 3,
    Create = 4,
    FullAccess = 0xFF,
}

impl PermissionLevel {
    #[inline]
    pub(crate) fn from_stored(level: u8) -> Option<Self> {
        match level {
            NONE => Some(Self::None),
            WRITE => Some(Self::Write),
            MODERATE => Some(Self::Moderate),
            MANAGE => Some(Self::Manage),
            CREATE => Some(Self::Create),
            FULL_ACCESS => Some(Self::FullAccess),
            _ => None,
        }
    }

    /// Ordered levels still use `>=`. Create-only is an explicit grant: it
    /// satisfies a Create requirement and nothing higher, and Write+ satisfy
    /// Create because they can also create.
    #[inline]
    pub(crate) fn at_least(self, required_level: u8) -> bool {
        if required_level == NONE {
            return true;
        }
        if required_level == CREATE {
            return !matches!(self, Self::None);
        }
        match self {
            Self::Create => false,
            Self::FullAccess => required_level <= MANAGE || required_level == FULL_ACCESS,
            other => (other as u8) >= required_level && required_level != CREATE,
        }
    }

    #[inline]
    pub(crate) fn rank(self) -> u8 {
        match self {
            Self::None => 0,
            Self::Create => 1,
            Self::Write => 2,
            Self::Moderate => 3,
            Self::Manage => 4,
            Self::FullAccess => 5,
        }
    }

    #[inline]
    pub(crate) fn stronger(self, other: Self) -> Self {
        if self.rank() >= other.rank() {
            self
        } else {
            other
        }
    }

    #[inline]
    pub(crate) fn as_u8(self) -> u8 {
        self as u8
    }
}

impl PartialOrd for PermissionLevel {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for PermissionLevel {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.rank().cmp(&other.rank())
    }
}

pub const NONE: u8 = 0;
pub const WRITE: u8 = 1;
pub const MODERATE: u8 = 2;
pub const MANAGE: u8 = 3;
pub const CREATE: u8 = 4;
pub const FULL_ACCESS: u8 = 0xFF;

pub fn is_valid_permission_level(level: u8, allow_none: bool) -> bool {
    if !allow_none && level == NONE {
        return false;
    }
    matches!(level, NONE | WRITE | MODERATE | MANAGE | CREATE)
}

#[inline]
pub(crate) fn parse_permission_value(value: &str) -> Option<(PermissionLevel, u64)> {
    parse_permission_grant(value).map(|(level, expires_at, _)| (level, expires_at))
}

/// `{level}:{expires_at}` or `{level}:{expires_at}:{grantor}`.
#[inline]
pub(crate) fn parse_permission_grant(
    value: &str,
) -> Option<(PermissionLevel, u64, Option<String>)> {
    let mut parts = value.splitn(3, ':');
    let level = parts.next()?.parse::<u8>().ok()?;
    let level = PermissionLevel::from_stored(level)?;
    let expires_at = parts.next()?.parse::<u64>().ok()?;
    let grantor = parts
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    Some((level, expires_at, grantor))
}

#[inline]
pub fn normalize_group_path_owned(path: &str) -> Option<String> {
    let normalized = if path.starts_with("groups/") {
        path.to_string()
    } else if let Some(idx) = path.find("/groups/") {
        path[(idx + 1)..].to_string()
    } else {
        return None;
    };
    let after_prefix = normalized.strip_prefix("groups/")?;
    if after_prefix.is_empty() || after_prefix.starts_with('/') {
        return None;
    }
    Some(normalized)
}

/// Parse a group path into [`GroupPathInfo`] using exact group-id segment equality.
///
/// Trailing slashes are stripped so `groups/{id}/post` and `groups/{id}/post/`
/// share one permission key. Group ownership must be checked with
/// `parsed.group_id == expected_group_id`, never raw `starts_with("groups/{id}")`.
pub(crate) fn parse_group_path(path: &str) -> Option<GroupPathInfo> {
    let mut normalized = normalize_group_path_owned(path)?;
    while normalized.ends_with('/') {
        normalized.pop();
    }
    let group_id = crate::storage::utils::extract_group_id_from_path(&normalized)?.to_string();
    Some(GroupPathInfo {
        group_id,
        normalized,
        kind: GroupPathKind::Other,
    })
}

pub(crate) fn get_parent_path(path: &str) -> Option<String> {
    if let Some(last_slash) = path.rfind('/') {
        if last_slash > 0 {
            Some(path[..last_slash].to_string())
        } else {
            None
        }
    } else {
        None
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum GroupPathKind {
    Root,
    Config,
    Other,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct GroupPathInfo {
    pub group_id: String,
    pub normalized: String,
    pub kind: GroupPathKind,
}

#[inline]
pub(crate) fn consider_permission_key(
    platform: &SocialPlatform,
    key: &str,
    now: u64,
    max_level: &mut Option<PermissionLevel>,
) {
    let Some(value_str) = platform.storage_get_string(key) else {
        return;
    };

    let Some((level, expires_at, grantor)) = parse_permission_grant(&value_str) else {
        return;
    };

    if expires_at != 0 && expires_at <= now {
        return;
    }

    if let Some(grantor) = grantor
        && !delegated_grantor_still_valid(platform, key, &grantor, level.as_u8(), 0)
    {
        return;
    }

    *max_level = Some(max_level.map_or(level, |max| max.stronger(level)));
}

/// Lazy recheck: a delegated grant is live only while the grantor can still grant it.
/// No cascade scan on demotion, removal, or ownership transfer.
fn delegated_grantor_still_valid(
    platform: &SocialPlatform,
    grant_key: &str,
    grantor: &str,
    granted_level: u8,
    depth: u8,
) -> bool {
    if depth > 4 {
        return false;
    }
    if let Some(group_id) = crate::storage::utils::extract_group_id_from_path(grant_key) {
        if !is_group_member(platform, group_id, grantor) {
            return false;
        }
        if is_group_owner(platform, group_id, grantor) {
            return true;
        }
        let mut best: Option<PermissionLevel> = None;
        for path in grantor_recheck_paths(grant_key, group_id) {
            if let Some(level) = grantor_live_level(platform, group_id, grantor, &path, depth) {
                best = Some(best.map_or(level, |current| current.stronger(level)));
            }
        }
        let Some(level) = best else {
            return false;
        };
        let granted_rank = PermissionLevel::from_stored(granted_level)
            .map(|l| l.rank())
            .unwrap_or(0);
        return level.rank() > granted_rank && level.at_least(MANAGE);
    }

    let Some(owner) = grant_key.split('/').next() else {
        return false;
    };
    grantor == owner
}

fn grantor_recheck_paths(grant_key: &str, group_id: &str) -> Vec<String> {
    let mut paths = vec![
        format!("groups/{group_id}"),
        format!("groups/{group_id}/config"),
    ];
    if let Some(idx) = grant_key.find("/n") {
        let after_nonce = &grant_key[idx + 2..];
        if let Some(slash) = after_nonce.find('/') {
            let sub = after_nonce[slash + 1..].trim_end_matches('/');
            if !sub.is_empty() {
                let mut current = format!("groups/{group_id}/{sub}");
                loop {
                    if !paths.iter().any(|p| p == &current) {
                        paths.push(current.clone());
                    }
                    if current == format!("groups/{group_id}") {
                        break;
                    }
                    match get_parent_path(&current) {
                        Some(parent) => current = parent,
                        None => break,
                    }
                }
            }
        }
    }
    paths
}

fn grantor_live_level(
    platform: &SocialPlatform,
    group_id: &str,
    grantor: &str,
    path: &str,
    depth: u8,
) -> Option<PermissionLevel> {
    let nonce = get_active_group_member_nonce(platform, group_id, grantor)?;
    let key = build_group_permission_key(group_id, grantor, path, nonce);
    let value = platform.storage_get_string(&key)?;
    let (level, expires_at, parent_grantor) = parse_permission_grant(&value)?;
    let now = env::block_timestamp();
    if expires_at != 0 && expires_at <= now {
        return None;
    }
    if let Some(parent) = parent_grantor
        && !delegated_grantor_still_valid(platform, &key, &parent, level.as_u8(), depth + 1)
    {
        return None;
    }
    Some(level)
}

/// App keys need a write grant stored exactly at `{owner}/apps/<id>/`.
/// `expires_at == 0` does not count. Level 0 is revoked. Parents are ignored.
pub(crate) fn exact_app_key_grant_allows_write(
    platform: &SocialPlatform,
    owner: &str,
    public_key: &near_sdk::PublicKey,
    relative: &str,
) -> bool {
    let Some(app_id) = crate::domain::authz::session_gate::app_scope_id(relative) else {
        return false;
    };
    let grant_path = format!("apps/{app_id}/");
    let key = super::key_permissions::build_key_permission_key(owner, public_key, &grant_path);
    let Some(value_str) = platform.storage_get_string(&key) else {
        return false;
    };
    let Some((level, expires_at)) = parse_permission_value(&value_str) else {
        return false;
    };
    expires_at != 0
        && expires_at > env::block_timestamp()
        && level != PermissionLevel::None
        && (level.at_least(WRITE) || level == PermissionLevel::Create)
}

pub(crate) fn group_permission_level(
    platform: &SocialPlatform,
    group_id: &str,
    grantee: &str,
    path: &str,
) -> Option<PermissionLevel> {
    let permission_nonce = get_active_group_member_nonce(platform, group_id, grantee)?;

    let now = env::block_timestamp();
    let mut max_level: Option<PermissionLevel> = None;
    let mut current_path = normalize_group_path_owned(path).unwrap_or_else(|| path.to_string());
    loop {
        let key = build_group_permission_key(group_id, grantee, &current_path, permission_nonce);
        consider_permission_key(platform, &key, now, &mut max_level);

        let key_with_slash = build_group_permission_key(
            group_id,
            grantee,
            &format!("{}/", current_path),
            permission_nonce,
        );
        consider_permission_key(platform, &key_with_slash, now, &mut max_level);

        if max_level == Some(PermissionLevel::FullAccess) {
            return max_level;
        }

        if super::eval::is_group_root_path(&current_path, group_id) {
            break;
        }

        current_path = get_parent_path(&current_path)?;
    }

    max_level
}

pub(crate) fn account_permission_level(
    platform: &SocialPlatform,
    account_id: &str,
    grantee: &str,
    path: &str,
) -> Option<PermissionLevel> {
    let now = env::block_timestamp();
    let mut max_level: Option<PermissionLevel> = None;
    let mut current_path = path.to_string();
    loop {
        let key = build_permission_key(account_id, grantee, &current_path);
        consider_permission_key(platform, &key, now, &mut max_level);

        let key_with_slash =
            build_permission_key(account_id, grantee, &format!("{}/", current_path));
        consider_permission_key(platform, &key_with_slash, now, &mut max_level);

        if max_level == Some(PermissionLevel::FullAccess) {
            return max_level;
        }

        current_path = match get_parent_path(&current_path) {
            Some(parent) => parent,
            None => break,
        };
    }

    max_level
}

pub(crate) fn is_group_owner(platform: &SocialPlatform, group_id: &str, actor_id: &str) -> bool {
    let config_path = format!("groups/{}/config", group_id);
    platform
        .storage_get(&config_path)
        .and_then(|c| {
            crate::domain::groups::config::GroupConfig::try_from_value(&c)
                .ok()
                .map(|cfg| cfg.owner.as_str() == actor_id)
        })
        .unwrap_or(false)
}

/// Key permissions for group paths require active membership; leaving a group invalidates key access.
pub(crate) fn key_permission_level(
    platform: &SocialPlatform,
    owner: &str,
    public_key: &near_sdk::PublicKey,
    path: &str,
) -> Option<PermissionLevel> {
    let group_id_opt = super::eval::extract_group_id_from_path(path);
    if let Some(group_id) = group_id_opt {
        if is_group_owner(platform, group_id, owner) {
            return Some(PermissionLevel::FullAccess);
        }
        if !is_group_member(platform, group_id, owner) {
            return None;
        }
    }

    let now = env::block_timestamp();
    let mut max_level: Option<PermissionLevel> = None;
    let mut current_path = path.to_string();
    loop {
        let key =
            super::key_permissions::build_key_permission_key(owner, public_key, &current_path);
        consider_permission_key(platform, &key, now, &mut max_level);

        let key_with_slash = super::key_permissions::build_key_permission_key(
            owner,
            public_key,
            &format!("{}/", current_path),
        );
        consider_permission_key(platform, &key_with_slash, now, &mut max_level);

        if max_level == Some(PermissionLevel::FullAccess) {
            return max_level;
        }

        if let Some(group_id) = group_id_opt
            && super::eval::is_group_root_path(&current_path, group_id)
        {
            break;
        }

        current_path = match get_parent_path(&current_path) {
            Some(parent) => parent,
            None => break,
        };
    }

    max_level
}
