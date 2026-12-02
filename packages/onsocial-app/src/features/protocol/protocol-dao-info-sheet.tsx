'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Divider,
  OsSheetAction,
  OsSheetActions,
  OsSheetFooter,
  SheetFactCopy,
  SheetFactRow,
  SheetFactSection,
} from '@onsocial/ui';
import { useMatchingDaoFaceEligibility } from '@/contexts/dao-face-eligibility-context';
import { DaoOrgHugSheet } from '@/features/protocol/dao-org-hug-sheet';
import { daoRoleGroupMembers } from '@/features/protocol/protocol-dao-role-kind';
import {
  getProtocolDaoConfig,
  getProtocolGovernanceEligibility,
  viewerCanProposeOnDao,
  type ProtocolGovernanceEligibility,
} from '@/features/protocol/protocol-eligibility';
import { proposalPeriodNsToDays } from '@/features/protocol/protocol-policy';
import {
  buildVoteQuorumNameLabel,
  resolveCouncilVotePoolSize,
} from '@/features/protocol/protocol-policy-presets';
import type { ProtocolDaoPolicy } from '@/features/protocol/types';
import { ACTIVE_NEAR_EXPLORER_URL } from '@/lib/app-config';
import { yoctoToNear } from '@/lib/app-near-rpc';
import { formatNearCompact } from '@/lib/format-near-balance';
import { formatSocialCompact } from '@/lib/format-social-balance';
import { formatDaoRoleLabel } from '@/lib/page-drawer-meta';

/** Approval threshold — percent only (no redundant fraction). */
export function formatDaoVotePolicySummary(
  policy: ProtocolDaoPolicy | null
): string {
  const threshold = policy?.default_vote_policy?.threshold;
  if (!Array.isArray(threshold) || threshold.length < 2) return 'Unknown';
  const [num, den] = threshold;
  if (
    !Number.isInteger(num) ||
    !Number.isInteger(den) ||
    den <= 0 ||
    num <= 0
  ) {
    return 'Unknown';
  }
  const pct = Math.round((num / den) * 100);
  return `${pct}%`;
}

/** Quorum — reuse Settings labels (None / At least N). */
export function formatDaoInfoQuorumLabel(
  policy: ProtocolDaoPolicy | null
): string {
  const raw = policy?.default_vote_policy?.quorum?.trim() || '0';
  const weightKind = policy?.default_vote_policy?.weight_kind ?? 'RoleWeight';
  if (weightKind === 'RoleWeight' && /^\d+$/.test(raw)) {
    const quorum = Number(raw);
    if (Number.isInteger(quorum) && quorum >= 0) {
      return buildVoteQuorumNameLabel(
        quorum,
        resolveCouncilVotePoolSize(policy)
      );
    }
  }
  if (/^\d+$/.test(raw) && raw !== '0') {
    return formatSocialCompact(raw);
  }
  return raw === '0' ? 'None' : raw;
}

/** Guardian/Council size — for Roles meta, not mashed into Quorum. */
export function resolveDaoCouncilNote(
  policy: ProtocolDaoPolicy | null
): string | null {
  for (const roleId of ['guardians', 'council'] as const) {
    const role = policy?.roles?.find(
      (entry) => entry.name?.trim().toLowerCase() === roleId
    );
    const group = role ? daoRoleGroupMembers(role) : [];
    if (group.length > 0) {
      return `${formatDaoRoleLabel(roleId)} · ${group.length}`;
    }
  }
  return null;
}

export function formatDaoInfoRoleList(
  roleNames: readonly string[]
): string | null {
  const labels = roleNames
    .map((name) => formatDaoRoleLabel(name) || name.trim())
    .filter(Boolean);
  return labels.length > 0 ? labels.join(' · ') : null;
}

/** Match Manage: Stake SOCIAL only when this DAO has a SOCIAL Member stake path. */
export function shouldShowDaoInfoStake(
  eligibility: ProtocolGovernanceEligibility | null
): boolean {
  return Boolean(eligibility?.hasStakeProposePath);
}

/**
 * DAO policy snapshot — same hug family as Members / Treasury.
 * Rules + who you are — not a second treasury sheet.
 */
export function ProtocolDaoInfoSheet({
  open,
  onClose,
  onClosed,
  daoAccountId,
  accountId,
  daoPolicy,
  factsReady = true,
  onOpenStake,
  onOpenSettings,
}: {
  open: boolean;
  onClose: () => void;
  onClosed?: () => void;
  daoAccountId: string | null;
  accountId: string | null;
  daoPolicy: ProtocolDaoPolicy | null;
  /** False while the proposals drawer is still waiting on DAO config or policy. */
  factsReady?: boolean;
  onOpenStake: () => void;
  onOpenSettings: () => void;
}) {
  const face = useMatchingDaoFaceEligibility(daoAccountId);
  const [loadState, setLoadState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');
  const [configName, setConfigName] = useState('');
  const [configPurpose, setConfigPurpose] = useState('');
  const [fetchedEligibility, setFetchedEligibility] =
    useState<ProtocolGovernanceEligibility | null>(null);

  useEffect(() => {
    if (!open || !daoAccountId) return;

    let cancelled = false;
    void (async () => {
      setLoadState('loading');
      try {
        const [config, nextEligibility] = await Promise.all([
          getProtocolDaoConfig(daoAccountId),
          face || !accountId
            ? Promise.resolve(null)
            : getProtocolGovernanceEligibility(accountId, daoAccountId).catch(
                () => null
              ),
        ]);
        if (cancelled) return;
        setConfigName(config?.name?.trim() || '');
        setConfigPurpose(config?.purpose?.trim() || '');
        setFetchedEligibility(nextEligibility);
        setLoadState('ready');
      } catch {
        if (cancelled) return;
        setLoadState('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accountId, daoAccountId, face, open]);

  const eligibility = face?.eligibility ?? fetchedEligibility;

  const roleList = useMemo(() => {
    const names =
      daoPolicy?.roles
        ?.map((role) => role.name?.trim())
        .filter((name): name is string => Boolean(name)) ?? [];
    return formatDaoInfoRoleList(names);
  }, [daoPolicy]);

  const bondNear = daoPolicy?.proposal_bond
    ? yoctoToNear(daoPolicy.proposal_bond)
    : null;
  const periodDays = proposalPeriodNsToDays(daoPolicy?.proposal_period);
  const quorumLabel = formatDaoInfoQuorumLabel(daoPolicy);
  const voteSummary = formatDaoVotePolicySummary(daoPolicy);
  const explorerHref = daoAccountId
    ? `${ACTIVE_NEAR_EXPLORER_URL}/address/${daoAccountId}`
    : null;

  const canPropose = viewerCanProposeOnDao(eligibility);
  const positionValue = eligibility
    ? canPropose
      ? 'Can propose'
      : eligibility.hasStakeProposePath
        ? `Need ${formatSocialCompact(eligibility.remainingToThreshold)} more SOCIAL`
        : eligibility.foreignStakeTokenLabel
          ? `Need ${eligibility.foreignStakeTokenLabel} stake`
          : 'Not on a proposing role'
    : null;

  // Stake/wallet detail only when this DAO has a SOCIAL Member propose path.
  const positionDetail =
    eligibility && eligibility.hasStakeProposePath
      ? `Delegated ${formatSocialCompact(eligibility.delegatedWeight)} · wallet ${formatSocialCompact(eligibility.walletBalance)} SOCIAL · ${formatNearCompact(eligibility.nearBalance)} NEAR`
      : null;

  const infoLoading =
    !factsReady || loadState === 'idle' || loadState === 'loading';
  const showFacts =
    !infoLoading &&
    daoPolicy != null &&
    (loadState === 'ready' || loadState === 'error');
  const showStake = shouldShowDaoInfoStake(eligibility);
  const showSettings = Boolean(eligibility && canPropose);

  if (!daoAccountId) return null;

  const footer = (
    <OsSheetFooter>
      <OsSheetActions layout="row" tone="frosted-primary" borderless>
        {showSettings ? (
          <OsSheetAction
            type="button"
            variant="ghost"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
          >
            Settings
          </OsSheetAction>
        ) : null}
        {showStake ? (
          <OsSheetAction
            type="button"
            variant="ghost"
            onClick={() => {
              onClose();
              onOpenStake();
            }}
          >
            Stake
          </OsSheetAction>
        ) : null}
        {explorerHref ? (
          <OsSheetAction
            type="button"
            variant="ghost"
            onClick={() => {
              window.open(explorerHref, '_blank', 'noopener,noreferrer');
            }}
          >
            Explorer
          </OsSheetAction>
        ) : null}
      </OsSheetActions>
    </OsSheetFooter>
  );

  return (
    <DaoOrgHugSheet
      open={open}
      onClose={onClose}
      onClosed={onClosed}
      daoAccountId={daoAccountId}
      title="Info"
      subtitle={configName || daoAccountId}
      closeAriaLabel="Close DAO info"
      contentClassName="dao-info-sheet os-sheet-facts"
      footer={footer}
    >
      <p className="dao-info-lead">On-chain policy for this DAO.</p>

      {infoLoading ? <p className="dao-info-empty">Loading DAO info…</p> : null}

      {!infoLoading && !showFacts ? (
        <p className="dao-info-empty">DAO info is unavailable right now.</p>
      ) : null}

      {showFacts && configPurpose ? (
        <>
          <SheetFactSection title="Purpose">
            <SheetFactCopy>{configPurpose}</SheetFactCopy>
          </SheetFactSection>
          <Divider variant="detail" />
        </>
      ) : null}

      {showFacts ? (
        <SheetFactSection title="Policy">
          <SheetFactRow
            label="Bond"
            value={bondNear ? `${bondNear} NEAR` : '—'}
          />
          <SheetFactRow
            label="Period"
            value={periodDays ? `${periodDays}d` : '—'}
          />
          <SheetFactRow label="Approval" value={voteSummary} />
          <SheetFactRow label="Quorum" value={quorumLabel} />
          {roleList ? <SheetFactRow label="Roles" value={roleList} /> : null}
        </SheetFactSection>
      ) : null}

      {showFacts && positionValue ? (
        <>
          <Divider variant="detail" />
          <SheetFactSection title="Your position">
            <p className="dao-info-position-lead">{positionValue}</p>
            {positionDetail ? (
              <SheetFactCopy>{positionDetail}</SheetFactCopy>
            ) : null}
          </SheetFactSection>
        </>
      ) : !accountId ? (
        <p className="dao-info-empty">
          Connect a wallet to see your position.
        </p>
      ) : null}
    </DaoOrgHugSheet>
  );
}
