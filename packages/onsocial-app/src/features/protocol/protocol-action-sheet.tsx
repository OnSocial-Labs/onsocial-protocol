'use client';

import { useState } from 'react';
import {
  OsActionDrawerConfirm,
  OsHugSheet,
  OsSheetAction,
  OsSheetActions,
  SheetFactCopy,
} from '@onsocial/ui';
import { deriveProtocolProposalView } from '@/features/protocol/protocol-card-view';
import {
  protocolVoteSheetLede,
  protocolVoteSheetMeta,
  protocolVoteSheetTitle,
} from '@/features/protocol/protocol-vote-sheet-copy';
import { PROTOCOL_TASK_SHEET_Z } from '@/features/protocol/protocol-sheet-z';
import type {
  ProtocolApplication,
  ProtocolDaoAction,
  ProtocolDaoPolicy,
} from '@/features/protocol/types';

function protocolVoteSheetActionsLayout(
  view: NonNullable<ReturnType<typeof deriveProtocolProposalView>>
): 'row-compact' | 'stack' {
  if (view.canFinalize) return 'stack';
  if (view.canApprove && view.canReject) return 'row-compact';
  return 'stack';
}

/**
 * Actions-only sheet — proposal body stays on the Protocol page.
 */
export function ProtocolActionSheet({
  open,
  onClose,
  application,
  daoPolicy,
  accountId,
  pendingAction,
  nowMs,
  onAct,
}: {
  open: boolean;
  onClose: () => void;
  application: ProtocolApplication | null;
  daoPolicy: ProtocolDaoPolicy | null;
  accountId: string | null;
  pendingAction: ProtocolDaoAction | null;
  nowMs?: number;
  onAct: (action: ProtocolDaoAction) => void;
}) {
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  const view = application
    ? deriveProtocolProposalView({
        application,
        accountId,
        daoPolicy,
        nowMs,
      })
    : null;

  const title = protocolVoteSheetTitle(view);
  const lede = view ? protocolVoteSheetLede(view) : null;
  const actionsLayout = view ? protocolVoteSheetActionsLayout(view) : 'stack';
  const actionsReady = !pendingAction;
  const canRemoveVote = Boolean(view?.canRemove && !view.canFinalize);
  const showVoteFooter = Boolean(
    view &&
      (view.canApprove || view.canReject || view.canFinalize || canRemoveVote)
  );

  const requestRemove = () => setConfirmingRemove(true);

  const handleClose = () => {
    if (confirmingRemove) {
      setConfirmingRemove(false);
      return;
    }
    onClose();
  };

  const removeAction = canRemoveVote ? (
    <OsSheetAction
      type="button"
      variant="danger"
      className="protocol-vote-remove"
      ready={actionsReady}
      disabled={Boolean(pendingAction)}
      pending={pendingAction === 'VoteRemove'}
      pendingLabel="Removing…"
      onClick={requestRemove}
    >
      Remove
    </OsSheetAction>
  ) : null;

  return (
    <OsHugSheet
      open={open}
      onClose={handleClose}
      onClosed={() => setConfirmingRemove(false)}
      label={confirmingRemove ? 'Remove proposal' : title}
      {...(view?.headline ? { copy: view.headline } : {})}
      closeAriaLabel={confirmingRemove ? 'Back to actions' : 'Close actions'}
      backdropLabel={confirmingRemove ? 'Back to actions' : 'Close actions'}
      zIndex={PROTOCOL_TASK_SHEET_Z}
      initialDetent="peek"
      peekRatio={0.38}
      bodyClassName="protocol-action-sheet-body"
      footer={
        view && !confirmingRemove && showVoteFooter ? (
          <div className="protocol-action-sheet-footer">
            <OsSheetActions
              layout={actionsLayout}
              tone="frosted-primary"
              borderless
              className="protocol-vote-sheet-actions protocol-vote-actions"
            >
              {view.canReject ? (
                <OsSheetAction
                  type="button"
                  variant="danger"
                  ready={actionsReady}
                  disabled={Boolean(pendingAction)}
                  pending={pendingAction === 'VoteReject'}
                  pendingLabel="Rejecting…"
                  onClick={() => onAct('VoteReject')}
                >
                  Reject
                </OsSheetAction>
              ) : null}
              {removeAction}
              {view.canApprove ? (
                <OsSheetAction
                  type="button"
                  variant="primary"
                  ready={actionsReady}
                  disabled={Boolean(pendingAction)}
                  pending={pendingAction === 'VoteApprove'}
                  pendingLabel="Approving…"
                  onClick={() => onAct('VoteApprove')}
                >
                  Approve
                </OsSheetAction>
              ) : null}
              {view.canFinalize ? (
                <OsSheetAction
                  type="button"
                  variant="primary"
                  ready={actionsReady}
                  disabled={Boolean(pendingAction)}
                  pending={pendingAction === 'Finalize'}
                  pendingLabel="Finalizing…"
                  onClick={() => onAct('Finalize')}
                >
                  {view.finalizeLabel}
                </OsSheetAction>
              ) : null}
            </OsSheetActions>
          </div>
        ) : undefined
      }
    >
      {confirmingRemove ? (
        <OsActionDrawerConfirm
          body="This votes Remove and cannot be undone. Deletes only if enough Remove votes; otherwise Rejected."
          confirmLabel="Remove"
          variant="danger"
          pending={pendingAction === 'VoteRemove'}
          pendingLabel="Removing…"
          onConfirm={() => onAct('VoteRemove')}
          onCancel={() => setConfirmingRemove(false)}
        />
      ) : view ? (
        <div className="protocol-action-summary">
          {lede ? (
            <SheetFactCopy className="protocol-action-lede">{lede}</SheetFactCopy>
          ) : null}
          <p className="protocol-action-meta">{protocolVoteSheetMeta(view)}</p>
        </div>
      ) : (
        <p className="protocol-empty">Nothing to act on.</p>
      )}
    </OsHugSheet>
  );
}
