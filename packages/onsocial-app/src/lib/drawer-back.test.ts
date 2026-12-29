/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeTopDrawer, topOpenDrawer } from './drawer-back';
import {
  getPlaceHistoryGuard,
  historyHasPlaceLayer,
  nativeHistoryPushState,
  placeSheetDummyPeel,
} from './place-history';

function sheet(z: number, sizing = 'hug', surface = 'glass'): HTMLElement {
  const el = document.createElement('div');
  el.className = 'glass-sheet-root';
  el.dataset.sizing = sizing;
  el.dataset.surface = surface;
  el.style.zIndex = String(z);
  document.body.appendChild(el);
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
  delete getPlaceHistoryGuard().closeDrawer;
});

describe('drawer back', () => {
  it('finds only a drawer on top of the other sheets', () => {
    sheet(10, 'full', 'page');
    expect(topOpenDrawer()).toBeNull();
    const drawer = sheet(20);
    expect(topOpenDrawer()).toBe(drawer);
    sheet(30, 'full', 'page');
    expect(topOpenDrawer()).toBeNull();
  });

  it('closes the drawer through its Escape handler', () => {
    sheet(20);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    expect(closeTopDrawer()).toBe(true);
    window.removeEventListener('keydown', onKey);
    expect(closeTopDrawer()).toBe(false);
  });

  it('keeps the screen when Back closes a drawer', async () => {
    const guard = getPlaceHistoryGuard();
    const onPop = vi.fn();
    guard.onPop = onPop;
    nativeHistoryPushState({ __NA: true }, '/home');
    nativeHistoryPushState({ __NA: true }, '/@alice.near/posts/1');
    const closeDrawer = vi.fn(() => true);
    guard.closeDrawer = closeDrawer;
    window.history.back();
    await vi.waitFor(() => expect(closeDrawer).toHaveBeenCalledOnce());
    expect(window.location.pathname).toBe('/@alice.near/posts/1');
    expect(onPop).not.toHaveBeenCalled();
  });

  it('keeps the post when a closed drawer drops its dummy entry', async () => {
    const guard = getPlaceHistoryGuard();
    const onPop = vi.fn();
    guard.onPop = onPop;
    guard.closeDrawer = () => false;
    guard.depth = 1;
    window.history.replaceState({ __NA: true }, '', '/home');
    nativeHistoryPushState(
      { __NA: true, onsocialPostLayer: true, onsocialPostLayerDepth: 1 },
      '/@alice.near/posts/1'
    );
    nativeHistoryPushState(
      {
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 1,
        osGlassSheetHistory: 'sheet-sort',
      },
      '/@alice.near/posts/1'
    );
    expect(
      placeSheetDummyPeel(window.history.state, {
        __NA: true,
        onsocialPostLayer: true,
      })
    ).toBe(true);
    window.history.back();
    await vi.waitFor(() => expect(historyHasPlaceLayer()).toBe(true));
    expect(onPop).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/@alice.near/posts/1');
  });

  it('keeps the media face when a closed reply drawer drops its dummy entry', () => {
    expect(
      placeSheetDummyPeel(
        {
          __NA: true,
          onsocialMediaFace: true,
          onsocialMediaFaceKey: 'alice.near/1',
          osGlassSheetHistory: 'sheet-thread',
        },
        {
          __NA: true,
          onsocialMediaFace: true,
          onsocialMediaFaceKey: 'alice.near/1',
        }
      )
    ).toBe(true);
    expect(
      placeSheetDummyPeel(
        { __NA: true, osGlassSheetHistory: 'sheet-sort' },
        { __NA: true }
      )
    ).toBe(false);
  });
});
