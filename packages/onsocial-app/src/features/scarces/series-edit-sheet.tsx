'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  OsSheetAction,
  OsSheetActions,
  osFieldBorderedClassName,
} from '@onsocial/ui';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import { HubLookPreview } from '@/features/scarces/hub-look-preview';
import { HubManageSheetChrome } from '@/features/scarces/hub-manage-sheets';
import {
  buildSeriesBrandingPayload,
  invalidateSeriesBrandingCache,
  seedSeriesBrandingCache,
  seriesDataPath,
  type SeriesBranding,
} from '@/features/scarces/series-data';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { useMobileFieldFocusScroll } from '@/hooks/use-mobile-field-focus-scroll';
import {
  isMediaFramePanCentered,
  MEDIA_FRAME_PAN_CENTER,
  type MediaFramePan,
} from '@/lib/media-frame-pan';
import { isPostImageMime, POST_IMAGE_MAX_BYTES } from '@/lib/post-media';
import { prepareProfileAvatarForSave } from '@/lib/prepare-profile-editor-media';
import { resolveProfileMediaUrl } from '@/lib/profile-display';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

const MAX_TITLE = 48;
const MAX_DESCRIPTION = 280;
const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

interface SeriesEditSheetProps {
  open: boolean;
  creatorId: string;
  seriesId: string;
  /** Current branding (null when the series was never branded). */
  branding: SeriesBranding | null;
  /** Fallback title from collection metadata when branding is unset. */
  fallbackTitle: string;
  onClose: () => void;
  onSaved: (next: SeriesBranding) => void;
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

/** Creator-only workspace: brand a series with a logo and description. */
export function SeriesEditSheet({
  open,
  creatorId,
  seriesId,
  branding,
  fallbackTitle,
  onClose,
  onSaved,
}: SeriesEditSheetProps) {
  const fieldIdBase = useId();
  const formId = useId();
  const scrollFieldIntoView = useMobileFieldFocusScroll();
  const { getClient } = useAppOnSocialClient();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [logoPan, setLogoPan] = useState<MediaFramePan>(MEDIA_FRAME_PAN_CENTER);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seededOpen = useRef(false);
  const [seedTitle, setSeedTitle] = useState('');
  const [seedDescription, setSeedDescription] = useState('');
  const logoObjectUrl = useObjectUrl(logoFile);

  const applySeed = useCallback(
    (nextBranding: SeriesBranding | null, nextFallback: string) => {
      const nextTitle = nextBranding?.title ?? nextFallback;
      const nextDescription = nextBranding?.description ?? '';
      setSeedTitle(nextTitle);
      setSeedDescription(nextDescription);
      setTitle(nextTitle);
      setDescription(nextDescription);
      setLogoFile(null);
      setLogoRemoved(false);
      setLogoPan(MEDIA_FRAME_PAN_CENTER);
      setError(null);
    },
    []
  );

  // Open edge seeds once. Soft-fill updates only while the form is still pristine.
  useEffect(() => {
    if (!open) {
      seededOpen.current = false;
      return;
    }
    if (!seededOpen.current) {
      seededOpen.current = true;
      applySeed(branding, fallbackTitle);
      return;
    }
    const pristine =
      title.trim() === seedTitle.trim() &&
      description.trim() === seedDescription.trim() &&
      logoFile == null &&
      !logoRemoved &&
      isMediaFramePanCentered(logoPan);
    if (!pristine || pending) return;
    const nextTitle = branding?.title ?? fallbackTitle;
    const nextDescription = branding?.description ?? '';
    if (nextTitle === seedTitle && nextDescription === seedDescription) {
      return;
    }
    applySeed(branding, fallbackTitle);
  }, [
    open,
    branding,
    fallbackTitle,
    applySeed,
    title,
    description,
    seedTitle,
    seedDescription,
    logoFile,
    logoRemoved,
    logoPan,
    pending,
  ]);

  const isDirty =
    title.trim() !== seedTitle.trim() ||
    description.trim() !== seedDescription.trim() ||
    logoFile != null ||
    logoRemoved ||
    !isMediaFramePanCentered(logoPan);

  const onLogoChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file) return;
    if (!isPostImageMime(file.type)) {
      setError('Use a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > POST_IMAGE_MAX_BYTES) {
      setError('Logo must be 5 MB or smaller.');
      return;
    }
    setError(null);
    setLogoRemoved(false);
    setLogoFile(file);
    setLogoPan(MEDIA_FRAME_PAN_CENTER);
  }, []);

  const clearLogo = useCallback(() => {
    setLogoFile(null);
    setLogoRemoved(true);
    setLogoPan(MEDIA_FRAME_PAN_CENTER);
  }, []);

  const canSave = isDirty && title.trim().length >= 2 && !pending;
  const logoSrc =
    logoObjectUrl ?? (logoRemoved ? null : (branding?.logoUrl ?? null));

  const save = useCallback(async () => {
    if (pending || !isDirty || title.trim().length < 2) return;
    setPending(true);
    setError(null);
    try {
      const { client } = await getClient();
      let logo = branding?.logo ?? null;
      const prepared = await prepareProfileAvatarForSave({
        file: logoFile,
        displayUrl: logoRemoved ? null : (branding?.logoUrl ?? null),
        pan: logoPan,
        removed: logoRemoved,
      });
      if (prepared === null) {
        logo = null;
      } else if (prepared) {
        const uploaded = await client.storage.upload(prepared);
        logo = `ipfs://${uploaded.cid}`;
      } else if (logoFile) {
        const uploaded = await client.storage.upload(logoFile);
        logo = `ipfs://${uploaded.cid}`;
      }
      const payload = buildSeriesBrandingPayload({
        title: title.trim(),
        description,
        logo,
      });
      const response = await client.social.set(
        seriesDataPath(seriesId),
        payload
      );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.savingSeries,
        successMessage: txToastSuccess.seriesSaved,
        failureMessage: txToastError.saveSeriesFailed,
      });
      if (!confirmed) return;
      const next: SeriesBranding = {
        creatorId,
        seriesId,
        title: title.trim(),
        description: description.trim() || null,
        logo,
        logoUrl: resolveProfileMediaUrl(logo),
      };
      invalidateSeriesBrandingCache(creatorId, seriesId);
      seedSeriesBrandingCache(creatorId, seriesId, next);
      onSaved(next);
      onClose();
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg: plainCaughtFailure(txToastError.saveSeriesFailed),
      });
    } finally {
      setPending(false);
    }
  }, [
    isDirty,
    pending,
    getClient,
    branding,
    logoFile,
    logoRemoved,
    logoPan,
    title,
    description,
    seriesId,
    creatorId,
    trackTransaction,
    setTxResult,
    onSaved,
    onClose,
  ]);

  return (
    <HubManageSheetChrome
      open={open}
      title="Edit series"
      onClose={onClose}
      pending={pending}
      dirty={isDirty}
      footer={
        <OsSheetActions layout="stack" tone="frosted-primary" borderless>
          <OsSheetAction
            type="submit"
            form={formId}
            variant="primary"
            ready={canSave}
            pending={pending}
            pendingLabel="Saving…"
            disabled={!canSave}
          >
            Save series
          </OsSheetAction>
        </OsSheetActions>
      }
    >
      <form
        id={formId}
        className="hub-manage-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <HubLookPreview
          logoOnly
          bannerUrl={null}
          logoUrl={logoSrc}
          name={title}
          disabled={pending}
          accept={IMAGE_ACCEPT}
          logoPan={logoPan}
          onLogoPanChange={setLogoPan}
          onLogoChange={onLogoChange}
          onRemoveLogo={clearLogo}
        />

        <label className="guild-field" htmlFor={`${fieldIdBase}-title`}>
          <span>Title</span>
          <input
            id={`${fieldIdBase}-title`}
            value={title}
            maxLength={MAX_TITLE}
            disabled={pending}
            onFocus={scrollFieldIntoView}
            onChange={(event) => setTitle(event.target.value)}
            className={osFieldBorderedClassName}
          />
          <small>
            {title.length}/{MAX_TITLE}
          </small>
        </label>

        <label className="guild-field" htmlFor={`${fieldIdBase}-description`}>
          <span>Description</span>
          <textarea
            id={`${fieldIdBase}-description`}
            rows={3}
            value={description}
            maxLength={MAX_DESCRIPTION}
            disabled={pending}
            placeholder="What ties these drops together?"
            onFocus={scrollFieldIntoView}
            onChange={(event) => setDescription(event.target.value)}
            className={osFieldBorderedClassName}
          />
          <small>
            {description.length}/{MAX_DESCRIPTION}
          </small>
        </label>

        {error ? <p className="guild-form-error">{error}</p> : null}
      </form>
    </HubManageSheetChrome>
  );
}
