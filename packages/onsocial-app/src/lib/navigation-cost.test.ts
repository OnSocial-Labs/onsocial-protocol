/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PostRow } from '@onsocial/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  solidWritingAliasRedirect,
  solidWritingRewritePathname,
} from '@/lib/account-route';
import { publishDockLayer, readDockLayer } from '@/lib/dock-layer';
import {
  osChromeFlagSelector,
  osChromeStateScript,
} from '@/lib/os-chrome-state';
import { isPlaceLayerHref } from '@/lib/post-routes';
import { onPressIntent, PRESS_INTENT_HOLD_MS } from '@/lib/press-intent';
import { loadThreadPage } from '@/lib/thread-page';
import { threadControlsRowSeated } from '@/lib/thread-open';

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function touch(type: string, x: number, y: number) {
  const event = new Event(type);
  Object.assign(event, { pointerId: 1, clientX: x, clientY: y });
  window.dispatchEvent(event);
}

describe('press intent', () => {
  const start = { pointerType: 'touch', pointerId: 1, clientX: 0, clientY: 0 };

  it('warms a mouse press at once', () => {
    const warm = vi.fn();
    onPressIntent({ ...start, pointerType: 'mouse' }, warm);
    expect(warm).toHaveBeenCalledOnce();
  });

  it('warms a touch only after the finger holds still', () => {
    vi.useFakeTimers();
    const warm = vi.fn();
    onPressIntent(start, warm);
    expect(warm).not.toHaveBeenCalled();
    vi.advanceTimersByTime(PRESS_INTENT_HOLD_MS);
    expect(warm).toHaveBeenCalledOnce();
  });

  it('skips the start of a scroll', () => {
    vi.useFakeTimers();
    const warm = vi.fn();
    onPressIntent(start, warm);
    touch('pointermove', 0, 30);
    vi.advanceTimersByTime(PRESS_INTENT_HOLD_MS * 2);
    expect(warm).not.toHaveBeenCalled();
  });
});

describe('dock layer', () => {
  it('writes the layer on the dock only', () => {
    document.body.innerHTML = '<div class="portfolio-summon-dock"></div>';
    const dock = document.body.firstElementChild as HTMLElement;
    publishDockLayer('--os-thread-dock-z', '60');
    expect(dock.style.getPropertyValue('--os-thread-dock-z')).toBe('60');
    expect(readDockLayer('--os-thread-dock-z')).toBe('60');
    expect(
      document.documentElement.style.getPropertyValue('--os-thread-dock-z')
    ).toBe('');
    publishDockLayer('--os-thread-dock-z', null);
    expect(dock.style.getPropertyValue('--os-thread-dock-z')).toBe('');
  });
});

describe('chrome state', () => {
  it('defines every flag the stylesheets read', () => {
    const css = ['globals.css', 'transaction-feedback-toast.css']
      .map((file) => readFileSync(join(__dirname, '../app', file), 'utf8'))
      .join('\n');
    const flags = new Set(
      [...css.matchAll(/data-os-chrome~='([^']+)'/g)].map((m) => m[1]!)
    );
    expect(flags.size).toBeGreaterThan(0);
    for (const flag of flags) {
      expect(osChromeFlagSelector(flag), flag).toBeTruthy();
    }
    expect(css).not.toMatch(/(^|\s)(html|body):has\(/m);
    expect(css).not.toMatch(/\.os-app-screen(-body|-header|-toolbar)?:has\(/);
  });

  it('keeps page and screen flags in step with the DOM', async () => {
    document.body.innerHTML =
      '<div class="os-app-screen"><div class="os-app-screen-toolbar"><div class="home-feed-chip-bar"></div></div></div>';
    new Function(osChromeStateScript)();
    const toolbar = document.querySelector('.os-app-screen-toolbar')!;
    expect(toolbar.getAttribute('data-os-chrome')).toBe('chip-bar');
    expect(document.body.getAttribute('data-os-chrome')).toContain('screen');

    const sheet = document.createElement('div');
    sheet.className = 'glass-sheet-root';
    document.body.append(sheet);
    await Promise.resolve();
    expect(document.documentElement.getAttribute('data-os-chrome')).toContain(
      'sheet'
    );
    sheet.remove();
    await Promise.resolve();
    expect(
      document.documentElement.getAttribute('data-os-chrome')
    ).not.toContain('sheet');
  });

  it('reads header flags from the screen’s own column', async () => {
    const screen = (inner: string) =>
      `<div class="os-app-screen app-surface"><div class="os-app-screen-column"><header class="os-app-screen-header">${inner}</header></div></div>`;
    document.body.innerHTML = screen(
      '<div class="os-app-screen-toolbar"><div class="home-feed-compact-chrome"></div></div>'
    );
    const home = document.body.firstElementChild!;
    home.insertAdjacentHTML(
      'beforeend',
      `<div class="glass-sheet-root">${screen('<div class="os-app-screen-nav-row"></div>')}</div>`
    );
    await Promise.resolve();
    const flags = home.getAttribute('data-os-chrome')!.split(' ');
    expect(flags).toContain('compact');
    expect(flags).not.toContain('nav-row');
    expect(
      home.querySelector('.os-app-screen')!.getAttribute('data-os-chrome')
    ).toBe('nav-row');
  });
});

describe('place layer links', () => {
  it('recognises screens that open over the feed', () => {
    expect(isPlaceLayerHref('/@alice.near/posts/one')).toBe(true);
    expect(isPlaceLayerHref('/collection/night-drive')).toBe(true);
    expect(isPlaceLayerHref('/@alice.near')).toBe(false);
    expect(isPlaceLayerHref('/market')).toBe(false);
  });
});

describe('thread controls seat', () => {
  it('reserves the row only when a control is expected', () => {
    const base = { hasReplies: false, hasShares: false };
    expect(threadControlsRowSeated({ ...base, replyCounts: [0, 3] })).toBe(
      false
    );
    expect(threadControlsRowSeated({ ...base, replyCounts: [null, 2] })).toBe(
      true
    );
    expect(threadControlsRowSeated({ ...base, replyCounts: ['1'] })).toBe(true);
    expect(
      threadControlsRowSeated({ ...base, hasShares: true, replyCounts: [] })
    ).toBe(true);
  });
});

describe('thread page cost', () => {
  const reply = (accountId: string, postId: string, parentPath = '') =>
    ({
      accountId,
      postId,
      parentPath,
      groupId: '',
      blockHeight: 1,
      replyCount: 0,
    }) as unknown as PostRow;

  it('does not look for lines under an empty thread', async () => {
    const threads = {
      repliesByPath: vi.fn(async () => []),
      visibleReplies: vi.fn(),
      repliesUnder: vi.fn(),
      repliesByAuthorInThread: vi.fn(),
    };
    const page = await loadThreadPage(
      { query: { threads } } as never,
      'a/post/1',
      { viewer: 'b' }
    );
    expect(page.replies).toEqual([]);
    expect(threads.visibleReplies).not.toHaveBeenCalled();
    expect(threads.repliesUnder).not.toHaveBeenCalled();
    expect(threads.repliesByAuthorInThread).not.toHaveBeenCalled();
  });

  it('reads the visible lines of a page in one batch', async () => {
    const threads = {
      repliesByPath: vi.fn(async () => [reply('b', '2'), reply('c', '3')]),
      visibleReplies: vi.fn(async () => [reply('a', '4', 'b/post/2')]),
    };
    const statesByIds = vi.fn();
    const page = await loadThreadPage(
      { query: { threads, feed: { statesByIds } } } as never,
      'a/post/1'
    );
    expect(threads.visibleReplies).toHaveBeenCalledOnce();
    expect(threads.visibleReplies).toHaveBeenCalledWith([
      'b/post/2',
      'c/post/3',
    ]);
    expect(statesByIds).not.toHaveBeenCalled();
    expect(page.replies[0]?.replies[0]?.post.postId).toBe('4');
  });
});

describe('solid writing shelf', () => {
  it('serves the full shelf when arriving from outside a profile', () => {
    expect(solidWritingRewritePathname('/@alice.near/writing', '/home')).toBe(
      '/@alice.near/writing-shelf'
    );
    expect(
      solidWritingRewritePathname('/@alice.near/writing', '/@alice.near')
    ).toBeNull();
    expect(
      solidWritingRewritePathname('/@alice.near/writing', null)
    ).toBeNull();
    expect(solidWritingAliasRedirect('/@alice.near/writing-shelf')).toBe(
      '/@alice.near/writing'
    );
  });
});
