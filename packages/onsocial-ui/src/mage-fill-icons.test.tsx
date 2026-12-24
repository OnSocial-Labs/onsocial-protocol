import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DirectionUpFillIcon,
  CopyFillIcon,
  TrashFillIcon,
  PlayFillIcon,
  PauseFillIcon,
  PreviousFillIcon,
  NextFillIcon,
  PlayCircleFillIcon,
  PlusCircleFillIcon,
  UserFillIcon,
  UserMinusFillIcon,
  UserPlusFillIcon,
  ExclamationTriangleFillIcon,
  InformationCircleFillIcon,
  QuestionMarkCircleFillIcon,
  DotsCircleFillIcon,
  NotificationBellFillIcon,
  NotificationBellPendingFillIcon,
  ChartFillIcon,
  DashboardFillIcon,
  CalendarFillIcon,
  MapMarkerFillIcon,
  FireFillIcon,
  FireBFillIcon,
  TimeFillIcon,
  ShopFillIcon,
  StarMovingFillIcon,
  StarsAFillIcon,
  StarsCFillIcon,
  TrophyFillIcon,
  UsersFillIcon,
  HomeFillIcon,
  SearchFillIcon,
  GlobeFillIcon,
  GiftFillIcon,
  HeartFillIcon,
  BookmarkFillIcon,
  FeatherFillIcon,
  MessageFillIcon,
  EmailFillIcon,
  BookTextFillIcon,
  NoteTextFillIcon,
  UserCircleFillIcon,
} from './mage-fill-icons.js';

describe('fill icons', () => {
  it('draws the Activity bell as a solid fill, with the unread dot separate', () => {
    const idle = renderToStaticMarkup(createElement(NotificationBellFillIcon));
    const pending = renderToStaticMarkup(
      createElement(NotificationBellPendingFillIcon, {
        badgeFill: 'var(--mood-accent)',
        badgeClassName: 'activity-dot',
      })
    );
    expect(idle).toContain('viewBox="0 0 24 24"');
    expect(idle).not.toContain('448');
    expect(pending).toContain('fill="var(--mood-accent)"');
    expect(pending).toContain('activity-dot');
    expect(pending.match(/<path/g)?.length).toBe(2);
  });

  it('exports icon components', () => {
    expect(typeof DirectionUpFillIcon).toBe('function');
    expect(typeof CopyFillIcon).toBe('function');
    expect(typeof TrashFillIcon).toBe('function');
    expect(typeof PlayFillIcon).toBe('function');
    expect(typeof PauseFillIcon).toBe('function');
    expect(typeof PreviousFillIcon).toBe('function');
    expect(typeof NextFillIcon).toBe('function');
    expect(typeof PlayCircleFillIcon).toBe('function');
    expect(typeof PlusCircleFillIcon).toBe('function');
    expect(typeof UserFillIcon).toBe('function');
    expect(typeof UserMinusFillIcon).toBe('function');
    expect(typeof UserPlusFillIcon).toBe('function');
    expect(typeof ExclamationTriangleFillIcon).toBe('function');
    expect(typeof InformationCircleFillIcon).toBe('function');
    expect(typeof QuestionMarkCircleFillIcon).toBe('function');
    expect(typeof DotsCircleFillIcon).toBe('function');
    expect(typeof NotificationBellFillIcon).toBe('function');
    expect(typeof NotificationBellPendingFillIcon).toBe('function');
    expect(typeof ChartFillIcon).toBe('function');
    expect(typeof DashboardFillIcon).toBe('function');
    expect(typeof CalendarFillIcon).toBe('function');
    expect(typeof MapMarkerFillIcon).toBe('function');
    expect(typeof FireFillIcon).toBe('function');
    expect(typeof FireBFillIcon).toBe('function');
    expect(typeof TimeFillIcon).toBe('function');
    expect(typeof ShopFillIcon).toBe('function');
    expect(typeof StarMovingFillIcon).toBe('function');
    expect(typeof StarsAFillIcon).toBe('function');
    expect(typeof StarsCFillIcon).toBe('function');
    expect(typeof TrophyFillIcon).toBe('function');
    expect(typeof UsersFillIcon).toBe('function');
    expect(typeof HomeFillIcon).toBe('function');
    expect(typeof SearchFillIcon).toBe('function');
    expect(typeof GlobeFillIcon).toBe('function');
    expect(typeof GiftFillIcon).toBe('function');
    expect(typeof HeartFillIcon).toBe('function');
    expect(typeof BookmarkFillIcon).toBe('function');
    expect(typeof FeatherFillIcon).toBe('function');
    expect(typeof MessageFillIcon).toBe('function');
    expect(typeof EmailFillIcon).toBe('function');
    expect(typeof BookTextFillIcon).toBe('function');
    expect(typeof NoteTextFillIcon).toBe('function');
    expect(typeof UserCircleFillIcon).toBe('function');
  });
});
