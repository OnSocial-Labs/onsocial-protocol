'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MultiplyIcon,
  OsHugSheet,
  OsSheetAction,
  OsSheetActions,
  profileAvatarPriorityForIndex,
  useScrollLock,
} from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { ProfileAccountMultiAddField } from '@/components/profile/profile-account-multi-add-field';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import {
  fetchCollectionRedeemers,
  MAX_COLLECTION_REDEEMERS,
} from '@/features/scarces/ticket-redeemers';
import type { PassStaffVoice } from '@/features/scarces/ticket-pass-payload';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { accountIdsEqual } from '@/lib/account-match';
import { OsRowAction } from '@/lib/os-row-action';
import { displayName, fallbackLabel } from '@/lib/profile-display';
import { SHEET_Z } from '@/lib/sheet-z';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

function sortedAccountKey(accounts: string[]): string {
  return [...accounts]
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join('\0');
}

function saveStaffLabel(
  count: number,
  pending: boolean,
  dirty: boolean
): string {
  if (pending) return 'Saving…';
  if (!dirty) return 'Done';
  if (count === 0) return 'Clear staff';
  if (count === 1) return 'Save 1 account';
  return `Save ${count} accounts`;
}

/**
 * Creator Door / redeem staff manager — draft roster, one wallet confirm.
 * Account field + chips match royalty split / allowlist pickers.
 */
export function CollectionDoorStaffManager({
  collectionId,
  creatorId,
  voice = 'admit',
  hideRow = false,
  open: openProp,
  onOpenChange,
}: {
  collectionId: string;
  creatorId: string;
  voice?: PassStaffVoice;
  /** Owner Manage already opens this sheet — skip the second Manage row. */
  hideRow?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { isConnected, accountId, getSigningWallet } = useAppWallet();
  const { setTxResult, trackTransaction } = useAppTransactionFeedback();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = openProp ?? uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      onOpenChange?.(next);
      if (openProp === undefined) setUncontrolledOpen(next);
    },
    [onOpenChange, openProp]
  );
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  /** Last confirmed on-chain roster (for the Manage button + dirty check). */
  const [saved, setSaved] = useState<string[]>([]);
  /** Editable draft while the sheet is open. */
  const [draft, setDraft] = useState<string[]>([]);
  const [draftFaces, setDraftFaces] = useState<
    Record<string, { name: string | null; avatarUrl: string | null }>
  >({});
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** True after a successful roster fetch while the sheet is open. */
  const [rosterReady, setRosterReady] = useState(false);
  const draftRef = useRef(draft);
  const savedRef = useRef(saved);
  useEffect(() => {
    draftRef.current = draft;
    savedRef.current = saved;
  }, [draft, saved]);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setClosing(false);
      setLoadError(null);
      setRosterReady(false);
      setDraft(saved);
    }
  }

  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const isCreator =
    Boolean(accountId) && accountIdsEqual(accountId!, creatorId);

  useEffect(() => {
    if (!isCreator) return;
    void fetchCollectionRedeemers(collectionId).then((roster) => {
      if (!roster) return;
      setSaved(roster.redeemers);
    });
  }, [collectionId, isCreator]);

  useEffect(() => {
    if (!sheetOpen) return;
    let live = true;
    void fetchCollectionRedeemers(collectionId).then((roster) => {
      if (!live) return;
      if (!roster) {
        setLoadError('Could not load door staff.');
        // Keep last-known saved/draft — never clear into an empty replace.
        setRosterReady(false);
        return;
      }
      setLoadError(null);
      const wasDirty =
        sortedAccountKey(draftRef.current) !==
        sortedAccountKey(savedRef.current);
      setSaved(roster.redeemers);
      if (!wasDirty) setDraft(roster.redeemers);
      setRosterReady(true);
    });
    return () => {
      live = false;
    };
  }, [collectionId, sheetOpen]);

  const profileIds = useMemo(
    () => Array.from(new Set([...saved, ...draft])),
    [draft, saved]
  );
  const profiles = usePostAuthorProfiles(profileIds);

  const requestClose = useCallback(() => setClosing(true), []);
  const handleClosed = useCallback(() => {
    setClosing(false);
    setOpen(false);
  }, [setOpen]);

  const isDraftStaff = useCallback(
    (target: string) =>
      draft.some((id) => accountIdsEqual(id, target)) ||
      accountIdsEqual(target, creatorId),
    [creatorId, draft]
  );

  const addToDraft = useCallback(
    (
      accountId: string,
      face?: { name?: string | null; avatarUrl?: string | null }
    ) => {
      if (pending) return false;
      const account = accountId.trim().toLowerCase();
      if (!account || isDraftStaff(account)) return false;
      if (draft.length >= MAX_COLLECTION_REDEEMERS) return false;
      setDraft((prev) => [...prev, account]);
      setDraftFaces((prev) => ({
        ...prev,
        [account]: {
          name: face?.name ?? null,
          avatarUrl: face?.avatarUrl ?? null,
        },
      }));
      return true;
    },
    [draft.length, isDraftStaff, pending]
  );

  const removeFromDraft = useCallback(
    (account: string) => {
      if (pending) return;
      setDraft((prev) => prev.filter((id) => !accountIdsEqual(id, account)));
    },
    [pending]
  );

  const dirty = sortedAccountKey(draft) !== sortedAccountKey(saved);

  const handleSave = useCallback(async () => {
    if (!isConnected || !isCreator || pending || !dirty || !rosterReady) return;
    setPending(true);
    try {
      const { accountId: signerId, wallet } = await getSigningWallet();
      const os = createAppScarcesWalletClient(signerId, wallet);
      const response = await os.scarces.collections.setRedeemers(
        collectionId,
        draft
      );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.updatingDoorStaff,
        successMessage: txToastSuccess.doorStaffUpdated,
        failureMessage: txToastError.updateDoorStaffFailed,
      });
      if (confirmed) {
        setSaved(draft);
        requestClose();
      }
    } catch (error) {
      if (isWalletUserCancellation(error)) return;
      setTxResult({
        type: 'error',
        msg: plainCaughtFailure(txToastError.updateDoorStaffFailed),
      });
    } finally {
      setPending(false);
    }
  }, [
    collectionId,
    dirty,
    draft,
    getSigningWallet,
    isConnected,
    isCreator,
    pending,
    requestClose,
    rosterReady,
    setTxResult,
    trackTransaction,
  ]);

  const fieldExcludeIds = draft;

  if (!isCreator) return null;

  const atCap = draft.length >= MAX_COLLECTION_REDEEMERS;
  const staffNoun = voice === 'redeem' ? 'redeem staff' : 'door staff';
  const canPrimary = dirty
    ? isConnected && !pending && rosterReady && !loadError
    : !pending && rosterReady && !loadError;

  const sheet = (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      chrome="choice"
      stack="auto"
      label={voice === 'redeem' ? 'Redeem staff' : 'Door staff'}
      copy={
        voice === 'redeem'
          ? 'Who can Redeem at the counter'
          : 'Who can Admit at the door'
      }
      closeAriaLabel={
        voice === 'redeem' ? 'Close redeem staff' : 'Close door staff'
      }
      backdropLabel={
        voice === 'redeem' ? 'Close redeem staff' : 'Close door staff'
      }
      zIndex={SHEET_Z.list}
      panelClassName="scarce-commerce-sheet-panel collection-allowlist-sheet-panel os-sheet-cap-standard"
      bodyClassName="scarce-commerce-sheet-body collection-allowlist-sheet-body"
      footer={
        <div className="guild-add-member-footer">
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="primary"
              ready={canPrimary}
              disabled={!canPrimary}
              pending={pending}
              pendingLabel="Saving…"
              onClick={() => {
                if (!dirty) {
                  requestClose();
                  return;
                }
                void handleSave();
              }}
            >
              {saveStaffLabel(draft.length, pending, dirty)}
            </OsSheetAction>
          </OsSheetActions>
        </div>
      }
    >
      <div className="ticket-door-staff collection-allowlist-sheet guild-add-member-sheet">
        <p className="ticket-door-lead">
          {voice === 'redeem'
            ? `Add up to ${MAX_COLLECTION_REDEEMERS} wallets that can redeem coupons. You always can.`
            : `Add up to ${MAX_COLLECTION_REDEEMERS} wallets that can check in passes. You always can.`}
        </p>

        <ProfileAccountMultiAddField
          active={sheetOpen}
          id={
            voice === 'redeem'
              ? 'collection-redeem-staff-account'
              : 'collection-door-staff-account'
          }
          excludeAccountIds={fieldExcludeIds}
          blockedAccountIds={[creatorId]}
          viewerAccountId={accountId ?? null}
          disabled={pending}
          atCap={atCap}
          initialFocus
          onAdd={addToDraft}
        />

        {loadError ? (
          <p className="ticket-door-error" role="alert">
            {loadError}
          </p>
        ) : null}

        {draft.length > 0 ? (
          <div className="collection-allowlist-section">
            <div className="collection-allowlist-members-head">
              <p className="collection-allowlist-section-label">
                Staff · {draft.length}
              </p>
              {draft.length > 0 ? (
                <button
                  type="button"
                  className="os-text-action os-disabled-ink"
                  disabled={pending}
                  onClick={() => setDraft([])}
                >
                  Clear
                </button>
              ) : null}
            </div>
            <ul className="collection-allowlist-selected">
              {draft.map((account, index) => {
                const face = profiles[account];
                const snap = draftFaces[account];
                const name = displayName(
                  account,
                  face?.displayName || snap?.name || undefined
                );
                return (
                  <li key={account} className="collection-allowlist-chip">
                    <span className="collection-allowlist-chip-main os-disabled-ink">
                      <AccountAvatar
                        accountId={account}
                        kind={face?.kind}
                        src={face?.avatarUrl ?? snap?.avatarUrl ?? null}
                        fallbackInitial={name}
                        size="sm"
                        priority={profileAvatarPriorityForIndex(index)}
                        className="collection-allowlist-chip-avatar"
                      />
                      <span className="collection-allowlist-chip-label">
                        @{fallbackLabel(account)}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="collection-allowlist-chip-remove os-disabled-ink"
                      disabled={pending}
                      aria-label={`Remove @${fallbackLabel(account)}`}
                      onClick={() => removeFromDraft(account)}
                    >
                      <MultiplyIcon
                        aria-hidden
                        className="collection-allowlist-chip-remove-icon"
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <p className="ticket-door-hint">No {staffNoun} yet.</p>
        )}
      </div>
    </OsHugSheet>
  );

  if (hideRow) return sheet;

  return (
    <div className="collection-door-staff">
      <div className="collection-reading-row">
        <p className="collection-section-label">
          {voice === 'redeem' ? 'Redeem staff' : 'Door staff'}
        </p>
        <OsRowAction onClick={() => setOpen(true)}>
          {saved.length > 0 ? `${saved.length} · Manage` : 'Manage'}
        </OsRowAction>
      </div>
      {sheet}
    </div>
  );
}
