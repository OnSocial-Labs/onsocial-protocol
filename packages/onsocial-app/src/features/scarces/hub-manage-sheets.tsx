'use client';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  ChevronLeftIcon,
  DiscardConfirmSheet,
  OsHugSheet,
  OsIconAction,
  OsPageSheet,
  OsSheetAction,
  OsSheetActions,
  SuffixField,
  osFieldBorderedClassName,
  useDiscardConfirm,
  useScrollLock,
} from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import {
  ProfileAccountSearchPicks,
  profileAccountSearchActive,
} from '@/components/profile/profile-account-search-picks';
import { NearAccountField } from '@/components/ui/near-account-field';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWalletActions } from '@/contexts/app-wallet-context';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import {
  buildDaoHubSetConfigProposalPayload,
  buildDaoHubTransferProposalPayload,
} from '@/features/protocol/dao-hub-scarces-proposal';
import {
  HUB_MAX_APPROVED_CREATORS,
  HUB_MAX_MODERATORS,
  creatorAccessLabel,
  creatorAccessShort,
  hubUsesCreatorRoster,
  type AppView,
  type CreatorAccess,
  type TransferStayAs,
} from '@/features/scarces/apps-data';
import type { HubDaoOwnerPropose } from '@/features/scarces/hub-dao-owner';
import {
  HubDaoProposeConfirmSheet,
  landHubDaoProposed,
} from '@/features/scarces/hub-dao-propose-confirm';
import { hubCategoriesMetadataFields } from '@/features/scarces/hub-categories';
import { HubCategoriesEditor } from '@/features/scarces/hub-categories-editor';
import { HubLookPreview } from '@/features/scarces/hub-look-preview';
import { commerceSheetKeyboardPanelStyle } from '@/features/scarces/commerce-sheet-keyboard';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import { submitHubDaoProposal } from '@/features/scarces/submit-hub-dao-proposal';
import {
  isMediaFramePanCentered,
  MEDIA_FRAME_PAN_CENTER,
  type MediaFramePan,
} from '@/lib/media-frame-pan';
import {
  prepareProfileAvatarForSave,
  prepareProfileBannerForSave,
} from '@/lib/prepare-profile-editor-media';
import {
  nearAccountStatusClass,
  useNearAccountStatus,
} from '@/hooks/use-near-account-status';
import { useMobileFieldFocusScroll } from '@/hooks/use-mobile-field-focus-scroll';
import { usePageKeyboardLift } from '@/hooks/use-page-keyboard-lift';
import { useVisualViewportSheetMetrics } from '@/hooks/use-visual-viewport-sheet';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { accountIdsEqual } from '@/lib/account-match';
import { markSheetInitialField } from '@/lib/hold-drawer-still';
import {
  nearAccountPlaceholder,
  normalizeNearAccountId,
} from '@/lib/app-near-account';
import { POST_IMAGE_MAX_BYTES } from '@/lib/post-media';
import { fallbackLabel } from '@/lib/profile-display';
import { SHEET_Z } from '@/lib/sheet-z';
import { topicsEqual } from '@/lib/topic-slug';
import {
  txToastConfirming,
  txToastError,
  txToastGovError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

const HUB_MANAGE_Z = SHEET_Z.list;

export type HubManageSheetId =
  | 'look'
  | 'access'
  | 'publish-requests'
  | 'transfer';

const ACCESS_MODES: CreatorAccess[] = ['open', 'approval', 'invite_only'];
const COMMISSION_PRESETS = [0, 2.5, 5, 10] as const;
const MAX_COMMISSION_PCT = 50;
const MAX_DESCRIPTION = 500;
const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';
const HUB_IMAGE_TYPES = new Set(
  IMAGE_ACCEPT.split(',').map((type) => type.trim())
);

function hubLookImageError(
  file: File,
  label: 'Logo' | 'Banner'
): string | null {
  if (!HUB_IMAGE_TYPES.has(file.type.toLowerCase())) {
    return `Use a JPG, PNG, WebP, or GIF for the ${label.toLowerCase()}.`;
  }
  if (file.size > POST_IMAGE_MAX_BYTES) {
    return `${label} must be 5 MB or smaller.`;
  }
  return null;
}

function useObjectUrl(file: File | null): string | null {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);
  return url;
}

function useHubManageWallet() {
  const { getSigningWallet } = useAppWalletActions();
  return useCallback(async () => {
    const { accountId, wallet } = await getSigningWallet();
    return createAppScarcesWalletClient(accountId, wallet);
  }, [getSigningWallet]);
}

/** Full-page manage editor shell — hub look/settings; series edit (logo-led). */
export function HubManageSheetChrome({
  open,
  title,
  subtitle,
  onClose,
  onClosed,
  children,
  footer,
  pending = false,
  dirty = false,
  /** Default `hub-manage-slide` — same on-media edit chrome as Edit hub. */
  slideClassName = 'hub-manage-slide',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onClosed?: () => void;
  children: ReactNode;
  footer?: ReactNode;
  pending?: boolean;
  dirty?: boolean;
  slideClassName?: string;
}) {
  const titleId = useId();
  const { keyboardOpen, panelStyle } = usePageKeyboardLift(open);
  const {
    discardConfirmOpen,
    requestCloseOrConfirm,
    clearDiscardConfirm,
    keepEditing,
    discard,
  } = useDiscardConfirm({ open, dirty, pending, onClose });

  const requestClose = useCallback(() => {
    if (!requestCloseOrConfirm()) return;
    onClose();
  }, [onClose, requestCloseOrConfirm]);

  return (
    <>
      <OsPageSheet
        open={open}
        onClose={requestClose}
        onClosed={() => {
          clearDiscardConfirm();
          onClosed?.();
        }}
        surface="page"
        presentation="appear"
        zIndex={HUB_MANAGE_Z}
        ariaLabelledBy={titleId}
        backdropLabel="Close"
        panelClassName={`hub-manage-sheet-panel os-page-chrome-appear${
          keyboardOpen ? ' is-keyboard-open is-page-keyboard' : ''
        }`}
        panelStyle={panelStyle}
        bodyClassName="hub-manage-sheet-body"
        header={null}
        footer={
          footer ? (
            <div className="hub-manage-sheet-footer">{footer}</div>
          ) : null
        }
      >
        <OsAppScreen
          title={title}
          subtitle={subtitle}
          glassChrome
          compactChrome
          embedded
          leading={
            <OsIconAction
              ariaLabel="Back"
              disabled={pending}
              onClick={requestClose}
            >
              <ChevronLeftIcon className="glass-sheet-close-icon" aria-hidden />
            </OsIconAction>
          }
          className={slideClassName}
        >
          <span id={titleId} className="sr-only">
            {title}
          </span>
          <OsPageBodyAppear>
            <div className="hub-manage-sheet-main">{children}</div>
          </OsPageBodyAppear>
        </OsAppScreen>
      </OsPageSheet>
      <DiscardConfirmSheet
        open={discardConfirmOpen}
        onDiscard={discard}
        onKeepEditing={keepEditing}
      />
    </>
  );
}

export function HubLookSheet({
  open,
  app,
  daoPropose = null,
  onClose,
  onChanged,
}: {
  open: boolean;
  app: AppView;
  daoPropose?: HubDaoOwnerPropose | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const router = useRouter();
  const withWallet = useHubManageWallet();
  const { getSigningWallet } = useAppWalletActions();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const scrollFieldIntoView = useMobileFieldFocusScroll();
  const [name, setName] = useState(app.title);
  const [description, setDescription] = useState(app.description ?? '');
  const [categories, setCategories] = useState(app.categories);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [bannerRemoved, setBannerRemoved] = useState(false);
  const [logoPan, setLogoPan] = useState<MediaFramePan>(MEDIA_FRAME_PAN_CENTER);
  const [bannerPan, setBannerPan] = useState<MediaFramePan>(
    MEDIA_FRAME_PAN_CENTER
  );
  const [pending, setPending] = useState(false);
  const [proposeConfirmOpen, setProposeConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const proposingAsDao = Boolean(daoPropose);

  const logoPreview = useObjectUrl(logoFile);
  const bannerPreview = useObjectUrl(bannerFile);

  useEffect(() => {
    if (!open) return;
    setName(app.title);
    setDescription(app.description ?? '');
    setCategories(app.categories);
    setLogoFile(null);
    setBannerFile(null);
    setLogoRemoved(false);
    setBannerRemoved(false);
    setLogoPan(MEDIA_FRAME_PAN_CENTER);
    setBannerPan(MEDIA_FRAME_PAN_CENTER);
    setError(null);
  }, [open, app]);

  const displayLogoUrl = logoRemoved
    ? null
    : (logoPreview ?? app.mediaUrl ?? null);
  const displayBannerUrl = bannerRemoved
    ? null
    : (bannerPreview ?? app.bannerUrl ?? null);

  const dirty =
    name.trim() !== app.title ||
    description.trim() !== (app.description ?? '') ||
    !topicsEqual(categories, app.categories) ||
    logoFile != null ||
    bannerFile != null ||
    logoRemoved ||
    bannerRemoved ||
    !isMediaFramePanCentered(logoPan) ||
    !isMediaFramePanCentered(bannerPan);

  const buildLookMetadata = async () => {
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      throw new Error('Hub name needs at least 2 characters.');
    }
    if (categories.length < 1) {
      throw new Error('Pick or type a category for this hub.');
    }
    const client = await withWallet();
    let image: string | undefined;
    let banner: string | undefined;
    try {
      if (app.metadataRaw) {
        const parsed = JSON.parse(app.metadataRaw) as {
          image?: string;
          media?: string;
          banner?: string;
        };
        image = parsed.image ?? parsed.media;
        banner = parsed.banner;
      }
    } catch {
      // ignore malformed metadata
    }
    const logoPrepared = await prepareProfileAvatarForSave({
      file: logoFile,
      displayUrl: displayLogoUrl,
      pan: logoPan,
      removed: logoRemoved,
    });
    if (logoPrepared === null) {
      image = undefined;
    } else if (logoPrepared) {
      const uploaded = await client.storage.upload(logoPrepared);
      image = `ipfs://${uploaded.cid}`;
    }
    const bannerPrepared = await prepareProfileBannerForSave({
      file: bannerFile,
      displayUrl: displayBannerUrl,
      pan: bannerPan,
      removed: bannerRemoved,
      isVideo: false,
    });
    if (bannerPrepared === null) {
      banner = undefined;
    } else if (bannerPrepared) {
      const uploaded = await client.storage.upload(bannerPrepared);
      banner = `ipfs://${uploaded.cid}`;
    }
    return {
      client,
      metadata: JSON.stringify({
        name: trimmed,
        ...hubCategoriesMetadataFields(categories),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(image ? { image } : {}),
        ...(banner ? { banner } : {}),
      }),
    };
  };

  const submitDaoLook = async () => {
    if (!daoPropose || !dirty || pending) return;
    setPending(true);
    setError(null);
    try {
      const { metadata } = await buildLookMetadata();
      const { accountId, wallet } = await getSigningWallet();
      const payload = buildDaoHubSetConfigProposalPayload({
        appId: app.appId,
        metadata,
      });
      const result = await submitHubDaoProposal({
        daoAccountId: daoPropose.daoAccountId,
        accountId,
        wallet,
        payload,
        actionLabel: 'Hub look',
        trackTransaction,
      });
      if (!result.confirmed) return;
      setProposeConfirmOpen(false);
      onChanged();
      onClose();
      landHubDaoProposed(router, daoPropose.daoAccountId, result.proposalId);
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastGovError.actionFailed('Hub look'),
      });
    } finally {
      setPending(false);
    }
  };

  const save = async () => {
    if (!dirty || pending) return;
    if (proposingAsDao) {
      const trimmed = name.trim();
      if (trimmed.length < 2) {
        setError('Hub name needs at least 2 characters.');
        return;
      }
      if (categories.length < 1) {
        setError('Pick or type a category for this hub.');
        return;
      }
      setError(null);
      setProposeConfirmOpen(true);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const { client, metadata } = await buildLookMetadata();
      const response = await client.scarces.apps.setConfig(app.appId, {
        metadata,
      });
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.updatingApp,
        successMessage: txToastSuccess.appUpdated,
        failureMessage: txToastError.updateAppFailed,
      });
      if (!confirmed) return;
      onChanged();
      onClose();
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error ? cause.message : txToastError.updateAppFailed,
      });
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <HubManageSheetChrome
        open={open}
        title="Edit hub"
        onClose={onClose}
        pending={pending}
        dirty={dirty}
        footer={
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              ready={dirty}
              pending={pending}
              pendingLabel={proposingAsDao ? 'Opening…' : 'Saving…'}
              disabled={!dirty || pending}
              onClick={() => void save()}
            >
              {proposingAsDao ? 'Propose changes' : 'Save changes'}
            </OsSheetAction>
          </OsSheetActions>
        }
      >
        <form
          className="hub-manage-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <HubLookPreview
            bannerUrl={displayBannerUrl}
            logoUrl={displayLogoUrl}
            name={name}
            disabled={pending}
            accept={IMAGE_ACCEPT}
            bannerPan={bannerPan}
            logoPan={logoPan}
            onBannerPanChange={setBannerPan}
            onLogoPanChange={setLogoPan}
            onBannerChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              event.target.value = '';
              if (!file) return;
              const problem = hubLookImageError(file, 'Banner');
              if (problem) {
                setError(problem);
                return;
              }
              setError(null);
              setBannerFile(file);
              setBannerRemoved(false);
              setBannerPan(MEDIA_FRAME_PAN_CENTER);
            }}
            onLogoChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              event.target.value = '';
              if (!file) return;
              const problem = hubLookImageError(file, 'Logo');
              if (problem) {
                setError(problem);
                return;
              }
              setError(null);
              setLogoFile(file);
              setLogoRemoved(false);
              setLogoPan(MEDIA_FRAME_PAN_CENTER);
            }}
            onRemoveBanner={() => {
              setBannerFile(null);
              setBannerRemoved(true);
              setBannerPan(MEDIA_FRAME_PAN_CENTER);
            }}
            onRemoveLogo={() => {
              setLogoFile(null);
              setLogoRemoved(true);
              setLogoPan(MEDIA_FRAME_PAN_CENTER);
            }}
          />

          <label className="guild-field" htmlFor="hub-look-name">
            <span>Name</span>
            <input
              id="hub-look-name"
              type="text"
              value={name}
              maxLength={60}
              disabled={pending}
              onChange={(event) => setName(event.target.value)}
              onFocus={scrollFieldIntoView}
              onBlur={() => {
                const trimmed = name.trim().replace(/\s+/g, ' ');
                if (trimmed !== name) setName(trimmed);
              }}
              className={osFieldBorderedClassName}
            />
          </label>
          <label className="guild-field" htmlFor="hub-look-about">
            <span>About</span>
            <textarea
              id="hub-look-about"
              rows={3}
              value={description}
              maxLength={MAX_DESCRIPTION}
              disabled={pending}
              aria-describedby="hub-look-about-count"
              onChange={(event) => setDescription(event.target.value)}
              onFocus={scrollFieldIntoView}
              onBlur={() => {
                const trimmed = description.trim();
                if (trimmed !== description) setDescription(trimmed);
              }}
              className={osFieldBorderedClassName}
            />
            <small id="hub-look-about-count">
              {description.length}/{MAX_DESCRIPTION}
            </small>
          </label>
          <div className="guild-field">
            <span>Category</span>
            <HubCategoriesEditor
              categories={categories}
              onChange={setCategories}
              id="hub-look-categories"
              disabled={pending}
            />
          </div>
          {error ? <p className="guild-form-error">{error}</p> : null}
        </form>
      </HubManageSheetChrome>
      {daoPropose ? (
        <HubDaoProposeConfirmSheet
          open={proposeConfirmOpen}
          title="Propose hub look?"
          body="Council reviews a Call that updates this hub’s name, about, look, and categories."
          daoPropose={daoPropose}
          pending={pending}
          onDiscard={() => setProposeConfirmOpen(false)}
          onPropose={() => {
            void submitDaoLook();
          }}
        />
      ) : null}
    </>
  );
}

export function HubAccessSheet({
  open,
  app,
  daoPropose = null,
  onClose,
  onChanged,
}: {
  open: boolean;
  app: AppView;
  daoPropose?: HubDaoOwnerPropose | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const router = useRouter();
  const withWallet = useHubManageWallet();
  const { getSigningWallet } = useAppWalletActions();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [closing, setClosing] = useState(false);
  const [commissionInput, setCommissionInput] = useState(app.commissionPct);
  const [creatorAccess, setCreatorAccess] = useState(app.creatorAccess);
  const [pending, setPending] = useState(false);
  const [proposeConfirmOpen, setProposeConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const proposingAsDao = Boolean(daoPropose);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const viewport = useVisualViewportSheetMetrics(sheetOpen);
  const panelStyle = useMemo(
    () => commerceSheetKeyboardPanelStyle(viewport),
    [viewport]
  );
  const keyboardOpen = viewport.isMobile && viewport.lift > 0;

  useLayoutEffect(() => {
    if (!open) {
      setClosing(false);
      return;
    }
    setCommissionInput(app.commissionPct);
    setCreatorAccess(app.creatorAccess);
    setError(null);
  }, [open, app.appId, app.commissionPct, app.creatorAccess]);

  const commission = Number.parseFloat(commissionInput);
  const commissionValid =
    Number.isFinite(commission) &&
    commission >= 0 &&
    commission <= MAX_COMMISSION_PCT;
  const dirty =
    creatorAccess !== app.creatorAccess ||
    (commissionValid && commission !== Number.parseFloat(app.commissionPct)) ||
    (!commissionValid && commissionInput.trim() !== app.commissionPct);

  const {
    discardConfirmOpen,
    requestCloseOrConfirm,
    clearDiscardConfirm,
    keepEditing,
    discard,
  } = useDiscardConfirm({
    open: sheetOpen,
    dirty,
    pending,
    onClose: () => setClosing(true),
  });

  const requestClose = useCallback(() => {
    if (pending || closing) return;
    if (!requestCloseOrConfirm()) return;
    setClosing(true);
  }, [closing, pending, requestCloseOrConfirm]);

  const handleClosed = useCallback(() => {
    setClosing(false);
    clearDiscardConfirm();
    onClose();
  }, [clearDiscardConfirm, onClose]);

  const finishClose = useCallback(() => {
    setProposeConfirmOpen(false);
    setClosing(true);
  }, []);

  const submitDaoAccess = async () => {
    if (!daoPropose || pending || !commissionValid || !dirty) return;
    setPending(true);
    setError(null);
    try {
      const { accountId, wallet } = await getSigningWallet();
      const payload = buildDaoHubSetConfigProposalPayload({
        appId: app.appId,
        primarySaleBps: Math.round(commission * 100),
        creatorAccess,
      });
      const result = await submitHubDaoProposal({
        daoAccountId: daoPropose.daoAccountId,
        accountId,
        wallet,
        payload,
        actionLabel: 'Hub access',
        trackTransaction,
      });
      if (!result.confirmed) return;
      onChanged();
      finishClose();
      landHubDaoProposed(router, daoPropose.daoAccountId, result.proposalId);
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastGovError.actionFailed('Hub access'),
      });
    } finally {
      setPending(false);
    }
  };

  const save = async () => {
    if (pending) return;
    if (!commissionValid) {
      setError(`Commission must be between 0 and ${MAX_COMMISSION_PCT}%.`);
      return;
    }
    if (!dirty) return;
    if (proposingAsDao) {
      setError(null);
      setProposeConfirmOpen(true);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const client = await withWallet();
      const response = await client.scarces.apps.setConfig(app.appId, {
        primarySaleBps: Math.round(commission * 100),
        creatorAccess,
      });
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.updatingApp,
        successMessage: txToastSuccess.appUpdated,
        failureMessage: txToastError.updateAppFailed,
      });
      if (!confirmed) return;
      onChanged();
      finishClose();
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error ? cause.message : txToastError.updateAppFailed,
      });
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <OsHugSheet
        open={sheetOpen}
        onClose={requestClose}
        onClosed={handleClosed}
        label="Access & sales"
        copy="Commission and who can create drops"
        closeAriaLabel="Close access and sales"
        backdropLabel="Close access and sales"
        showClose={!pending}
        zIndex={SHEET_Z.list}
        panelClassName={`hub-manage-sheet-panel hub-manage-sheet-panel--hug hub-access-sheet-panel os-sheet-cap-short${
          keyboardOpen ? ' is-keyboard-open' : ''
        }`}
        panelStyle={panelStyle}
        bodyClassName="hub-manage-sheet-body"
      >
        <form
          className="hub-manage-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="guild-field" htmlFor="hub-access-commission">
            <span>Your commission</span>
            <div
              className="app-storage-presets"
              role="group"
              aria-label="Commission presets"
            >
              {COMMISSION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`os-surface-chip${
                    commission === preset ? ' is-selected' : ''
                  }`}
                  disabled={pending}
                  onClick={() => {
                    setCommissionInput(String(preset));
                    setError(null);
                  }}
                >
                  {preset}%
                </button>
              ))}
            </div>
            <SuffixField
              id="hub-access-commission"
              value={commissionInput}
              inputMode="decimal"
              onValueChange={(value) => {
                setCommissionInput(value.replace(/[^\d.]/g, ''));
                setError(null);
              }}
              placeholder="2.5"
              aria-label="Commission percentage"
              suffix="% per sale"
              disabled={pending}
            />
            <small>
              Only affects drops created after{' '}
              {proposingAsDao ? 'approve' : 'you save'} · max{' '}
              {MAX_COMMISSION_PCT}%.
            </small>
          </label>

          <div className="guild-field">
            <span>Who can create drops</span>
            <div
              className="app-storage-presets"
              role="radiogroup"
              aria-label="Who can create drops"
            >
              {ACCESS_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={creatorAccess === mode}
                  className={`os-surface-chip${
                    creatorAccess === mode ? ' is-selected' : ''
                  }`}
                  disabled={pending}
                  onClick={() => setCreatorAccess(mode)}
                >
                  {creatorAccessShort(mode)}
                </button>
              ))}
            </div>
            <small>{creatorAccessLabel(creatorAccess)}</small>
          </div>
          {error ? <p className="guild-form-error">{error}</p> : null}
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="submit"
              ready={dirty && commissionValid}
              pending={pending}
              pendingLabel={proposingAsDao ? 'Opening…' : 'Saving…'}
              disabled={!dirty || !commissionValid || pending}
            >
              {proposingAsDao ? 'Propose settings' : 'Save settings'}
            </OsSheetAction>
          </OsSheetActions>
        </form>
      </OsHugSheet>
      <DiscardConfirmSheet
        open={discardConfirmOpen}
        onDiscard={discard}
        onKeepEditing={keepEditing}
      />
      {daoPropose ? (
        <HubDaoProposeConfirmSheet
          open={proposeConfirmOpen}
          title="Propose hub access?"
          body="Council reviews a Call that updates commission and who can create drops."
          daoPropose={daoPropose}
          pending={pending}
          onDiscard={() => setProposeConfirmOpen(false)}
          onPropose={() => {
            void submitDaoAccess();
          }}
        />
      ) : null}
    </>
  );
}

export function HubTransferSheet({
  open,
  app,
  daoPropose = null,
  onClose,
  onChanged,
  initialRecipient = '',
}: {
  open: boolean;
  app: AppView;
  daoPropose?: HubDaoOwnerPropose | null;
  onClose: () => void;
  onChanged: () => void;
  initialRecipient?: string;
}) {
  const router = useRouter();
  const withWallet = useHubManageWallet();
  const { getSigningWallet } = useAppWalletActions();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const proposingAsDao = Boolean(daoPropose);
  const [proposeConfirmOpen, setProposeConfirmOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [transferTo, setTransferTo] = useState('');
  const [stayAs, setStayAs] = useState<TransferStayAs | 'none'>('moderator');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const viewport = useVisualViewportSheetMetrics(sheetOpen);
  const panelStyle = useMemo(
    () => commerceSheetKeyboardPanelStyle(viewport),
    [viewport]
  );
  const keyboardOpen = viewport.isMobile && viewport.lift > 0;

  const normalizedTo = normalizeNearAccountId(transferTo);
  const prefillNormalized = normalizeNearAccountId(initialRecipient.trim());
  // Roster ⋮ prefill — known account. Settle found on first paint (no probe /
  // search expansion) so the hug sheet opens at final height.
  const isPrefillRecipient =
    prefillNormalized.length > 0 &&
    accountIdsEqual(normalizedTo, prefillNormalized);
  const isSelf = accountIdsEqual(normalizedTo, app.ownerId);
  const recipientIsModerator = app.moderators.some((id) =>
    accountIdsEqual(id, normalizedTo)
  );
  const recipientIsCreator = app.approvedCreators.some((id) =>
    accountIdsEqual(id, normalizedTo)
  );
  const canStayAsModerator =
    app.moderators.length - (recipientIsModerator ? 1 : 0) < HUB_MAX_MODERATORS;
  const creatorRosterUsed = hubUsesCreatorRoster(app.creatorAccess);
  const canStayAsCreator =
    creatorRosterUsed &&
    app.approvedCreators.length - (recipientIsCreator ? 1 : 0) <
      HUB_MAX_APPROVED_CREATORS;
  const selectedStay: TransferStayAs | 'none' =
    stayAs === 'moderator' && canStayAsModerator
      ? 'moderator'
      : stayAs === 'approved_creator' && canStayAsCreator
        ? 'approved_creator'
        : 'none';

  // Before paint — roster prefill must land in the field on the first frame.
  useLayoutEffect(() => {
    if (!open) {
      setClosing(false);
      return;
    }
    setTransferTo(initialRecipient.trim());
    setStayAs('moderator');
    setError(null);
  }, [open, app.appId, initialRecipient]);

  const requestClose = useCallback(() => {
    if (pending || closing) return;
    setClosing(true);
  }, [closing, pending]);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  const probedStatus = useNearAccountStatus(
    isPrefillRecipient ? '' : transferTo
  );
  const accountStatus = isPrefillRecipient ? 'found' : probedStatus;
  const recipientProfiles = usePostAuthorProfiles(
    accountStatus === 'found' && !isSelf ? [normalizedTo] : []
  );
  const recipientProfile = recipientProfiles[normalizedTo];
  const recipientLabel =
    recipientProfile?.displayName?.trim() || fallbackLabel(normalizedTo);
  const statusClass = isSelf
    ? 'is-taken'
    : nearAccountStatusClass(accountStatus);
  const dirty = transferTo.trim().length > 0;
  const canTransfer = dirty && !pending && !isSelf && accountStatus === 'found';
  const searchActive =
    !isPrefillRecipient &&
    profileAccountSearchActive(transferTo, accountStatus === 'found');

  const submitDaoTransfer = async () => {
    const nextOwner = normalizedTo;
    if (!daoPropose || !canTransfer || !nextOwner) return;
    setPending(true);
    setError(null);
    try {
      const { accountId, wallet } = await getSigningWallet();
      const payload = buildDaoHubTransferProposalPayload({
        appId: app.appId,
        newOwner: nextOwner,
        stayAs: selectedStay === 'none' ? undefined : selectedStay,
      });
      const result = await submitHubDaoProposal({
        daoAccountId: daoPropose.daoAccountId,
        accountId,
        wallet,
        payload,
        actionLabel: 'Hub transfer',
        trackTransaction,
      });
      if (!result.confirmed) return;
      setProposeConfirmOpen(false);
      onChanged();
      setClosing(true);
      landHubDaoProposed(router, daoPropose.daoAccountId, result.proposalId);
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastGovError.actionFailed('Hub transfer'),
      });
    } finally {
      setPending(false);
    }
  };

  const transfer = async () => {
    const nextOwner = normalizedTo;
    if (!canTransfer || !nextOwner) return;
    if (proposingAsDao) {
      setError(null);
      setProposeConfirmOpen(true);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const client = await withWallet();
      const response = await client.scarces.apps.transferOwnership(
        app.appId,
        nextOwner,
        selectedStay === 'none' ? undefined : { stayAs: selectedStay }
      );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.transferringAppOwnership,
        successMessage: txToastSuccess.appOwnershipTransferred,
        failureMessage: txToastError.transferAppOwnershipFailed,
      });
      if (!confirmed) return;
      onChanged();
      setClosing(true);
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastError.transferAppOwnershipFailed,
      });
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <OsHugSheet
        open={sheetOpen}
        onClose={requestClose}
        onClosed={handleClosed}
        label="Transfer hub"
        copy="Hand ownership to another account"
        closeAriaLabel="Close transfer hub"
        backdropLabel="Close transfer hub"
        showClose={!pending}
        zIndex={SHEET_Z.list}
        panelClassName={`hub-manage-sheet-panel hub-manage-sheet-panel--hug hub-transfer-sheet-panel os-sheet-cap-short${
          keyboardOpen ? ' is-keyboard-open' : ''
        }`}
        panelStyle={panelStyle}
        bodyClassName="hub-manage-sheet-body"
      >
        <div className="hub-manage-form">
          <label className="guild-field" htmlFor="hub-transfer-owner">
            <span>New owner</span>
            <NearAccountField
              id="hub-transfer-owner"
              inputRef={markSheetInitialField}
              value={transferTo}
              disabled={pending}
              placeholder={nearAccountPlaceholder()}
              status={isSelf ? 'found' : accountStatus}
              statusClass={statusClass}
              aria-invalid={
                accountStatus === 'missing' ||
                accountStatus === 'invalid' ||
                isSelf
              }
              onValueChange={(next) => {
                setError(null);
                setTransferTo(next);
              }}
            />
            <small className="hub-manage-hint is-danger">
              Permanent — you lose owner controls immediately.
            </small>
          </label>
          {searchActive ? (
            <div className="hub-transfer-search">
              <ProfileAccountSearchPicks
                query={transferTo}
                enabled={!pending}
                disabled={pending}
                excludeAccountIds={[app.ownerId]}
                viewerAccountId={app.ownerId}
                onPick={(accountId) => {
                  setError(null);
                  setTransferTo(accountId);
                }}
              />
            </div>
          ) : null}
          <div className="guild-field">
            <span>After transfer</span>
            <div
              className="app-storage-presets"
              role="radiogroup"
              aria-label="After transfer"
            >
              <button
                type="button"
                role="radio"
                aria-checked={selectedStay === 'none'}
                className={`os-surface-chip${
                  selectedStay === 'none' ? ' is-selected' : ''
                }`}
                disabled={pending}
                onClick={() => setStayAs('none')}
              >
                Leave
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={selectedStay === 'moderator'}
                className={`os-surface-chip${
                  selectedStay === 'moderator' ? ' is-selected' : ''
                }`}
                disabled={pending || !canStayAsModerator}
                onClick={() => setStayAs('moderator')}
              >
                Stay as moderator
              </button>
              {creatorRosterUsed ? (
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedStay === 'approved_creator'}
                  className={`os-surface-chip${
                    selectedStay === 'approved_creator' ? ' is-selected' : ''
                  }`}
                  disabled={pending || !canStayAsCreator}
                  onClick={() => setStayAs('approved_creator')}
                >
                  Stay as creator
                </button>
              ) : null}
            </div>
            <div className="hub-transfer-stay-hint">
              {!canStayAsModerator ? (
                <small className="hub-manage-hint">
                  Moderator seats are full ({HUB_MAX_MODERATORS}/
                  {HUB_MAX_MODERATORS}).
                </small>
              ) : null}
              {creatorRosterUsed && !canStayAsCreator ? (
                <small className="hub-manage-hint">
                  Creator seats are full ({HUB_MAX_APPROVED_CREATORS}/
                  {HUB_MAX_APPROVED_CREATORS}).
                </small>
              ) : null}
            </div>
          </div>
          <div className="hub-transfer-status" aria-live="polite">
            {!searchActive && isSelf ? (
              <p className="hub-manage-hint">Choose another account.</p>
            ) : null}
            {!searchActive && accountStatus === 'missing' ? (
              <p className="hub-manage-hint">
                No NEAR account found for {fallbackLabel(normalizedTo)}.
              </p>
            ) : null}
            {error ? <p className="guild-form-error">{error}</p> : null}
          </div>
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="danger"
              ready={canTransfer}
              pending={pending}
              pendingLabel={proposingAsDao ? 'Opening…' : 'Transferring…'}
              disabled={!canTransfer}
              onClick={() => void transfer()}
            >
              {canTransfer
                ? proposingAsDao
                  ? `Propose transfer to ${recipientLabel}`
                  : `Transfer to ${recipientLabel}`
                : proposingAsDao
                  ? 'Propose transfer'
                  : 'Transfer hub'}
            </OsSheetAction>
          </OsSheetActions>
        </div>
      </OsHugSheet>
      {daoPropose ? (
        <HubDaoProposeConfirmSheet
          open={proposeConfirmOpen}
          title="Propose hub transfer?"
          body="Council reviews a Call that hands this hub to the new owner."
          daoPropose={daoPropose}
          pending={pending}
          onDiscard={() => setProposeConfirmOpen(false)}
          onPropose={() => {
            void submitDaoTransfer();
          }}
        />
      ) : null}
    </>
  );
}
