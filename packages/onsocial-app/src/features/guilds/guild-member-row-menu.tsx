'use client';

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { GroupMemberRow } from '@onsocial/sdk';
import {
  Box3dIcon,
  CopyIcon,
  DotsVerticalIcon,
  KeyIcon,
  OsActionDrawerConfirm,
  ShieldCheckIcon,
  UserCheckIcon,
  UserCrossIcon,
  UserIcon,
  UserMinusIcon,
  replaceSheet,
  useScrollLock,
} from '@onsocial/ui';
import {
  ActionDrawer,
  type ActionDrawerItem,
} from '@/components/ui/action-drawer';
import { executeGuildMemberAction } from '@/features/guilds/execute-guild-member-action';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import {
  guildBannedMemberRowActions,
  guildMemberActionConfirmCopy,
  guildMemberRowActions,
  type GuildMembersManageContext,
  type GuildMemberRowAction,
  type GuildMemberRowActionId,
} from '@/features/guilds/guild-member-row-actions';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { displayName, fallbackLabel } from '@/lib/profile-display';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';

interface GuildMemberRowMenuProps {
  groupId: string;
  member: GroupMemberRow;
  manageContext: GuildMembersManageContext;
  memberLabel: string;
  listMode?: 'members' | 'banned';
  onActionComplete?: (input: {
    memberId: string;
    actionId: GuildMemberRowActionId;
    propose: boolean;
  }) => void;
  onAddStorage?: (memberId: string) => void;
}

function actionIcon(id: GuildMemberRowActionId): ReactNode {
  switch (id) {
    case 'copy-handle':
      return <CopyIcon className="os-action-drawer-icon" aria-hidden />;
    case 'add-storage':
      return <Box3dIcon className="os-action-drawer-icon" aria-hidden />;
    case 'remove-from-guild':
      return <UserMinusIcon className="os-action-drawer-icon" aria-hidden />;
    case 'ban-from-guild':
      return <UserCrossIcon className="os-action-drawer-icon" aria-hidden />;
    case 'unban-from-guild':
      return <UserCheckIcon className="os-action-drawer-icon" aria-hidden />;
    case 'transfer-ownership':
      return <KeyIcon className="os-action-drawer-icon" aria-hidden />;
    case 'make-mod':
    case 'make-admin':
    case 'demote-to-mod':
      return <ShieldCheckIcon className="os-action-drawer-icon" aria-hidden />;
    case 'remove-mod':
    case 'remove-admin':
    case 'make-member':
      return <UserIcon className="os-action-drawer-icon" aria-hidden />;
    default:
      return <UserIcon className="os-action-drawer-icon" aria-hidden />;
  }
}

function toastCopyForAction(action: GuildMemberRowAction): {
  confirming: string;
  success: string;
  failure: string;
} {
  if (action.id === 'transfer-ownership') {
    return action.propose
      ? {
          confirming: txToastConfirming.proposingGuildUpdate,
          success: txToastSuccess.guildUpdateProposed,
          failure: txToastError.guildSettingsFailed,
        }
      : {
          confirming: txToastConfirming.transferringGuildOwnership,
          success: txToastSuccess.guildOwnershipTransferred,
          failure: txToastError.guildOwnershipTransferFailed,
        };
  }

  if (action.id === 'remove-from-guild') {
    return action.propose
      ? {
          confirming: txToastConfirming.proposingGuildUpdate,
          success: txToastSuccess.guildUpdateProposed,
          failure: txToastError.guildSettingsFailed,
        }
      : {
          confirming: txToastConfirming.removingGuildMember,
          success: txToastSuccess.guildMemberRemoved,
          failure: txToastError.guildRemoveMemberFailed,
        };
  }

  if (action.id === 'ban-from-guild') {
    return action.propose
      ? {
          confirming: txToastConfirming.proposingGuildUpdate,
          success: txToastSuccess.guildUpdateProposed,
          failure: txToastError.guildSettingsFailed,
        }
      : {
          confirming: txToastConfirming.banningGuildMember,
          success: txToastSuccess.guildMemberBanned,
          failure: txToastError.guildBanMemberFailed,
        };
  }

  if (action.id === 'unban-from-guild') {
    return action.propose
      ? {
          confirming: txToastConfirming.proposingGuildUpdate,
          success: txToastSuccess.guildUpdateProposed,
          failure: txToastError.guildSettingsFailed,
        }
      : {
          confirming: txToastConfirming.unbanningGuildMember,
          success: txToastSuccess.guildMemberUnbanned,
          failure: txToastError.guildUnbanMemberFailed,
        };
  }

  if (action.propose) {
    return {
      confirming: txToastConfirming.proposingGuildUpdate,
      success: txToastSuccess.guildUpdateProposed,
      failure: txToastError.guildSettingsFailed,
    };
  }

  return {
    confirming: txToastConfirming.updatingGuildMemberRole,
    success: txToastSuccess.guildMemberRoleUpdated,
    failure: txToastError.guildMemberRoleFailed,
  };
}

export function GuildMemberRowMenu({
  groupId,
  member,
  manageContext,
  memberLabel,
  listMode = 'members',
  onActionComplete,
  onAddStorage,
}: GuildMemberRowMenuProps) {
  const { getClient } = useAppOnSocialClient();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [confirmAction, setConfirmAction] =
    useState<GuildMemberRowAction | null>(null);
  const [keepOwnerAsMember, setKeepOwnerAsMember] = useState(false);
  const [supportOnSubmit, setSupportOnSubmit] = useState(true);
  const [pending, setPending] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const actions =
    listMode === 'banned'
      ? guildBannedMemberRowActions(member.memberId, manageContext)
      : guildMemberRowActions(member, manageContext);
  const handle = fallbackLabel(member.memberId);
  const spoken = displayName(member.memberId, memberLabel);
  const menuLabel = `Manage ${spoken}`;
  const whoLabel = `${spoken} · @${handle}`;

  const requestClose = useCallback(() => {
    if (pending) return;
    setClosing(true);
  }, [pending]);

  const handleClosed = useCallback(() => {
    setClosing(false);
    setOpen(false);
  }, []);

  const resetConfirm = useCallback(() => {
    if (pending) return;
    setConfirmAction(null);
    setKeepOwnerAsMember(false);
    setSupportOnSubmit(true);
  }, [pending]);

  const handleMenuAction = useCallback(
    async (action: GuildMemberRowAction) => {
      if (action.id === 'copy-handle') {
        try {
          await navigator.clipboard.writeText(`@${member.memberId}`);
          setCopyError(null);
        } catch {
          setCopyError('Could not copy handle.');
        }
        requestClose();
        return;
      }

      if (action.id === 'add-storage') {
        replaceSheet();
        onAddStorage?.(member.memberId);
        requestClose();
        return;
      }

      setCopyError(null);
      setKeepOwnerAsMember(false);
      setSupportOnSubmit(true);
      setConfirmAction(action);
    },
    [member.memberId, onAddStorage, requestClose]
  );

  const handleConfirm = useCallback(async () => {
    if (!confirmAction || pending) return;

    setPending(true);
    try {
      const { client, accountId, wallet } = await getClient();
      const removeOldOwner =
        confirmAction.id === 'transfer-ownership'
          ? !keepOwnerAsMember
          : undefined;
      const response = await executeGuildMemberAction(client, {
        accountId,
        wallet,
        groupId,
        memberId: member.memberId,
        actionId: confirmAction.id,
        memberDriven: manageContext.memberDriven,
        removeOldOwner,
        autoVote: confirmAction.propose ? supportOnSubmit : undefined,
      });
      const toast = toastCopyForAction(confirmAction);
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: toast.confirming,
        successMessage: toast.success,
        failureMessage: toast.failure,
      });
      if (confirmed) {
        onActionComplete?.({
          memberId: member.memberId,
          actionId: confirmAction.id,
          propose: Boolean(confirmAction.propose),
        });
        setConfirmAction(null);
        setClosing(false);
        setOpen(false);
      }
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg: confirmAction
          ? toastCopyForAction(confirmAction).failure
          : txToastError.guildSettingsFailed,
      });
    } finally {
      setPending(false);
    }
  }, [
    confirmAction,
    getClient,
    groupId,
    keepOwnerAsMember,
    manageContext.memberDriven,
    member.memberId,
    onActionComplete,
    pending,
    setTxResult,
    supportOnSubmit,
    trackTransaction,
  ]);

  const menuItems = useMemo<ActionDrawerItem[]>(
    () =>
      actions.map((action) => ({
        id: action.id,
        label: action.label,
        destructive: action.destructive,
        leading: actionIcon(action.id),
        onSelect: () => void handleMenuAction(action),
      })),
    [actions, handleMenuAction]
  );

  if (actions.length === 0) return null;

  const confirmCopy = confirmAction
    ? guildMemberActionConfirmCopy(confirmAction)
    : null;

  return (
    <div
      className={`drops-discovery-row-menu post-card-menu guild-member-row-menu${
        sheetOpen ? ' is-open' : ''
      }`}
    >
      <button
        type="button"
        className={`post-card-menu-trigger${sheetOpen ? ' is-open' : ''}`}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={sheetOpen}
        aria-label={menuLabel}
        disabled={pending}
      >
        <DotsVerticalIcon className="post-card-menu-icon" aria-hidden />
      </button>

      <ActionDrawer
        open={sheetOpen}
        onClose={requestClose}
        onClosed={handleClosed}
        label={menuLabel}
        copy={whoLabel}
        listAriaLabel={menuLabel}
        closeAriaLabel="Close menu"
        items={menuItems}
      />
      <ActionDrawer
        open={confirmAction != null && confirmCopy != null}
        stack="auto"
        onClose={resetConfirm}
        label={confirmCopy?.title ?? menuLabel}
        copy={whoLabel}
        closeAriaLabel="Close"
      >
        {confirmAction && confirmCopy ? (
          <OsActionDrawerConfirm
            body={confirmCopy.subtitle}
            confirmLabel={confirmCopy.confirmLabel}
            pending={pending}
            pendingLabel={
              confirmAction.propose
                ? 'Submitting…'
                : confirmAction.id === 'transfer-ownership'
                  ? 'Transferring…'
                  : 'Updating…'
            }
            onConfirm={() => void handleConfirm()}
            onCancel={resetConfirm}
          >
            {confirmAction.id === 'transfer-ownership' ? (
              <button
                type="button"
                className="account-action-toggle os-disabled-ink"
                role="switch"
                aria-checked={keepOwnerAsMember}
                disabled={pending}
                onClick={() => setKeepOwnerAsMember((value) => !value)}
              >
                <span className="account-action-toggle-copy">
                  <span className="account-action-toggle-label">
                    Keep me in the guild as a regular member
                  </span>
                </span>
                <span
                  className={`account-safe-mode-switch${
                    keepOwnerAsMember ? ' is-on' : ''
                  }`}
                  aria-hidden
                />
              </button>
            ) : null}
            {confirmAction.propose ? (
              <button
                type="button"
                className="account-action-toggle os-disabled-ink"
                role="switch"
                aria-checked={supportOnSubmit}
                disabled={pending}
                onClick={() => setSupportOnSubmit((value) => !value)}
              >
                <span className="account-action-toggle-copy">
                  <span className="account-action-toggle-label">
                    Support when submitted
                  </span>
                </span>
                <span
                  className={`account-safe-mode-switch${
                    supportOnSubmit ? ' is-on' : ''
                  }`}
                  aria-hidden
                />
              </button>
            ) : null}
          </OsActionDrawerConfirm>
        ) : undefined}
      </ActionDrawer>

      {copyError ? (
        <p className="guild-member-row-menu-error" role="alert">
          {copyError}
        </p>
      ) : null}
    </div>
  );
}
