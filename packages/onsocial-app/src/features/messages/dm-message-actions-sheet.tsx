'use client';

import { useId, useState } from 'react';
import { CopyIcon, LArrowUpRightIcon, PlusIcon, TrashIcon } from '@onsocial/ui';
import {
  ActionDrawer,
  type ActionDrawerItem,
} from '@/components/ui/action-drawer';
import {
  DM_REACTION_MORE,
  DM_REACTION_QUICK,
  type DmReactionEmoji,
} from '@/features/messages/dm-plaintext';
import { SHEET_Z } from '@/lib/sheet-z';

function ReactionPick({
  emoji,
  mine,
  onReact,
}: {
  emoji: DmReactionEmoji;
  mine: boolean;
  onReact: (emoji: DmReactionEmoji) => void;
}) {
  return (
    <button
      type="button"
      className={
        mine ? 'messages-reaction-pick is-mine' : 'messages-reaction-pick'
      }
      aria-label={mine ? `Remove ${emoji}` : `React ${emoji}`}
      aria-pressed={mine}
      onClick={() => onReact(emoji)}
    >
      {emoji}
    </button>
  );
}

export function DmMessageActionsSheet({
  open,
  canReply,
  canCopy,
  canDelete,
  mineEmoji,
  title,
  onClose,
  onReply,
  onCopy,
  onReact,
  onDelete,
  deleting = false,
}: {
  open: boolean;
  canReply: boolean;
  canCopy: boolean;
  canDelete: boolean;
  mineEmoji?: string | null;
  title: string;
  onClose: () => void;
  onReply: () => void;
  onCopy: () => void;
  onReact?: (emoji: DmReactionEmoji) => void;
  onDelete?: () => void;
  deleting?: boolean;
}) {
  const moreId = useId();
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(open);
  if (sheetOpen !== open) {
    setSheetOpen(open);
    if (!open) {
      setDeleteArmed(false);
      setMoreOpen(false);
    } else if (
      mineEmoji &&
      (DM_REACTION_MORE as readonly string[]).includes(mineEmoji)
    ) {
      setMoreOpen(true);
    }
  }

  const items: ActionDrawerItem[] = [];
  if (canReply) {
    items.push({
      id: 'reply',
      label: 'Reply',
      leading: (
        <LArrowUpRightIcon className="os-action-drawer-icon" aria-hidden />
      ),
      onSelect: onReply,
    });
  }
  if (canCopy) {
    items.push({
      id: 'copy',
      label: 'Copy',
      leading: <CopyIcon className="os-action-drawer-icon" aria-hidden />,
      onSelect: onCopy,
    });
  }
  if (canDelete && onDelete) {
    items.push({
      id: 'delete',
      label: deleting ? 'Deleting…' : deleteArmed ? 'Delete?' : 'Delete',
      destructive: true,
      disabled: deleting,
      leading: <TrashIcon className="os-action-drawer-icon" aria-hidden />,
      onSelect: () => {
        if (deleting) return;
        if (!deleteArmed) {
          setDeleteArmed(true);
          return;
        }
        onDelete();
      },
    });
  }

  return (
    <ActionDrawer
      open={open}
      onClose={onClose}
      label={title}
      closeAriaLabel="Close message actions"
      backdropLabel="Dismiss message actions"
      zIndex={SHEET_Z.overShell}
      items={items}
    >
      {onReact ? (
        <div className="messages-reaction-block">
          <div
            className="messages-reaction-picks"
            role="group"
            aria-label="Reactions"
          >
            {DM_REACTION_QUICK.map((emoji) => (
              <ReactionPick
                key={emoji}
                emoji={emoji}
                mine={mineEmoji === emoji}
                onReact={onReact}
              />
            ))}
            <button
              type="button"
              className={
                moreOpen
                  ? 'messages-reaction-pick is-more is-open'
                  : 'messages-reaction-pick is-more'
              }
              aria-label="More reactions"
              aria-expanded={moreOpen}
              aria-controls={moreId}
              onClick={() => setMoreOpen((current) => !current)}
            >
              <PlusIcon aria-hidden />
            </button>
          </div>
          <div
            className={
              moreOpen
                ? 'messages-reaction-more is-open'
                : 'messages-reaction-more'
            }
            inert={moreOpen ? undefined : true}
          >
            <div className="messages-reaction-more-clip">
              <div
                id={moreId}
                className="messages-reaction-picks is-more-grid"
                role="group"
                aria-label="More reactions"
              >
                {DM_REACTION_MORE.map((emoji) => (
                  <ReactionPick
                    key={emoji}
                    emoji={emoji}
                    mine={mineEmoji === emoji}
                    onReact={onReact}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </ActionDrawer>
  );
}
