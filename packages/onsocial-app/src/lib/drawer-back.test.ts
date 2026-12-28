/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeTopDrawer, topOpenDrawer } from './drawer-back';
import { getPlaceHistoryGuard, nativeHistoryPushState } from './place-history';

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
});
