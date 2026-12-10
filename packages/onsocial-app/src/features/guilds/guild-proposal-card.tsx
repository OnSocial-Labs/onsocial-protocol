'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Proposal, ProposalTally } from '@onsocial/sdk';
import {
  CheckIcon,
  OsProposalCard,
  OsProposalCardBody,
  OsProposalCardFooter,
  OsProposalCardSep,
  OsProposalCardStrip,
  OsProposalCardStripEnd,
  OsProposalCardStripMain,
  OsSheetAction,
  OsSheetActions,
  ShareIcon,
  osProposalCardActionsClassName,
  osSheetActionExpandedClassName,
  osSheetFloatingPanelCopyClassName,
  osSheetFloatingPanelMetaClassName,
} from '@onsocial/ui';
import {
  guildProposalGrantExpiry,
  guildProposalOutcome,
  guildProposalPresentation,
  guildProposalTallyLabel,
  guildProposalVoteProgress,
  guildViewerVoteLabel,
} from '@/features/guilds/guild-proposal-display';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { StandingIdentity } from '@/components/profile/standing-identity';
import { portfolioPath } from '@/lib/overlay-routes';
import { shareUrl } from '@/lib/share-url';
import {
  formatPostTimestamp,
  formatRelativePostTimestamp,
  resolvePostDate,
} from '@/lib/post-display';
import { displayName } from '@/lib/profile-display';

export interface GuildProposalCardProps {
  proposal: Proposal;
  tally: ProposalTally | null;
  viewerVote?: boolean;
  canVote?: boolean;
  pendingAction?: 'support' | 'oppose' | 'cancel' | 'expire' | null;
  isOwnRequest?: boolean;
  /** Own pending row. Member-led guilds cancel a proposal, not an access request. */
  ownPendingNoun?: 'request' | 'proposal';
  suppressProposer?: boolean;
  showSequence?: boolean;
  supportLabel?: string;
  opposeLabel?: string;
  profiles: Record<
    string,
    { displayName?: string | null; avatarUrl?: string | null } | undefined
  >;
  onSupport?: () => void;
  onOppose?: () => void;
  onCancel?: () => void;
  /** Permissionless finalize once the voting period has elapsed. */
  onExpire?: () => void;
  /** Opens the voter roster drawer. */
  onShowVoters?: () => void;
  /** Whether the voter roster drawer is open for this proposal. */
  votersOpen?: boolean;
  /** Per-proposal share link — omitted on access-gated guilds. */
  shareHref?: string | null;
  /** Deep-linked card highlight (`?proposal=`). */
  focused?: boolean;
}

export function GuildProposalCard({
  proposal,
  tally,
  viewerVote,
  canVote = false,
  pendingAction = null,
  isOwnRequest = false,
  ownPendingNoun = 'request',
  suppressProposer = false,
  showSequence = true,
  supportLabel = 'Support',
  opposeLabel = 'Oppose',
  profiles,
  onSupport,
  onOppose,
  onCancel,
  onExpire,
  onShowVoters,
  votersOpen = false,
  shareHref = null,
  focused = false,
}: GuildProposalCardProps) {
  const presentation = guildProposalPresentation(proposal);
  const grantExpiry = guildProposalGrantExpiry(proposal);
  const outcome = guildProposalOutcome(proposal, presentation);
  const tallyLabel = outcome.isTerminal ? null : guildProposalTallyLabel(tally);
  const voteProgress = guildProposalVoteProgress(proposal, tally);
  // Prefer progress line over strip tally — avoid duplicate vote copy.
  const stripStatusLabel =
    outcome.stripLabel ?? (voteProgress.showProgress ? null : tallyLabel);
  // DAO strip idiom — status + deadline stack at the right end so the left
  // cluster stays `#id · kind · submitted`. Expired cards stamp "Voting
  // closed" as the de-facto status; active cards get the quiet deadline.
  const stripDeadlineLabel =
    !outcome.isTerminal && !voteProgress.isExpired
      ? voteProgress.closesLabel
      : null;
  const stripClosedLabel =
    !outcome.isTerminal && voteProgress.isExpired
      ? voteProgress.closesLabel
      : null;
  const targetAccountId = presentation.targetAccountId;
  const targetProfile = targetAccountId ? profiles[targetAccountId] : undefined;
  const targetDisplayName = targetAccountId
    ? displayName(targetAccountId, targetProfile?.displayName ?? undefined)
    : null;
  const showIdentity = Boolean(targetAccountId && targetDisplayName);
  const bodyLine = showIdentity
    ? (presentation.detail ??
      (presentation.roleLabel
        ? presentation.roleLabel === 'Member'
          ? 'Make regular member'
          : `Promote to ${presentation.roleLabel.toLowerCase()}`
        : presentation.headline))
    : null;
  const proposerAccountId = proposal.proposer?.trim() || null;
  const proposerProfile = proposerAccountId
    ? profiles[proposerAccountId]
    : undefined;
  const proposerDisplayName = proposerAccountId
    ? displayName(proposerAccountId, proposerProfile?.displayName ?? undefined)
    : null;
  // Show the exact @id whenever a display name is standing in for it.
  const proposerNamed = Boolean(proposerProfile?.displayName?.trim());
  const submittedDate = resolvePostDate(proposal.created_at);
  const submittedRelative = formatRelativePostTimestamp(proposal.created_at);
  const submittedTitle = formatPostTimestamp(proposal.created_at);
  const showProposer =
    !suppressProposer && Boolean(proposerAccountId && proposerDisplayName);
  // Past the voting period the chain rejects votes — show the closed
  // state (strip + final count) instead of actions that would fail.
  const votingClosed = !outcome.isTerminal && voteProgress.isExpired;
  // Acknowledge the viewer's vote alongside the quorum readout.
  const progressLabel =
    voteProgress.showProgress && voteProgress.label ? voteProgress.label : null;
  const votedLabel =
    viewerVote === true || viewerVote === false
      ? guildViewerVoteLabel(viewerVote)
      : null;
  const voteRowLabel =
    progressLabel && votedLabel
      ? `${votedLabel} · ${progressLabel}`
      : (progressLabel ?? votedLabel);
  const showFooter =
    outcome.isTerminal ||
    voteProgress.showProgress ||
    viewerVote === true ||
    viewerVote === false ||
    (canVote && !votingClosed) ||
    (votingClosed && Boolean(onExpire)) ||
    Boolean(shareHref) ||
    (isOwnRequest && onCancel);
  // Inline roster toggle — sits on the label line like the DAO card's meta
  // row instead of adding a second votes line. The label already carries the
  // counts, so only the standalone (terminal) form repeats them.
  const showVotersToggle = Boolean(onShowVoters && voteProgress.showProgress);
  const votersButton = (label: string) => (
    <button
      type="button"
      className="guild-proposal-card-voters-toggle"
      aria-haspopup="dialog"
      aria-expanded={votersOpen}
      onClick={onShowVoters}
    >
      {label}
    </button>
  );
  const votersCountLabel = `Votes · ${voteProgress.totalVotes}/${voteProgress.memberPool}`;
  const [shared, setShared] = useState(false);
  const shareText = shareHref
    ? `${
        proposal.sequence_number > 0
          ? `Proposal #${proposal.sequence_number} · `
          : ''
      }${
        targetDisplayName
          ? guildProposalPresentation(proposal, targetDisplayName).headline
          : presentation.headline
      }`
    : null;
  // Share rides the meta line as an inline utility (same pattern as the
  // Votes toggle) — the footer's right side stays decision-only, so the
  // vote pair reads as one unit opposite the meta even on narrow sheets.
  const shareButton = shareHref ? (
    <button
      type="button"
      className={`guild-proposal-card-share${shared ? ' is-done' : ''}`}
      aria-label={shared ? 'Link copied' : 'Share proposal'}
      title={shared ? 'Link copied' : 'Share proposal'}
      onClick={() => {
        void (async () => {
          const url = new URL(shareHref, window.location.origin).toString();
          const result = await shareUrl({
            url,
            title: shareText ?? undefined,
            text: shareText ?? undefined,
          });
          if (result === 'copied' || result === 'shared') {
            setShared(true);
            window.setTimeout(() => setShared(false), 1600);
          }
        })();
      }}
    >
      {shared ? <CheckIcon aria-hidden /> : <ShareIcon aria-hidden />}
    </button>
  ) : null;
  const shareMeta = shareButton ? (
    <>
      {' · '}
      {shareButton}
    </>
  ) : null;

  return (
    <OsProposalCard
      surface="bordered"
      id={`guild-proposal-${proposal.id}`}
      className={`guild-proposal-card guild-proposal-card--${presentation.kindTone}${
        outcome.isTerminal ? ` guild-proposal-card--${outcome.tone}` : ''
      }${focused ? ' guild-proposal-card--focused' : ''}`}
    >
      <OsProposalCardStrip className="guild-proposal-card-strip">
        <OsProposalCardStripMain>
          {showSequence && proposal.sequence_number > 0 ? (
            <>
              <span className="guild-proposal-card-seq">
                #{proposal.sequence_number}
              </span>
              <OsProposalCardSep />
            </>
          ) : null}
          <span className="guild-proposal-card-kind">{presentation.kind}</span>
          {submittedRelative ? (
            <>
              <OsProposalCardSep />
              <time
                className="guild-proposal-card-time"
                dateTime={submittedDate?.toISOString()}
                title={submittedTitle}
              >
                {submittedRelative}
              </time>
            </>
          ) : null}
        </OsProposalCardStripMain>
        {stripStatusLabel || stripClosedLabel || stripDeadlineLabel ? (
          <OsProposalCardStripEnd className="guild-proposal-card-strip-end">
            {stripStatusLabel ? (
              <span
                className={`guild-proposal-card-tally${
                  outcome.stripLabel
                    ? ` guild-proposal-card-status guild-proposal-card-status--${outcome.tone}`
                    : ''
                }`}
              >
                {stripStatusLabel}
              </span>
            ) : stripClosedLabel ? (
              <span
                className="guild-proposal-card-tally guild-proposal-card-status"
                title={voteProgress.closesTitle ?? undefined}
              >
                {stripClosedLabel}
              </span>
            ) : null}
            {stripDeadlineLabel ? (
              <span
                className="guild-proposal-card-closes"
                title={voteProgress.closesTitle ?? undefined}
              >
                {stripDeadlineLabel}
              </span>
            ) : null}
          </OsProposalCardStripEnd>
        ) : null}
      </OsProposalCardStrip>

      <OsProposalCardBody className="guild-proposal-card-body">
        <div className="guild-proposal-card-main">
          {showIdentity ? (
            <Link
              href={portfolioPath(targetAccountId!)}
              className="guild-proposal-card-identity"
              aria-label={`View ${targetDisplayName}'s profile`}
              scroll={false}
            >
              <StandingIdentity
                accountId={targetAccountId!}
                profileName={targetProfile?.displayName}
                avatarUrl={targetProfile?.avatarUrl}
                size="lg"
                shellLoading={!targetProfile}
                avatarClassName="guild-proposal-card-avatar"
                nameTrailing={
                  presentation.roleLabel ? (
                    <span className="guild-proposal-card-role-pill">
                      {presentation.roleLabel}
                    </span>
                  ) : null
                }
              >
                {bodyLine ? (
                  <p className="guild-proposal-card-action">{bodyLine}</p>
                ) : null}
              </StandingIdentity>
            </Link>
          ) : (
            <p className="guild-proposal-card-headline">
              {presentation.headline}
            </p>
          )}
        </div>

        {grantExpiry ? (
          <p className="guild-proposal-card-action">
            <time dateTime={grantExpiry.dateTime}>{grantExpiry.label}</time>
          </p>
        ) : null}

        {showProposer ? (
          <Link
            href={portfolioPath(proposerAccountId!)}
            className="guild-proposal-card-proposer"
            scroll={false}
          >
            <AccountAvatar
              accountId={proposerAccountId}
              src={proposerProfile?.avatarUrl ?? null}
              fallbackInitial={proposerDisplayName!}
              shellLoading={!proposerProfile}
              size="sm"
              className="guild-proposal-card-proposer-avatar"
            />
            <span className="guild-proposal-card-proposer-by">by</span>
            <span className="guild-proposal-card-proposer-name">
              {proposerDisplayName}
            </span>
            {proposerNamed ? (
              <span className="guild-proposal-card-proposer-handle">
                @{proposerAccountId}
              </span>
            ) : null}
          </Link>
        ) : null}
      </OsProposalCardBody>

      {showFooter ? (
        <OsProposalCardFooter className="guild-proposal-card-footer">
          {voteProgress.showProgress ? (
            <div className="guild-proposal-card-progress">
              <div
                className="guild-proposal-card-progress-track"
                role="img"
                aria-label={voteProgress.ariaLabel}
              >
                <span
                  className="guild-proposal-card-progress-support"
                  style={{ width: `${voteProgress.supportPoolPercent}%` }}
                />
                <span
                  className="guild-proposal-card-progress-oppose"
                  style={{ width: `${voteProgress.opposePoolPercent}%` }}
                />
                {voteProgress.quorumVotesRequired > 0 &&
                voteProgress.quorumMarkerPercent < 100 ? (
                  <span
                    className="guild-proposal-card-progress-quorum"
                    style={{ left: `${voteProgress.quorumMarkerPercent}%` }}
                    aria-hidden="true"
                  />
                ) : null}
              </div>
            </div>
          ) : null}

          {outcome.isTerminal ? (
            <div className="guild-proposal-card-outcome-row">
              <p className={osSheetFloatingPanelCopyClassName}>
                {outcome.tone === 'approved' && presentation.roleLabel ? (
                  <>
                    <strong>{presentation.roleLabel}</strong> role applied.
                  </>
                ) : (
                  outcome.footerLabel
                )}
                {showVotersToggle ? (
                  <>
                    {' · '}
                    {votersButton(votersCountLabel)}
                  </>
                ) : null}
                {shareMeta}
              </p>
            </div>
          ) : isOwnRequest && onCancel ? (
            <>
              <p className={osSheetFloatingPanelCopyClassName}>
                {ownPendingNoun === 'proposal'
                  ? 'Proposal pending'
                  : 'Request pending'}
                <span className={osSheetFloatingPanelMetaClassName}>
                  {' '}
                  · waiting for members to vote
                </span>
              </p>
              {pendingAction === 'cancel' ? (
                <p className={osSheetFloatingPanelMetaClassName}>Canceling…</p>
              ) : null}
              <OsSheetActions
                layout="row-compact"
                tone="frosted-primary"
                borderless
                className={osProposalCardActionsClassName}
              >
                <OsSheetAction
                  type="button"
                  variant="danger"
                  ready={pendingAction !== 'cancel'}
                  disabled={pendingAction === 'cancel'}
                  onClick={onCancel}
                >
                  {ownPendingNoun === 'proposal'
                    ? 'Cancel proposal'
                    : 'Cancel request'}
                </OsSheetAction>
              </OsSheetActions>
            </>
          ) : (
            <>
              <div className="guild-proposal-card-vote-row">
                {voteRowLabel ? (
                  <p className="guild-proposal-card-progress-label">
                    {voteRowLabel}
                    {showVotersToggle ? (
                      <>
                        {' · '}
                        {votersButton('Votes')}
                      </>
                    ) : null}
                    {shareMeta}
                  </p>
                ) : showVotersToggle || shareMeta ? (
                  <p className="guild-proposal-card-progress-label">
                    {showVotersToggle ? votersButton(votersCountLabel) : null}
                    {shareMeta}
                  </p>
                ) : (
                  <span className="guild-proposal-card-vote-spacer" />
                )}
                {(votingClosed && onExpire) ||
                (viewerVote !== true &&
                  viewerVote !== false &&
                  canVote &&
                  !votingClosed) ? (
                  <div className="guild-proposal-card-vote-end">
                    {votingClosed && onExpire ? (
                      <OsSheetActions
                        layout="row-compact"
                        tone="frosted-primary"
                        borderless
                        className={osProposalCardActionsClassName}
                      >
                        <OsSheetAction
                          type="button"
                          variant="primary"
                          ready
                          pending={pendingAction === 'expire'}
                          pendingLabel="Resolving…"
                          disabled={pendingAction === 'expire'}
                          onClick={onExpire}
                        >
                          Resolve
                        </OsSheetAction>
                      </OsSheetActions>
                    ) : null}
                    {viewerVote === true ||
                    viewerVote === false ? null : canVote && !votingClosed ? (
                      <OsSheetActions
                        layout="row-compact"
                        tone="frosted-primary"
                        borderless
                        className={osProposalCardActionsClassName}
                      >
                        {!pendingAction ? (
                          <>
                            <OsSheetAction
                              type="button"
                              variant="danger"
                              ready
                              onClick={onOppose}
                            >
                              {opposeLabel}
                            </OsSheetAction>
                            <OsSheetAction
                              type="button"
                              variant="primary"
                              ready
                              onClick={onSupport}
                            >
                              {supportLabel}
                            </OsSheetAction>
                          </>
                        ) : pendingAction === 'support' ? (
                          <OsSheetAction
                            type="button"
                            variant="primary"
                            ready
                            pending
                            pendingLabel="Voting…"
                            disabled
                            className={osSheetActionExpandedClassName}
                            onClick={onSupport}
                          >
                            {supportLabel}
                          </OsSheetAction>
                        ) : (
                          <OsSheetAction
                            type="button"
                            variant="danger"
                            pending
                            pendingLabel="Voting…"
                            disabled
                            className={osSheetActionExpandedClassName}
                            onClick={onOppose}
                          >
                            {opposeLabel}
                          </OsSheetAction>
                        )}
                      </OsSheetActions>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </>
          )}
        </OsProposalCardFooter>
      ) : null}
    </OsProposalCard>
  );
}
