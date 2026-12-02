'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ProfileInviteHugSheet } from '@/components/profile/profile-invite-hug-sheet';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import { buildDaoHubAddRosterProposalPayload } from '@/features/protocol/dao-hub-scarces-proposal';
import type { HubDaoOwnerPropose } from '@/features/scarces/hub-dao-owner';
import {
  HubDaoProposeConfirmSheet,
  landHubDaoProposed,
} from '@/features/scarces/hub-dao-propose-confirm';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import { hubRosterTransactionToast } from '@/features/scarces/hub-roster-transaction-toast';
import { submitHubDaoProposal } from '@/features/scarces/submit-hub-dao-proposal';
import { accountIdsEqual } from '@/lib/account-match';
import { txToastGovError } from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

export type HubAddRosterKind = 'creator' | 'moderator';

interface HubAddRosterSheetProps {
  open: boolean;
  kind: HubAddRosterKind;
  appId: string;
  ownerId: string;
  /** Current roster seats for this kind — excluded from search. */
  occupiedIds?: readonly string[];
  daoPropose?: HubDaoOwnerPropose | null;
  onClose: () => void;
  onAdded?: () => void;
}

export function HubAddRosterSheet({
  open,
  kind,
  appId,
  ownerId,
  occupiedIds = [],
  daoPropose = null,
  onClose,
  onAdded,
}: HubAddRosterSheetProps) {
  const router = useRouter();
  const { accountId: viewerId, getSigningWallet } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [pending, setPending] = useState(false);
  const [proposeAccountId, setProposeAccountId] = useState<string | null>(null);
  const toast = hubRosterTransactionToast(kind);
  const isCreator = kind === 'creator';
  const proposingAsDao = Boolean(daoPropose);

  return (
    <>
      <ProfileInviteHugSheet
        open={open && proposeAccountId == null}
        onClose={onClose}
        label={isCreator ? 'Add creator' : 'Add moderator'}
        copy={
          isCreator
            ? 'Search profiles who can publish here.'
            : 'Search profiles for the mod team.'
        }
        closeAriaLabel={
          isCreator ? 'Close add creator' : 'Close add moderator'
        }
        excludeAccountIds={[ownerId, ...occupiedIds]}
        viewerAccountId={viewerId}
        allowSelf
        idleActionLabel={
          proposingAsDao
            ? isCreator
              ? 'Propose creator'
              : 'Propose moderator'
            : isCreator
              ? 'Add creator'
              : 'Add moderator'
        }
        selectedActionLabel={(name, accountId) => {
          if (viewerId && accountIdsEqual(accountId, viewerId)) {
            return proposingAsDao ? 'Propose myself' : 'Add myself';
          }
          return proposingAsDao ? `Propose ${name}` : `Add ${name}`;
        }}
        pending={pending}
        onConfirm={async (account) => {
          if (proposingAsDao) {
            setProposeAccountId(account.accountId);
            return false;
          }
          setPending(true);
          try {
            const { accountId, wallet } = await getSigningWallet();
            const client = createAppScarcesWalletClient(accountId, wallet);
            const response = isCreator
              ? await client.scarces.apps.addApprovedCreator(
                  appId,
                  account.accountId
                )
              : await client.scarces.apps.addModerator(
                  appId,
                  account.accountId
                );
            const confirmed = await trackTransaction({
              txHashes: collectRelayTxHashes(response),
              submittedMessage: toast.confirming,
              successMessage: toast.success,
              failureMessage: toast.failure,
            });
            if (confirmed) {
              onAdded?.();
              return true;
            }
            return false;
          } catch (cause) {
            if (!isWalletUserCancellation(cause)) {
              setTxResult({
                type: 'error',
                msg:
                  cause instanceof Error && cause.message.trim()
                    ? cause.message
                    : toast.failure,
              });
            }
            return false;
          } finally {
            setPending(false);
          }
        }}
      />
      {daoPropose && proposeAccountId ? (
        <HubDaoProposeConfirmSheet
          open
          title={
            isCreator ? 'Propose add creator?' : 'Propose add moderator?'
          }
          body={
            viewerId && accountIdsEqual(proposeAccountId, viewerId)
              ? isCreator
                ? 'Council reviews a Call that adds you as an approved creator.'
                : 'Council reviews a Call that adds you as a moderator.'
              : isCreator
                ? 'Council reviews a Call that adds this account as an approved creator.'
                : 'Council reviews a Call that adds this account as a moderator.'
          }
          daoPropose={daoPropose}
          pending={pending}
          onDiscard={() => setProposeAccountId(null)}
          onPropose={() => {
            void (async () => {
              if (!daoPropose || !proposeAccountId || pending) return;
              setPending(true);
              try {
                const { accountId, wallet } = await getSigningWallet();
                const payload = buildDaoHubAddRosterProposalPayload({
                  appId,
                  accountId: proposeAccountId,
                  kind,
                });
                const result = await submitHubDaoProposal({
                  daoAccountId: daoPropose.daoAccountId,
                  accountId,
                  wallet,
                  payload,
                  actionLabel: isCreator ? 'Hub creator' : 'Hub moderator',
                  trackTransaction,
                });
                if (!result.confirmed) return;
                setProposeAccountId(null);
                onAdded?.();
                onClose();
                landHubDaoProposed(
                  router,
                  daoPropose.daoAccountId,
                  result.proposalId
                );
              } catch (cause) {
                if (isWalletUserCancellation(cause)) return;
                setTxResult({
                  type: 'error',
                  msg:
                    cause instanceof Error && cause.message.trim()
                      ? cause.message
                      : txToastGovError.actionFailed(
                          isCreator
                            ? 'Hub creator'
                            : 'Hub moderator'
                        ),
                });
              } finally {
                setPending(false);
              }
            })();
          }}
        />
      ) : null}
    </>
  );
}
