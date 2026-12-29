// @vitest-environment jsdom
import { createElement } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRef } from 'react';
import { useListScrollRestore } from '@/hooks/use-list-scroll-restore';
import {
  createListScrollMemory,
  resetListScrollMemory,
  scrollTopToPersist,
  type ListScrollMemory,
} from '@/lib/list-scroll-restore';
import {
  readDiscoverTabScroll,
  rememberDiscoverTabScroll,
} from '@/lib/discover-tab-scroll';

function scroller(initialTop: number): HTMLDivElement {
  const node = document.createElement('div');
  let scrollTop = initialTop;
  Object.defineProperty(node, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrollTop = Number(value);
    },
  });
  Object.defineProperty(node, 'scrollHeight', {
    configurable: true,
    value: 4000,
  });
  Object.defineProperty(node, 'clientHeight', {
    configurable: true,
    value: 800,
  });
  return node;
}

function RestoreHarness({
  node,
  memory,
}: {
  node: HTMLDivElement;
  memory: ListScrollMemory;
}) {
  const scrollRootRef = useRef<HTMLElement | null>(node);
  const memoryRef = useRef(memory);
  useListScrollRestore(scrollRootRef, memoryRef, 'profiles');
  return createElement('div');
}

describe('list scroll restore', () => {
  it('leaves a default list at the live offset when nothing was saved', () => {
    const node = scroller(640);
    const memory = createListScrollMemory(0);
    expect(memory.pending).toBeNull();

    render(createElement(RestoreHarness, { node, memory }));

    expect(node.scrollTop).toBe(640);
    expect(scrollTopToPersist(memory, node.scrollTop)).toBe(640);
  });
});

describe('discover tab scroll restore', () => {
  it('opens Profiles at the top after Moving left the shared scroller offset', () => {
    const node = scroller(640);
    const memory = createListScrollMemory(640);
    memory.userAdjusted = true;
    memory.pending = null;
    memory.landed = 640;

    const tabScroll = rememberDiscoverTabScroll(
      {},
      'trending',
      scrollTopToPersist(memory, node.scrollTop)
    );
    resetListScrollMemory(
      memory,
      readDiscoverTabScroll(tabScroll, 'profiles'),
      { restoreTop: true }
    );
    expect(scrollTopToPersist(memory, node.scrollTop)).toBe(0);

    render(createElement(RestoreHarness, { node, memory }));

    expect(node.scrollTop).toBe(0);
  });

  it('opens Topics at the top after Moving left the shared scroller offset', () => {
    const node = scroller(93);
    const memory = createListScrollMemory(93);
    memory.userAdjusted = true;
    memory.pending = null;
    memory.landed = 93;

    const tabScroll = rememberDiscoverTabScroll(
      {},
      'trending',
      scrollTopToPersist(memory, node.scrollTop)
    );
    resetListScrollMemory(memory, readDiscoverTabScroll(tabScroll, 'topics'), {
      restoreTop: true,
    });
    expect(scrollTopToPersist(memory, node.scrollTop)).toBe(0);

    render(createElement(RestoreHarness, { node, memory }));

    expect(node.scrollTop).toBe(0);
  });

  it('returns to Moving at the saved line after Topics opened at the top', () => {
    const node = scroller(400);
    const memory = createListScrollMemory(400);
    memory.userAdjusted = true;
    memory.pending = null;
    memory.landed = 400;

    const afterMoving = rememberDiscoverTabScroll(
      {},
      'trending',
      scrollTopToPersist(memory, node.scrollTop)
    );
    resetListScrollMemory(
      memory,
      readDiscoverTabScroll(afterMoving, 'topics'),
      { restoreTop: true }
    );
    node.scrollTop = 0;
    memory.userAdjusted = true;
    memory.pending = null;
    memory.landed = 0;

    const afterTopics = rememberDiscoverTabScroll(
      afterMoving,
      'topics',
      scrollTopToPersist(memory, node.scrollTop)
    );
    resetListScrollMemory(
      memory,
      readDiscoverTabScroll(afterTopics, 'trending'),
      { restoreTop: true }
    );

    render(createElement(RestoreHarness, { node, memory }));

    expect(readDiscoverTabScroll(afterTopics, 'trending')).toBe(400);
    expect(node.scrollTop).toBe(400);
  });
});
