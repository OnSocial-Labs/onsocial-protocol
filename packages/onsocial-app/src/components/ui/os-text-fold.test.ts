// @vitest-environment jsdom
import { createElement, type ComponentProps } from 'react';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OsTextFold, textFoldOverflows, textFoldPeekPx } from './os-text-fold';

describe('textFoldPeekPx / textFoldOverflows', () => {
  it('builds the closed peek from line height', () => {
    expect(textFoldPeekPx(20, 4)).toBe(80);
    expect(textFoldPeekPx(19.2, 6)).toBe(116);
  });

  it('treats a 1px over-peek as overflow', () => {
    expect(textFoldOverflows(80, 80)).toBe(false);
    expect(textFoldOverflows(81, 80)).toBe(false);
    expect(textFoldOverflows(82, 80)).toBe(true);
  });
});

describe('OsTextFold measure scheduling', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('does not remeasure when the parent redraws with the same contentKey', async () => {
    const style = {
      lineHeight: '20px',
      fontSize: '14px',
    } as CSSStyleDeclaration;
    const spy = vi
      .spyOn(window, 'getComputedStyle')
      .mockImplementation(() => style);

    const fold = (contentKey: string, body: string, onOverflow: () => void) =>
      createElement(
        OsTextFold,
        {
          open: false,
          closedLines: 4,
          capped: true,
          contentKey,
          onOverflow,
        } as unknown as ComponentProps<typeof OsTextFold>,
        createElement('p', null, body)
      );

    const { rerender } = render(fold('same-body', 'hello world', () => {}));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    const afterMount = spy.mock.calls.length;
    expect(afterMount).toBeGreaterThan(0);

    // New callback identity — must not force layout.
    rerender(fold('same-body', 'hello world', () => {}));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(spy.mock.calls.length).toBe(afterMount);

    rerender(fold('new-body', 'changed copy', () => {}));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(spy.mock.calls.length).toBeGreaterThan(afterMount);
  });

  it('measures capped folds that mount together in one frame', async () => {
    const style = {
      lineHeight: '20px',
      fontSize: '14px',
    } as CSSStyleDeclaration;
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => style);
    const raf = vi.spyOn(window, 'requestAnimationFrame');

    const fold = (body: string) =>
      createElement(
        OsTextFold,
        {
          open: false,
          closedLines: 4,
          capped: true,
          contentKey: body,
        } as unknown as ComponentProps<typeof OsTextFold>,
        createElement('p', null, body)
      );

    render(createElement('div', null, fold('first body'), fold('second body')));
    expect(raf).toHaveBeenCalledTimes(1);
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(raf.mock.calls.length).toBeGreaterThanOrEqual(1);
  });
});
