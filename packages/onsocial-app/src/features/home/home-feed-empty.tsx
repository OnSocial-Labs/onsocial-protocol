'use client';

import type { ReactNode } from 'react';
import { cn } from '@onsocial/ui';
import { OsEmptyAction } from '@/lib/os-empty-action';
import {
  homeFeedFocusEmptyCopy,
  type HomeFeedFocus,
} from '@/features/home/home-feed-focus';
import {
  homeFeedLensEmptyAction,
  homeFeedLensEmptyCopy,
  homeFeedLensEmptySecondary,
  type HomeFeedLens,
} from '@/features/home/home-feed-lens';

/** Feed and drawer lists — standing-panel empty, no dashed placeholder box. */
export function FeedStandingEmpty({
  primary,
  secondary,
  actions,
  className,
}: {
  primary: string;
  secondary?: string | null;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'standing-panel-empty-block is-centered home-feed-empty',
        className
      )}
    >
      <div className="standing-panel-empty-state">
        <p className="standing-panel-empty-primary">{primary}</p>
        {secondary ? (
          <p className="standing-panel-empty-secondary">{secondary}</p>
        ) : null}
        {actions ? (
          <div className="standing-panel-empty-actions">{actions}</div>
        ) : null}
      </div>
    </div>
  );
}

export function HomeFeedEmpty({
  lens,
  focus,
  isConnected,
}: {
  lens: HomeFeedLens;
  focus: HomeFeedFocus | null;
  isConnected: boolean;
}) {
  if (focus) {
    return (
      <FeedStandingEmpty primary={homeFeedFocusEmptyCopy(focus)} />
    );
  }
  const action = isConnected ? homeFeedLensEmptyAction(lens) : null;
  return (
    <FeedStandingEmpty
      primary={homeFeedLensEmptyCopy(lens)}
      secondary={homeFeedLensEmptySecondary(lens)}
      actions={
        action ? (
          <OsEmptyAction href={action.href}>{action.label}</OsEmptyAction>
        ) : null
      }
    />
  );
}