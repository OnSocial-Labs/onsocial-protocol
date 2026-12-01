'use client';

import {
  OsSheetFooter,
  OsHugSheet,
  OsSheetAction,
  OsSheetActions,
  osActionDrawerConfirmBodyClassName,
  osActionDrawerConfirmClassName,
} from '@onsocial/ui';
import { DISCARD_CONFIRM_Z } from '@onsocial/ui';
import type { ProtocolGovernanceEligibility } from '@/features/protocol/protocol-eligibility';
import {
  daoProposeConfirmDetail,
  resolveDaoProposeBondGate,
} from '@/features/protocol/dao-propose-confirm';

/**
 * Hug confirm before DAO `add_proposal` — bond + eligibility, then Propose / Discard.
 */
export function DaoProposeConfirmSheet({
  open,
  title,
  body,
  eligibility,
  eligibilityLoading = false,
  pending = false,
  proposeLabel = 'Propose',
  discardLabel = 'Discard',
  stakeLabel = 'Stake to propose',
  /** When set, replaces the default propose-right check (e.g. config permission). */
  canPropose,
  /** When false, never nudge Stake for this confirm. */
  allowStakeUnlock = true,
  /** How many proposal bonds this submit deposits (same-tx batch). */
  bondCount = 1,
  deniedDetail = 'You are not on a proposing role on this DAO.',
  zIndex = DISCARD_CONFIRM_Z,
  onDiscard,
  onPropose,
  onStake,
}: {
  open: boolean;
  title: string;
  body: string;
  eligibility: ProtocolGovernanceEligibility | null;
  eligibilityLoading?: boolean;
  pending?: boolean;
  proposeLabel?: string;
  discardLabel?: string;
  stakeLabel?: string;
  canPropose?: boolean;
  allowStakeUnlock?: boolean;
  bondCount?: number;
  deniedDetail?: string;
  zIndex?: number;
  onDiscard: () => void;
  onPropose: () => void;
  onStake?: () => void;
}) {
  const gate = resolveDaoProposeBondGate(eligibility, eligibilityLoading, {
    canPropose,
    allowStakeUnlock,
    bondCount,
  });
  const loading = eligibilityLoading && !eligibility;

  const detail = daoProposeConfirmDetail(gate, { loading, deniedDetail });

  return (
    <OsHugSheet
      open={open}
      onClose={onDiscard}
      chrome="choice"
      label={title}
      closeAriaLabel={discardLabel}
      backdropLabel={discardLabel}
      zIndex={zIndex}
      footer={
        <OsSheetFooter>
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="danger"
              ready={!pending}
              disabled={pending}
              onClick={onDiscard}
            >
              {discardLabel}
            </OsSheetAction>
            {gate.needsStake && onStake ? (
              <OsSheetAction
                type="button"
                variant="primary"
                ready={!pending && !loading}
                disabled={pending || loading}
                pending={pending}
                onClick={onStake}
              >
                {stakeLabel}
              </OsSheetAction>
            ) : (
              <OsSheetAction
                type="button"
                variant="primary"
                ready={!pending && gate.canSubmit}
                disabled={pending || loading || !gate.canSubmit}
                pending={pending}
                pendingLabel="Submitting…"
                onClick={onPropose}
              >
                {proposeLabel}
              </OsSheetAction>
            )}
          </OsSheetActions>
        </OsSheetFooter>
      }
    >
      <div className={osActionDrawerConfirmClassName}>
        <p className={osActionDrawerConfirmBodyClassName}>{body}</p>
        <p className={osActionDrawerConfirmBodyClassName}>{detail}</p>
      </div>
    </OsHugSheet>
  );
}
