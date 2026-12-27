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
  clearQuotedPostCache,
  hasQuotedPostCacheEntry,
  useAncestorChain,
  useQuotedPosts,
} from '@/hooks/use-quoted-posts';
import { QuotedPostInsetDeleted } from '@/features/home/post-card-quote';
import { THIS_POST_WAS_DELETED } from '@/features/home/personal-post-delete';
import type { PostRow } from '@onsocial/sdk';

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
    clearQuotedPostCache();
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

  it('does not claim deletion when the parent lookup rejects', async () => {
    fetchIndexedPostsByRefs.mockRejectedValue(new Error('500'));
    await act(async () => {
      root.render(createElement(Probe, { path: 'alice.near/post/gone' }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(
      host.querySelector('[data-missing]')?.getAttribute('data-missing')
    ).toBe('false');
    expect(host.textContent).not.toContain(THIS_POST_WAS_DELETED);
  });
});

function QuoteProbe({ post }: { post: PostRow }) {
  const quoted = useQuotedPosts([post]);
  const path = post.refPath?.trim() ?? '';
  const settled = Boolean(path && hasQuotedPostCacheEntry(path));
  const quotedPost = path ? quoted[path] : undefined;
  if (quotedPost) return createElement('span', null, 'quoted');
  if (settled) return createElement(QuotedPostInsetDeleted);
  return createElement('span', { 'data-pending': 'true' }, 'pending');
}

describe('quoted post lookup errors', () => {
  let host: HTMLDivElement;
  let root: Root;
  const quotePost: PostRow = {
    accountId: 'bob.near',
    postId: 'quote',
    value: '{"v":1,"text":"quoting"}',
    blockHeight: 1,
    blockTimestamp: 1,
    refPath: 'alice.near/post/missing-quote',
    refType: 'quote',
  };

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    fetchIndexedPostsByRefs.mockReset();
    clearQuotedPostCache();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it('does not render This post was deleted when the quote lookup rejects', async () => {
    fetchIndexedPostsByRefs.mockRejectedValue(new Error('500'));
    await act(async () => {
      root.render(createElement(QuoteProbe, { post: quotePost }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.textContent).not.toContain(THIS_POST_WAS_DELETED);
    expect(
      host.querySelector('[data-pending]')?.getAttribute('data-pending')
    ).toBe('true');
  });

  it('renders This post was deleted only after a verified empty quote lookup', async () => {
    fetchIndexedPostsByRefs.mockResolvedValue(new Map());
    await act(async () => {
      root.render(createElement(QuoteProbe, { post: quotePost }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.textContent).toContain(THIS_POST_WAS_DELETED);
  });
});
