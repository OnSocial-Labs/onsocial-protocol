'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { Proposal, ProposalTally } from '@onsocial/sdk';
import {
  Divider,
  GLASS_SHEET_PEEK_RATIO,
  OsHugSheet,
  OsProposalCardList,
  PulsingDots,
} from '@onsocial/ui';
import { listActiveJoinRequestProposals } from '@/features/guilds/guild-config';
import {
  guildProposalPresentation,
  guildProposalVoteProgress,
  isTerminalGuildProposalStatus,
  partitionGuildGovernanceProposals,
} from '@/features/guilds/guild-proposal-display';
import { GuildProposalCard } from '@/features/guilds/guild-proposal-card';
import { GuildProposalVotersSheet } from '@/features/guilds/guild-proposal-voters-sheet';
import {
  collectRelayTxHashes,
  guildSheetPath,
} from '@/features/guilds/guilds-data';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OsRowAction } from '@/lib/os-row-action';
import { SHEET_Z } from '@/lib/sheet-z';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';

const PROPOSAL_SOFT_RETRY_MS = [2000, 5000] as const;

function subscribeProposalsSheetMounted() {
  return () => {};
}

function readProposalsSheetClientMounted() {
  return true;
}

function readProposalsSheetServerMounted() {
  return false;
}

interface GuildProposalsSheetProps {
  open: boolean;
  groupId: string;
  accountId: string | null;
  /** `null` while the guild has not resolved this viewer yet. */
  isMember: boolean | null;
  memberDriven: boolean;
  /** Access-gated guilds don't advertise per-proposal share links. */
  accessGated?: boolean;
  /** Deep-linked proposal (`?proposal=`) — sequence number or chain id. */
  focusProposal?: string | null;
  onClose: () => void;
  onOpenRequests?: () => void;
  onResolved?: () => void;
}

function bumpTallyForVote(
  tally: ProposalTally | null | undefined,
  approve: boolean
): ProposalTally {
  const yes = Number(tally?.yes_votes) || 0;
  const total = Number(tally?.total_votes) || 0;
  return {
    yes_votes: approve ? yes + 1 : yes,
    total_votes: total + 1,
    created_at: tally?.created_at ?? '0',
    locked_member_count: Number(tally?.locked_member_count) || 0,
  };
}

export function GuildProposalsSheet({
  open,
  groupId,
  accountId,
  isMember,
  memberDriven,
  accessGated = false,
  focusProposal = null,
  onClose,
  onOpenRequests,
  onResolved,
}: GuildProposalsSheetProps) {
  const { getClient } = useAppOnSocialClient();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [resolvedProposals, setResolvedProposals] = useState<Proposal[]>([]);
  const [allProposals, setAllProposals] = useState<Proposal[]>([]);
  const [viewerVotes, setViewerVotes] = useState<Map<string, boolean>>(
    () => new Map()
  );
  const [tallies, setTallies] = useState<Map<string, ProposalTally | null>>(
    () => new Map()
  );
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(
    'loading'
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingActions, setPendingActions] = useState<
    Map<string, 'support' | 'oppose' | 'expire'>
  >(() => new Map());
  const [votersFor, setVotersFor] = useState<{
    proposal: Proposal;
    votingClosed: boolean;
  } | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const focusAppliedRef = useRef(false);
  const retryTimersRef = useRef<number[]>([]);

  const clearRetryTimers = useCallback(() => {
    for (const timerId of retryTimersRef.current) {
      window.clearTimeout(timerId);
    }
    retryTimersRef.current = [];
  }, []);

  useEffect(() => () => clearRetryTimers(), [clearRetryTimers]);

  const applyProposalSnapshot = useCallback(
    (
      proposal: Proposal,
      tally: ProposalTally | null,
      approve: boolean | null
    ) => {
      const terminal = isTerminalGuildProposalStatus(proposal.status);

      setProposals((current) => {
        const without = current.filter((row) => row.id !== proposal.id);
        if (terminal) return without;
        const index = current.findIndex((row) => row.id === proposal.id);
        if (index === -1) return [proposal, ...without];
        return current.map((row) => (row.id === proposal.id ? proposal : row));
      });

      setResolvedProposals((current) => {
        const without = current.filter((row) => row.id !== proposal.id);
        if (!terminal) return without;
        return [proposal, ...without].slice(0, 5);
      });

      setAllProposals((current) => {
        const index = current.findIndex((row) => row.id === proposal.id);
        if (index === -1) return [proposal, ...current];
        return current.map((row) => (row.id === proposal.id ? proposal : row));
      });

      setTallies((current) => new Map(current).set(proposal.id, tally));
      setViewerVotes((current) => {
        const next = new Map(current);
        if (approve === null) next.delete(proposal.id);
        else next.set(proposal.id, approve);
        return next;
      });
    },
    []
  );

  const refreshOneProposal = useCallback(
    async (proposalId: string) => {
      const client = createReadOnlyOnSocialClient();
      const [proposalResult, tallyResult, voteResult] =
        await Promise.allSettled([
          client.groups.getProposal(groupId, proposalId),
          client.groups.getProposalTally(groupId, proposalId),
          accountId
            ? client.groups.getVote(groupId, proposalId, accountId)
            : Promise.resolve(null),
        ]);

      const proposal =
        proposalResult.status === 'fulfilled' ? proposalResult.value : null;
      if (!proposal) return;

      applyProposalSnapshot(
        proposal,
        tallyResult.status === 'fulfilled' ? tallyResult.value : null,
        voteResult.status === 'fulfilled'
          ? (voteResult.value?.approve ?? null)
          : null
      );
    },
    [accountId, applyProposalSnapshot, groupId]
  );

  const loadProposals = useCallback(
    async (options: { soft?: boolean } = {}) => {
      const soft = options.soft === true;
      if (!soft) {
        setLoadState('loading');
        setLoadError(null);
      }
      try {
        const client = createReadOnlyOnSocialClient();
        const rows = await client.groups.listProposals(groupId, { limit: 40 });
        const { active, resolved } = partitionGuildGovernanceProposals(rows);
        setAllProposals(rows);
        setProposals(active);
        setResolvedProposals(resolved);

        const loadTargets = [...active, ...resolved];
        const voteEntries = await Promise.all(
          loadTargets.map(async (proposal) => {
            const [voteResult, tallyResult] = await Promise.allSettled([
              accountId
                ? client.groups.getVote(groupId, proposal.id, accountId)
                : Promise.resolve(null),
              client.groups.getProposalTally(groupId, proposal.id),
            ]);

            return {
              proposalId: proposal.id,
              approve:
                voteResult.status === 'fulfilled'
                  ? (voteResult.value?.approve ?? null)
                  : null,
              tally:
                tallyResult.status === 'fulfilled' ? tallyResult.value : null,
            };
          })
        );

        setViewerVotes(
          new Map(
            voteEntries
              .filter((entry) => entry.approve !== null)
              .map((entry) => [entry.proposalId, entry.approve as boolean])
          )
        );
        setTallies(
          new Map(voteEntries.map((entry) => [entry.proposalId, entry.tally]))
        );
        setLoadState('ready');
      } catch (cause) {
        if (!soft) {
          setLoadState('error');
          setLoadError(
            cause instanceof Error ? cause.message : 'Could not load proposals.'
          );
        }
      }
    },
    [accountId, groupId]
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    clearRetryTimers();
    void Promise.resolve().then(() => {
      if (!cancelled) void loadProposals();
    });
    return () => {
      cancelled = true;
      clearRetryTimers();
    };
  }, [clearRetryTimers, loadProposals, open]);

  const scheduleProposalRetries = useCallback(
    (proposalId: string) => {
      clearRetryTimers();
      retryTimersRef.current = PROPOSAL_SOFT_RETRY_MS.map((delay) =>
        window.setTimeout(() => {
          void refreshOneProposal(proposalId);
        }, delay)
      );
    },
    [clearRetryTimers, refreshOneProposal]
  );

  // Deep-linked proposal: highlight the card once the list lands and scroll
  // it into view inside the sheet body. Runs once per sheet mount.
  useEffect(() => {
    if (focusAppliedRef.current) return;
    if (loadState !== 'ready' || !focusProposal) return;
    const match = [...proposals, ...resolvedProposals].find(
      (proposal) =>
        String(proposal.sequence_number) === focusProposal ||
        proposal.id === focusProposal
    );
    if (!match) return;
    focusAppliedRef.current = true;
    const frame = window.requestAnimationFrame(() => {
      setFocusedId(match.id);
      document
        .getElementById(`guild-proposal-${match.id}`)
        ?.scrollIntoView({ block: 'center' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusProposal, loadState, proposals, resolvedProposals]);

  // Per-proposal share link — public guilds only; gated guilds keep
  // proposals readable but don't advertise a broadcast affordance.
  const shareHrefFor = (proposal: Proposal): string | null => {
    if (accessGated) return null;
    return guildSheetPath(groupId, 'proposals', {
      proposal:
        proposal.sequence_number > 0 ? proposal.sequence_number : proposal.id,
    });
  };

  const runVote = async (proposal: Proposal, approve: boolean) => {
    setPendingActions((current) =>
      new Map(current).set(proposal.id, approve ? 'support' : 'oppose')
    );
    try {
      const { client } = await getClient();
      const response = await client.groups.vote(groupId, proposal.id, approve);
      const txHashes = collectRelayTxHashes(response);
      const confirmed = await trackTransaction({
        txHashes,
        submittedMessage: txToastConfirming.votingGuildProposal,
        successMessage: txToastSuccess.guildVoteRecorded,
        failureMessage: txToastError.guildVoteFailed,
      });

      if (confirmed) {
        // Keep the sheet mounted — update this card only, then soft-reconcile.
        setViewerVotes((current) => new Map(current).set(proposal.id, approve));
        setTallies((current) =>
          new Map(current).set(
            proposal.id,
            bumpTallyForVote(current.get(proposal.id), approve)
          )
        );
        onResolved?.();
        await refreshOneProposal(proposal.id);
        scheduleProposalRetries(proposal.id);
      }
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg: txToastError.guildVoteFailed,
      });
    } finally {
      setPendingActions((current) => {
        const next = new Map(current);
        next.delete(proposal.id);
        return next;
      });
    }
  };

  const runExpire = async (proposal: Proposal) => {
    setPendingActions((current) => new Map(current).set(proposal.id, 'expire'));
    try {
      const { client } = await getClient();
      const response = await client.groups.expireProposal(groupId, proposal.id);
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.resolvingGuildProposal,
        successMessage: txToastSuccess.guildProposalResolved,
        failureMessage: txToastError.guildProposalResolveFailed,
      });

      if (confirmed) {
        onResolved?.();
        await refreshOneProposal(proposal.id);
        scheduleProposalRetries(proposal.id);
      }
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg: txToastError.guildProposalResolveFailed,
      });
    } finally {
      setPendingActions((current) => {
        const next = new Map(current);
        next.delete(proposal.id);
        return next;
      });
    }
  };

  const openVoters = (proposal: Proposal) => {
    setVotersFor({
      proposal,
      votingClosed:
        isTerminalGuildProposalStatus(proposal.status) ||
        guildProposalVoteProgress(proposal, tallies.get(proposal.id) ?? null)
          .isExpired,
    });
  };

  const joinRequestCount = listActiveJoinRequestProposals(allProposals).length;
  const awaitingMembership = memberDriven && isMember === null;
  const canVote = memberDriven && isMember === true;
  const settled = loadState === 'ready' && !awaitingMembership;
  const showLoading =
    loadState !== 'error' && (loadState === 'loading' || awaitingMembership);
  const profileIds = useMemo(() => {
    const ids = new Set<string>();
    for (const proposal of [...proposals, ...resolvedProposals]) {
      const presentation = guildProposalPresentation(proposal);
      if (presentation.targetAccountId) ids.add(presentation.targetAccountId);
      if (proposal.proposer?.trim()) ids.add(proposal.proposer.trim());
    }
    return [...ids];
  }, [proposals, resolvedProposals]);
  const profiles = usePostAuthorProfiles(profileIds);
  // The open sheet portals into the card already in the document. SSR has no
  // document, so the first client render must stay empty until after hydrate.
  const clientMounted = useSyncExternalStore(
    subscribeProposalsSheetMounted,
    readProposalsSheetClientMounted,
    readProposalsSheetServerMounted
  );
  const votersTargetName = (() => {
    if (!votersFor) return null;
    const targetId = guildProposalPresentation(
      votersFor.proposal
    ).targetAccountId;
    return targetId ? (profiles[targetId]?.displayName ?? null) : null;
  })();

  const subtitle = awaitingMembership
    ? undefined
    : canVote
      ? 'Support or oppose active governance items.'
      : memberDriven
        ? 'Join this guild to vote on proposals.'
        : 'Active governance items excluding join requests.';

  if (!clientMounted) return null;

  return (
    <>
      <OsHugSheet
        open={open}
        onClose={onClose}
        label="Proposals"
        copy={subtitle}
        closeAriaLabel="Close"
        backdropLabel="Close proposals"
        zIndex={SHEET_Z.facts}
        history={false}
        sizing="full"
        initialDetent={focusProposal ? 'full' : 'peek'}
        peekRatio={GLASS_SHEET_PEEK_RATIO}
        titleId="guild-proposals-title"
        headerClassName="guild-manage-sheet-header"
        panelClassName="guild-manage-sheet-panel"
        bodyClassName="guild-manage-sheet-body"
      >
        <div className="guild-proposals-sheet">
          {onOpenRequests && joinRequestCount > 0 ? (
            <OsRowAction onClick={onOpenRequests}>
              {joinRequestCount} join{' '}
              {joinRequestCount === 1 ? 'request' : 'requests'} in Member
              requests
            </OsRowAction>
          ) : null}

          {showLoading ? (
            <div className="guild-manage-sheet-state">
              <PulsingDots size="sm" />
            </div>
          ) : null}

          {loadState === 'error' ? (
            <div className="guild-manage-sheet-state">
              <p>{loadError ?? 'Could not load proposals.'}</p>
              <OsEmptyAction onClick={() => void loadProposals()}>
                Try again
              </OsEmptyAction>
            </div>
          ) : null}

          {settled &&
          proposals.length === 0 &&
          resolvedProposals.length === 0 ? (
            <div className="guild-manage-sheet-empty">
              <p className="guild-manage-sheet-empty-primary">
                No active proposals
              </p>
              <p className="guild-manage-sheet-empty-secondary">
                Permission changes and other governance items will appear here.
              </p>
            </div>
          ) : null}

          {settled &&
          proposals.length === 0 &&
          resolvedProposals.length > 0 ? (
            <p className="guild-proposals-section-note">No active proposals</p>
          ) : null}

          {settled && proposals.length > 0 ? (
            <OsProposalCardList className="guild-proposal-list">
              {proposals.map((proposal) => (
                <GuildProposalCard
                  key={proposal.id}
                  proposal={proposal}
                  tally={tallies.get(proposal.id) ?? null}
                  viewerVote={viewerVotes.get(proposal.id)}
                  canVote={canVote}
                  pendingAction={pendingActions.get(proposal.id) ?? null}
                  profiles={profiles}
                  shareHref={shareHrefFor(proposal)}
                  focused={focusedId === proposal.id}
                  onSupport={() => void runVote(proposal, true)}
                  onOppose={() => void runVote(proposal, false)}
                  onExpire={
                    accountId ? () => void runExpire(proposal) : undefined
                  }
                  onShowVoters={() => openVoters(proposal)}
                  votersOpen={votersFor?.proposal.id === proposal.id}
                />
              ))}
            </OsProposalCardList>
          ) : null}

          {settled && resolvedProposals.length > 0 ? (
            <>
              <Divider
                variant="detail"
                className="guild-proposals-section-divider"
              />
              <p className="guild-proposals-section-label">Recently resolved</p>
              <OsProposalCardList className="guild-proposal-list guild-proposal-list--resolved">
                {resolvedProposals.map((proposal) => (
                  <GuildProposalCard
                    key={proposal.id}
                    proposal={proposal}
                    tally={tallies.get(proposal.id) ?? null}
                    viewerVote={viewerVotes.get(proposal.id)}
                    canVote={false}
                    pendingAction={null}
                    profiles={profiles}
                    shareHref={shareHrefFor(proposal)}
                    focused={focusedId === proposal.id}
                    onShowVoters={() => openVoters(proposal)}
                    votersOpen={votersFor?.proposal.id === proposal.id}
                  />
                ))}
              </OsProposalCardList>
            </>
          ) : null}
        </div>
      </OsHugSheet>
      <GuildProposalVotersSheet
        open={votersFor !== null}
        groupId={groupId}
        proposal={votersFor?.proposal ?? null}
        votingClosed={votersFor?.votingClosed ?? false}
        targetName={votersTargetName}
        onClose={() => setVotersFor(null)}
      />
    </>
  );
}
