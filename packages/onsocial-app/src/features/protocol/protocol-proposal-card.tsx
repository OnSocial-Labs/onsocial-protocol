'use client';

import { useMemo, useState } from 'react';
import {
  CheckIcon,
  CopyIcon,
  MultiplyIcon,
  OsProposalCard,
  OsProposalCardBody,
  OsProposalCardFooter,
  OsProposalCardSep,
  OsProposalCardStrip,
  OsProposalCardStripEnd,
  OsProposalCardStripMain,
  OsProposalCardStripStart,
  OsSheetAction,
  OsSheetActions,
  ShareIcon,
  UserMinusIcon,
  osProposalCardActionsClassName,
  resolveGovernanceAccountSubjectKind,
} from '@onsocial/ui';
import { ProtocolAccountChip } from '@/features/protocol/protocol-account-chip';
import {
  deriveProtocolProposalView,
  isTerminalProtocolProposalStatus,
  protocolVotersPoolDenominatorVisible,
  protocolVoteBarModel,
  resolveProtocolVoterAbstainers,
} from '@/features/protocol/protocol-card-view';
import { ProtocolOnChainSheet } from '@/features/protocol/protocol-on-chain-sheet';
import { splitRoutingTargetDisplay } from '@/features/protocol/protocol-proposal-routing-display';
import {
  protocolProposalCardInteractiveLayerClassName,
  protocolProposalCardNavLinkClassName,
} from '@/features/protocol/protocol-proposal-card-interaction';
import { protocolCouncilGuardianRoleByAccount } from '@/features/protocol/protocol-council-guardian';
import { ProtocolVotersSheet } from '@/features/protocol/protocol-voters-sheet';
import type {
  ProtocolApplication,
  ProtocolDaoAction,
  ProtocolDaoPolicy,
} from '@/features/protocol/types';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { isProtocolFacePairDao } from '@/lib/portfolio-dao-entity';
import { OsTextFold } from '@/components/ui/os-text-fold';
import { portfolioPath } from '@/lib/overlay-routes';
import { fallbackLabel } from '@/lib/profile-display';
import { shareUrl } from '@/lib/share-url';

function targetEyebrow(kind: string | null): string | null {
  switch (kind) {
    case 'role':
      return 'Role';
    case 'amount':
      return 'Amount';
    case 'contract':
      return 'Contract';
    case 'code_hash':
      return 'Code hash';
    case 'community':
      return 'Community';
    case 'routing':
      return 'Routing';
    case 'season':
      return 'Season';
    default:
      return null;
  }
}

/**
 * Protocol / treasury proposal card — shared OsProposalCard bordered chrome with
 * status-tinted top lip, identity, votes; vote/finalize via drawer.
 */
export function ProtocolProposalCard({
  application,
  daoPolicy,
  daoAccountId,
  accountId,
  nowMs,
  focused = false,
  interactive = true,
  shareHref,
  proposalHref,
  onOpenActions,
  onCopyLink,
  onNavigateToProposal,
  confirmedVoteAction = null,
}: {
  application: ProtocolApplication;
  daoPolicy: ProtocolDaoPolicy | null;
  /** When set, Guardian/Council marks show on protocol DAO cards only. */
  daoAccountId?: string | null;
  accountId: string | null;
  nowMs: number;
  focused?: boolean;
  /** Feed cards link through to the proposal detail view. */
  interactive?: boolean;
  shareHref?: string | null;
  proposalHref?: string | null;
  onOpenActions: () => void;
  onCopyLink?: () => void;
  /** Opens the single-proposal view + shareable portfolio URL. */
  onNavigateToProposal?: () => void;
  /** Brief pulse on the vote the viewer just confirmed. */
  confirmedVoteAction?: Extract<
    ProtocolDaoAction,
    'VoteApprove' | 'VoteReject' | 'VoteRemove'
  > | null;
}) {
  const [descOpen, setDescOpen] = useState(false);
  const [descOverflows, setDescOverflows] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [onChainOpen, setOnChainOpen] = useState(false);
  const [votersOpen, setVotersOpen] = useState(false);
  const showProtocolRoleMarks = Boolean(
    daoAccountId && isProtocolFacePairDao(daoAccountId)
  );
  const protocolRoleByAccount = useMemo(
    () =>
      showProtocolRoleMarks
        ? protocolCouncilGuardianRoleByAccount(daoPolicy)
        : null,
    [daoPolicy, showProtocolRoleMarks]
  );
  const view = useMemo(
    () =>
      deriveProtocolProposalView({
        application,
        accountId,
        daoPolicy,
        nowMs,
      }),
    [application, accountId, daoPolicy, nowMs]
  );

  const profileIds = useMemo(() => {
    const ids = new Set<string>();
    if (view.subjectAccount) ids.add(view.subjectAccount);
    if (view.proposer) ids.add(view.proposer);
    for (const [id] of view.voteEntries) ids.add(id);
    for (const id of view.eligibleVoters) ids.add(id);
    return [...ids];
  }, [
    view.subjectAccount,
    view.proposer,
    view.voteEntries,
    view.eligibleVoters,
  ]);
  const profiles = usePostAuthorProfiles(profileIds);

  const progress = view.votingProgress;
  const bar = protocolVoteBarModel(progress);
  const showVoteRule = bar.showVoteRule;
  const barDenominator = bar.denominator;
  const approvePct = bar.approvePct;
  const rejectPct = bar.rejectPct;
  const removePct = bar.removePct;
  const pendingPct = bar.pendingPct;
  const thresholdPct = bar.thresholdPct;
  const pulseApprove = confirmedVoteAction === 'VoteApprove';
  const pulseReject = confirmedVoteAction === 'VoteReject';
  const pulseRemove = confirmedVoteAction === 'VoteRemove';
  const voterPoolSize = view.thresholdUnknown
    ? 0
    : showVoteRule && progress.totalWeight != null && progress.totalWeight > 0
      ? progress.totalWeight
      : view.eligibleVoters.length;
  const abstainersRaw = resolveProtocolVoterAbstainers({
    status: view.status,
    eligibleVoters: view.eligibleVoters,
    voteEntries: view.voteEntries,
    removeThreshold: progress.threshold,
  });
  const subjectAccount = view.subjectAccount?.trim().toLowerCase() ?? null;
  const abstainers =
    subjectAccount != null
      ? [
          ...abstainersRaw.filter(
            (id) => id.trim().toLowerCase() !== subjectAccount
          ),
          ...abstainersRaw.filter(
            (id) => id.trim().toLowerCase() === subjectAccount
          ),
        ]
      : abstainersRaw;
  const removeBallots = view.voteEntries.filter(
    ([, vote]) => vote === 'Remove'
  ).length;
  const showVotersPool = protocolVotersPoolDenominatorVisible({
    status: view.status,
    voteCount: view.voteEntries.length,
    poolSize: voterPoolSize,
    removeThreshold: progress.threshold,
    removeBallots,
  });
  const votingClosed =
    isTerminalProtocolProposalStatus(view.status) ||
    Boolean(view.deadline?.expired);
  const canAct =
    view.canApprove || view.canReject || view.canRemove || view.canFinalize;
  const hasOnChain = Boolean(view.proposal) || Boolean(view.onChainAction);
  const showVoters = view.voteEntries.length > 0 || abstainers.length > 0;
  const eyebrow = targetEyebrow(view.targetKind);
  const showProposer =
    Boolean(view.proposer) &&
    (view.showProposerAsSelf ||
      view.showProposerSeparately ||
      !view.subjectAccount ||
      view.subjectAccount.toLowerCase() !== view.proposer!.toLowerCase());
  const routingDisplay =
    view.targetKind === 'routing' && view.targetValue
      ? splitRoutingTargetDisplay(view.targetValue)
      : null;
  const subjectKind = useMemo(
    () =>
      resolveGovernanceAccountSubjectKind({
        subjectEyebrow: view.subjectEyebrow,
        targetKind: view.targetKind,
        subjectAccount: view.subjectAccount,
        targetAccountId: view.targetAccount,
      }),
    [
      view.subjectEyebrow,
      view.targetKind,
      view.subjectAccount,
      view.targetAccount,
    ]
  );
  const hasIdentity =
    Boolean(view.subjectAccount) ||
    Boolean(view.subjectText) ||
    Boolean(view.targetValue) ||
    Boolean(view.targetAccount);
  // With identity, headline is sr-only — description is the visible title.
  const description = view.description?.trim()
    ? hasIdentity || view.description.trim() !== view.headline.trim()
      ? view.description.trim()
      : null
    : null;
  const cardNavigable = Boolean(
    interactive && proposalHref && onNavigateToProposal
  );
  const navLabel =
    view.proposalId != null
      ? `View proposal #${view.proposalId}`
      : `View proposal ${view.headline}`;

  const copyProposalLink = () => {
    if (!shareHref) return;
    if (onCopyLink) {
      onCopyLink();
    } else {
      void navigator.clipboard?.writeText(
        new URL(shareHref, window.location.origin).toString()
      );
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <>
      <OsProposalCard
        surface="bordered"
        id={
          view.proposalId != null
            ? `protocol-proposal-${view.proposalId}`
            : undefined
        }
        className={`protocol-card is-${view.statusTone}${focused ? ' is-focused' : ''}${cardNavigable ? ' is-interactive' : ''}`}
        aria-labelledby={`protocol-card-${application.app_id}`}
      >
        {cardNavigable ? (
          <a
            href={proposalHref!}
            className={protocolProposalCardNavLinkClassName}
            aria-label={navLabel}
            tabIndex={-1}
            onClick={(event) => {
              event.preventDefault();
              onNavigateToProposal?.();
            }}
          />
        ) : null}
        <div className={protocolProposalCardInteractiveLayerClassName}>
          <OsProposalCardStrip className="protocol-card-strip">
            <OsProposalCardStripStart>
              <OsProposalCardStripMain className="protocol-card-strip-main">
                {view.proposalId != null ? (
                  <span className="protocol-card-id">#{view.proposalId}</span>
                ) : null}
                {view.actionBadge ? (
                  <>
                    <OsProposalCardSep />
                    <span className="protocol-card-action-badge">
                      {view.actionBadge}
                    </span>
                  </>
                ) : null}
              </OsProposalCardStripMain>
              {view.submission ? (
                <span
                  className="protocol-card-strip-meta-line"
                  title={view.submission.absolute}
                >
                  Submitted {view.submission.relative}
                </span>
              ) : null}
            </OsProposalCardStripStart>
            <OsProposalCardStripEnd>
              <span
                className={`protocol-card-strip-status is-${view.statusTone}`}
              >
                {view.statusLabel}
              </span>
              {view.deadline ? (
                <span
                  className={`protocol-card-strip-meta-line${
                    view.deadline.expired ? ' is-urgent' : ''
                  }`}
                  title={view.deadline.absolute}
                >
                  {`${view.deadline.prefix} ${view.deadline.relative}${
                    view.status === 'InProgress' && view.deadline.expired
                      ? ' · not finalized on-chain'
                      : ''
                  }`}
                </span>
              ) : null}
            </OsProposalCardStripEnd>
          </OsProposalCardStrip>

          <OsProposalCardBody className="protocol-card-body">
            <h2
              id={`protocol-card-${application.app_id}`}
              className="protocol-card-sr-title"
            >
              {view.headline}
            </h2>
            {hasIdentity ? (
              <div className="protocol-card-identity">
                <div className="protocol-card-identity-subject">
                  {view.subjectAccount ? (
                    <>
                      {view.subjectEyebrow ? (
                        <span className="protocol-card-eyebrow">
                          {view.subjectEyebrow}
                        </span>
                      ) : null}
                      <ProtocolAccountChip
                        accountId={view.subjectAccount}
                        profileName={profiles[view.subjectAccount]?.displayName}
                        avatarUrl={profiles[view.subjectAccount]?.avatarUrl}
                        dense
                        href={portfolioPath(view.subjectAccount)}
                        protocolRoleId={protocolRoleByAccount?.get(
                          view.subjectAccount.trim().toLowerCase()
                        )}
                        subjectKind={subjectKind}
                      />
                    </>
                  ) : view.subjectText ? (
                    <>
                      {view.subjectEyebrow ? (
                        <span className="protocol-card-eyebrow">
                          {view.subjectEyebrow}
                        </span>
                      ) : null}
                      <span className="protocol-card-identity-text">
                        {view.subjectText}
                      </span>
                    </>
                  ) : (
                    <p className="protocol-card-title">{view.headline}</p>
                  )}
                </div>

                {view.targetValue || view.targetAccount ? (
                  <div className="protocol-card-identity-target">
                    <span className="protocol-card-eyebrow">
                      {eyebrow ?? 'Target'}
                    </span>
                    {routingDisplay ? (
                      <span className="protocol-card-routing-value">
                        {routingDisplay.minLabel ? (
                          <span className="protocol-card-identity-value is-muted">
                            {routingDisplay.minLabel}
                          </span>
                        ) : null}
                        {routingDisplay.routingParts.length > 0 ? (
                          <span className="protocol-card-routing-parts">
                            {routingDisplay.routingParts.map((part) => (
                              <span
                                key={part}
                                className="protocol-card-identity-value is-muted"
                              >
                                {part}
                              </span>
                            ))}
                          </span>
                        ) : routingDisplay.routingLabel ? (
                          <span className="protocol-card-identity-value is-muted">
                            {routingDisplay.routingLabel}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <span
                        className={`protocol-card-identity-value${
                          view.targetKind === 'code_hash' ? ' is-mono' : ''
                        }`}
                        title={
                          view.targetAccount && view.targetValue
                            ? `${view.targetValue} · ${view.targetAccount}`
                            : (view.targetValue ??
                              view.targetAccount ??
                              undefined)
                        }
                      >
                        {view.targetValue ??
                          `@${fallbackLabel(view.targetAccount!)}`}
                      </span>
                    )}
                    {view.targetMethod ? (
                      <span className="protocol-card-identity-method">
                        {view.targetMethod.replace(/_/g, ' ')}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="protocol-card-title">{view.headline}</p>
            )}

            {showProposer && view.proposer ? (
              <div className="protocol-card-proposer-row">
                <span className="protocol-card-eyebrow">Proposer</span>
                {view.showProposerAsSelf ? (
                  <span className="protocol-card-identity-text">Self</span>
                ) : (
                  <ProtocolAccountChip
                    accountId={view.proposer}
                    profileName={profiles[view.proposer]?.displayName}
                    avatarUrl={profiles[view.proposer]?.avatarUrl}
                    dense
                    href={portfolioPath(view.proposer)}
                    protocolRoleId={protocolRoleByAccount?.get(
                      view.proposer.trim().toLowerCase()
                    )}
                  />
                )}
              </div>
            ) : null}

            {description ? (
              <div className="protocol-card-description-block">
                <OsTextFold
                  open={descOpen}
                  closedLines={2}
                  contentKey={description}
                  onOverflow={setDescOverflows}
                >
                  <p className="protocol-card-description">{description}</p>
                </OsTextFold>
                {descOverflows ? (
                  <button
                    type="button"
                    className="protocol-card-description-more"
                    aria-expanded={descOpen}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setDescOpen((open) => !open);
                    }}
                  >
                    {descOpen ? 'Show less' : 'Show more'}
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="protocol-card-votes">
              <div className="protocol-card-vote-counts">
                <span
                  className={`is-approve${
                    view.currentVote === 'Approve' ? ' is-confirmed' : ''
                  }${pulseApprove ? ' is-pulse' : ''}`}
                >
                  <CheckIcon className="protocol-card-vote-icon" aria-hidden />
                  <span>{view.approveVotes}</span>
                </span>
                <span
                  className={`is-reject${
                    view.currentVote === 'Reject' ? ' is-confirmed' : ''
                  }${pulseReject ? ' is-pulse' : ''}`}
                >
                  <MultiplyIcon
                    className="protocol-card-vote-icon"
                    aria-hidden
                  />
                  <span>{view.rejectVotes}</span>
                </span>
                {view.removeVotes > 0 || view.currentVote === 'Remove' ? (
                  <span
                    className={`is-remove${
                      view.currentVote === 'Remove' ? ' is-confirmed' : ''
                    }${pulseRemove ? ' is-pulse' : ''}`}
                  >
                    <UserMinusIcon
                      className="protocol-card-vote-icon"
                      aria-hidden
                    />
                    <span>{view.removeVotes}</span>
                  </span>
                ) : null}
                {showVoteRule ? (
                  <span className="protocol-card-vote-rule">
                    {progress.threshold}/{progress.totalWeight} required
                  </span>
                ) : view.thresholdUnknown ? (
                  <span className="protocol-card-vote-rule">
                    threshold unknown
                  </span>
                ) : null}
              </div>
              {barDenominator > 0 ? (
                <div
                  className="protocol-card-vote-bar"
                  aria-hidden
                  data-animate-votes
                >
                  <span
                    className="is-approve"
                    style={{ width: `${approvePct}%` }}
                  />
                  <span
                    className="is-reject"
                    style={{ width: `${rejectPct}%` }}
                  />
                  <span
                    className="is-remove"
                    style={{ width: `${removePct}%` }}
                  />
                  <span
                    className="is-pending"
                    style={{ width: `${pendingPct}%` }}
                  />
                  {thresholdPct != null &&
                  thresholdPct > 0 &&
                  thresholdPct < 100 ? (
                    <i style={{ left: `${thresholdPct}%` }} />
                  ) : null}
                </div>
              ) : null}
              {view.currentVote ? (
                <p className="protocol-card-your-vote">
                  You voted {view.currentVote}
                </p>
              ) : null}
            </div>
          </OsProposalCardBody>

          {showVoters || hasOnChain || shareHref || canAct ? (
            <OsProposalCardFooter className="protocol-card-footer">
              {showVoters || hasOnChain ? (
                <div className="protocol-card-action-meta">
                  {showVoters ? (
                    <button
                      type="button"
                      className="protocol-card-voters-toggle"
                      aria-haspopup="dialog"
                      aria-expanded={votersOpen}
                      onClick={() => setVotersOpen(true)}
                    >
                      Votes · {view.voteEntries.length}
                      {showVotersPool ? `/${voterPoolSize}` : ''}
                    </button>
                  ) : null}
                  {showVoters && hasOnChain ? (
                    <span className="protocol-card-voters-sep" aria-hidden>
                      ·
                    </span>
                  ) : null}
                  {hasOnChain ? (
                    <button
                      type="button"
                      className="protocol-card-onchain"
                      onClick={() => setOnChainOpen(true)}
                    >
                      On-chain
                    </button>
                  ) : null}
                </div>
              ) : (
                <span
                  className="protocol-card-action-meta-spacer"
                  aria-hidden
                />
              )}
              {shareHref || canAct ? (
                <div className="protocol-card-action-end">
                  {shareHref ? (
                    <div className="protocol-card-footer-tools">
                      <button
                        type="button"
                        className={`protocol-card-share${copied ? ' is-done' : ''}`}
                        aria-label={copied ? 'Link copied' : 'Copy link'}
                        onClick={copyProposalLink}
                      >
                        {copied ? (
                          <CheckIcon aria-hidden />
                        ) : (
                          <CopyIcon aria-hidden />
                        )}
                      </button>
                      <button
                        type="button"
                        className={`protocol-card-share${shared ? ' is-done' : ''}`}
                        aria-label={shared ? 'Link shared' : 'Share proposal'}
                        onClick={() => {
                          void (async () => {
                            const url = new URL(
                              shareHref,
                              window.location.origin
                            ).toString();
                            const result = await shareUrl({
                              url,
                              title: view.headline,
                              text: view.headline,
                            });
                            if (result === 'copied' || result === 'shared') {
                              setShared(true);
                              window.setTimeout(() => setShared(false), 1600);
                            }
                          })();
                        }}
                      >
                        {shared ? (
                          <CheckIcon aria-hidden />
                        ) : (
                          <ShareIcon aria-hidden />
                        )}
                      </button>
                    </div>
                  ) : null}
                  {canAct ? (
                    <OsSheetActions
                      layout="row-compact"
                      size="sm"
                      tone="frosted-primary"
                      borderless
                      className={`${osProposalCardActionsClassName} protocol-card-footer-actions protocol-vote-actions`}
                    >
                      <OsSheetAction
                        type="button"
                        variant="primary"
                        ready
                        onClick={onOpenActions}
                      >
                        {view.canFinalize ? view.finalizeLabel : 'Vote'}
                      </OsSheetAction>
                    </OsSheetActions>
                  ) : null}
                </div>
              ) : null}
            </OsProposalCardFooter>
          ) : null}
        </div>
      </OsProposalCard>
      <ProtocolOnChainSheet
        open={onChainOpen}
        onClose={() => setOnChainOpen(false)}
        application={application}
      />
      <ProtocolVotersSheet
        open={votersOpen}
        onClose={() => setVotersOpen(false)}
        proposalId={view.proposalId}
        headline={view.headline}
        voteEntries={view.voteEntries}
        abstainers={abstainers}
        profiles={profiles}
        daoPolicy={daoPolicy}
        showProtocolRoleMarks={showProtocolRoleMarks}
        votingClosed={votingClosed}
      />
    </>
  );
}
