'use client';

import { useEffect, useRef, useState } from 'react';
import { osFieldBorderedClassName } from '@onsocial/ui';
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
  heldEditionLabel,
} from '@/features/collectibles/held-editions';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import {
  fetchScarceListingMeta,
  type OwnedScarceItem,
  type ScarcePlayableMedia,
} from '@/features/market/market-listings';
import {
  useSyncCommerceSheetFooter,
  type CommerceSheetFooterState,
} from '@/features/scarces/commerce-sheet-footer';
import { ScarceBuyCover } from '@/features/scarces/scarce-buy-cover';
import { collectionCoverPostcard } from '@/features/scarces/collection-page-view';
import { ScarceClipPlayer } from '@/features/scarces/scarce-clip-player';
import {
  SCARCE_SEND_NOTE_MAX,
  buildScarceSendPlan,
  scarceSendPlanHint,
  scarceSendPlanRecipients,
  scarceSendSuccessMessage,
  scarceTransferClipSession,
  transferableSendCopies,
  type ScarceSendPlan,
} from '@/features/scarces/scarce-transfer';
import { alignSheetFieldToBodyTop } from '@/features/scarces/sheet-field-scroll';
import { pollTransferOwner } from '@/features/scarces/transfer-index-confirm';
import { OsChipAction } from '@/lib/os-chip-action';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import {
  nearAccountStatusClass,
  useNearAccountStatusMap,
  type NearAccountStatus,
} from '@/hooks/use-near-account-status';
import { accountIdsEqual } from '@/lib/account-match';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { markSheetInitialField } from '@/lib/hold-drawer-still';
import {
  getNearAccountInputError,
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
  onConfirmed?: (detail: ScarceTransferSuccessDetail) => void;
  onFooterStateChange?: (state: CommerceSheetFooterState | null) => void;
  /** Open generation. A late result from an earlier open must not close a newer one. */
  session?: number;
  onCloseRequest?: (session: number) => void;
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

/** Send one or more owned copies. Each copy can carry a note for its recipient. */
export function ScarceTransferForm({
  item,
  copies = null,
  formId,
  ownerAccountId = null,
  keyboardOpen = false,
  onSuccess,
  onConfirmed,
  onFooterStateChange,
  session = 0,
  onCloseRequest,
}: ScarceTransferFormProps) {
  const { accountId: viewerAccountId, getSigningWallet } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [rows, setRows] = useState<SendRow[]>(() => [
    { key: nextSendRowKey(), accountId: '', note: '' },
  ]);
  const [sharedNote, setSharedNote] = useState('');
  const [activeKey, setActiveKey] = useState(() => rows[0]?.key ?? '');
  // Copies known when this opening starts. Later lookups must not add controls.
  const [pool] = useState(() => transferableSendCopies(item, copies));
  const [pending, setPending] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [hydratedPlayable, setHydratedPlayable] =
    useState<ScarcePlayableMedia | null>(null);
  const [hydratedPlayables, setHydratedPlayables] = useState<
    ScarcePlayableMedia[] | null
  >(null);
  const labelRefs = useRef(new Map<string, HTMLLabelElement>());
  const [openedWithMedia] = useState(() =>
    Boolean(item.playable || item.mediaUrl?.trim())
  );

  const ownerId =
    ownerAccountId?.trim() ||
    item.ownerId?.trim() ||
    viewerAccountId?.trim() ||
    null;

  const shownRows =
    pool.length > 0 && rows.length > pool.length
      ? rows.slice(0, pool.length)
      : rows;
  const planResult = buildScarceSendPlan({
    copies: pool,
    recipients: scarceSendPlanRecipients(shownRows),
    sharedNote: shownRows.length <= 1 ? sharedNote : '',
    ownerId,
  });
  const {
    statuses: accountStatuses,
    failed: accountCheckFailed,
    retry: retryAccountCheck,
  } = useNearAccountStatusMap(shownRows.map((row) => row.accountId));
  const allFound =
    shownRows.length > 0 &&
    accountStatuses.every((status) => status === 'found');
  const canSubmit = !pending && planResult.ok && allFound;
  const cap = pool.length;
  const activeRow =
    shownRows.find((row) => row.key === activeKey) ?? shownRows[0];
  const activeIndex = activeRow
    ? shownRows.findIndex((row) => row.key === activeRow.key)
    : -1;
  const activeStatus =
    activeIndex >= 0 ? (accountStatuses[activeIndex] ?? 'idle') : 'idle';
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
    disabled: pending,
    primaryVariant: 'danger',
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
    setRows((prev) => {
      const next = [...prev, { key, accountId: '', note: '' }];
      if (prev.length === 1 && next[0]) {
        next[0] = { ...next[0], note: sharedNote };
      }
      return next;
    });
    setActiveKey(key);
  }

  function removeRow(key: string) {
    if (pending) return;
    const next = rows.filter((row) => row.key !== key);
    if (next.length === rows.length || next.length < 1) return;
    if (next.length === 1 && next[0]) {
      setSharedNote(next[0].note);
    }
    setRows(next);
    if (activeKey === key) setActiveKey(next[0]?.key ?? '');
  }

  async function handleSubmit() {
    if (pending) return;
    if (!canSubmit || !planResult.ok) {
      setAttempted(true);
      const firstBad = shownRows.findIndex((row, index) => {
        const id = normalizeNearAccountId(row.accountId);
        if (!id) return true;
        if (ownerId && accountIdsEqual(id, ownerId)) return true;
        const status = accountStatuses[index] ?? 'idle';
        return status !== 'found';
      });
      const key = shownRows[firstBad >= 0 ? firstBad : 0]?.key;
      const field = key ? labelRefs.current.get(key) : null;
      const input = field?.querySelector('input');
      input?.focus();
      field?.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
      });
      return;
    }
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
      const detail: ScarceTransferSuccessDetail = {
        tokenId: first.tokenId,
        receiverId: first.receiverId,
        sent: entries,
      };
      onConfirmed?.(detail);
      onCloseRequest?.(session);
      const reader = createReadOnlyOnSocialClient();
      void Promise.all(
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
      )
        .catch(() => undefined)
        .then(() => {
          onSuccess?.(detail);
        });
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg: txToastError.transferScarceFailed,
      });
    } finally {
      setPending(false);
    }
  }

  const title = item.title?.trim() || 'Scarce';
  const copyMark = heldEditionDrawerLine(item.tokenId, item.mediumKind);
  const mediaUrl = item.mediaUrl?.trim() || null;
  const playable = item.playable ?? (openedWithMedia ? hydratedPlayable : null);
  const playables = item.playables ?? hydratedPlayables ?? undefined;
  const clipSession = scarceTransferClipSession(item);
  const assigned = pool.slice(0, shownRows.length);
  const listed = assigned.some((copy) => copy.listingKind != null);
  const planHint = planResult.ok
    ? null
    : planResult.reason === 'Choose another account.'
      ? null
      : scarceSendPlanHint(planResult.reason);
  const hintParts = [
    !searchActive && listed
      ? shownRows.length > 1
        ? 'Listed copies come off sale.'
        : 'This comes off sale.'
      : '',
    planHint ?? '',
    !searchActive && accountCheckFailed.some(Boolean)
      ? 'Could not check this account.'
      : '',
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
          postcard={collectionCoverPostcard(item.mediumKind)}
          {...(clipSession
            ? {
                persist: clipSession,
                creatorId: clipSession.creatorId ?? null,
              }
            : {})}
        />
      ) : mediaUrl ? (
        <ScarceBuyCover
          src={mediaUrl}
          label={title}
          postcard={collectionCoverPostcard(item.mediumKind)}
        />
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
            onAccountChange={(accountId) => {
              setAttempted(false);
              updateRow(row.key, { accountId });
            }}
            onNoteChange={(note) => updateRow(row.key, { note })}
            onRemove={() => removeRow(row.key)}
            status={accountStatuses[index] ?? 'idle'}
            copyLabel={
              shownRows.length > 1 && assigned[index]
                ? heldEditionLabel(
                    assigned[index]!.tokenId,
                    assigned[index]!.mediumKind ?? item.mediumKind
                  )
                : null
            }
            searchOpen={searchActive && activeRow?.key === row.key}
            excludeAccountIds={excludeAccountIds}
            attempted={attempted}
            onPick={(accountId) => {
              setAttempted(false);
              updateRow(row.key, { accountId });
            }}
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
          {shownRows.length} of {cap} copies
        </p>
      ) : null}

      {shownRows.length <= 1 ? (
        <div className="scarce-transfer-note">
          <label
            className="guild-field scarce-transfer-recipient"
            htmlFor={`${formId}-note`}
          >
            <span>Note</span>
            <textarea
              id={`${formId}-note`}
              className={osFieldBorderedClassName}
              value={sharedNote}
              maxLength={SCARCE_SEND_NOTE_MAX}
              rows={3}
              disabled={pending}
              placeholder="Optional"
              onChange={(event) => setSharedNote(event.target.value)}
            />
          </label>
          <p className="profile-support-hint">Anyone can see this note.</p>
        </div>
      ) : null}

      {hintParts.length > 0 ? (
        <p className="profile-support-hint">{hintParts.join(' ')}</p>
      ) : null}
      {!searchActive && accountCheckFailed.some(Boolean) ? (
        <OsChipAction onClick={retryAccountCheck} disabled={pending}>
          Try again
        </OsChipAction>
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
  status,
  copyLabel,
  searchOpen,
  excludeAccountIds,
  attempted,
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
  status: NearAccountStatus;
  copyLabel: string | null;
  searchOpen: boolean;
  excludeAccountIds: string[];
  attempted: boolean;
  onPick: (accountId: string) => void;
}) {
  const normalized = normalizeNearAccountId(row.accountId);
  const isSelf = Boolean(ownerId && accountIdsEqual(normalized, ownerId));
  const empty = !normalized;
  const formatError = empty ? '' : getNearAccountInputError(row.accountId);
  const fieldError = !attempted
    ? ''
    : empty
      ? ''
      : isSelf
        ? 'Choose another account.'
        : formatError
          ? formatError
          : status === 'missing'
            ? `No NEAR account found for ${fallbackLabel(normalized)}.`
            : '';
  const markMissing = attempted && empty;
  const statusClass = isSelf ? 'is-taken' : nearAccountStatusClass(status);

  return (
    <div className="scarce-send-recipient">
      <label
        ref={labelRef}
        className="guild-field scarce-transfer-recipient"
        htmlFor={`${formId}-to-${row.key}`}
        onFocus={onFocus}
      >
        <span>
          {markMissing ? 'Required' : many ? `To ${index + 1}` : 'To'}
          {copyLabel ? ` · ${copyLabel}` : ''}
        </span>
        <NearAccountField
          id={`${formId}-to-${row.key}`}
          inputRef={index === 0 ? markSheetInitialField : undefined}
          value={row.accountId}
          onValueChange={onAccountChange}
          disabled={pending}
          placeholder={nearAccountPlaceholder()}
          status={isSelf ? 'found' : status}
          statusClass={statusClass}
          aria-invalid={
            markMissing ||
            isSelf ||
            status === 'invalid' ||
            status === 'missing' ||
            Boolean(fieldError)
          }
        />
      </label>
      {fieldError ? (
        <p className="profile-support-error" role="alert">
          {fieldError}
        </p>
      ) : null}
      {many ? (
        <div className="scarce-transfer-note">
          <label
            className="guild-field scarce-transfer-recipient"
            htmlFor={`${formId}-note-${row.key}`}
          >
            <span>Note</span>
            <textarea
              id={`${formId}-note-${row.key}`}
              className={osFieldBorderedClassName}
              value={row.note}
              maxLength={SCARCE_SEND_NOTE_MAX}
              rows={3}
              disabled={pending}
              placeholder="Optional"
              aria-label={`Note for recipient ${index + 1}`}
              onChange={(event) => onNoteChange(event.target.value)}
              onFocus={onFocus}
            />
          </label>
          <p className="profile-support-hint">Anyone can see this note.</p>
        </div>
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
