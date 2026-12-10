'use client';

import { useCallback, useId, useState } from 'react';
import type { PostRow } from '@onsocial/sdk';
import { OsGestureSheet, useScrollLock } from '@onsocial/ui';
import {
  CommerceSheetFooter,
  commerceFooterStatesEqual,
  type CommerceSheetFooterState,
} from '@/features/scarces/commerce-sheet-footer';
import { useCommerceSheetKeyboard } from '@/features/scarces/commerce-sheet-keyboard';
import {
  ScarceListForm,
  type ScarceListSuccessDetail,
} from '@/features/scarces/scarce-list-form';
import { scarceNestZIndex } from '@/features/scarces/scarce-overlay-z';
import { displayName } from '@/lib/profile-display';

interface ScarceListSheetProps {
  open: boolean;
  post: PostRow | null;
  authorName?: string | null;
  onOpenChange: (open: boolean) => void;
  onListed?: (post: PostRow, detail: ScarceListSuccessDetail) => void;
  /** Stack above the listen/read shell (z-index 80) when opened from the player. */
  zIndex?: number;
}

/**
 * Author sheet: create a Drop from a post (mint-on-purchase).
 * Header is the verb only, same slot as Buy and Sell. The author face
 * sits in the body under the preview.
 */
export function ScarceListSheet({
  open,
  post,
  authorName = null,
  onOpenChange,
  onListed,
  zIndex = 56,
}: ScarceListSheetProps) {
  const titleId = useId();
  const formId = useId();
  const [closing, setClosing] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  const [footerState, setFooterState] =
    useState<CommerceSheetFooterState | null>(null);
  const sheetOpen = open && !closing && post != null;
  useScrollLock(open || closing);
  const { panelStyle, keyboardOpen, moodId } =
    useCommerceSheetKeyboard(sheetOpen);
  const name = post ? displayName(post.accountId, authorName ?? undefined) : '';

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setFormKey((key) => key + 1);
  }

  const requestClose = useCallback(() => {
    setClosing(true);
  }, []);

  const handleSheetClosed = useCallback(() => {
    setClosing(false);
    onOpenChange(false);
  }, [onOpenChange]);

  const handleFooterStateChange = useCallback(
    (state: CommerceSheetFooterState | null) => {
      setFooterState((prev) =>
        commerceFooterStatesEqual(prev, state) ? prev : state
      );
    },
    []
  );

  return (
    <OsGestureSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleSheetClosed}
      verb="Create Drop"
      titleLabel={name ? `Create Drop ${name}` : 'Create Drop'}
      signal="reputation"
      closeAriaLabel="Close create drop"
      backdropLabel="Close create drop"
      keyboardOpen={keyboardOpen}
      moodId={moodId}
      panelStyle={panelStyle}
      bodyClassName="profile-support-sheet-body"
      titleId={titleId}
      zIndex={zIndex}
      footer={
        footerState?.visible ? (
          <CommerceSheetFooter
            formId={formId}
            keyboardOpen={keyboardOpen}
            state={footerState}
          />
        ) : undefined
      }
    >
      {post ? (
        <ScarceListForm
          key={`${formKey}:${post.accountId}:${post.postId}`}
          formId={formId}
          post={post}
          authorName={authorName}
          nestZIndex={scarceNestZIndex(zIndex)}
          onFooterStateChange={handleFooterStateChange}
          onSuccess={(detail) => {
            onListed?.(post, detail);
            requestClose();
          }}
        />
      ) : null}
    </OsGestureSheet>
  );
}
