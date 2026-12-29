'use client';

import {
  useMemo,
  type FocusEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { type PostRow, type ProfileKind } from '@onsocial/sdk';
import {
  OsFieldRemove,
  OsMediaDismiss,
  osFieldBorderedClassName,
} from '@onsocial/ui';
import { ComposeCraftPendingStatus } from '@/components/os/compose-craft-pending-status';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { ProfileBioRichTextarea } from '@/components/wallet/profile-bio-rich-textarea';
import { QuotedPostInset } from '@/features/home/post-card';
import { PostMediaBlock } from '@/features/home/post-media';
import { ComposerArticleCoverRow } from '@/features/guilds/composer-article-cover';
import { ComposerHashtagTextarea } from '@/features/guilds/composer-hashtag-textarea';
import { ComposeLinkSeat } from '@/features/home/compose-link-seat';
import type { ComposerMode } from '@/features/guilds/guild-composer-sheet';
import type { MentionPriorityAccount } from '@/features/home/post-mention-suggestions';
import {
  usePostAuthorProfiles,
  type PostAuthorProfile,
} from '@/hooks/use-post-author-profiles';
import { usePollVotes } from '@/hooks/use-poll-votes';
import { useResolvedGroupPosts } from '@/hooks/use-quoted-posts';
import { parsePostPollEmbed } from '@/lib/post-display';
import { postNeedsQuoteSeat } from '@/lib/post-relation';
import { ARTICLE_TITLE_MAX } from '@/lib/article-post-payload';
import type { ComposerBeat } from '@/lib/composer-thread';
import type { WriteDockCraftMode } from '@/lib/os-write-dock-tighten';
import { POST_TEXT_MAX_LENGTH } from '@/lib/post-display';
import { postMediaRevokeLocalPreviewUrl } from '@/lib/post-media';

export type ComposerSheetBeat = ComposerBeat & {
  id: string;
  previews: { url: string; mime: string }[];
};

export const COMPOSER_PLACEHOLDER: Record<ComposerMode, string> = {
  post: 'Share something…',
  reply: 'Post your reply',
  quote: 'Add a comment',
};

export const COMPOSER_ARTICLE_PLACEHOLDER = 'Write your article…';

export const COMPOSER_POLL_PLACEHOLDER = 'Ask a question…';

export const COMPOSER_POLL_DURATION_OPTIONS = [
  { label: '1d', ms: 86_400_000 },
  { label: '3d', ms: 3 * 86_400_000 },
  { label: '1w', ms: 7 * 86_400_000 },
] as const;

export const COMPOSER_MIN_POLL_OPTIONS = 2;
export const COMPOSER_MAX_POLL_OPTIONS = 4;

export function ComposerThreadBeat({
  row,
  index,
  mode,
  target,
  targetAuthorProfile,
  muted,
  focused,
  pending,
  craftPending = false,
  craftPendingMode = null,
  canComposeThread,
  beatCount,
  showDestinationMenus,
  identitySlot,
  accountId,
  viewerKind,
  viewerAvatarUrl,
  viewerName,
  textareaRef,
  titleInputRef,
  mediaStripRef,
  placeInputRef,
  priorityMentionAccounts,
  formatChromePortal,
  onArticleBodyFocus,
  onArticleBodyBlur,
  onPatch,
  onRemove,
  onFocusBeat,
  onScrollField,
  onOpenLabels,
  onOpenCover,
  onMediaError,
}: {
  row: ComposerSheetBeat;
  index: number;
  mode: ComposerMode;
  target?: PostRow | null;
  targetAuthorProfile?: PostAuthorProfile | null;
  muted: boolean;
  focused: boolean;
  pending: boolean;
  /** Soft field pulse while Tighten / Sharpen is in flight. */
  craftPending?: boolean;
  craftPendingMode?: WriteDockCraftMode | null;
  canComposeThread: boolean;
  beatCount: number;
  showDestinationMenus: boolean;
  identitySlot: ReactNode;
  accountId: string | null | undefined;
  viewerKind?: ProfileKind | null;
  viewerAvatarUrl?: string | null;
  viewerName: string;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  titleInputRef?: RefObject<HTMLInputElement | null>;
  mediaStripRef?: RefObject<HTMLDivElement | null>;
  placeInputRef?: RefObject<HTMLInputElement | null>;
  priorityMentionAccounts?: MentionPriorityAccount[];
  /** Header host for Bold / Italic / List / Heading while the article body is focused. */
  formatChromePortal?: HTMLElement | null;
  onArticleBodyFocus?: () => void;
  onArticleBodyBlur?: (event: FocusEvent<HTMLDivElement>) => void;
  onPatch: (patch: Partial<ComposerSheetBeat>) => void;
  onRemove?: () => void;
  /**
   * Activate this beat. Pass `{ focusPrimary: true }` only when the beat
   * was selected without focusing a child field (muted-beat click) — field
   * `onFocus` must not force title/textarea or it steals from poll/body.
   */
  onFocusBeat: (options?: { focusPrimary?: boolean }) => void;
  onScrollField: (event: FocusEvent<HTMLElement>) => void;
  onOpenLabels: () => void;
  onOpenCover: () => void;
  onMediaError: (message: string | null) => void;
}) {
  const rowCanArticle =
    index === 0 &&
    mode === 'post' &&
    row.articleMode &&
    !row.drop &&
    !row.pollEnabled;
  const rowCanPoll = mode === 'post' && !row.drop && !row.articleMode;
  const rowCanPlace = mode === 'post';
  const nestedQuotePaths = useMemo(
    () =>
      mode === 'quote' && target && postNeedsQuoteSeat(target) && target.refPath
        ? [target.refPath]
        : [],
    [mode, target]
  );
  const nestedQuotedPosts = useResolvedGroupPosts(nestedQuotePaths);
  const nestedQuotedPost =
    target?.refPath && postNeedsQuoteSeat(target)
      ? nestedQuotedPosts[target.refPath]
      : undefined;
  const nestedAuthorIds = useMemo(
    () => (nestedQuotedPost ? [nestedQuotedPost.accountId] : []),
    [nestedQuotedPost]
  );
  const nestedAuthorProfiles = usePostAuthorProfiles(nestedAuthorIds);
  const nestedQuotedAuthorProfile = nestedQuotedPost
    ? nestedAuthorProfiles[nestedQuotedPost.accountId]
    : undefined;
  const quotePollPosts = useMemo(() => {
    const posts = [];
    if (mode === 'quote' && target && parsePostPollEmbed(target.value)) {
      posts.push(target);
    }
    if (nestedQuotedPost && parsePostPollEmbed(nestedQuotedPost.value)) {
      posts.push(nestedQuotedPost);
    }
    return posts;
  }, [mode, target, nestedQuotedPost]);
  const { pollTallyFor } = usePollVotes(quotePollPosts);
  const beatPlaceholder = row.pollEnabled
    ? COMPOSER_POLL_PLACEHOLDER
    : rowCanArticle
      ? COMPOSER_ARTICLE_PLACEHOLDER
      : COMPOSER_PLACEHOLDER[mode];

  return (
    <div
      className={`guild-composer-self${
        index === 0 && showDestinationMenus ? ' has-destination-menus' : ''
      }${muted ? ' is-muted' : ''}${
        canComposeThread && beatCount > 1 ? ' has-remove' : ''
      }`}
      onClick={
        muted && !pending
          ? () => {
              onFocusBeat({ focusPrimary: true });
            }
          : undefined
      }
    >
      <AccountAvatar
        accountId={accountId}
        kind={viewerKind}
        src={viewerAvatarUrl ?? null}
        fallbackInitial={viewerName}
        size="lg"
        className="guild-composer-row-avatar"
      />
      <div className="guild-composer-row-copy">
        {index === 0 ? identitySlot : null}
        {craftPending ? (
          <ComposeCraftPendingStatus
            mode={craftPendingMode}
            className="guild-composer-craft-status"
          />
        ) : null}
        {canComposeThread && beatCount > 1 ? (
          <div
            className="guild-composer-beat-remove"
            onClick={(event) => event.stopPropagation()}
          >
            <OsFieldRemove
              aria-label={`Remove post ${index + 1}`}
              ready={!pending}
              disabled={pending}
              onClick={onRemove}
            />
          </div>
        ) : null}
        <div className="guild-composer-beat-body">
          {rowCanArticle ? (
            <label className="guild-composer-article-field">
              <span className="sr-only">Article title</span>
              <input
                ref={focused ? titleInputRef : undefined}
                type="text"
                className={`${osFieldBorderedClassName} guild-composer-article-title`}
                value={row.articleTitle}
                maxLength={ARTICLE_TITLE_MAX}
                disabled={pending}
                autoComplete="off"
                placeholder="Title"
                aria-label="Article title"
                onChange={(event) =>
                  onPatch({ articleTitle: event.target.value })
                }
                onFocus={(event) => {
                  onFocusBeat();
                  onScrollField(event);
                }}
              />
            </label>
          ) : null}
          {rowCanArticle ? (
            <ComposerArticleCoverRow
              title={row.articleTitle}
              accountId={accountId}
              displayName={viewerName}
              avatarUrl={viewerAvatarUrl}
              photoPreviewUrl={
                row.previews.find((preview) =>
                  preview.mime.startsWith('image/')
                )?.url ?? null
              }
              theme={row.articleCoverTheme}
              disabled={pending}
              onOpen={() => {
                onFocusBeat();
                onOpenCover();
              }}
            />
          ) : null}
          {rowCanArticle ? (
            <div
              data-about-align={row.articleAlign}
              className={craftPending ? 'is-craft-pending' : undefined}
            >
              <ProfileBioRichTextarea
                className="guild-composer-article-body"
                placeholder={COMPOSER_ARTICLE_PLACEHOLDER}
                ariaLabel={
                  canComposeThread && beatCount > 1
                    ? `Post ${index + 1}`
                    : COMPOSER_ARTICLE_PLACEHOLDER
                }
                value={row.text}
                maxLength={POST_TEXT_MAX_LENGTH}
                disabled={pending}
                rows={10}
                codeBlocks
                chromePortal={focused ? formatChromePortal : null}
                onChange={(value) => onPatch({ text: value })}
                onFocus={(event) => {
                  onFocusBeat();
                  onArticleBodyFocus?.();
                  onScrollField(event);
                }}
                onBlur={(event) => onArticleBodyBlur?.(event)}
              />
            </div>
          ) : (
            <ComposerHashtagTextarea
              textareaRef={focused ? textareaRef : undefined}
              placeholder={beatPlaceholder}
              ariaLabel={
                canComposeThread && beatCount > 1
                  ? `Post ${index + 1}`
                  : beatPlaceholder
              }
              value={row.text}
              maxLength={POST_TEXT_MAX_LENGTH}
              disabled={pending}
              craftPending={craftPending}
              onChange={(value) => onPatch({ text: value })}
              onFocus={(event) => {
                onFocusBeat();
                onScrollField(event);
              }}
              priorityMentionAccounts={priorityMentionAccounts}
            />
          )}
          {row.previews.length > 0 && !rowCanArticle ? (
            <div
              ref={focused ? mediaStripRef : undefined}
              className="guild-composer-media-preview os-scrollbar-none"
              role="list"
              aria-label="Attached media"
            >
              {row.previews.map((preview, fileIndex) => (
                <div key={preview.url} role="listitem">
                  <PostMediaBlock
                    item={{ url: preview.url, mime: preview.mime }}
                    size="preview"
                    onRemove={
                      pending
                        ? undefined
                        : () => {
                            const removed = row.files[fileIndex];
                            if (removed) {
                              postMediaRevokeLocalPreviewUrl(removed);
                            }
                            onMediaError(null);
                            onPatch({
                              files: row.files.filter(
                                (_, i) => i !== fileIndex
                              ),
                              previews: row.previews.filter(
                                (_, i) => i !== fileIndex
                              ),
                            });
                          }
                    }
                  />
                </div>
              ))}
            </div>
          ) : null}
          {row.drop ? (
            <div
              className="guild-composer-media-preview os-scrollbar-none"
              role="list"
              aria-label={`Attached Drop: ${row.drop.title}`}
            >
              <div role="listitem">
                {row.drop.mediaUrl ? (
                  <PostMediaBlock
                    item={{
                      url: row.drop.mediaUrl,
                      mime: 'image/*',
                    }}
                    size="preview"
                    onRemove={
                      pending ? undefined : () => onPatch({ drop: null })
                    }
                  />
                ) : (
                  <div className="post-media-tile post-media-tile--preview guild-composer-drop-fallback-tile">
                    <span className="guild-composer-drop-preview-fallback" />
                    {!pending ? (
                      <OsMediaDismiss
                        className="post-media-remove"
                        label="Remove Drop"
                        onClick={() => onPatch({ drop: null })}
                      />
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          ) : null}
          <ComposeLinkSeat
            text={row.text}
            hideLinkPreview={row.hideLinkPreview}
            compact={
              row.files.length > 0 || Boolean(row.drop) || row.articleMode
            }
            disabled={pending}
            onHide={() => onPatch({ hideLinkPreview: true })}
          />
          {rowCanPoll && row.pollEnabled ? (
            <div className="guild-composer-poll">
              <div className="guild-composer-poll-options">
                {row.pollOptions.map((option, optionIndex) => (
                  <div
                    key={`poll-option-${optionIndex}`}
                    className="guild-composer-poll-row"
                  >
                    <input
                      className={`${osFieldBorderedClassName} guild-composer-poll-input`}
                      value={option}
                      maxLength={48}
                      disabled={pending}
                      placeholder={`Option ${optionIndex + 1}`}
                      aria-label={`Poll option ${optionIndex + 1}`}
                      onChange={(event) =>
                        onPatch({
                          pollOptions: row.pollOptions.map((value, i) =>
                            i === optionIndex ? event.target.value : value
                          ),
                        })
                      }
                      onFocus={(event) => {
                        onFocusBeat();
                        onScrollField(event);
                      }}
                    />
                    {row.pollOptions.length > COMPOSER_MIN_POLL_OPTIONS ? (
                      <OsFieldRemove
                        aria-label={`Remove option ${optionIndex + 1}`}
                        ready={!pending}
                        disabled={pending}
                        onClick={() => {
                          if (
                            row.pollOptions.length <= COMPOSER_MIN_POLL_OPTIONS
                          ) {
                            return;
                          }
                          onPatch({
                            pollOptions: row.pollOptions.filter(
                              (_, i) => i !== optionIndex
                            ),
                          });
                        }}
                      />
                    ) : null}
                  </div>
                ))}
              </div>
              {row.pollOptions.length < COMPOSER_MAX_POLL_OPTIONS ? (
                <button
                  type="button"
                  className="guild-composer-poll-add os-disabled-ink"
                  disabled={pending}
                  onClick={() => {
                    if (row.pollOptions.length >= COMPOSER_MAX_POLL_OPTIONS) {
                      return;
                    }
                    onFocusBeat();
                    onPatch({
                      pollOptions: [...row.pollOptions, ''],
                    });
                  }}
                >
                  Add option
                </button>
              ) : null}
              <div
                className="guild-composer-poll-duration"
                role="group"
                aria-label="Poll duration"
              >
                <button
                  type="button"
                  className={
                    row.pollDurationMs == null
                      ? 'guild-composer-poll-chip os-disabled-ink is-active'
                      : 'guild-composer-poll-chip os-disabled-ink'
                  }
                  disabled={pending}
                  onClick={() => onPatch({ pollDurationMs: undefined })}
                >
                  Open
                </button>
                {COMPOSER_POLL_DURATION_OPTIONS.map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    className={
                      row.pollDurationMs === option.ms
                        ? 'guild-composer-poll-chip os-disabled-ink is-active'
                        : 'guild-composer-poll-chip os-disabled-ink'
                    }
                    disabled={pending}
                    onClick={() => onPatch({ pollDurationMs: option.ms })}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {mode === 'quote' && target ? (
            <QuotedPostInset
              post={target}
              authorProfile={targetAuthorProfile ?? undefined}
              compactAttachment={row.previews.length > 0}
              nestedPost={nestedQuotedPost}
              nestedAuthorProfile={nestedQuotedAuthorProfile}
              nestedPollTally={
                nestedQuotedPost ? pollTallyFor(nestedQuotedPost) : undefined
              }
              pollTally={pollTallyFor(target)}
            />
          ) : null}
          {row.contentWarning.trim() || row.nsfw ? (
            <div
              className="guild-composer-label-chips"
              role="group"
              aria-label="Content labels"
            >
              {row.contentWarning.trim() ? (
                <button
                  type="button"
                  className="guild-composer-label-chip os-disabled-ink"
                  disabled={pending}
                  onClick={() => {
                    onFocusBeat();
                    onOpenLabels();
                  }}
                >
                  CW · {row.contentWarning.trim()}
                </button>
              ) : null}
              {row.nsfw ? (
                <button
                  type="button"
                  className="guild-composer-label-chip os-disabled-ink is-nsfw"
                  disabled={pending}
                  onClick={() => {
                    onFocusBeat();
                    onOpenLabels();
                  }}
                >
                  NSFW
                </button>
              ) : null}
            </div>
          ) : null}
          {rowCanPlace && row.placeOpen ? (
            <label className="guild-composer-place-field">
              <span className="sr-only">Place</span>
              <input
                ref={focused ? placeInputRef : undefined}
                type="text"
                className={`${osFieldBorderedClassName} guild-composer-place-input`}
                value={row.placeDraft}
                disabled={pending}
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
                placeholder="City or venue"
                aria-label="Place"
                onChange={(event) =>
                  onPatch({ placeDraft: event.target.value })
                }
                onFocus={(event) => {
                  onFocusBeat();
                  onScrollField(event);
                }}
              />
            </label>
          ) : null}
        </div>
      </div>
    </div>
  );
}
