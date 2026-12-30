/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import {
  DOCK_HIDE_DELTA_PX,
  DOCK_MIN_SCROLL_ROOM_PX,
  DOCK_SHOW_DELTA_PX,
  DOCK_TOGGLE_COOLDOWN_MS,
  DOCK_TOP_REVEAL_PX,
  canDockAutoHide,
  dockHiddenForScrollRoot,
  dockToggleCooling,
  nextDockAutoHidden,
  scrollBelongsToDockRoot,
  scrollRoomOf,
  seedDockScrollTop,
} from './use-dock-auto-hide';

describe('dock auto-hide scroll room', () => {
  it('requires enough travel to hide so short pages stay visible', () => {
    expect(canDockAutoHide(0)).toBe(false);
    expect(canDockAutoHide(DOCK_MIN_SCROLL_ROOM_PX - 1)).toBe(false);
    expect(canDockAutoHide(DOCK_MIN_SCROLL_ROOM_PX)).toBe(true);
    expect(canDockAutoHide(400)).toBe(true);
  });

  it('reads overflow room from an element', () => {
    const el = {
      scrollHeight: 800,
      clientHeight: 600,
    } as Element;
    expect(scrollRoomOf(el)).toBe(200);
    expect(
      scrollRoomOf({ scrollHeight: 600, clientHeight: 600 } as Element)
    ).toBe(0);
    expect(scrollRoomOf(null)).toBe(0);
  });

  it('hides on a downward flick and stays visible near the top', () => {
    const room = DOCK_MIN_SCROLL_ROOM_PX + 40;
    expect(
      nextDockAutoHidden({
        scrollTop: DOCK_TOP_REVEAL_PX + 20,
        delta: DOCK_HIDE_DELTA_PX + 1,
        scrollRoom: room,
        hidden: false,
      })
    ).toBe(true);
    expect(
      nextDockAutoHidden({
        scrollTop: DOCK_TOP_REVEAL_PX,
        delta: DOCK_HIDE_DELTA_PX + 40,
        scrollRoom: room,
        hidden: true,
      })
    ).toBe(false);
    expect(
      nextDockAutoHidden({
        scrollTop: 180,
        delta: -(DOCK_SHOW_DELTA_PX + 1),
        scrollRoom: room,
        hidden: true,
      })
    ).toBe(false);
    expect(
      nextDockAutoHidden({
        scrollTop: 180,
        delta: 2,
        scrollRoom: room,
        hidden: true,
      })
    ).toBe(true);
    expect(
      nextDockAutoHidden({
        scrollTop: 180,
        delta: DOCK_HIDE_DELTA_PX + 1,
        scrollRoom: DOCK_MIN_SCROLL_ROOM_PX - 1,
        hidden: false,
      })
    ).toBe(false);
  });

  it('keeps the tuck when a layout correction nudges scroll up', () => {
    const room = DOCK_MIN_SCROLL_ROOM_PX + 40;
    expect(
      nextDockAutoHidden({
        scrollTop: 2791,
        delta: -(DOCK_SHOW_DELTA_PX + 1),
        scrollRoom: room,
        hidden: true,
        correction: true,
      })
    ).toBe(true);
    expect(
      nextDockAutoHidden({
        scrollTop: DOCK_TOP_REVEAL_PX,
        delta: -(DOCK_SHOW_DELTA_PX + 1),
        scrollRoom: room,
        hidden: true,
        correction: true,
      })
    ).toBe(false);
  });

  it('lets a flick reveal during the settle cooldown', () => {
    const now = 1_000;
    const cooldownUntil = now + DOCK_TOGGLE_COOLDOWN_MS - 1;
    expect(
      dockToggleCooling({
        delta: -(DOCK_SHOW_DELTA_PX + 1),
        now,
        cooldownUntil,
      })
    ).toBe(false);
    expect(
      dockToggleCooling({
        delta: DOCK_HIDE_DELTA_PX + 1,
        now,
        cooldownUntil,
      })
    ).toBe(false);
    expect(
      dockToggleCooling({
        delta: 2,
        now,
        cooldownUntil,
      })
    ).toBe(true);
    expect(
      dockToggleCooling({
        delta: 0,
        now,
        cooldownUntil,
      })
    ).toBe(false);
    expect(
      dockToggleCooling({
        delta: 2,
        now: cooldownUntil,
        cooldownUntil,
      })
    ).toBe(false);
  });
});

describe('dock auto-hide follows the top screen', () => {
  it('ignores a covered scroller and counts one inside the top screen', () => {
    document.body.innerHTML =
      '<div id="feed"><div id="feed-scroll"></div></div><div id="read"><div id="read-scroll"></div></div>';
    const feedScroll = document.getElementById('feed-scroll')!;
    const read = document.getElementById('read')!;
    const readScroll = document.getElementById('read-scroll')!;
    expect(scrollBelongsToDockRoot(read, readScroll, 'subtree')).toBe(true);
    expect(scrollBelongsToDockRoot(read, feedScroll, 'subtree')).toBe(false);
    expect(scrollBelongsToDockRoot(read, readScroll, 'element')).toBe(false);
    expect(scrollBelongsToDockRoot(read, read, 'element')).toBe(true);
  });

  it('shows the dock when the top scroller changes', () => {
    expect(dockHiddenForScrollRoot({ hidden: true, rootChanged: true })).toBe(
      false
    );
    expect(dockHiddenForScrollRoot({ hidden: true, rootChanged: false })).toBe(
      true
    );
    expect(dockHiddenForScrollRoot({ hidden: false, rootChanged: false })).toBe(
      false
    );
  });

  it('seeds the resting line so the first scroll can tuck chrome', () => {
    const lastTops = new WeakMap<EventTarget, number>();
    const body = document.createElement('div');
    Object.defineProperty(body, 'scrollTop', { value: 0, writable: true });
    seedDockScrollTop(lastTops, body);
    expect(lastTops.get(body)).toBe(0);
    body.scrollTop = 240;
    expect(lastTops.get(body)).toBe(0);
    seedDockScrollTop(lastTops, null);
    expect(lastTops.get(body)).toBe(0);
  });
});
