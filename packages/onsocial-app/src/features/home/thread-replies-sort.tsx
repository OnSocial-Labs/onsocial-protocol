'use client';

import { useState } from 'react';
import {
  ActionDrawer,
  CheckIcon,
  ChevronDownIcon,
  type ActionDrawerItem,
} from '@onsocial/ui';
import { SHEET_Z } from '@/lib/sheet-z';
import {
  THREAD_REPLY_SORT_OPTIONS,
  threadReplySortLabel,
  type ThreadReplySort,
} from '@/lib/thread-reply-sort';

interface ThreadRepliesSortButtonProps {
  sort: ThreadReplySort;
  onChange: (sort: ThreadReplySort) => void;
  zIndex?: number;
}

/**
 * `Conversation ▾` — quiet control on the thread controls row showing the
 * chosen sort; opens the sort drawer. Ranked sorts list direct replies.
 *
 * Above the Reply / enlarge face (80) and write dock (95) — nested-choice
 * band (130). First post/drop sheets stay at 50 so this list can sit on them.
 */
export function ThreadRepliesSortButton({
  sort,
  onChange,
  zIndex = SHEET_Z.overlayNested,
}: ThreadRepliesSortButtonProps) {
  const [open, setOpen] = useState(false);
  const label = threadReplySortLabel(sort);

  const items: ActionDrawerItem[] = THREAD_REPLY_SORT_OPTIONS.map((option) => ({
    id: option.id,
    label: option.label,
    trailing:
      sort === option.id ? (
        <CheckIcon className="os-action-drawer-icon" aria-hidden />
      ) : undefined,
    onSelect: () => {
      onChange(option.id);
      setOpen(false);
    },
  }));

  return (
    <>
      <button
        type="button"
        className="thread-replies-sort"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Sort replies: ${label}`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
      >
        {label}
        <ChevronDownIcon className="thread-replies-sort-chevron" aria-hidden />
      </button>
      <ActionDrawer
        open={open}
        onClose={() => setOpen(false)}
        label="Sort replies"
        items={items}
        zIndex={zIndex}
        keepDock
      />
    </>
  );
}
