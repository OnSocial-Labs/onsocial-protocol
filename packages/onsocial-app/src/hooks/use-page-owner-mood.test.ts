// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchPageConfig = vi.hoisted(() => vi.fn());

vi.mock('@/lib/read-page-config', () => ({
  fetchPageConfigFromBrowserProxy: fetchPageConfig,
}));

import {
  invalidatePageOwnerMoodCache,
  usePageOwnerMood,
} from '@/hooks/use-page-owner-mood';

afterEach(() => {
  invalidatePageOwnerMoodCache();
  fetchPageConfig.mockReset();
});

describe('usePageOwnerMood', () => {
  it('shares one read between sheets asking for the same owner', async () => {
    fetchPageConfig.mockResolvedValue({});
    const first = renderHook(() => usePageOwnerMood('owner.near', true));
    const second = renderHook(() => usePageOwnerMood('owner.near', true));
    await waitFor(() => expect(first.result.current).not.toBeNull());
    await waitFor(() => expect(second.result.current).not.toBeNull());
    expect(fetchPageConfig).toHaveBeenCalledTimes(1);
  });

  it('paints the fallback on failure and reads again next time', async () => {
    fetchPageConfig.mockRejectedValueOnce(new Error('down'));
    const failed = renderHook(() => usePageOwnerMood('flaky.near', true));
    await waitFor(() => expect(failed.result.current).not.toBeNull());
    failed.unmount();

    fetchPageConfig.mockResolvedValueOnce({});
    const retried = renderHook(() => usePageOwnerMood('flaky.near', true));
    await waitFor(() => expect(retried.result.current).not.toBeNull());
    expect(fetchPageConfig).toHaveBeenCalledTimes(2);
  });
});
