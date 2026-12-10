'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import {
  AmountField,
  ChoiceDrawerField,
  osFieldBorderedClassName,
  type ChoiceOption,
} from '@onsocial/ui';
import type { CommerceSheetFooterState } from '@/features/scarces/commerce-sheet-footer';
import type { ProtocolProposalPayload } from '@/features/protocol/protocol-create';
import { findProtocolRole } from '@/features/protocol/protocol-create';
import { ProtocolComposeChangeTypeRow } from '@/features/protocol/protocol-compose-change-type-row';
import { useMatchingDaoFaceEligibility } from '@/contexts/dao-face-eligibility-context';
import {
  getProtocolGovernanceEligibility,
  viewerCanProposeOnDao,
  type ProtocolGovernanceEligibility,
} from '@/features/protocol/protocol-eligibility';
import {
  PROTOCOL_ADD_ROLE_ACCESS_OPTIONS,
  PROTOCOL_POLICY_ACTION_OPTIONS,
  buildProtocolPolicyPayload,
  daysToProposalPeriodNs,
  getAddRoleAccessBlockReason,
  getEditableProtocolPolicyRoleOptions,
  getRemovableProtocolPolicyRoleOptions,
  proposalPeriodNsToDays,
  protocolPolicyActionLabel,
  type ProtocolAddRoleAccessMode,
  type ProtocolPolicyActionId,
} from '@/features/protocol/protocol-policy';
import {
  protocolSettingsComposeKindHint,
  protocolSettingsWhisper,
} from '@/features/protocol/protocol-settings-compose';
import {
  ProtocolPolicyDescriptionField,
  protocolPolicyDescriptionReady,
} from '@/features/protocol/protocol-compose-description-field';
import { ProtocolPermissionToggles } from '@/features/protocol/protocol-permission-toggles';
import { normalizeBoundedNote } from '@/lib/bounded-note-field';
import {
  PROTOCOL_ACTIONS_ONLY_PERMISSIONS,
  PROTOCOL_ALL_PUBLIC_PERMISSIONS,
  PROTOCOL_PROPOSE_ALL_PERMISSIONS,
  PROTOCOL_VOTE_THRESHOLD_PRESETS,
  buildProtocolQuorumPresetOptions,
  formatProtocolPermissionPresetLabel,
  formatVoteQuorumOptionLabel,
  formatVoteThresholdOptionLabel,
  matchProtocolPermissionPreset,
  protocolPermissionSetsEqual,
  protocolRoleEditablePermissionBaseline,
  readDefaultVotePolicyQuorum,
  readDefaultVotePolicyThreshold,
  resolveCouncilVotePoolSize,
  resolveProtocolVoteThresholdPreset,
  resolveSelectableVoteQuorum,
  resolveVoteQuorumRisk,
  resolveVoteThresholdPresetId,
  votePolicyRulesChanged,
  type ProtocolVoteThresholdPresetId,
} from '@/features/protocol/protocol-policy-presets';
import {
  getProtocolPolicyActionBlockReason,
  viewerHasPolicyActionPermission,
} from '@/features/protocol/protocol-propose-gate';
import { DaoProposeConfirmSheet } from '@/features/protocol/dao-propose-confirm-sheet';
import { ProtocolTaskSheet } from '@/features/protocol/protocol-task-sheet';
import type { ProtocolDaoPolicy } from '@/features/protocol/types';
import { nearToYocto, yoctoToNear } from '@/lib/app-near-rpc';
import { formatSocialCompact } from '@/lib/format-social-balance';
import {
  PROTOCOL_CONFIRM_Z,
  PROTOCOL_NESTED_CHOICE_Z,
} from '@/features/protocol/protocol-sheet-z';

/** Same input depth as storage / commerce NEAR amount fields. */
const PROTOCOL_BOND_NEAR_INPUT_DECIMALS = 5;

function tryNearToYocto(value: string): string | null {
  try {
    const trimmed = value.trim();
    if (!trimmed) return null;
    return nearToYocto(trimmed);
  } catch {
    return null;
  }
}

function tryPeriodNs(value: string): string | null {
  try {
    const trimmed = value.trim();
    if (!trimmed) return null;
    return daysToProposalPeriodNs(trimmed);
  } catch {
    return null;
  }
}

/** Policy-backed field seed for a Settings open — pure so soft feed churn can stay out of loadState. */
export function seedProtocolSettingsPolicyFields(
  daoPolicy: ProtocolDaoPolicy | null
): {
  voteThresholdPresetId: ProtocolVoteThresholdPresetId;
  voteQuorum: string;
  bondNear: string;
  periodDays: string;
} {
  const threshold = readDefaultVotePolicyThreshold(
    daoPolicy?.default_vote_policy
  );
  const voteThresholdPresetId =
    resolveVoteThresholdPresetId(threshold) ?? 'pct_50';
  const nextThreshold =
    resolveProtocolVoteThresholdPreset(voteThresholdPresetId)?.threshold ??
    threshold;
  const quorum = readDefaultVotePolicyQuorum(daoPolicy?.default_vote_policy);
  return {
    voteThresholdPresetId,
    voteQuorum: resolveSelectableVoteQuorum(
      quorum,
      resolveCouncilVotePoolSize(daoPolicy),
      nextThreshold
    ),
    bondNear: daoPolicy?.proposal_bond
      ? yoctoToNear(daoPolicy.proposal_bond)
      : '',
    periodDays: proposalPeriodNsToDays(daoPolicy?.proposal_period),
  };
}

export function ProtocolSettingsSheet({
  open,
  onClose,
  onClosed,
  daoAccountId,
  accountId,
  daoPolicy,
  factsReady = true,
  pending,
  initialAction = 'update_vote_policy',
  onSubmit,
  onOpenStake,
  onChangeAction,
}: {
  open: boolean;
  onClose: () => void;
  onClosed?: () => void;
  daoAccountId: string | null;
  accountId: string | null;
  daoPolicy: ProtocolDaoPolicy | null;
  /** False while DAO policy / face facts are still loading. */
  factsReady?: boolean;
  pending: boolean;
  initialAction?: ProtocolPolicyActionId;
  onSubmit: (payload: ProtocolProposalPayload) => void;
  onOpenStake: () => void;
  /** Optional — reopen the settings action picker. */
  onChangeAction?: () => void;
}) {
  const formId = useId();
  const face = useMatchingDaoFaceEligibility(daoAccountId);
  const [actionId, setActionId] =
    useState<ProtocolPolicyActionId>(initialAction);
  const [description, setDescription] = useState('');
  const [bondNear, setBondNear] = useState('');
  const [periodDays, setPeriodDays] = useState('');
  const [baselineBondNear, setBaselineBondNear] = useState('');
  const [baselinePeriodDays, setBaselinePeriodDays] = useState('');
  const [voteThresholdPresetId, setVoteThresholdPresetId] =
    useState<ProtocolVoteThresholdPresetId>('pct_50');
  const [voteQuorum, setVoteQuorum] = useState('0');
  const [newRoleName, setNewRoleName] = useState('');
  const [addRoleAccessMode, setAddRoleAccessMode] =
    useState<ProtocolAddRoleAccessMode>('full_access');
  const [addRolePermissions, setAddRolePermissions] = useState<string[]>([
    'call:AddProposal',
  ]);
  const [removeRoleId, setRemoveRoleId] = useState('');
  /** Seeded preview is not enough — user must pick before Propose is ready. */
  const [removeRoleTouched, setRemoveRoleTouched] = useState(false);
  const [permissionsRoleId, setPermissionsRoleId] = useState('');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [fetchedEligibility, setFetchedEligibility] =
    useState<ProtocolGovernanceEligibility | null>(null);
  const eligibility = face?.eligibility ?? fetchedEligibility;
  const [loadState, setLoadState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');
  const [formError, setFormError] = useState<string | null>(null);
  const [proposeConfirmOpen, setProposeConfirmOpen] = useState(false);
  const [pendingPayload, setPendingPayload] =
    useState<ProtocolProposalPayload | null>(null);

  const editableRoles = useMemo(
    () => getEditableProtocolPolicyRoleOptions(daoPolicy),
    [daoPolicy]
  );
  const removableRoles = useMemo(
    () => getRemovableProtocolPolicyRoleOptions(daoPolicy),
    [daoPolicy]
  );
  const availableActions = useMemo(() => {
    if (!accountId || loadState !== 'ready') {
      return PROTOCOL_POLICY_ACTION_OPTIONS;
    }
    return PROTOCOL_POLICY_ACTION_OPTIONS.filter((option) =>
      viewerHasPolicyActionPermission(daoPolicy, accountId, option.id)
    );
  }, [accountId, loadState, daoPolicy]);

  const hasActionPermission = useMemo(
    () => viewerHasPolicyActionPermission(daoPolicy, accountId, actionId),
    [daoPolicy, accountId, actionId]
  );

  const councilVotePoolSize = useMemo(
    () => resolveCouncilVotePoolSize(daoPolicy),
    [daoPolicy]
  );
  const usesRoleWeightVotePolicy =
    (daoPolicy?.default_vote_policy?.weight_kind ?? 'RoleWeight') ===
    'RoleWeight';
  const currentVoteThreshold = useMemo(
    () => readDefaultVotePolicyThreshold(daoPolicy?.default_vote_policy),
    [daoPolicy?.default_vote_policy]
  );
  const currentVoteQuorum = useMemo(
    () => readDefaultVotePolicyQuorum(daoPolicy?.default_vote_policy),
    [daoPolicy?.default_vote_policy]
  );
  const nextVoteThreshold = useMemo(
    () =>
      resolveProtocolVoteThresholdPreset(voteThresholdPresetId)?.threshold ??
      null,
    [voteThresholdPresetId]
  );
  const currentThresholdPresetId = useMemo(
    () => resolveVoteThresholdPresetId(currentVoteThreshold),
    [currentVoteThreshold]
  );
  const votePolicyChanged = useMemo(
    () =>
      votePolicyRulesChanged({
        currentThreshold: currentVoteThreshold,
        nextThreshold: nextVoteThreshold,
        currentQuorum: currentVoteQuorum,
        nextQuorum: voteQuorum,
      }),
    [currentVoteQuorum, currentVoteThreshold, nextVoteThreshold, voteQuorum]
  );
  const selectedVoteQuorumRisk = useMemo(
    () => resolveVoteQuorumRisk(voteQuorum, councilVotePoolSize),
    [councilVotePoolSize, voteQuorum]
  );
  const voteQuorumOptions = useMemo(
    () =>
      buildProtocolQuorumPresetOptions(
        councilVotePoolSize,
        nextVoteThreshold ?? currentVoteThreshold,
        voteQuorum
      ),
    [councilVotePoolSize, currentVoteThreshold, nextVoteThreshold, voteQuorum]
  );

  const permissionsRole = useMemo(
    () => findProtocolRole(daoPolicy, permissionsRoleId),
    [daoPolicy, permissionsRoleId]
  );
  const permissionsBaseline = useMemo(
    () => protocolRoleEditablePermissionBaseline(permissionsRole),
    [permissionsRole]
  );
  const permissionsChanged = useMemo(
    () => !protocolPermissionSetsEqual(permissions, permissionsBaseline),
    [permissions, permissionsBaseline]
  );
  const matchesPermissionsBaseline = !permissionsChanged;
  const matchesProposeAll = protocolPermissionSetsEqual(
    permissions,
    PROTOCOL_PROPOSE_ALL_PERMISSIONS
  );
  const matchesAllPublic = protocolPermissionSetsEqual(
    permissions,
    PROTOCOL_ALL_PUBLIC_PERMISSIONS
  );
  const matchesActionsOnly = protocolPermissionSetsEqual(
    permissions,
    PROTOCOL_ACTIONS_ONLY_PERMISSIONS
  );
  const baselinePermissionPresetLabel = formatProtocolPermissionPresetLabel(
    matchProtocolPermissionPreset(permissionsRole?.permissions)
  );

  const nextBondYocto = tryNearToYocto(bondNear);
  const baselineBondYocto = tryNearToYocto(baselineBondNear);
  const nextPeriodNs = tryPeriodNs(periodDays);
  const baselinePeriodNs = tryPeriodNs(baselinePeriodDays);
  const bondChanged =
    nextBondYocto != null &&
    baselineBondYocto != null &&
    nextBondYocto !== baselineBondYocto;
  const periodChanged =
    nextPeriodNs != null &&
    baselinePeriodNs != null &&
    nextPeriodNs !== baselinePeriodNs;
  const parametersChanged = bondChanged || periodChanged;

  const noChangesYet = useMemo(() => {
    switch (actionId) {
      case 'update_parameters':
        return !parametersChanged;
      case 'update_vote_policy':
        return !votePolicyChanged;
      case 'update_permissions':
        return !permissionsChanged;
      case 'add_role':
        return !newRoleName.trim();
      case 'remove_role':
        return !removeRoleTouched || !removeRoleId.trim();
      case 'update_config':
        // Not in Settings picker — Edit profile owns ChangeConfig.
        return true;
      default:
        return false;
    }
  }, [
    actionId,
    parametersChanged,
    votePolicyChanged,
    permissionsChanged,
    newRoleName,
    removeRoleId,
    removeRoleTouched,
  ]);

  const composeBondLabel = baselineBondNear.trim()
    ? `${baselineBondNear.trim()} NEAR`
    : null;

  useEffect(() => {
    if (!open) {
      setActionId(initialAction);
      setDescription('');
      setBondNear('');
      setPeriodDays('');
      setBaselineBondNear('');
      setBaselinePeriodDays('');
      setVoteThresholdPresetId('pct_50');
      setVoteQuorum('0');
      setNewRoleName('');
      setAddRoleAccessMode('full_access');
      setAddRolePermissions(['call:AddProposal']);
      setRemoveRoleId('');
      setRemoveRoleTouched(false);
      setPermissionsRoleId('');
      setPermissions([]);
      setFetchedEligibility(null);
      setLoadState('idle');
      setFormError(null);
      setProposeConfirmOpen(false);
      setPendingPayload(null);
      return;
    }

    setActionId(initialAction);
    setRemoveRoleTouched(false);
    setFormError(null);

    // Seed from the open-commit policy snapshot. Soft feed must not remount
    // this form — `daoPolicy` stays out of deps (Create sheet pattern).
    const seeded = seedProtocolSettingsPolicyFields(daoPolicy);
    setVoteThresholdPresetId(seeded.voteThresholdPresetId);
    setVoteQuorum(seeded.voteQuorum);
    setBondNear(seeded.bondNear);
    setPeriodDays(seeded.periodDays);
    setBaselineBondNear(seeded.bondNear);
    setBaselinePeriodDays(seeded.periodDays);

    if (!daoAccountId) {
      setLoadState('ready');
      return;
    }

    // Face eligibility already known — stay ready (no blank flash).
    const faceReady = Boolean(
      face && !(face.isLoading && !face.eligibility)
    );
    if (faceReady) {
      setFetchedEligibility(face?.eligibility ?? null);
      setLoadState('ready');
    } else if (!accountId) {
      setFetchedEligibility(null);
      setLoadState('ready');
    } else {
      setLoadState('loading');
    }

    if (face || !accountId) {
      return;
    }

    let cancelled = false;
    void getProtocolGovernanceEligibility(accountId, daoAccountId)
      .then((nextEligibility) => {
        if (cancelled) return;
        setFetchedEligibility(nextEligibility);
        setLoadState('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setFetchedEligibility(null);
        setLoadState('error');
      });
    return () => {
      cancelled = true;
    };
    // Face + daoPolicy are open-commit snapshots — soft refresh must not remount.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-commit snapshots
  }, [open, daoAccountId, accountId, initialAction]);

  // Action is chosen in ProtocolSettingsActionSheet — only fall back if the
  // selected action is no longer permissioned for this viewer.
  useEffect(() => {
    if (!open || availableActions.length === 0) return;
    setActionId((current) =>
      availableActions.some((option) => option.id === current)
        ? current
        : availableActions[0]!.id
    );
  }, [open, availableActions]);

  useEffect(() => {
    if (!open) return;
    setRemoveRoleId((current) =>
      current && removableRoles.includes(current)
        ? current
        : (removableRoles[0] ?? '')
    );
    setPermissionsRoleId((current) =>
      current && editableRoles.includes(current)
        ? current
        : (editableRoles[0] ?? '')
    );
  }, [open, removableRoles, editableRoles]);

  useEffect(() => {
    if (!open || !permissionsRoleId) return;
    const role = findProtocolRole(daoPolicy, permissionsRoleId);
    setPermissions(protocolRoleEditablePermissionBaseline(role));
  }, [open, permissionsRoleId, daoPolicy]);

  useEffect(() => {
    if (!open || actionId !== 'update_vote_policy') return;
    setVoteQuorum((current) =>
      resolveSelectableVoteQuorum(
        current,
        councilVotePoolSize,
        nextVoteThreshold ?? currentVoteThreshold
      )
    );
  }, [
    open,
    actionId,
    councilVotePoolSize,
    nextVoteThreshold,
    currentVoteThreshold,
  ]);

  const eligibilityLoading =
    loadState === 'loading' || Boolean(face?.isLoading && !eligibility);
  const needsStake =
    !eligibilityLoading &&
    eligibility != null &&
    eligibility.hasStakeProposePath &&
    !viewerCanProposeOnDao(eligibility);
  const needsForeignStake =
    !eligibilityLoading &&
    eligibility != null &&
    Boolean(eligibility.foreignStakeTokenLabel) &&
    !viewerCanProposeOnDao(eligibility);
  const shortfall =
    eligibility && BigInt(eligibility.remainingToThreshold) > 0n
      ? formatSocialCompact(eligibility.remainingToThreshold)
      : null;
  const settingsReady =
    factsReady && daoPolicy != null && loadState === 'ready';
  const permissionBlock =
    settingsReady && accountId && !hasActionPermission
      ? getProtocolPolicyActionBlockReason(actionId)
      : null;
  const addRoleBlock =
    actionId === 'add_role'
      ? getAddRoleAccessBlockReason(daoPolicy, addRoleAccessMode)
      : '';

  const parametersBondInvalid =
    actionId === 'update_parameters' &&
    bondChanged &&
    (nextBondYocto == null || BigInt(nextBondYocto) <= 0n);
  const descriptionReady = protocolPolicyDescriptionReady(description);

  const formReady =
    settingsReady &&
    Boolean(accountId) &&
    hasActionPermission &&
    !addRoleBlock &&
    !parametersBondInvalid &&
    descriptionReady &&
    !noChangesYet;

  const footerState = useMemo((): CommerceSheetFooterState | null => {
    if (!open) return null;
    return {
      visible: true,
      primaryLabel: 'Propose',
      primaryPendingLabel: 'Submitting…',
      canSubmit: !pending && formReady,
      pending,
      disabled:
        pending ||
        !settingsReady ||
        !accountId ||
        !hasActionPermission ||
        Boolean(addRoleBlock) ||
        parametersBondInvalid ||
        !descriptionReady ||
        noChangesYet,
      primaryType: 'submit',
    };
  }, [
    open,
    pending,
    formReady,
    settingsReady,
    accountId,
    hasActionPermission,
    addRoleBlock,
    parametersBondInvalid,
    descriptionReady,
    noChangesYet,
  ]);

  return (
    <>
      <ProtocolTaskSheet
        open={open}
        onClose={onClose}
        onClosed={onClosed}
        verb={protocolPolicyActionLabel(actionId)}
        handle={daoAccountId ?? undefined}
        whisper={protocolSettingsWhisper(actionId, composeBondLabel)}
        closeAriaLabel="Close settings"
        backdropLabel="Close settings"
        formId={formId}
        footerState={footerState}
      >
        <form
          id={formId}
          className="protocol-compose protocol-task-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || !accountId || !formReady) {
              return;
            }
            try {
              const payload = buildProtocolPolicyPayload({
                actionId,
                policy: daoPolicy,
                description: normalizeBoundedNote(description),
                proposalBondYocto: bondChanged
                  ? (nextBondYocto ?? undefined)
                  : undefined,
                proposalPeriodNs: periodChanged
                  ? (nextPeriodNs ?? undefined)
                  : undefined,
                voteThreshold:
                  actionId === 'update_vote_policy'
                    ? (nextVoteThreshold ?? undefined)
                    : undefined,
                voteQuorum: usesRoleWeightVotePolicy ? voteQuorum : undefined,
                newRoleName,
                addRoleAccessMode,
                addRolePermissions,
                removeRoleId,
                permissionsRoleId,
                permissions,
              });
              setFormError(null);
              setPendingPayload(payload);
              setProposeConfirmOpen(true);
            } catch (error) {
              setFormError(
                error instanceof Error
                  ? error.message
                  : 'Could not build settings proposal.'
              );
            }
          }}
        >
          {!accountId ? (
            <p className="protocol-empty">
              Connect a wallet to propose settings.
            </p>
          ) : null}

          {accountId &&
          factsReady &&
          daoPolicy == null &&
          loadState !== 'error' ? (
            <p className="protocol-empty">DAO policy is unavailable.</p>
          ) : null}

          {accountId && !factsReady ? (
            <p className="protocol-empty">Loading DAO policy…</p>
          ) : null}

          {accountId &&
          factsReady &&
          daoPolicy != null &&
          !settingsReady &&
          loadState !== 'error' ? (
            <p className="protocol-empty">Loading DAO settings…</p>
          ) : null}

          {accountId && factsReady && loadState === 'error' ? (
            <p className="protocol-compose-note is-warn">
              Could not verify settings eligibility. Close and try again.
            </p>
          ) : null}

          {settingsReady && needsStake ? (
            <p className="protocol-compose-note is-warn">
              Need {shortfall ?? 'more'} SOCIAL delegated — you can still fill
              this form; confirm will offer Stake.
            </p>
          ) : null}

          {settingsReady && needsForeignStake ? (
            <p className="protocol-compose-note is-warn">
              Need {eligibility?.foreignStakeTokenLabel ?? "this DAO's token"}{' '}
              stake to propose.
            </p>
          ) : null}

          {settingsReady && permissionBlock ? (
            <p className="protocol-compose-note is-warn">{permissionBlock}</p>
          ) : null}

          {settingsReady && accountId && availableActions.length === 0 ? (
            <p className="protocol-compose-note is-warn">
              No settings actions are available for your roles on this DAO.
            </p>
          ) : null}

          {settingsReady ? (
            <>
              {onChangeAction ? (
                <ProtocolComposeChangeTypeRow
                  hint={protocolSettingsComposeKindHint(actionId)}
                  pending={pending}
                  onChangeKind={onChangeAction}
                />
              ) : null}

              {actionId === 'update_parameters' ? (
                <>
                  <div className="guild-field">
                    <span>Proposal bond (NEAR)</span>
                    <AmountField
                      aria-label="Proposal bond in NEAR"
                      value={bondNear}
                      onValueChange={setBondNear}
                      maxDecimals={PROTOCOL_BOND_NEAR_INPUT_DECIMALS}
                      unit="NEAR"
                      disabled={pending}
                    />
                  </div>
                  <label className="guild-field">
                    <span>Voting period (days)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={periodDays}
                      onChange={(event) => setPeriodDays(event.target.value)}
                      disabled={pending}
                      className={osFieldBorderedClassName}
                    />
                  </label>
                </>
              ) : null}

              {actionId === 'update_vote_policy' ? (
                <>
                  <div className="guild-field">
                    <ChoiceDrawerField
                      label="Approval threshold"
                      value={voteThresholdPresetId}
                      options={PROTOCOL_VOTE_THRESHOLD_PRESETS.map(
                        (
                          preset
                        ): ChoiceOption<ProtocolVoteThresholdPresetId> => {
                          const isCurrent =
                            preset.id === currentThresholdPresetId;
                          return {
                            value: preset.id,
                            label: formatVoteThresholdOptionLabel(
                              preset,
                              isCurrent
                                ? (currentVoteThreshold ?? preset.threshold)
                                : preset.threshold
                            ),
                            description: isCurrent ? 'Current' : undefined,
                          };
                        }
                      )}
                      onChange={(next) => {
                        setVoteThresholdPresetId(next);
                        setFormError(null);
                      }}
                      disabled={pending}
                      zIndex={PROTOCOL_NESTED_CHOICE_Z}
                    />
                  </div>

                  {usesRoleWeightVotePolicy ? (
                    <>
                      <div className="guild-field">
                        <ChoiceDrawerField
                          label="Minimum approvals"
                          value={voteQuorum}
                          options={voteQuorumOptions.map(
                            (option): ChoiceOption<string> => {
                              const isCurrent =
                                option.quorum === currentVoteQuorum;
                              return {
                                value: option.quorum,
                                label: formatVoteQuorumOptionLabel(option),
                                description: isCurrent ? 'Current' : undefined,
                              };
                            }
                          )}
                          onChange={(next) => {
                            setVoteQuorum(next);
                            setFormError(null);
                          }}
                          disabled={pending}
                          hint="Uses whichever is stricter: this floor or the approval threshold."
                          zIndex={PROTOCOL_NESTED_CHOICE_Z}
                        />
                      </div>
                      {selectedVoteQuorumRisk.message ? (
                        <p className="protocol-compose-note is-warn">
                          Risk: {selectedVoteQuorumRisk.message}
                        </p>
                      ) : null}
                    </>
                  ) : null}
                </>
              ) : null}

              {actionId === 'update_permissions' ? (
                editableRoles.length === 0 ? (
                  <p className="protocol-compose-note">
                    No public roles to edit. Council vote rights stay with
                    council — manage people under Members. Add a public role
                    first to change propose kinds.
                  </p>
                ) : (
                  <>
                    <p className="protocol-compose-note">
                      Public propose kinds only. Council vote rights stay with
                      council — manage people under Members.
                    </p>
                    <div className="guild-field">
                      <ChoiceDrawerField
                        label="Role"
                        value={permissionsRoleId}
                        options={editableRoles.map(
                          (role): ChoiceOption<string> => ({
                            value: role,
                            label: role,
                          })
                        )}
                        onChange={setPermissionsRoleId}
                        disabled={pending}
                        zIndex={PROTOCOL_NESTED_CHOICE_Z}
                      />
                    </div>

                    <div
                      className="protocol-preset-rail"
                      role="group"
                      aria-label="Permission presets"
                    >
                      {permissionsBaseline.length > 0 ? (
                        <button
                          type="button"
                          className={`protocol-board-chip${matchesPermissionsBaseline ? ' is-active' : ''}`}
                          disabled={pending}
                          onClick={() =>
                            setPermissions([...permissionsBaseline])
                          }
                        >
                          Reset
                          <span className="sr-only">
                            {matchesPermissionsBaseline
                              ? ` · on-chain ${baselinePermissionPresetLabel}`
                              : ` · restore on-chain ${baselinePermissionPresetLabel}`}
                          </span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={`protocol-board-chip${matchesProposeAll && !matchesPermissionsBaseline ? ' is-active' : ''}`}
                        disabled={pending}
                        onClick={() =>
                          setPermissions([...PROTOCOL_PROPOSE_ALL_PERMISSIONS])
                        }
                      >
                        Propose all
                      </button>
                      <button
                        type="button"
                        className={`protocol-board-chip${matchesAllPublic && !matchesPermissionsBaseline ? ' is-active' : ''}`}
                        disabled={pending}
                        onClick={() =>
                          setPermissions([...PROTOCOL_ALL_PUBLIC_PERMISSIONS])
                        }
                      >
                        All public
                      </button>
                      <button
                        type="button"
                        className={`protocol-board-chip${matchesActionsOnly && !matchesPermissionsBaseline ? ' is-active' : ''}`}
                        disabled={pending}
                        onClick={() =>
                          setPermissions([
                            ...PROTOCOL_ACTIONS_ONLY_PERMISSIONS,
                          ])
                        }
                      >
                        Actions only
                      </button>
                    </div>

                    <ProtocolPermissionToggles
                      selected={permissions}
                      onChange={setPermissions}
                      disabled={pending}
                      lockSole
                    />
                  </>
                )
              ) : null}

              {actionId === 'add_role' ? (
                <>
                  <label className="guild-field">
                    <span>New role name</span>
                    <input
                      type="text"
                      value={newRoleName}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      onChange={(event) => setNewRoleName(event.target.value)}
                      disabled={pending}
                      className={osFieldBorderedClassName}
                    />
                  </label>
                  <div className="guild-field">
                    <ChoiceDrawerField
                      label="Access"
                      value={addRoleAccessMode}
                      options={PROTOCOL_ADD_ROLE_ACCESS_OPTIONS.map(
                        (option): ChoiceOption<ProtocolAddRoleAccessMode> => ({
                          value: option.id,
                          label: option.label,
                          description: option.hint,
                        })
                      )}
                      onChange={setAddRoleAccessMode}
                      disabled={pending}
                      zIndex={PROTOCOL_NESTED_CHOICE_Z}
                    />
                  </div>
                  {addRoleAccessMode === 'custom' ? (
                    <ProtocolPermissionToggles
                      selected={addRolePermissions}
                      onChange={setAddRolePermissions}
                      disabled={pending}
                    />
                  ) : null}
                  {addRoleBlock ? (
                    <p className="protocol-compose-note is-warn">
                      {addRoleBlock}
                    </p>
                  ) : null}
                </>
              ) : null}

              {actionId === 'remove_role' ? (
                removableRoles.length === 0 ? (
                  <p className="protocol-compose-note">
                    No removable roles. Keep at least one council that can
                    approve proposals.
                  </p>
                ) : (
                  <div className="guild-field">
                    <ChoiceDrawerField
                      label="Role"
                      value={removeRoleId}
                      options={removableRoles.map(
                        (role): ChoiceOption<string> => ({
                          value: role,
                          label: role,
                        })
                      )}
                      onChange={(next) => {
                        setRemoveRoleId(next);
                        setRemoveRoleTouched(true);
                      }}
                      disabled={pending}
                      zIndex={PROTOCOL_NESTED_CHOICE_Z}
                    />
                  </div>
                )
              ) : null}

              <ProtocolPolicyDescriptionField
                id={`${formId}-description`}
                value={description}
                onValueChange={(next) => {
                  setDescription(next);
                  setFormError(null);
                }}
                disabled={pending}
              />

              {formError ? (
                <p className="protocol-compose-note is-warn">{formError}</p>
              ) : null}
            </>
          ) : null}
        </form>
      </ProtocolTaskSheet>
      <DaoProposeConfirmSheet
        open={proposeConfirmOpen}
        title={`Propose ${protocolPolicyActionLabel(actionId)}?`}
        body="Submit this settings proposal to the DAO. It goes live after approval."
        eligibility={eligibility}
        eligibilityLoading={eligibilityLoading}
        pending={pending}
        proposeLabel="Propose"
        zIndex={PROTOCOL_CONFIRM_Z}
        onDiscard={() => {
          setProposeConfirmOpen(false);
          setPendingPayload(null);
        }}
        onPropose={() => {
          if (!pendingPayload) return;
          onSubmit(pendingPayload);
        }}
        onStake={() => {
          setProposeConfirmOpen(false);
          setPendingPayload(null);
          onOpenStake();
        }}
      />
    </>
  );
}
