'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type CSSProperties,
} from 'react';
import Link from 'next/link';
import {
  EditIcon,
  OsGestureSheet,
  OsIconAction,
  OsSheetAction,
  OsSheetActions,
  ShareIcon,
  osIconActionGlyphClassName,
  standingIdentityAccountCopy,
  useScrollLock,
} from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { StandingIdentity } from '@/components/profile/standing-identity';
import { FeedPhotoEnlargeScreen } from '@/features/home/feed-photo-enlarge-screen';
import { EndorsementMediaStrip } from '@/components/panels/endorsement-media-strip';
import { EndorsementListSkeleton } from '@/components/panels/endorsement-list-row';
import { GuildFacepile } from '@/features/guilds/guild-facepile';
import {
  EndorseComposeSheet,
  type EndorseComposeIntent,
} from '@/components/panels/endorse-compose-sheet';
import {
  EndorsementSupportSheet,
  type EndorsementSupportTarget,
} from '@/components/panels/endorsement-support-sheet';
import { EndorsementSupportersSheet } from '@/components/panels/endorsement-supporters-sheet';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useEndorsementSupporters } from '@/hooks/use-endorsement-supporters';
import { usePageOwnerMood } from '@/hooks/use-page-owner-mood';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import { accountIdsEqual } from '@/lib/account-match';
import { CatalogStatusLine } from '@/lib/catalog-status-line';
import {
  endorsementVouchLine,
  endorsementVouchTitle,
  formatEndorsementTime,
  humanizeEndorsementTopic,
} from '@/lib/endorsement-display';
import { endorsementFocusSharePath } from '@/lib/endorsement-focus';
import {
  endorsementStageMedia,
  parseEndorsementMediaRef,
} from '@/lib/endorsement-media';
import { invalidateEndorsementSupporters } from '@/lib/endorsement-supporters-client';
import type {
  EndorseExistingDraft,
  EndorsementPanelItem,
} from '@/lib/endorsements-panel-data';
import { supportSheetPanelStyle } from '@/lib/moods/resolve';
import type { ResolvedMood } from '@/lib/moods/types';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { portfolioPath } from '@/lib/overlay-routes';
import { displayName } from '@/lib/profile-display';
import { shareUrl } from '@/lib/share-url';
import { SHEET_Z } from '@/lib/sheet-z';
import { resolveEndorsementSpendTargetId } from '@/lib/social-spend-endorsement';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';

interface EndorsementFocusSheetProps {
  open: boolean;
  item: EndorsementPanelItem | null;
  /** Deep-link host: shell is open while the vouch fills in. */
  loading?: boolean;
  loadError?: string | null;
  pageAccountId: string;
  mood?: ResolvedMood | null;
  zIndex?: number;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

/**
 * Shareable vouch focus — full note, shared media tile, sheet action row.
 * Hosts on the recipient face (`?endorsement=`) or over the overlay peek.
 */
export function EndorsementFocusSheet({
  open,
  item,
  loading = false,
  loadError = null,
  pageAccountId,
  mood = null,
  zIndex = SHEET_Z.gesture,
  onOpenChange,
  onSuccess,
}: EndorsementFocusSheetProps) {
  const titleId = useId();
  const { accountId: viewerAccountId, isConnected, connect } = useAppWallet();
  const { setTxResult } = useAppTransactionFeedback();
  const [closing, setClosing] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeIntent, setComposeIntent] =
    useState<EndorseComposeIntent>('edit');
  const [composeExisting, setComposeExisting] =
    useState<EndorseExistingDraft | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportTarget, setSupportTarget] =
    useState<EndorsementSupportTarget | null>(null);
  const [supportersOpen, setSupportersOpen] = useState(false);
  const [supportersRefreshKey, setSupportersRefreshKey] = useState(0);
  /** After a first support, keep facepile/supporters open before list count lands. */
  const [supportersKnown, setSupportersKnown] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);

  // Open the shell even while the deep-link vouch is still filling.
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);

  useEffect(() => {
    setSupportersKnown(false);
  }, [item?.id, item?.issuer, item?.topic]);
  const issuerAccountId = item?.issuer ?? '';
  const targetAccountId = item?.target ?? pageAccountId;
  const issuerName = displayName(
    issuerAccountId,
    item?.issuerName ?? undefined
  );
  const targetName = displayName(
    targetAccountId,
    item?.targetName ?? undefined
  );
  const topic = humanizeEndorsementTopic(item?.topic);
  const time = item ? formatEndorsementTime(item) : '';
  const note = item?.note?.trim() || null;
  const stageMedia = item
    ? endorsementStageMedia({
        media: item.media,
        mediaUrl: item.mediaUrl,
      })
    : null;
  const stageIsVideo = Boolean(
    stageMedia?.mime.toLowerCase().startsWith('video/')
  );
  const vouchLine = endorsementVouchLine(issuerName, targetName, item?.topic);
  const spendTargetId = item
    ? resolveEndorsementSpendTargetId({
        id: typeof item.id === 'string' ? item.id : null,
        issuer: item.issuer,
        target: item.target,
        topic: item.topic,
      })
    : null;
  const supporterCount = item?.supporterCount ?? 0;
  const hasSupporters =
    supporterCount > 0 ||
    supportersKnown ||
    supportersOpen;
  // Warm the supporters list while the vouch is open — the meta-line facepile
  // peeks at it, and the supporters sheet reads the same cached promise.
  const supporterPeekEnabled =
    sheetOpen && hasSupporters && Boolean(spendTargetId);
  const { supporters: supporterPeek } = useEndorsementSupporters(
    supporterPeekEnabled ? spendTargetId : null,
    { enabled: supporterPeekEnabled, refreshKey: supportersRefreshKey }
  );
  const supporterPeekProfiles = useMemo(() => {
    const map: Record<string, PostAuthorProfile> = {};
    for (const supporter of supporterPeek ?? []) {
      map[supporter.accountId] = {
        accountId: supporter.accountId,
        displayName: supporter.name ?? supporter.accountId,
        avatarUrl: supporter.avatarUrl,
      };
    }
    return map;
  }, [supporterPeek]);
  const viewerOwns =
    Boolean(viewerAccountId) &&
    Boolean(item) &&
    accountIdsEqual(viewerAccountId!, item!.issuer);
  const canSupport =
    Boolean(spendTargetId) &&
    (!viewerAccountId || !accountIdsEqual(viewerAccountId, targetAccountId));
  const underName = topic
    ? `Vouch for ${targetName} · ${topic}`
    : `Vouch for ${targetName}`;
  const displaySupporterCount = Math.max(
    supporterCount,
    supportersKnown ? 1 : 0,
    supporterPeek?.length ?? 0
  );
  // Footer is only the money CTA. Share/Edit live on the meta tools row so
  // the chassis does not flip when supporters appear.
  const showFooterActions = Boolean(item) && canSupport;
  const focusTitle = item
    ? endorsementVouchTitle(issuerName, targetName)
    : 'Endorsement';

  const fetchedMood = usePageOwnerMood(
    targetAccountId,
    Boolean(targetAccountId) && (open || closing)
  );
  const effectiveMood = mood ?? fetchedMood;
  const panelStyle = useMemo(
    () =>
      effectiveMood
        ? (supportSheetPanelStyle(effectiveMood.cssVars) as CSSProperties)
        : undefined,
    [effectiveMood]
  );
  const nestedZ = Math.max(zIndex + 2, SHEET_Z.nested);

  const requestClose = useCallback(() => {
    setClosing(true);
  }, []);

  const handleSheetClosed = useCallback(() => {
    setClosing(false);
    setComposeOpen(false);
    setComposeExisting(null);
    setSupportOpen(false);
    setSupportTarget(null);
    setSupportersOpen(false);
    setMediaOpen(false);
    onOpenChange(false);
  }, [onOpenChange]);

  function handleShare() {
    if (!item) return;
    const href = endorsementFocusSharePath(item);
    const url = new URL(href, window.location.origin).toString();
    const headline = vouchLine;
    void (async () => {
      const result = await shareUrl({
        url,
        title: headline,
        text: headline,
      });
      if (result === 'copied') {
        setTxResult({
          type: 'success',
          msg: txToastSuccess.endorsementLinkCopied,
        });
        return;
      }
      if (result === 'failed') {
        setTxResult({
          type: 'error',
          msg: txToastError.endorsementShareFailed,
        });
      }
    })();
  }

  function handleSupport() {
    if (!item || !spendTargetId) return;
    // Same as face Support — open the sheet; connect lives inside the form.
    setSupportTarget({
      endorsementId: spendTargetId,
      recipientAccountId: item.target,
      recipientName: item.targetName,
      issuer: item.issuer,
      topic: item.topic ?? null,
    });
    setSupportOpen(true);
  }

  function handleEdit() {
    if (!item) return;
    if (!isConnected) {
      void connect();
      return;
    }
    setComposeIntent('edit');
    setComposeExisting({
      id: typeof item.id === 'string' ? item.id : null,
      topic: item.topic ?? null,
      note: item.note ?? null,
      media: parseEndorsementMediaRef(item.media),
      mediaUrl: item.mediaUrl ?? null,
    });
    setComposeOpen(true);
  }

  // Verb-only header. Avatar who answers who → whom → what. Share + Edit sit
  // on the meta tools band; the footer is only the full-width money CTA.
  const shareControl = (
    <button
      type="button"
      className="endorsement-focus-share"
      aria-label="Share endorsement"
      onClick={handleShare}
    >
      <ShareIcon className="endorsement-focus-share-icon" aria-hidden />
    </button>
  );

  return (
    <>
      <OsGestureSheet
        open={sheetOpen}
        onClose={requestClose}
        onClosed={handleSheetClosed}
        verb="Endorsement"
        titleLabel={focusTitle}
        signal="endorse"
        closeAriaLabel="Close endorsement"
        backdropLabel="Close endorsement"
        moodId={effectiveMood?.id}
        panelStyle={panelStyle}
        bodyClassName="profile-support-sheet-body"
        titleId={titleId}
        zIndex={zIndex}
        footer={
          showFooterActions ? (
            <div className="os-sheet-footer endorsement-focus-toolbar">
              <OsSheetActions
                layout="stack"
                tone="frosted-primary"
                borderless
                className="endorsements-endorse-action endorsement-focus-support"
              >
                <OsSheetAction type="button" ready onClick={handleSupport}>
                  {!isConnected ? 'Connect' : 'Support endorsement'}
                </OsSheetAction>
              </OsSheetActions>
            </div>
          ) : undefined
        }
      >
        {item ? (
          <div className="endorsement-focus-sheet">
            <div className="standing-row endorsement-focus-whoswho">
              <div className="standing-row-main">
                <Link
                  href={portfolioPath(issuerAccountId)}
                  className="standing-row-hit"
                  scroll={false}
                  aria-label={`View ${issuerName}'s profile`}
                />
                <StandingIdentity
                  accountId={issuerAccountId}
                  profileName={item.issuerName ?? undefined}
                  avatarUrl={item.issuerAvatarUrl ?? null}
                >
                  <span className="endorsement-focus-target">{underName}</span>
                </StandingIdentity>
              </div>
              {time ? (
                <div className="standing-row-aside">
                  <span className="standing-row-time">{time}</span>
                </div>
              ) : null}
            </div>

            {note ? <p className="endorsement-focus-note">{note}</p> : null}

            {stageMedia ? (
              <div className="endorsement-focus-media">
                <EndorsementMediaStrip
                  item={stageMedia}
                  size="page"
                  focused={stageIsVideo}
                  activateLabel={
                    stageIsVideo
                      ? 'Play endorsement video'
                      : 'View endorsement photo'
                  }
                  onActivate={() => setMediaOpen(true)}
                />
              </div>
            ) : null}

            <div className="endorsement-focus-meta">
              {hasSupporters ? (
                spendTargetId ? (
                  <GuildFacepile
                    memberIds={(supporterPeek ?? []).map(
                      (row) => row.accountId
                    )}
                    profiles={supporterPeekProfiles}
                    memberCount={displaySupporterCount}
                    countUnit={{ one: 'supporter', other: 'supporters' }}
                    slots={Math.min(
                      3,
                      Math.max(
                        1,
                        supporterPeek && supporterPeek.length > 0
                          ? supporterPeek.length
                          : displaySupporterCount
                      )
                    )}
                    showCount
                    loading={supporterPeek == null}
                    onClick={() => setSupportersOpen(true)}
                    className="endorsement-focus-supporters-facepile"
                  />
                ) : (
                  <span className="endorsement-focus-meta-supporters">
                    {displaySupporterCount} supporter
                    {displaySupporterCount === 1 ? '' : 's'}
                  </span>
                )
              ) : (
                <span
                  className="endorsement-focus-meta-slot"
                  aria-hidden="true"
                />
              )}
              <div className="endorsement-focus-meta-tools">
                {shareControl}
                {viewerOwns ? (
                  <OsIconAction
                    ariaLabel="Edit endorsement"
                    onClick={handleEdit}
                  >
                    <EditIcon
                      className={`${osIconActionGlyphClassName} glass-sheet-close-icon`}
                      aria-hidden
                    />
                  </OsIconAction>
                ) : null}
              </div>
            </div>
          </div>
        ) : loading ? (
          <div className="endorsement-focus-sheet" aria-busy="true">
            <p className="sr-only">Loading endorsement…</p>
            <EndorsementListSkeleton rows={2} />
          </div>
        ) : (
          <div className="endorsement-focus-sheet">
            <CatalogStatusLine>
              {loadError ?? 'That endorsement is gone.'}
            </CatalogStatusLine>
            <div className="standing-panel-empty-actions">
              <OsEmptyAction onClick={requestClose}>Close</OsEmptyAction>
            </div>
          </div>
        )}
      </OsGestureSheet>

      <EndorseComposeSheet
        open={composeOpen}
        pageAccountId={item?.target ?? pageAccountId}
        profileName={item?.targetName ?? null}
        avatarUrl={item?.targetAvatarUrl ?? null}
        mood={
          item && !accountIdsEqual(item.target, pageAccountId) ? null : mood
        }
        intent={composeIntent}
        existing={composeExisting}
        zIndex={nestedZ}
        onOpenChange={(next) => {
          setComposeOpen(next);
          if (!next) setComposeExisting(null);
        }}
        onSuccess={onSuccess}
      />

      <EndorsementSupportSheet
        open={supportOpen}
        target={supportTarget}
        mood={
          item && !accountIdsEqual(item.target, pageAccountId) ? null : mood
        }
        zIndex={nestedZ}
        onOpenChange={(next) => {
          setSupportOpen(next);
          if (!next) setSupportTarget(null);
        }}
        onSuccess={() => {
          setSupportersKnown(true);
          if (spendTargetId) invalidateEndorsementSupporters(spendTargetId);
          setSupportersRefreshKey((key) => key + 1);
          onSuccess?.();
        }}
      />

      <EndorsementSupportersSheet
        open={supportersOpen}
        endorsementId={spendTargetId}
        copy={topic || null}
        zIndex={nestedZ}
        refreshKey={supportersRefreshKey}
        onOpenChange={setSupportersOpen}
      />

      <FeedPhotoEnlargeScreen
        open={mediaOpen && Boolean(stageMedia)}
        onOpenChange={setMediaOpen}
        title={vouchLine}
        caption={vouchLine}
        captionDate={time || null}
        captionExpandLabel="Show endorsement"
        captionCollapseLabel="Collapse endorsement"
        closeAriaLabel="Back to endorsement"
        photos={stageMedia ? [stageMedia] : []}
        peekIdentity={
          item ? (
            <Link
              href={portfolioPath(item.issuer)}
              className="os-media-face-identity"
              scroll={false}
              aria-label={`View ${issuerName}'s profile`}
              onClick={() => setMediaOpen(false)}
            >
              <AccountAvatar
                accountId={item.issuer}
                src={item.issuerAvatarUrl ?? null}
                fallbackInitial={issuerName}
                size="lg"
              />
              <span className="os-media-face-identity-copy">
                <span className="os-media-face-identity-name">
                  {issuerName}
                </span>
                <span className="os-media-face-identity-handle">
                  {standingIdentityAccountCopy(issuerAccountId)}
                </span>
              </span>
            </Link>
          ) : null
        }
      />
    </>
  );
}
