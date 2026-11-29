// @vitest-environment jsdom
import { createElement, useCallback, useState } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DockChromeProvider,
  useDockBack,
} from '@/contexts/dock-chrome-context';
import {
  PlaceLayerDockClaim,
  usePublishReadThread,
} from '@/features/home/place-layer-dock-claim';
import { topReadThreadOpen } from '@/features/home/reader-dock-back';

afterEach(() => {
  cleanup();
});

function Publisher({
  id,
  threadOpen,
  onChange,
}: {
  id: string;
  threadOpen: boolean;
  onChange: (id: string, open: boolean) => void;
}) {
  usePublishReadThread(id, threadOpen, onChange);
  return null;
}

function ClaimLabel() {
  const back = useDockBack();
  return createElement('span', { 'data-testid': 'claim' }, back ? 'yes' : 'no');
}

function BackTap() {
  const back = useDockBack();
  return createElement(
    'button',
    {
      type: 'button',
      'data-testid': 'tap',
      onClick: () => back?.onBack?.(),
    },
    createElement('span', { 'data-testid': 'claim' }, back ? 'yes' : 'no')
  );
}

function Stack({
  topId,
  topThread,
  buriedThread,
  onBack,
}: {
  topId: string;
  topThread: boolean;
  buriedThread: boolean;
  onBack: () => void;
}) {
  const [threads, setThreads] = useState(() => new Map<string, boolean>());
  const onChange = useCallback((id: string, open: boolean) => {
    setThreads((current) => {
      if ((current.get(id) === true) === open) return current;
      const next = new Map(current);
      if (open) next.set(id, true);
      else next.delete(id);
      return next;
    });
  }, []);
  return createElement(
    DockChromeProvider,
    null,
    createElement(Publisher, {
      id: 'buried',
      threadOpen: buriedThread,
      onChange,
    }),
    createElement(Publisher, {
      id: 'top',
      threadOpen: topThread,
      onChange,
    }),
    createElement(PlaceLayerDockClaim, {
      kind: 'read',
      topOpen: true,
      onProfileHop: false,
      readDockVisible: topReadThreadOpen(topId, threads),
      fallbackHref: '/home',
      onBack,
    }),
    createElement(ClaimLabel)
  );
}

describe('place Read dock claim', () => {
  it('ignores a buried reply and claims when that Read becomes top', () => {
    const onBack = vi.fn();
    const view = render(
      createElement(Stack, {
        topId: 'top',
        topThread: false,
        buriedThread: true,
        onBack,
      })
    );
    expect(screen.getByTestId('claim').textContent).toBe('no');

    view.rerender(
      createElement(Stack, {
        topId: 'buried',
        topThread: false,
        buriedThread: true,
        onBack,
      })
    );
    expect(screen.getByTestId('claim').textContent).toBe('yes');
  });

  it('a buried reply toggle does not claim the top screen', () => {
    const onBack = vi.fn();
    const view = render(
      createElement(Stack, {
        topId: 'top',
        topThread: false,
        buriedThread: false,
        onBack,
      })
    );
    expect(screen.getByTestId('claim').textContent).toBe('no');
    view.rerender(
      createElement(Stack, {
        topId: 'top',
        topThread: false,
        buriedThread: true,
        onBack,
      })
    );
    expect(screen.getByTestId('claim').textContent).toBe('no');
  });

  it('does not claim a bare Read, and dock Back uses the live claim', () => {
    const onBack = vi.fn();
    const bare = {
      kind: 'read' as const,
      topOpen: true,
      onProfileHop: false,
      readDockVisible: false,
      fallbackHref: '/home',
      onBack,
    };
    const view = render(
      createElement(
        DockChromeProvider,
        null,
        createElement(PlaceLayerDockClaim, bare),
        createElement(ClaimLabel)
      )
    );
    expect(screen.getByTestId('claim').textContent).toBe('no');

    view.rerender(
      createElement(
        DockChromeProvider,
        null,
        createElement(PlaceLayerDockClaim, { ...bare, readDockVisible: true }),
        createElement(BackTap)
      )
    );
    expect(screen.getByTestId('claim').textContent).toBe('yes');
    screen.getByTestId('tap').click();
    expect(onBack).toHaveBeenCalledOnce();
  });
});
