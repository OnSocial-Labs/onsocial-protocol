'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ProfileAccountSearchPicks,
  profileAccountSearchActive,
} from '@/components/profile/profile-account-search-picks';
import { NearAccountField } from '@/components/ui/near-account-field';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  heldCopySuccessLine,
  heldEditionDrawerLine,
} from '@/features/collectibles/held-editions';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import {
  collectionIdFromTokenId,
  fetchOwnedScarcesForCollection,
  fetchScarceListingMeta,
  type OwnedScarceItem,
  type ScarcePlayableMedia,
} from '@/features/market/market-listings';
import {
  useSyncCommerceSheetFooter,
  type CommerceSheetFooterState,
} from '@/features/scarces/commerce-sheet-footer';
import { ScarceBuyCover } from '@/features/scarces/scarce-buy-cover';
import { ScarceClipPlayer } from '@/features/scarces/scarce-clip-player';
import {
  SCARCE_SEND_NOTE_MAX,
  buildScarceSendPlan,
  scarceSendPlanHint,
  scarceSendSuccessMessage,
  scarceTransferClipSession,
  transferableSendCopies,
  type ScarceSendPlan,
} from '@/features/scarces/scarce-transfer';
import { alignSheetFieldToBodyTop } from '@/features/scarces/sheet-field-scroll';
import { pollTransferOwner } from '@/features/scarces/transfer-index-confirm';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import {
  nearAccountStatusClass,
  useNearAccountStatus,
  type NearAccountStatus,
} from '@/hooks/use-near-account-status';
import { accountIdsEqual } from '@/lib/account-match';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  nearAccountPlaceholder,
  normalizeNearAccountId,
} from '@/lib/app-near-account';
import { displayName, fallbackLabel } from '@/lib/profile-display';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

export interface ScarceTransferSuccessDetail {
  tokenId: string;
  receiverId: string;
  sent?: ReadonlyArray<{ tokenId: string; receiverId: string }>;
}

interface ScarceTransferFormProps {
  item: OwnedScarceItem;
  /** Other owned copies of this drop, when the caller already has them. */
  copies?: readonly OwnedScarceItem[] | null;
  formId: string;
  ownerAccountId?: string | null;
  /** Sheet is clamped to the visual viewport. Park To at the top of the body. */
  keyboardOpen?: boolean;
  onSuccess?: (detail: ScarceTransferSuccessDetail) => void;
  onFooterStateChange?: (state: CommerceSheetFooterState | null) => void;
}

interface SendRow {
  key: string;
  accountId: string;
  note: string;
}

let sendRowSeq = 0;

function nextSendRowKey(): string {
  sendRowSeq += 1;
  return `send-${sendRowSeq}`;
}

function planCount(plan: ScarceSendPlan): number {
  return plan.mode === 'single' ? 1 : plan.transfers.length;
}

function planEntries(
  plan: ScarceSendPlan
): Array<{ tokenId: string; receiverId: string }> {
  if (plan.mode === 'single') {
    return [{ tokenId: plan.tokenId, receiverId: plan.receiverId }];
  }
  return plan.transfers.map((row) => ({
    tokenId: row.token_id,
    receiverId: row.receiver_id,
  }));
}

function sameCopyIds(
  left: readonly OwnedScarceItem[],
  right: readonly OwnedScarceItem[]
) {
  return (
    left.length === right.length &&
    left.every((item, index) => item.tokenId === right[index]?.tokenId)
  );
}

/** Send one or more owned copies. One note can cover every recipient. */
export function ScarceTransferForm({
  item,
  copies = null,
  formId,
  ownerAccountId = null,
  keyboardOpen = false,
  onSuccess,
  onFooterStateChange,
}: ScarceTransferFormProps) {
  const { accountId: viewerAccountId, getSigningWallet } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [rows, setRows] = useState<SendRow[]>(() => [
    { key: nextSendRowKey(), accountId: '', note: '' },
  ]);
  const [sharedNote, setSharedNote] = useState('');
  const [activeKey, setActiveKey] = useState(() => rows[0]?.key ?? '');
  const [statuses, setStatuses] = useState<Record<string, NearAccountStatus>>(
    {}
  );
  const seeded = transferableSendCopies(item, copies);
  const copyKey = seeded.map((copy) => copy.tokenId).join('\n');
  const [fetched, setFetched] = useState<{
    key: string;
    copies: OwnedScarceItem[];
  } | null>(null);
  const pool = fetched?.key === copyKey ? fetched.copies : seeded;
  const [pending, setPending] = useState(false);
  const [hydratedPlayable, setHydratedPlayable] =
    useState<ScarcePlayableMedia | null>(null);
  const [hydratedPlayables, setHydratedPlayables] = useState<
    ScarcePlayableMedia[] | null
  >(null);
  const labelRefs = useRef(new Map<string, HTMLLabelElement>());

  const ownerId =
    ownerAccountId?.trim() ||
    item.ownerId?.trim() ||
    viewerAccountId?.trim() ||
    null;

  const onStatus = useCallback((key: string, status: NearAccountStatus) => {
    setStatuses((prev) =>
      prev[key] === status ? prev : { ...prev, [key]: status }
    );
  }, []);

  useEffect(() => {
    const collectionId =
      item.collectionId?.trim() || collectionIdFromTokenId(item.tokenId) || '';
    if (!ownerId || !collectionId) return;
    let cancelled = false;
    void fetchOwnedScarcesForCollection(ownerId, collectionId).then(
      (editions) => {
        if (cancelled) return;
        const next = transferableSendCopies(item, [
          ...(copies ?? []),
          ...editions,
        ]);
        setFetched((prev) =>
          prev && prev.key === copyKey && sameCopyIds(prev.copies, next)
            ? prev
            : { key: copyKey, copies: next }
        );
      }
    );
    return () => {
      cancelled = true;
    };
  }, [copies, copyKey, item, ownerId]);

  const shownRows =
    pool.length > 0 && rows.length > pool.length
      ? rows.slice(0, pool.length)
      : rows;
  const planResult = buildScarceSendPlan({
    copies: pool,
    recipients: shownRows.map((row) => ({
      accountId: row.accountId,
      note: row.note,
    })),
    sharedNote,
    ownerId,
  });
  const allFound =
    shownRows.length > 0 &&
    shownRows.every((row) => statuses[row.key] === 'found');
  const canSubmit = !pending && planResult.ok && allFound;
  const cap = pool.length;
  const activeRow =
    shownRows.find((row) => row.key === activeKey) ?? shownRows[0];
  const activeStatus = activeRow ? statuses[activeRow.key] : 'idle';
  const searchActive = activeRow
    ? profileAccountSearchActive(activeRow.accountId, activeStatus === 'found')
    : false;

  useEffect(() => {
    if (!keyboardOpen && !searchActive) return;
    const field = activeRow ? labelRefs.current.get(activeRow.key) : null;
    const input = field?.querySelector('input');
    if (!field) return;
    if (!searchActive && document.activeElement !== input) return;
    const frame = window.requestAnimationFrame(() => {
      alignSheetFieldToBodyTop(field);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeRow, keyboardOpen, searchActive]);

  useEffect(() => {
    if (item.playable && item.playables?.length) return;
    const tokenId = item.tokenId?.trim();
    if (!tokenId) return;
    let cancelled = false;
    void (async () => {
      const meta = await fetchScarceListingMeta({ tokenId });
      if (cancelled || !meta) return;
      if (!item.playable && meta.playable) {
        setHydratedPlayable(meta.playable);
      }
      if (!item.playables?.length && meta.playables?.length) {
        setHydratedPlayables(meta.playables);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [item.playable, item.playables, item.tokenId]);

  const sendCount = planResult.ok ? planCount(planResult.plan) : 1;
  const footerState: CommerceSheetFooterState = {
    visible: true,
    primaryLabel: sendCount > 1 ? `Transfer ${sendCount}` : 'Transfer',
    primaryPendingLabel: 'Transferring…',
    canSubmit,
    pending,
    disabled: pending || !canSubmit,
  };
  useSyncCommerceSheetFooter(footerState, onFooterStateChange);

  function updateRow(
    key: string,
    patch: Partial<Pick<SendRow, 'accountId' | 'note'>>
  ) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row))
    );
  }

  function addRow() {
    if (pending || shownRows.length >= cap) return;
    const key = nextSendRowKey();
    setRows((prev) => [...prev, { key, accountId: '', note: '' }]);
    setActiveKey(key);
  }

  function removeRow(key: string) {
    if (pending) return;
    const next = rows.filter((row) => row.key !== key);
    if (next.length === rows.length || next.length < 1) return;
    setRows(next);
    if (activeKey === key) setActiveKey(next[0]?.key ?? '');
    setStatuses((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function handleSubmit() {
    if (!canSubmit || !planResult.ok) return;
    const plan = planResult.plan;
    setPending(true);
    try {
      const { accountId, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(accountId, wallet);
      const response =
        plan.mode === 'single'
          ? await client.scarces.tokens.transfer(
              plan.tokenId,
              plan.receiverId,
              plan.memo
            )
          : await client.scarces.tokens.batchTransfer(plan.transfers);
      const entries = planEntries(plan);
      const first = entries[0];
      const singleLine =
        plan.mode === 'single'
          ? (heldCopySuccessLine(
              item.tokenId,
              item.mediumKind,
              'sent',
              displayName(plan.receiverId)
            ) ?? txToastSuccess.scarceTransferred(displayName(plan.receiverId)))
          : txToastSuccess.scarceTransferred(
              displayName(plan.transfers[0]?.receiver_id ?? '')
            );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.transferringScarce,
        successMessage: scarceSendSuccessMessage(plan, singleLine),
        failureMessage: txToastError.transferScarceFailed,
      });
      if (!confirmed || !first) return;
      const reader = createReadOnlyOnSocialClient();
      await Promise.all(
        entries.map((entry) =>
          pollTransferOwner({
            receiverId: entry.receiverId,
            readOwnerId: async () => {
              const found = await reader.query.scarces.tokensByIds([
                entry.tokenId,
              ]);
              return found[0]?.ownerId ?? null;
            },
          })
        )
      );
      onSuccess?.({
        tokenId: first.tokenId,
        receiverId: first.receiverId,
        sent: entries,
      });
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastError.transferScarceFailed,
      });
    } finally {
      setPending(false);
    }
  }

  const title = item.title?.trim() || 'Scarce';
  const copyMark = heldEditionDrawerLine(item.tokenId, item.mediumKind);
  const mediaUrl = item.mediaUrl?.trim() || null;
  const playable = item.playable ?? hydratedPlayable;
  const playables = item.playables ?? hydratedPlayables ?? undefined;
  const clipSession = scarceTransferClipSession(item);
  const assigned = pool.slice(0, shownRows.length);
  const listed = assigned.some((copy) => copy.listingKind != null);
  const planHint = planResult.ok ? null : scarceSendPlanHint(planResult.reason);
  const missingRow = shownRows.find((row) => statuses[row.key] === 'missing');
  const missingId = missingRow
    ? normalizeNearAccountId(missingRow.accountId)
    : '';
  const hintParts = [
    listed
      ? shownRows.length > 1
        ? 'Listed copies come off sale.'
        : 'This comes off sale.'
      : '',
    planHint ?? '',
    missingRow ? `No NEAR account found for ${fallbackLabel(missingId)}.` : '',
  ].filter(Boolean);
  const excludeAccountIds = [
    ...(ownerId ? [ownerId] : []),
    ...shownRows
      .filter((row) => row.key !== activeRow?.key)
      .map((row) => normalizeNearAccountId(row.accountId))
      .filter(Boolean),
  ];

  return (
    <form
      id={formId}
      className="profile-support-form"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      {playable ? (
        <ScarceClipPlayer
          key={playable.url}
          clip={playable}
          {...(playables?.length ? { tracks: playables } : {})}
          poster={mediaUrl}
          commerce
          {...(clipSession
            ? {
                persist: clipSession,
                creatorId: clipSession.creatorId ?? null,
              }
            : {})}
        />
      ) : mediaUrl ? (
        <ScarceBuyCover src={mediaUrl} label={title} />
      ) : null}

      <div className="scarce-buy-summary">
        <div className="scarce-buy-identity">
          <p className="scarce-buy-title">{title}</p>
          {copyMark ? (
            <p className="collection-edition-line">{copyMark}</p>
          ) : null}
        </div>
      </div>

      <div className="scarce-send-recipients">
        {shownRows.map((row, index) => (
          <ScarceSendRecipientRow
            key={row.key}
            row={row}
            index={index}
            formId={formId}
            many={shownRows.length > 1}
            pending={pending}
            ownerId={ownerId}
            labelRef={(node) => {
              if (node) labelRefs.current.set(row.key, node);
              else labelRefs.current.delete(row.key);
            }}
            onFocus={() => setActiveKey(row.key)}
            onAccountChange={(accountId) => updateRow(row.key, { accountId })}
            onNoteChange={(note) => updateRow(row.key, { note })}
            onRemove={() => removeRow(row.key)}
            onStatus={onStatus}
            searchOpen={searchActive && activeRow?.key === row.key}
            excludeAccountIds={excludeAccountIds}
            onPick={(accountId) => updateRow(row.key, { accountId })}
          />
        ))}
      </div>

      {cap > 1 && shownRows.length < cap ? (
        <button
          type="button"
          className="scarce-send-add"
          disabled={pending}
          onClick={addRow}
        >
          Add recipient
        </button>
      ) : null}

      {cap > 1 ? (
        <p className="profile-support-hint">
          {shownRows.length} of {cap}
        </p>
      ) : null}

      <label
        className="guild-field scarce-transfer-recipient"
        htmlFor={`${formId}-note`}
      >
        <span>Note</span>
        <textarea
          id={`${formId}-note`}
          value={sharedNote}
          maxLength={SCARCE_SEND_NOTE_MAX}
          rows={3}
          disabled={pending}
          placeholder="Optional"
          onChange={(event) => setSharedNote(event.target.value)}
        />
        <small>
          {shownRows.length > 1
            ? 'Same for everyone. A row can use its own.'
            : 'Optional'}
        </small>
      </label>

      {!searchActive && hintParts.length > 0 ? (
        <p className="profile-support-hint">{hintParts.join(' ')}</p>
      ) : null}
    </form>
  );
}

function ScarceSendRecipientRow({
  row,
  index,
  formId,
  many,
  pending,
  ownerId,
  labelRef,
  onFocus,
  onAccountChange,
  onNoteChange,
  onRemove,
  onStatus,
  searchOpen,
  excludeAccountIds,
  onPick,
}: {
  row: SendRow;
  index: number;
  formId: string;
  many: boolean;
  pending: boolean;
  ownerId: string | null;
  labelRef: (node: HTMLLabelElement | null) => void;
  onFocus: () => void;
  onAccountChange: (accountId: string) => void;
  onNoteChange: (note: string) => void;
  onRemove: () => void;
  onStatus: (key: string, status: NearAccountStatus) => void;
  searchOpen: boolean;
  excludeAccountIds: string[];
  onPick: (accountId: string) => void;
}) {
  const status = useNearAccountStatus(row.accountId);
  const normalized = normalizeNearAccountId(row.accountId);
  const isSelf = Boolean(ownerId && accountIdsEqual(normalized, ownerId));
  const statusClass = isSelf ? 'is-taken' : nearAccountStatusClass(status);

  useEffect(() => {
    onStatus(row.key, status);
  }, [onStatus, row.key, status]);

  return (
    <div className="scarce-send-recipient">
      <label
        ref={labelRef}
        className="guild-field scarce-transfer-recipient"
        htmlFor={`${formId}-to-${row.key}`}
        onFocus={onFocus}
      >
        <span>{many ? `To ${index + 1}` : 'To'}</span>
        <NearAccountField
          id={`${formId}-to-${row.key}`}
          value={row.accountId}
          onValueChange={onAccountChange}
          disabled={pending}
          placeholder={nearAccountPlaceholder()}
          status={isSelf ? 'found' : status}
          statusClass={statusClass}
          aria-invalid={isSelf || status === 'invalid' || status === 'missing'}
        />
      </label>
      {many ? (
        <label
          className="guild-field scarce-transfer-recipient"
          htmlFor={`${formId}-note-${row.key}`}
        >
          <span className="sr-only">{`Note for recipient ${index + 1}`}</span>
          <input
            id={`${formId}-note-${row.key}`}
            value={row.note}
            maxLength={SCARCE_SEND_NOTE_MAX}
            disabled={pending}
            placeholder="Same note"
            aria-label={`Note for recipient ${index + 1}`}
            onChange={(event) => onNoteChange(event.target.value)}
            onFocus={onFocus}
          />
        </label>
      ) : null}
      {many ? (
        <button
          type="button"
          className="scarce-send-remove"
          disabled={pending}
          onClick={onRemove}
        >
          {`Remove recipient ${index + 1}`}
        </button>
      ) : null}
      {searchOpen ? (
        <ProfileAccountSearchPicks
          query={row.accountId}
          enabled={!pending}
          disabled={pending}
          excludeAccountIds={excludeAccountIds}
          viewerAccountId={ownerId}
          onPick={onPick}
        />
      ) : null}
    </div>
  );
}
