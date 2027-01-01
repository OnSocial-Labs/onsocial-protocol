'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { GrantView } from '@onsocial/sdk';
import {
  OsActionDrawerConfirm,
  OsField,
  OsHugSheet,
  OsSheetAction,
  OsSheetActions,
  OsSurfaceRow,
  OsSurfaceRowList,
  profileAvatarPriorityForIndex,
} from '@onsocial/ui';
import { ListLoadError } from '@/components/panels/list-load-error';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { NearAccountField } from '@/components/ui/near-account-field';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import {
  nearAccountStatusClass,
  useNearAccountStatus,
} from '@/hooks/use-near-account-status';
import {
  DELEGATE_COPY,
  DELEGATE_ROLE_CREATE,
  DELEGATE_ROLE_WRITE,
  DELEGATE_STORAGE_PRESETS,
  buildDelegateGrantPayload,
  delegateFormRoleLabel,
  delegateRevokeConfirmBody,
  delegateRowDescription,
  filterPersonalAccountGrants,
  isSelfDelegateAccount,
  listAllOwnerGrants,
  mapDelegateReadError,
  mapDelegateWriteError,
  type DelegateExpiryPreset,
  type DelegateRole,
  type DelegateScope,
} from '@/lib/account-delegates';
import {
  nearAccountPlaceholder,
  normalizeNearAccountId,
} from '@/lib/app-near-account';
import { createAppOnSocialClient } from '@/lib/create-app-onsocial-client';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { SHEET_Z } from '@/lib/sheet-z';
import './account-delegates.css';

type SheetMode = 'list' | 'add' | 'revoke';

function DelegateChoiceRow({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: ReadonlyArray<{ id: string; label: string }>;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <OsField label={label}>
      <div className="os-choice-chip-row" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            className={`os-surface-chip os-choice-chip${
              value === option.id ? ' is-selected' : ''
            }`}
            aria-pressed={value === option.id}
            disabled={disabled}
            onClick={() => onChange(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </OsField>
  );
}

export function AccountDelegatesSheet({
  open,
  onClose,
  accountId,
}: {
  open: boolean;
  onClose: () => void;
  accountId: string;
}) {
  const { getSigningWallet } = useAppWallet();
  const accountFieldId = useId();
  const [grants, setGrants] = useState<GrantView[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<SheetMode>('list');
  const [revoking, setRevoking] = useState<GrantView | null>(null);
  const [writePending, setWritePending] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);

  const [accountInput, setAccountInput] = useState('');
  const [role, setRole] = useState<DelegateRole>(DELEGATE_ROLE_CREATE);
  const [scope, setScope] = useState<DelegateScope>('posts');
  const [expiry, setExpiry] = useState<DelegateExpiryPreset>('none');
  const [limitStorage, setLimitStorage] = useState(false);
  const [byteCap, setByteCap] = useState<string | null>(null);
  const [accountTouched, setAccountTouched] = useState(false);

  const accountStatus = useNearAccountStatus(accountInput);
  const normalizedAccount = normalizeNearAccountId(accountInput);
  const selfAccount = isSelfDelegateAccount(accountId, normalizedAccount);

  const granteeIds = useMemo(
    () =>
      grants
        .map((grant) => grant.grantee?.trim() ?? '')
        .filter(Boolean),
    [grants]
  );
  const profiles = usePostAuthorProfiles(granteeIds);

  const resetForm = useCallback(() => {
    setAccountInput('');
    setRole(DELEGATE_ROLE_CREATE);
    setScope('posts');
    setExpiry('none');
    setLimitStorage(false);
    setByteCap(null);
    setAccountTouched(false);
    setWriteError(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = createReadOnlyOnSocialClient();
      const listed = await listAllOwnerGrants(
        (owner, opts) => client.permissions.listGrants(owner, opts),
        accountId
      );
      setGrants(filterPersonalAccountGrants(listed.grants, accountId));
      setTruncated(listed.truncated);
    } catch {
      setError(mapDelegateReadError());
      setTruncated(false);
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [open, load]);

  const handleClose = () => {
    setMode('list');
    setRevoking(null);
    setWritePending(false);
    resetForm();
    onClose();
  };

  const accountHint = (() => {
    if (selfAccount && accountStatus === 'found') {
      return DELEGATE_COPY.selfAccount;
    }
    if (!accountTouched) return null;
    if (accountStatus === 'missing' || accountStatus === 'invalid') {
      return DELEGATE_COPY.accountMissing;
    }
    if (!normalizedAccount) return DELEGATE_COPY.accountNeeded;
    return null;
  })();

  const canSubmitAdd =
    accountStatus === 'found' && !selfAccount && Boolean(normalizedAccount);

  const submitAdd = async () => {
    setAccountTouched(true);
    if (!canSubmitAdd) return;
    setWritePending(true);
    setWriteError(null);
    try {
      const { wallet, accountId: signingAccountId } = await getSigningWallet({
        keepPreferredAccount: true,
      });
      const payload = buildDelegateGrantPayload({
        owner: signingAccountId,
        grantee: normalizedAccount,
        role,
        scope,
        expiry,
        byteCap: limitStorage ? byteCap : null,
      });
      await createAppOnSocialClient(
        signingAccountId,
        wallet
      ).permissions.grant(
        payload.grantee,
        payload.path,
        payload.level,
        payload.expiresAt,
        payload.byteCap
      );
      resetForm();
      setMode('list');
      await load();
    } catch (cause) {
      setWriteError(mapDelegateWriteError(cause, DELEGATE_COPY.grantFailed));
    } finally {
      setWritePending(false);
    }
  };

  const confirmRevoke = async () => {
    if (!revoking?.grantee) return;
    setWritePending(true);
    setWriteError(null);
    try {
      const { wallet, accountId: signingAccountId } = await getSigningWallet({
        keepPreferredAccount: true,
      });
      await createAppOnSocialClient(
        signingAccountId,
        wallet
      ).permissions.revoke(revoking.grantee, revoking.path);
      setRevoking(null);
      setMode('list');
      await load();
    } catch (cause) {
      setWriteError(mapDelegateWriteError(cause, DELEGATE_COPY.revokeFailed));
    } finally {
      setWritePending(false);
    }
  };

  return (
    <OsHugSheet
      open={open}
      onClose={handleClose}
      label="Delegates"
      zIndex={SHEET_Z.nested}
      panelClassName="account-delegates-sheet"
      chrome="plain"
    >
      <div className="account-delegates">
        {mode === 'revoke' && revoking ? (
          <>
            <OsActionDrawerConfirm
              variant="danger"
              confirmLabel="Revoke"
              pending={writePending}
              pendingLabel="Revoking"
              body={delegateRevokeConfirmBody(revoking, accountId, grants)}
              onConfirm={() => void confirmRevoke()}
              onCancel={() => {
                setRevoking(null);
                setMode('list');
                setWriteError(null);
              }}
            />
            {writeError ? (
              <p className="profile-support-error" role="alert">
                {writeError}
              </p>
            ) : null}
          </>
        ) : mode === 'add' ? (
          <form
            className="account-delegates-form hub-manage-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submitAdd();
            }}
          >
            <OsField label="Account" htmlFor={accountFieldId}>
              <NearAccountField
                id={accountFieldId}
                value={accountInput}
                onValueChange={(value) => {
                  setAccountInput(value);
                  setWriteError(null);
                }}
                placeholder={nearAccountPlaceholder()}
                status={accountStatus}
                statusClass={nearAccountStatusClass(accountStatus)}
                aria-invalid={Boolean(accountHint)}
                disabled={writePending}
              />
            </OsField>
            {accountHint ? (
              <p className="profile-support-error" role="alert">
                {accountHint}
              </p>
            ) : null}
            <DelegateChoiceRow
              label="Role"
              value={String(role)}
              disabled={writePending}
              options={[
                {
                  id: String(DELEGATE_ROLE_CREATE),
                  label: delegateFormRoleLabel(DELEGATE_ROLE_CREATE, scope),
                },
                {
                  id: String(DELEGATE_ROLE_WRITE),
                  label: delegateFormRoleLabel(DELEGATE_ROLE_WRITE, scope),
                },
              ]}
              onChange={(id) =>
                setRole(
                  Number(id) === DELEGATE_ROLE_WRITE
                    ? DELEGATE_ROLE_WRITE
                    : DELEGATE_ROLE_CREATE
                )
              }
            />
            <DelegateChoiceRow
              label="Scope"
              value={scope}
              disabled={writePending}
              options={[
                { id: 'posts', label: 'Posts' },
                { id: 'whole', label: 'Whole account' },
              ]}
              onChange={(id) => setScope(id === 'whole' ? 'whole' : 'posts')}
            />
            {scope === 'whole' ? (
              <p className="standing-panel-empty-primary" role="status">
                {DELEGATE_COPY.wholeAccountNote}
              </p>
            ) : null}
            <DelegateChoiceRow
              label="Expiry"
              value={expiry}
              disabled={writePending}
              options={[
                { id: 'none', label: 'No expiry' },
                { id: '7d', label: '7 days' },
                { id: '30d', label: '30 days' },
              ]}
              onChange={(id) =>
                setExpiry(id === '7d' || id === '30d' ? id : 'none')
              }
            />
            {limitStorage ? (
              <DelegateChoiceRow
                label="Storage"
                value={byteCap ?? ''}
                disabled={writePending}
                options={DELEGATE_STORAGE_PRESETS.map((preset) => ({
                  id: preset.bytes,
                  label: preset.label,
                }))}
                onChange={(id) => setByteCap(id)}
              />
            ) : (
              <div className="os-choice-chip-row">
                <button
                  type="button"
                  className="os-surface-chip os-choice-chip"
                  disabled={writePending}
                  onClick={() => {
                    setLimitStorage(true);
                    setByteCap(DELEGATE_STORAGE_PRESETS[1].bytes);
                  }}
                >
                  Limit storage
                </button>
              </div>
            )}
            {writeError ? (
              <p className="profile-support-error" role="alert">
                {writeError}
              </p>
            ) : null}
            <OsSheetActions layout="stack" tone="frosted-primary" borderless>
              <OsSheetAction
                type="submit"
                variant="primary"
                ready={canSubmitAdd}
                pending={writePending}
                pendingLabel="Adding"
              >
                Add delegate
              </OsSheetAction>
              <OsSheetAction
                type="button"
                variant="ghost"
                disabled={writePending}
                onClick={() => {
                  resetForm();
                  setMode('list');
                }}
              >
                Cancel
              </OsSheetAction>
            </OsSheetActions>
          </form>
        ) : error ? (
          <ListLoadError message={error} onRetry={() => void load()} />
        ) : loading && grants.length === 0 ? (
          <p className="standing-panel-empty-primary" role="status">
            {DELEGATE_COPY.loading}
          </p>
        ) : (
          <>
            {truncated ? (
              <p className="standing-panel-empty-primary" role="status">
                {DELEGATE_COPY.truncated}
              </p>
            ) : null}
            {grants.length === 0 ? (
              <div className="standing-panel-empty-block">
                <div className="standing-panel-empty-state">
                  <p className="standing-panel-empty-primary">
                    {DELEGATE_COPY.empty}
                  </p>
                </div>
              </div>
            ) : (
              <OsSurfaceRowList aria-label="Delegates">
                {grants.map((grant, index) => {
                  const grantee = grant.grantee?.trim() ?? '';
                  const profile = profiles[grantee];
                  const name = profile?.displayName || grantee;
                  return (
                    <OsSurfaceRow
                      key={grant.key}
                      label={name}
                      description={delegateRowDescription(grant, accountId)}
                      leading={
                        <AccountAvatar
                          accountId={grantee}
                          kind={profile?.kind}
                          src={profile?.avatarUrl ?? null}
                          fallbackInitial={name.slice(0, 1)}
                          size="sm"
                          priority={profileAvatarPriorityForIndex(index)}
                        />
                      }
                      trailing={
                        <span className="os-surface-row-badge account-delegates-revoke">
                          Revoke
                        </span>
                      }
                      onClick={() => {
                        setRevoking(grant);
                        setMode('revoke');
                        setWriteError(null);
                      }}
                    />
                  );
                })}
              </OsSurfaceRowList>
            )}
            <OsSheetActions layout="stack" tone="frosted-primary" borderless>
              <OsSheetAction
                type="button"
                variant="primary"
                ready
                onClick={() => {
                  resetForm();
                  setMode('add');
                }}
              >
                {DELEGATE_COPY.add}
              </OsSheetAction>
            </OsSheetActions>
          </>
        )}
      </div>
    </OsHugSheet>
  );
}
