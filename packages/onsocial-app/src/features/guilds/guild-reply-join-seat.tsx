'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PulsingDots } from '@onsocial/ui';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { guildDisplayName } from '@/features/guilds/guild-card-display';
import {
  collaborativeJoinNeedsStorage,
  normalizeGuildConfig,
} from '@/features/guilds/guild-config';
import {
  GuildMembershipConfirmDrawer,
  guildMembershipJoinLabel,
  guildMembershipJoinPendingLabel,
} from '@/features/guilds/guild-membership-join-button';
import {
  loadGuildThreadAccess,
  peekGuildThreadAccess,
} from '@/features/guilds/guild-thread-access-cache';
import { useGuildMembershipAction } from '@/features/guilds/use-guild-membership-action';
import { useUserStorageBalance } from '@/hooks/use-user-storage-balance';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { guildPath } from '@/features/guilds/guilds-data';
import {
  loadGuildThreadConfig,
  peekGuildThreadConfig,
} from '@/lib/guild-config-cache';

/**
 * Join on a locked reply bar — same confirm as the guild page Join.
 */
export function GuildReplyJoinSeat({
  groupId,
  onJoined,
}: {
  groupId: string;
  onJoined: () => void;
}) {
  const router = useRouter();
  const { accountId, isConnected } = useAppWallet();
  const storage = useUserStorageBalance(accountId, isConnected);
  const [ready, setReady] = useState(false);
  const [configTick, setConfigTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const client = createReadOnlyOnSocialClient();
        const config = await loadGuildThreadConfig(client, groupId);
        if (config && accountId) {
          await loadGuildThreadAccess(client, groupId, accountId, config);
        }
      } catch {
        // The lock line already says why reply is closed.
      } finally {
        if (!cancelled) {
          setReady(true);
          setConfigTick((value) => value + 1);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, groupId]);

  const rawConfig = peekGuildThreadConfig(groupId);
  const config = rawConfig
    ? normalizeGuildConfig(groupId, rawConfig as Record<string, unknown>)
    : null;
  const access =
    accountId && ready ? peekGuildThreadAccess(groupId, accountId) : null;
  const joinPending = Boolean(
    access?.pending ||
      access?.viewer.pendingJoinProposalId ||
      access?.viewer.joinRequest?.status === 'pending'
  );
  const joinCancelReady = Boolean(
    access?.viewer.pendingJoinProposalId ||
      access?.viewer.joinRequest?.status === 'pending'
  );
  const snapshot = useMemo(
    () => ({
      isMember: Boolean(access?.viewer.isMember),
      joinPending,
      isOwner: Boolean(access?.viewer.isOwner),
      isBlacklisted: Boolean(access?.viewer.isBlacklisted),
      accessGated: Boolean(config?.accessGated),
      memberDriven: Boolean(config?.memberDriven),
      pendingJoinProposalId: access?.viewer.pendingJoinProposalId ?? null,
      joinCancelReady,
    }),
    [
      access,
      config?.accessGated,
      config?.memberDriven,
      joinCancelReady,
      joinPending,
    ]
  );

  const handleConfirmed = useCallback(
    async (outcome: string) => {
      setReady(false);
      try {
        const client = createReadOnlyOnSocialClient();
        const config = await loadGuildThreadConfig(client, groupId, true);
        if (config && accountId) {
          await loadGuildThreadAccess(client, groupId, accountId, config, true);
        }
      } catch {
        // The lock line stays until membership reads again.
      } finally {
        setReady(true);
        setConfigTick((value) => value + 1);
      }
      if (outcome === 'joined') onJoined();
    },
    [accountId, groupId, onJoined]
  );

  const {
    confirmKind,
    actionPending,
    dismissConfirm,
    confirmMembership,
    handleMembershipClick,
  } = useGuildMembershipAction({
    groupId,
    snapshot,
    canMutate: Boolean(config) && ready,
    onOwnerManage: () => router.push(guildPath(groupId)),
    onConfirmed: handleConfirmed,
  });

  const needsStorage = collaborativeJoinNeedsStorage({
    memberDriven: Boolean(config?.memberDriven),
    isMember: Boolean(access?.viewer.isMember),
    joinPending,
    availableYocto: storage.summary?.availableYocto,
  });

  const label = guildMembershipJoinLabel({
    isConnected,
    accessGated: Boolean(config?.accessGated),
    memberDriven: Boolean(config?.memberDriven),
    joinPending,
    joinCancelReady,
    isMember: Boolean(access?.viewer.isMember),
    isBlacklisted: Boolean(access?.viewer.isBlacklisted),
    needsStorage,
    loadGuild: !ready,
  });

  const onJoin = () => {
    if (needsStorage) {
      router.push(guildPath(groupId));
      return;
    }
    handleMembershipClick({
      requireResolvedAccess: true,
      viewerAccessResolved: ready,
    });
  };

  void configTick;

  return (
    <>
      <button
        type="button"
        className="os-write-dock-reply-join"
        disabled={!ready || actionPending || snapshot.isBlacklisted}
        aria-busy={actionPending || undefined}
        onClick={onJoin}
      >
        {actionPending ? (
          <PulsingDots
            label={guildMembershipJoinPendingLabel({
              accessGated: Boolean(config?.accessGated),
              memberDriven: Boolean(config?.memberDriven),
            })}
          />
        ) : (
          label
        )}
      </button>
      <GuildMembershipConfirmDrawer
        kind={confirmKind}
        guildName={config ? guildDisplayName(config.name, groupId) : undefined}
        pending={actionPending}
        onConfirm={confirmMembership}
        onCancel={dismissConfirm}
      />
    </>
  );
}
