'use client';

import { useCallback, useId, useMemo, useState } from 'react';
import {
  CollectionQtyStepper,
  DiscardConfirmSheet,
  MultiplyIcon,
  OsFieldRemove,
  OsHugSheet,
  OsSheetAction,
  OsSheetActions,
  profileAvatarPriorityForIndex,
  useDiscardConfirm,
} from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { ProfileAccountMultiAddField } from '@/components/profile/profile-account-multi-add-field';
import { StandingIdentity } from '@/components/profile/standing-identity';
import {
  equalizeRoyaltyShares,
  formatRoyaltyPercent,
  MAX_ROYALTY_RECIPIENTS,
  setRoyaltySharePercent,
  validateRoyaltyShares,
  type RoyaltySplitShare,
} from '@/features/scarces/scarce-royalty';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { accountIdsEqual } from '@/lib/account-match';
import { displayName, fallbackLabel } from '@/lib/profile-display';

interface FaceCache {
  name: string;
  avatarUrl: string | null;
}

interface ScarceRoyaltySplitSheetProps {
  open: boolean;
  onClose: () => void;
  onClosed?: () => void;
  totalBps: number;
  primaryAccountId: string;
  shares: RoyaltySplitShare[];
  onSharesChange: (next: RoyaltySplitShare[]) => void;
  pending?: boolean;
  zIndex?: number;
}

/**
 * Hug sheet to split the resale royalty cut across up to 10 accounts.
 * Shares are percents of the cut (must sum to 100%), not of the sale.
 */
export function ScarceRoyaltySplitSheet({
  open,
  onClose,
  onClosed,
  totalBps,
  primaryAccountId,
  shares,
  onSharesChange,
  pending = false,
  zIndex = 60,
}: ScarceRoyaltySplitSheetProps) {
  const editTitleId = useId();
  const [draft, setDraft] = useState<RoyaltySplitShare[]>(shares);
  const [faceCache, setFaceCache] = useState<Record<string, FaceCache>>({});
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  const accountIds = useMemo(
    () => draft.map((share) => share.accountId),
    [draft]
  );
  const profiles = usePostAuthorProfiles(accountIds);

  const shareError = validateRoyaltyShares(draft);
  const canSave = shareError == null && !pending;
  const atCap = draft.length >= MAX_ROYALTY_RECIPIENTS;

  const rememberFace = useCallback(
    (
      accountId: string,
      face?: { name?: string | null; avatarUrl?: string | null }
    ) => {
      const name =
        face?.name?.trim() ||
        profiles[accountId]?.displayName?.trim() ||
        fallbackLabel(accountId);
      const avatarUrl =
        face?.avatarUrl ?? profiles[accountId]?.avatarUrl ?? null;
      setFaceCache((prev) => ({
        ...prev,
        [accountId]: { name, avatarUrl },
      }));
    },
    [profiles]
  );

  const faceFor = useCallback(
    (accountId: string) => {
      const cached = faceCache[accountId];
      const profile = profiles[accountId];
      return {
        name:
          cached?.name ||
          profile?.displayName?.trim() ||
          displayName(accountId, profile?.displayName) ||
          fallbackLabel(accountId),
        avatarUrl: cached?.avatarUrl ?? profile?.avatarUrl ?? null,
      };
    },
    [faceCache, profiles]
  );

  const isSelected = useCallback(
    (accountId: string) =>
      draft.some((share) => accountIdsEqual(share.accountId, accountId)),
    [draft]
  );

  const addAccount = useCallback(
    (
      accountId: string,
      face?: { name?: string | null; avatarUrl?: string | null }
    ) => {
      const id = accountId.trim();
      if (!id || isSelected(id) || pending || atCap) return false;
      rememberFace(id, face);
      setDraft(equalizeRoyaltyShares([...draft.map((s) => s.accountId), id]));
      return true;
    },
    [atCap, draft, isSelected, pending, rememberFace]
  );

  const removeAccount = useCallback(
    (accountId: string) => {
      if (pending || draft.length <= 1) return;
      const nextIds = draft
        .map((share) => share.accountId)
        .filter((id) => !accountIdsEqual(id, accountId));
      setDraft(equalizeRoyaltyShares(nextIds));
      setEditingAccountId(null);
      setConfirmingRemove(false);
    },
    [draft, pending]
  );

  const editingShare = editingAccountId
    ? draft.find((share) => accountIdsEqual(share.accountId, editingAccountId))
    : null;
  const editingFace = editingAccountId
    ? { accountId: editingAccountId, ...faceFor(editingAccountId) }
    : null;

  const openEdit = useCallback((accountId: string) => {
    setEditingAccountId(accountId);
    setConfirmingRemove(false);
  }, []);

  const closeEdit = useCallback(() => {
    setEditingAccountId(null);
    setConfirmingRemove(false);
  }, []);

  const setEditPercent = useCallback((accountId: string, percent: number) => {
    setDraft((prev) => setRoyaltySharePercent(prev, accountId, percent));
    setConfirmingRemove(false);
  }, []);

  const handleSave = useCallback(() => {
    if (!canSave) return;
    onSharesChange(draft);
    onClose();
  }, [canSave, draft, onClose, onSharesChange]);

  const dirty =
    draft.length !== shares.length ||
    draft.some(
      (share, index) =>
        !accountIdsEqual(share.accountId, shares[index]!.accountId) ||
        share.percent !== shares[index]!.percent
    );
  // Closing keeps a split that adds up, like Done; one that doesn't asks first.
  const { discardConfirmOpen, requestCloseOrConfirm, keepEditing, discard } =
    useDiscardConfirm({
      open,
      dirty: dirty && !canSave,
      pending,
      onClose,
    });
  const closeFromChrome = useCallback(() => {
    if (dirty && canSave) {
      handleSave();
      return;
    }
    if (requestCloseOrConfirm()) onClose();
  }, [dirty, canSave, handleSave, requestCloseOrConfirm, onClose]);

  const totalLabel = formatRoyaltyPercent(totalBps);

  return (
    <>
      <OsHugSheet
        open={open}
        onClose={closeFromChrome}
        onClosed={onClosed}
        chrome="choice"
        label="Royalty split"
        copy={`Share of the ${totalLabel}% resale cut`}
        closeAriaLabel="Close royalty split"
        backdropLabel="Close royalty split"
        zIndex={zIndex}
        panelClassName="collection-allowlist-sheet-panel os-sheet-cap-standard"
        bodyClassName="collection-allowlist-sheet-body"
        footer={
          <div className="guild-add-member-footer">
            <OsSheetActions layout="stack" tone="frosted-primary" borderless>
              <OsSheetAction
                type="button"
                variant="primary"
                ready={canSave}
                disabled={!canSave}
                onClick={handleSave}
              >
                {shareError && draft.length > 0 ? 'Fix shares' : 'Done'}
              </OsSheetAction>
            </OsSheetActions>
          </div>
        }
      >
        <div className="collection-allowlist-sheet guild-add-member-sheet">
          <ProfileAccountMultiAddField
            active={open}
            id="scarce-royalty-account"
            excludeAccountIds={accountIds}
            viewerAccountId={primaryAccountId || null}
            disabled={pending}
            atCap={atCap}
            onAdd={addAccount}
          />

          {draft.length > 0 ? (
            <div className="collection-allowlist-section">
              <div className="collection-allowlist-members-head">
                <p className="collection-allowlist-section-label">
                  Split · {draft.length}
                </p>
                {draft.length > 1 ? (
                  <button
                    type="button"
                    className="os-text-action os-disabled-ink"
                    disabled={pending}
                    onClick={() =>
                      setDraft(
                        equalizeRoyaltyShares(
                          draft.map((share) => share.accountId)
                        )
                      )
                    }
                  >
                    Equalize
                  </button>
                ) : null}
              </div>
              <ul className="collection-allowlist-selected">
                {draft.map((share, index) => {
                  const face = faceFor(share.accountId);
                  return (
                    <li
                      key={share.accountId}
                      className="collection-allowlist-chip"
                    >
                      <button
                        type="button"
                        className="collection-allowlist-chip-main os-disabled-ink"
                        disabled={pending}
                        aria-label={`Edit @${fallbackLabel(share.accountId)}, ${share.percent}%`}
                        onClick={() => openEdit(share.accountId)}
                      >
                        <AccountAvatar
                          accountId={share.accountId}
                          src={face.avatarUrl}
                          fallbackInitial={face.name}
                          size="sm"
                          priority={profileAvatarPriorityForIndex(index)}
                          className="collection-allowlist-chip-avatar"
                        />
                        <span className="collection-allowlist-chip-label">
                          @{fallbackLabel(share.accountId)}
                        </span>
                        <span className="collection-allowlist-chip-cap">
                          {share.percent}%
                        </span>
                      </button>
                      <button
                        type="button"
                        className="collection-allowlist-chip-remove os-disabled-ink"
                        disabled={pending || draft.length <= 1}
                        aria-label={`Remove @${fallbackLabel(share.accountId)}`}
                        onClick={() => removeAccount(share.accountId)}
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
          ) : null}

          {!atCap ? (
            <p className="guild-add-member-hint">
              {draft.length <= 1
                ? `They earn the full ${totalLabel}% on resales. Add accounts to split.`
                : `Resale cut stays ${totalLabel}% — split across ${draft.length} accounts.`}
            </p>
          ) : null}

          {shareError ? (
            <p className="guild-form-error" role="alert">
              {shareError}
            </p>
          ) : null}
        </div>
      </OsHugSheet>

      <OsHugSheet
        open={editingShare != null && editingFace != null}
        onClose={closeEdit}
        chrome="choice"
        label="Share"
        {...(confirmingRemove ? { copy: 'Confirm removal' } : {})}
        closeAriaLabel="Close share"
        backdropLabel="Close share edit"
        zIndex={zIndex + 2}
        titleId={editTitleId}
        panelClassName="collection-allowlist-edit-sheet-panel os-sheet-cap-short"
        bodyClassName="collection-allowlist-edit-sheet-body"
        footer={
          editingFace ? (
            <div className="guild-add-member-footer">
              <OsSheetActions layout="stack" tone="frosted-primary" borderless>
                <OsSheetAction
                  type="button"
                  variant={confirmingRemove ? 'danger' : 'primary'}
                  ready
                  onClick={
                    confirmingRemove
                      ? () => removeAccount(editingFace.accountId)
                      : closeEdit
                  }
                  onBlur={
                    confirmingRemove
                      ? () => setConfirmingRemove(false)
                      : undefined
                  }
                >
                  {confirmingRemove ? 'Remove?' : 'Done'}
                </OsSheetAction>
              </OsSheetActions>
            </div>
          ) : undefined
        }
      >
        {editingFace && editingShare ? (
          <div className="collection-allowlist-edit">
            <div
              className={`collection-allowlist-edit-row${
                confirmingRemove ? ' is-removing' : ''
              }`}
            >
              <div className="standing-row-main collection-allowlist-edit-main">
                <StandingIdentity
                  accountId={editingFace.accountId}
                  profileName={editingFace.name}
                  avatarUrl={editingFace.avatarUrl}
                />
              </div>
              <div className="standing-row-aside collection-allowlist-edit-aside">
                <CollectionQtyStepper
                  className="collection-allowlist-edit-qty scarce-royalty-split-qty"
                  value={editingShare.percent}
                  min={1}
                  max={draft.length <= 1 ? 100 : 100 - (draft.length - 1)}
                  displayMax={100}
                  disabled={confirmingRemove || pending || draft.length <= 1}
                  suffix="%"
                  aria-label="Share percent of royalty cut"
                  decreaseLabel="Decrease share"
                  increaseLabel="Increase share"
                  onChange={(next) =>
                    setEditPercent(editingFace.accountId, next)
                  }
                />
                {draft.length > 1 ? (
                  <OsFieldRemove
                    variant="danger"
                    ready
                    aria-pressed={confirmingRemove}
                    aria-label={
                      confirmingRemove
                        ? `Cancel remove @${fallbackLabel(editingFace.accountId)}`
                        : `Remove @${fallbackLabel(editingFace.accountId)}`
                    }
                    onClick={() => setConfirmingRemove((value) => !value)}
                  />
                ) : null}
              </div>
            </div>
            <p className="guild-add-member-hint">
              Of the {totalLabel}% resale cut.
            </p>
          </div>
        ) : null}
      </OsHugSheet>

      <DiscardConfirmSheet
        open={discardConfirmOpen}
        onDiscard={discard}
        onKeepEditing={keepEditing}
      />
    </>
  );
}
