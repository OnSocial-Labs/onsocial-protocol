/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchIndexedPostsByRefs = vi.hoisted(() => vi.fn());

vi.mock('@/lib/fetch-personal-post', () => ({
  fetchIndexedPostsByRefs: (...args: unknown[]) =>
    fetchIndexedPostsByRefs(...args),
  fetchIndexedGroupPostsByRefs: async () => new Map(),
  indexedPostRefKey: (author: string, postId: string) => `${author}/${postId}`,
  indexedGroupPostRefKey: (author: string, groupId: string, postId: string) =>
    `${author}/${groupId}/${postId}`,
}));

import {
  asAncestorChainState,
  useAncestorChain,
} from '@/hooks/use-quoted-posts';

function Probe({ path }: { path: string }) {
  const state = asAncestorChainState(useAncestorChain(path));
  return createElement(
    'div',
    null,
    createElement('span', { 'data-ready': String(state.ready) }),
    createElement('span', { 'data-missing': String(state.missingAncestor) }),
    createElement('span', { 'data-count': String(state.ancestors.length) })
  );
}

describe('useAncestorChain missing parent', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    fetchIndexedPostsByRefs.mockReset();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it('settles missing when the parent post is gone', async () => {
    fetchIndexedPostsByRefs.mockResolvedValue(new Map());
    await act(async () => {
      root.render(createElement(Probe, { path: 'alice.near/post/gone' }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.querySelector('[data-ready]')?.getAttribute('data-ready')).toBe(
      'true'
    );
    expect(
      host.querySelector('[data-missing]')?.getAttribute('data-missing')
    ).toBe('true');
    expect(host.querySelector('[data-count]')?.getAttribute('data-count')).toBe(
      '0'
    );
  });
});
