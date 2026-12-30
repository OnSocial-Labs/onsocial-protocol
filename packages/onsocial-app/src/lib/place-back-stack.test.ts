/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerBackLayer, resetBackStackForTests } from '@onsocial/ui';
import {
  getPlaceHistoryGuard,
  nativeHistoryPushState,
  pushPlaceLayer,
} from './place-history';

afterEach(() => {
  resetBackStackForTests();
  delete getPlaceHistoryGuard().closeDrawer;
  getPlaceHistoryGuard().depth = 0;
  getPlaceHistoryGuard().onPop = () => {};
});

describe('place history and the Back stack', () => {
  it('lets a later sheet take Back after a closed sheet drops its dummy', async () => {
    const guard = getPlaceHistoryGuard();
    const onPop = vi.fn();
    guard.onPop = onPop;
    guard.depth = 1;
    window.history.replaceState({ __NA: true }, '', '/home');
    nativeHistoryPushState(
      { __NA: true, onsocialPostLayer: true, onsocialPostLayerDepth: 1 },
      '/@alice.near/posts/1'
    );

    const firstClose = vi.fn();
    const releaseFirst = registerBackLayer(firstClose);
    releaseFirst();
    await vi.waitFor(() =>
      expect(
        (window.history.state as { osBackStack?: boolean } | null)?.osBackStack
      ).toBeUndefined()
    );
    resetBackStackForTests();

    const secondClose = vi.fn();
    registerBackLayer(secondClose);
    window.history.back();
    await vi.waitFor(() => expect(secondClose).toHaveBeenCalledTimes(1));
    expect(firstClose).not.toHaveBeenCalled();
    expect(onPop).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/@alice.near/posts/1');
  });

  it('closes only the page sheet on Back over a post', async () => {
    const guard = getPlaceHistoryGuard();
    const onPop = vi.fn();
    guard.onPop = onPop;
    guard.depth = 1;
    window.history.replaceState({ __NA: true }, '', '/home');
    nativeHistoryPushState(
      { __NA: true, onsocialPostLayer: true, onsocialPostLayerDepth: 1 },
      '/@alice.near/posts/1'
    );
    const sheetClose = vi.fn();
    registerBackLayer(sheetClose);
    window.history.back();
    await vi.waitFor(() => expect(sheetClose).toHaveBeenCalledTimes(1));
    expect(onPop).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/@alice.near/posts/1');
  });

  it('keeps an open sheet dummy when a place opens above it', () => {
    window.history.replaceState({ __NA: true }, '', '/home');
    nativeHistoryPushState(
      { __NA: true, onsocialPostLayer: true, onsocialPostLayerDepth: 1 },
      '/@alice.near/posts/1'
    );
    getPlaceHistoryGuard().depth = 1;
    registerBackLayer(() => {});
    expect(
      (window.history.state as { osBackStack?: boolean } | null)?.osBackStack
    ).toBe(true);
    pushPlaceLayer('/@alice.near/posts/2');
    expect(getPlaceHistoryGuard().depth).toBe(2);
    expect(
      (window.history.state as { onsocialPostLayerDepth?: number } | null)
        ?.onsocialPostLayerDepth
    ).toBe(2);
  });
});
