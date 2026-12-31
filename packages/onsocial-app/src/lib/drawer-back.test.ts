/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerBackLayer, resetBackStackForTests } from '@onsocial/ui';
import { closeTopDrawer, topOpenDrawer } from './drawer-back';
import {
  getPlaceHistoryGuard,
  historyHasPlaceLayer,
  nativeHistoryPushState,
  nativeHistoryReplaceState,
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
  resetBackStackForTests();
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

  it('ignores a drawer that is already closing', () => {
    const drawer = sheet(20);
    drawer.inert = true;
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
        osBackStack: true,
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

  it('keeps the post when the sheet itself drops its dummy entry', async () => {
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
    const release = registerBackLayer(() => {});
    release();
    await vi.waitFor(() =>
      expect(
        (window.history.state as { osBackStack?: boolean } | null)?.osBackStack
      ).not.toBe(true)
    );
    expect(onPop).not.toHaveBeenCalled();
    expect(historyHasPlaceLayer()).toBe(true);
    expect(window.location.pathname).toBe('/@alice.near/posts/1');
  });

  it('keeps the media face when a closed reply drawer drops its dummy entry', () => {
    expect(
      placeSheetDummyPeel(
        {
          __NA: true,
          onsocialMediaFace: true,
          onsocialMediaFaceKey: 'alice.near/1',
          osBackStack: true,
        },
        {
          __NA: true,
          onsocialMediaFace: true,
          onsocialMediaFaceKey: 'alice.near/1',
        }
      )
    ).toBe(true);
    expect(
      placeSheetDummyPeel({ __NA: true, osBackStack: true }, { __NA: true })
    ).toBe(false);
  });

  it('keeps the drop when a mint dummy lands without place keys', async () => {
    const guard = getPlaceHistoryGuard();
    const onPop = vi.fn();
    guard.onPop = onPop;
    guard.closeDrawer = () => false;
    guard.depth = 1;
    window.history.replaceState({ __NA: true }, '', '/home');
    nativeHistoryPushState(
      { __NA: true, onsocialPostLayer: true, onsocialPostLayerDepth: 1 },
      '/home'
    );
    // The mint sheet copied the drop seat after that seat lost its place keys.
    nativeHistoryReplaceState({ __NA: true }, '/home');
    nativeHistoryPushState({ __NA: true, osBackStack: true }, '/home');
    expect(placeSheetDummyPeel(window.history.state, { __NA: true })).toBe(
      false
    );
    window.history.back();
    await vi.waitFor(() =>
      expect(window.history.state?.osBackStack).not.toBe(true)
    );
    expect(historyHasPlaceLayer()).toBe(false);
    expect(onPop).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/home');
  });

  it('takes over a drawer dummy when the first place seat opens', async () => {
    const { pushPlaceLayer, historyHasPlaceLayer } = await import(
      './place-history'
    );
    window.history.replaceState({ __NA: true }, '', '/@alice.near');
    window.history.pushState(
      { __NA: true, osBackStack: true },
      '',
      '/@alice.near'
    );
    pushPlaceLayer('/@alice.near');
    expect(historyHasPlaceLayer()).toBe(true);
    expect(
      (window.history.state as { osBackStack?: boolean }).osBackStack
    ).toBeUndefined();
    window.history.back();
    await vi.waitFor(() => expect(historyHasPlaceLayer()).toBe(false));
    expect(window.location.pathname).toBe('/@alice.near');
  });
});

describe('in-app Back closes a drawer first', () => {
  const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
  const src = (relativePath: string) =>
    readFileSync(join(srcRoot, relativePath), 'utf8');

  it('wires place, header, dock, and create Back through the drawer close', () => {
    const layer = src('features/home/post-thread-layer.tsx');
    expect(layer).toContain('const requestPlaceBack = useCallback');
    expect(layer).toContain('getPlaceHistoryGuard().closeDrawer?.()');
    expect(layer).toContain('onClose={requestPlaceBack}');
    expect(layer).toContain('onBack={requestPlaceBack}');
    expect(layer).toContain('return placeOpen && closeTopDrawer()');

    expect(src('components/app/os-header-back.tsx')).toContain(
      'if (closeTopDrawer()) return;'
    );
    expect(src('components/wallet/os-dock-back-zone.tsx')).toContain(
      'if (closeTopDrawer()) return;'
    );
    expect(src('components/app/os-slide-over-screen.tsx')).toContain(
      'if (closeTopDrawer()) return;'
    );
    for (const file of [
      'features/guilds/guild-create-panel.tsx',
      'features/scarces/create-app-panel.tsx',
      'features/protocol/dao-create-panel.tsx',
      'features/scarces/create-drop-panel.tsx',
    ]) {
      expect(src(file)).toContain('if (closeTopDrawer()) return;');
    }
  });
});
