'use client';

import { useMemo } from 'react';
import {
  PROTOCOL_CREATE_KIND_GROUPS,
  readLastProtocolCreateKind,
  rememberProtocolCreateKind,
  resolveProtocolCreateKindCommon,
  resolveProtocolCreateKindOptions,
  type ProtocolCreateKind,
} from '@/features/protocol/protocol-create';
import {
  buildProtocolPickerSections,
  protocolPickerForeignStakeMessage,
  protocolPickerStakeGateMessage,
} from '@/features/protocol/protocol-picker-sections';
import {
  ProtocolPickerSheet,
  ProtocolPickerStatus,
  buildProtocolPickerActionItems,
  useProtocolPickerEligibility,
} from '@/features/protocol/protocol-picker-sheet';
import { isProtocolCreateKindChainAvailable } from '@/features/protocol/protocol-propose-chain-filter';
import { viewerHasCreateKindPermission } from '@/features/protocol/protocol-propose-gate';
import { useProtocolProposeChainContext } from '@/features/protocol/use-protocol-propose-chain-context';
import type { ProtocolDaoPolicy } from '@/features/protocol/types';

/**
 * Propose kind picker — policy + on-chain capability; stake-short kinds stay
 * visible until confirm (bond / stake gate lands on the confirm hug).
 */
export function ProtocolProposeKindSheet({
  open,
  onClose,
  onClosed,
  daoAccountId,
  accountId,
  daoPolicy,
  factsReady = true,
  lastKind = null,
  onSelectKind,
  onOpenStake,
}: {
  open: boolean;
  onClose: () => void;
  onClosed?: () => void;
  daoAccountId: string | null;
  accountId: string | null;
  daoPolicy: ProtocolDaoPolicy | null;
  /** False while DAO config or policy is still loading. */
  factsReady?: boolean;
  /** Highlighted kind from the previous propose (does not skip the drawer). */
  lastKind?: ProtocolCreateKind | null;
  onSelectKind: (kind: ProtocolCreateKind) => void;
  onOpenStake: () => void;
}) {
  const eligibility = useProtocolPickerEligibility({
    open,
    daoAccountId,
    accountId,
    daoPolicy,
  });
  const chainContext = useProtocolProposeChainContext(daoAccountId, open);

  const highlightedKind = useMemo(() => {
    if (!open) return lastKind;
    return lastKind ?? readLastProtocolCreateKind();
  }, [open, lastKind]);

  const policyMissing = Boolean(accountId) && factsReady && daoPolicy == null;
  const pickerLoading =
    Boolean(accountId) &&
    !policyMissing &&
    (!factsReady ||
      eligibility.loadState === 'loading' ||
      chainContext.loadState === 'loading');
  const pickerReady =
    Boolean(accountId) &&
    factsReady &&
    daoPolicy != null &&
    eligibility.loadState === 'ready' &&
    chainContext.loadState === 'ready';
  const pickerError =
    Boolean(accountId) &&
    !policyMissing &&
    !pickerLoading &&
    (eligibility.loadState === 'error' || chainContext.loadState === 'error');

  const catalogOptions = useMemo(
    () => resolveProtocolCreateKindOptions(daoAccountId),
    [daoAccountId]
  );
  const catalogCommon = useMemo(
    () => resolveProtocolCreateKindCommon(daoAccountId),
    [daoAccountId]
  );

  const { common, grouped, hasVisible } = useMemo(
    () =>
      buildProtocolPickerSections({
        allOptions: catalogOptions,
        commonIds: catalogCommon,
        groups: PROTOCOL_CREATE_KIND_GROUPS,
        filterReady: pickerReady,
        hasPermission: (id) => {
          if (!viewerHasCreateKindPermission(daoPolicy, accountId, id)) {
            return false;
          }
          if (!pickerReady) return false;
          return isProtocolCreateKindChainAvailable(id, chainContext.chain);
        },
      }),
    [
      accountId,
      catalogCommon,
      catalogOptions,
      chainContext.chain,
      daoPolicy,
      pickerReady,
    ]
  );

  const sections = useMemo(
    () => [
      { key: 'common', label: 'Common', options: common },
      ...grouped.map((group) => ({
        key: group.id,
        label: group.label,
        options: group.options,
      })),
    ],
    [common, grouped]
  );

  const statusLoadState = !accountId
    ? eligibility.loadState
    : pickerLoading
      ? 'loading'
      : pickerError
        ? 'error'
        : 'ready';

  const items = useMemo(
    () =>
      buildProtocolPickerActionItems({
        sections,
        accountId,
        loadState: policyMissing ? 'loading' : statusLoadState,
        highlightedId: highlightedKind,
        onSelect: (kind) => {
          rememberProtocolCreateKind(kind);
          onSelectKind(kind);
        },
      }),
    [
      accountId,
      highlightedKind,
      onSelectKind,
      policyMissing,
      sections,
      statusLoadState,
    ]
  );

  return (
    <ProtocolPickerSheet
      open={open}
      onClose={onClose}
      onClosed={onClosed}
      label="Propose"
      copy="Choose what to put on-chain."
      closeAriaLabel="Close propose"
      backdropLabel="Close propose"
      items={items}
    >
      {policyMissing ? (
        <p className="protocol-empty">DAO policy is unavailable.</p>
      ) : (
        <>
          <ProtocolPickerStatus
            accountId={accountId}
            loadState={statusLoadState}
            connectEmpty="Connect a wallet to propose."
            loadingEmpty={
              factsReady
                ? 'Checking what you can propose…'
                : 'Loading DAO policy…'
            }
            errorNote="Could not verify proposal eligibility. Close and try again."
            stakeBlocked={pickerReady && eligibility.stakeBlocked}
            stakeMessage={protocolPickerStakeGateMessage(
              eligibility.remainingLabel,
              'propose'
            )}
            foreignStakeBlocked={pickerReady && eligibility.foreignStakeBlocked}
            foreignStakeMessage={protocolPickerForeignStakeMessage(
              eligibility.foreignStakeTokenLabel,
              'propose'
            )}
            roleBlocked={pickerReady && eligibility.roleBlocked}
            onOpenStake={onOpenStake}
            onClose={onClose}
          />

          {pickerReady && !hasVisible ? (
            <p className="protocol-compose-note is-warn">
              No proposal types match your roles on this DAO.
            </p>
          ) : null}
        </>
      )}
    </ProtocolPickerSheet>
  );
}
