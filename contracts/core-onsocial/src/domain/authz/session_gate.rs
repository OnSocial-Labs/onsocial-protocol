//! Key gates for `execute_session` and `execute_app`.
//!
//! `has_account_permissions` is left alone; views share it. These checks run
//! only at the write site.

use crate::protocol::Action;
use crate::protocol::operation::is_account_grant_storage_root;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum KeyGate {
    /// `execute` / `execute_admin`. Existing account-or-key rules.
    Wallet,
    /// First-party key. Own account minus the hard deny list. No key grant.
    Session,
    /// Community key. `apps/<app_id>/` only, looked up by the verified app key.
    App {
        public_key: near_sdk::PublicKey,
        app_id: String,
    },
}

pub(crate) enum SessionActionGate {
    Set,
    /// Group actions that keep today's `can_write` checks inside their handlers.
    GroupAction,
    /// Wallet-only, or full-access.
    Rejected,
}

pub(crate) fn session_action_gate(action: &Action) -> SessionActionGate {
    match action {
        Action::Set { .. } => SessionActionGate::Set,
        Action::CreateProposal { .. }
        | Action::VoteOnProposal { .. }
        | Action::TransferGroupOwnership { .. }
        | Action::SetGroupPrivacy { .. }
        | Action::SetPermission { .. }
        | Action::SetKeyPermission { .. } => SessionActionGate::Rejected,
        Action::AddGroupMember { .. }
        | Action::RemoveGroupMember { .. }
        | Action::ApproveJoinRequest { .. }
        | Action::RejectJoinRequest { .. }
        | Action::BlacklistGroupMember { .. }
        | Action::UnblacklistGroupMember { .. }
        | Action::UpdateGroupMetadata { .. } => SessionActionGate::Rejected,
        Action::CreateGroup { .. }
        | Action::JoinGroup { .. }
        | Action::LeaveGroup { .. }
        | Action::CancelJoinRequest { .. }
        | Action::CancelProposal { .. }
        | Action::ExpireProposal { .. } => SessionActionGate::GroupAction,
    }
}

/// Hard deny for `execute_session`, matched on the account-relative path.
///
/// Case-insensitive. Never applied to `full_path()`. A single trailing slash
/// is a normal subtree path.
pub(crate) fn session_relative_path_denied(relative: &str) -> bool {
    if relative.is_empty()
        || relative.starts_with('/')
        || relative.contains("//")
        || relative.contains("..")
    {
        return true;
    }

    let trimmed = relative.strip_suffix('/').unwrap_or(relative);
    if trimmed
        .split('/')
        .any(|segment| segment.is_empty() || segment == "." || segment == "..")
    {
        return true;
    }

    let lower = relative.to_ascii_lowercase();
    if lower.starts_with("profile/messaging_") {
        return true;
    }

    is_exact_directory(&lower, "dm_device")
        || is_exact_directory(&lower, "dm_device_pq")
        || is_account_grant_storage_root(&lower)
}

/// `apps/<id>` or `apps/<id>/…`. `apps` and `apps/` are not an app scope.
pub(crate) fn is_app_scoped_relative(relative: &str) -> bool {
    app_scope_id(relative).is_some()
}

/// The `<id>` in `apps/<id>/…`, preserving the caller's casing.
pub(crate) fn app_scope_id(relative: &str) -> Option<&str> {
    let trimmed = relative.strip_suffix('/').unwrap_or(relative);
    let mut parts = trimmed.split('/');
    let root = parts.next()?;
    let id = parts.next()?;
    if !root.eq_ignore_ascii_case("apps") || id.is_empty() {
        return None;
    }
    Some(id)
}

fn is_exact_directory(lower: &str, directory: &str) -> bool {
    lower == directory || lower.starts_with(&format!("{directory}/"))
}
