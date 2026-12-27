// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';

vi.mock('@/features/home/profile-feed-client', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/home/profile-feed-client')
  >('@/features/home/profile-feed-client');
  return {
    ...actual,
    ProfileFeedClient: ({ posts = [] }: { posts?: PostRow[] }) =>
      createElement(
        'ul',
        { 'data-testid': 'rail-feed' },
        posts.map((post) =>
          createElement('li', { key: post.postId }, post.postId)
        )
      ),
  };
});

vi.mock('@/components/portfolio/page-drawer-collection', () => ({
  PageDrawerCollectionList: () => null,
}));
vi.mock('@/components/portfolio/page-drawer-hubs', () => ({
  PageDrawerHubsPanel: () => null,
  PageDrawerHubsSkeleton: () => null,
}));
vi.mock('@/components/portfolio/page-drawer-scarces', () => ({
  PageDrawerScarcesPanel: () =>
    createElement('div', { 'data-testid': 'scarces' }, 'scarces'),
}));

import { PageDrawerRailPanels } from '@/components/portfolio/page-drawer-rail';
import {
  clearPersonalPostConfirmedBuffer,
  dispatchPersonalPostConfirmed,
} from '@/features/scarces/drop-compose-host';

function row(accountId: string, postId: string): PostRow {
  return {
    accountId,
    postId,
    value: JSON.stringify({ text: postId }),
    blockHeight: 10,
    blockTimestamp: 1,
  };
}

const baseProps = {
  pageAccountId: 'alice.near',
  postCount: 1,
  storeShelf: { items: [] } as never,
  createdPeeks: [],
  holdings: [],
  ownedHubs: [],
};

beforeEach(() => {
  clearPersonalPostConfirmedBuffer();
});

afterEach(() => {
  cleanup();
  clearPersonalPostConfirmedBuffer();
});

describe('page drawer rail pre-mount buffer', () => {
  it('replays a confirmed post emitted while Scarces was open onto the first Posts visit', () => {
    const view = render(
      createElement(PageDrawerRailPanels, {
        ...baseProps,
        tab: 'scarces',
      })
    );

    expect(screen.queryByTestId('rail-feed')).toBeNull();

    act(() => {
      dispatchPersonalPostConfirmed(row('alice.near', 'from-dock'));
    });

    view.rerender(
      createElement(PageDrawerRailPanels, {
        ...baseProps,
        tab: 'posts',
      })
    );

    expect(
      screen.getAllByRole('listitem').map((node) => node.textContent)
    ).toEqual(['from-dock']);
  });
});
