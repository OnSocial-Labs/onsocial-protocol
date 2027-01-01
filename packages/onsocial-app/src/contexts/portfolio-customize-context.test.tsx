/** @vitest-environment jsdom */
import { act, cleanup, render } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PortfolioCustomizeProvider,
  usePortfolioCustomize,
} from '@/contexts/portfolio-customize-context';

afterEach(() => {
  cleanup();
});

function Opener({ onOpen }: { onOpen: () => void }) {
  const api = usePortfolioCustomize();
  useLayoutEffect(() => {
    if (!api) return;
    return api.registerOpen(onOpen);
  }, [api, onOpen]);
  return null;
}

describe('PortfolioCustomizeProvider', () => {
  it('keeps the live opener registered when an overlapping cover unmounts', () => {
    const coverOpen = vi.fn();
    const liveOpen = vi.fn();
    const apiRef: { current: ReturnType<typeof usePortfolioCustomize> } = {
      current: null,
    };

    function Probe() {
      const current = usePortfolioCustomize();
      useLayoutEffect(() => {
        apiRef.current = current;
      }, [current]);
      return null;
    }

    const { rerender } = render(
      <PortfolioCustomizeProvider>
        <Probe />
        <Opener onOpen={coverOpen} />
      </PortfolioCustomizeProvider>
    );

    expect(apiRef.current?.canOpen).toBe(true);

    // Live route mounts while the cover is still on screen.
    rerender(
      <PortfolioCustomizeProvider>
        <Probe />
        <Opener onOpen={coverOpen} />
        <Opener onOpen={liveOpen} />
      </PortfolioCustomizeProvider>
    );

    expect(apiRef.current?.canOpen).toBe(true);

    // Cover drops and unmounts — must not clear the live opener.
    rerender(
      <PortfolioCustomizeProvider>
        <Probe />
        <Opener onOpen={liveOpen} />
      </PortfolioCustomizeProvider>
    );

    expect(apiRef.current?.canOpen).toBe(true);
    let opened = false;
    act(() => {
      opened = apiRef.current?.openCustomize() ?? false;
    });
    expect(opened).toBe(true);
    expect(liveOpen).toHaveBeenCalledTimes(1);
    expect(coverOpen).not.toHaveBeenCalled();

    // Unmounting the last live opener clears canOpen.
    rerender(
      <PortfolioCustomizeProvider>
        <Probe />
      </PortfolioCustomizeProvider>
    );
    expect(apiRef.current?.canOpen).toBe(false);
    expect(apiRef.current?.openCustomize()).toBe(false);
  });
});
