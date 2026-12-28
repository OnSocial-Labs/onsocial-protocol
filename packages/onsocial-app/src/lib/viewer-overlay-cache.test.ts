/** @vitest-environment jsdom */
import type { OnSocial } from '@onsocial/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearViewerAppCaches } from '@/lib/app-cache';
import { publishGlobalPostEngagement } from '@/lib/post-engagement-global';
import { EMPTY_POST_ENGAGEMENT } from '@/lib/post-engagement-model';
import {
  loadViewerOverlays,
  rememberViewerOverlays,
} from '@/lib/viewer-overlay-cache';

const target = {
  key: 'alice.near:1',
  path: 'alice.near/post/1',
  owner: 'alice.near',
  postId: '1',
};

function client(saves = vi.fn(async () => [])) {
  const statesForPosts = vi.fn(async () => ({
    'alice.near:1': { counts: { total: 2 }, viewerReacted: ['like'] },
  }));
  const os = {
    query: {
      reactions: { statesForPosts },
      saves: { forPaths: saves },
      threads: { viewerReposts: async () => [] },
      socialSpend: {
        amplifyCountsForPostPaths: async () => ({}),
        viewerAmplifiedForPostPaths: async () => ({}),
      },
    },
  } as unknown as OnSocial;
  return { os, statesForPosts };
}

describe('viewer overlay cache', () => {
  beforeEach(() => clearViewerAppCaches());

  it('reads a post once across screens', async () => {
    const { os, statesForPosts } = client();
    const [a, b] = await Promise.all([
      loadViewerOverlays(os, 'me.near', [target], () => false),
      loadViewerOverlays(os, 'me.near', [target], () => false),
    ]);
    await loadViewerOverlays(os, 'me.near', [target], () => false);
    expect(statesForPosts).toHaveBeenCalledOnce();
    expect(a[target.key]?.viewerReacted).toBe(true);
    expect(b).toEqual(a);
  });

  it('reuses a page read and follows the viewer’s own toggle', async () => {
    const { os, statesForPosts } = client();
    const row = { ...EMPTY_POST_ENGAGEMENT, viewerFlagsReady: true };
    rememberViewerOverlays('me.near', { [target.key]: row });
    publishGlobalPostEngagement(target.key, { ...row, viewerSaved: true });
    const out = await loadViewerOverlays(os, 'me.near', [target], () => false);
    expect(statesForPosts).not.toHaveBeenCalled();
    expect(out[target.key]?.viewerSaved).toBe(true);
  });

  it('fills in the amplify total a colour-only read left out', async () => {
    const { os, statesForPosts } = client();
    await loadViewerOverlays(os, 'me.near', [target], () => false);
    const out = await loadViewerOverlays(os, 'me.near', [target], () => true);
    expect(statesForPosts).toHaveBeenCalledOnce();
    expect(out[target.key]?.amplifyCount).toBe(0);
  });

  it('does not keep a failed read', async () => {
    const { os } = client(
      vi.fn(async () => {
        throw new Error('down');
      })
    );
    await expect(
      loadViewerOverlays(os, 'me.near', [target], () => false)
    ).rejects.toThrow();
    const retry = client();
    await loadViewerOverlays(retry.os, 'me.near', [target], () => false);
    expect(retry.statesForPosts).toHaveBeenCalledOnce();
  });
});
