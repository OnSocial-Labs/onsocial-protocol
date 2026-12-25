/** @vitest-environment jsdom */
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useSheetFocusTrap } from './glass-sheet.js';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Sheet({ armed }: { armed: boolean }) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useSheetFocusTrap(armed, panelRef);
  return (
    <div ref={panelRef}>
      <button type="button">Close</button>
      <button type="button">Opens</button>
      <div inert>
        <button type="button">Hidden</button>
      </div>
    </div>
  );
}

function button(name: string): HTMLButtonElement {
  return Array.from(document.querySelectorAll('button')).find(
    (node) => node.textContent === name
  )!;
}

describe('useSheetFocusTrap', () => {
  let host: HTMLDivElement;
  let view: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    view = createRoot(host);
  });

  afterEach(() => {
    act(() => view.unmount());
    host.remove();
  });

  it('moves focus in when nothing inside the sheet has it', () => {
    act(() => view.render(<Sheet armed={false} />));
    act(() => view.render(<Sheet armed />));
    expect(document.activeElement).toBe(button('Close'));
  });

  it('skips a display:contents link that cannot take focus', () => {
    function ContentsSheet({ armed }: { armed: boolean }) {
      const panelRef = useRef<HTMLDivElement | null>(null);
      useSheetFocusTrap(armed, panelRef);
      return (
        <div ref={panelRef}>
          <a href="#profile" style={{ display: 'contents' }}>
            Profile
          </a>
          <button type="button">Close</button>
        </div>
      );
    }

    act(() => view.render(<ContentsSheet armed={false} />));
    act(() => view.render(<ContentsSheet armed />));
    expect(document.activeElement).toBe(button('Close'));
  });

  it('leaves a control tapped before the trap armed focused', () => {
    act(() => view.render(<Sheet armed={false} />));
    button('Opens').focus();
    act(() => view.render(<Sheet armed />));
    expect(document.activeElement).toBe(button('Opens'));
  });

  it('waits to move focus in until the sheet root is no longer inert', () => {
    const opener = document.createElement('button');
    opener.textContent = 'Sale';
    document.body.appendChild(opener);
    opener.focus();

    function InertRoot({ inert }: { inert: boolean }) {
      const panelRef = useRef<HTMLDivElement | null>(null);
      useSheetFocusTrap(true, panelRef);
      return (
        <div inert={inert || undefined}>
          <div ref={panelRef}>
            <button type="button">Close</button>
          </div>
        </div>
      );
    }

    act(() => view.render(<InertRoot inert />));
    expect(document.activeElement).toBe(opener);
    act(() => view.render(<InertRoot inert={false} />));
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        expect(document.activeElement).toBe(button('Close'));
        opener.remove();
        resolve();
      });
    });
  });

  it('resumes the covered control even after focus left the sheet', () => {
    function CoverSheet({
      armed,
      covered,
    }: {
      armed: boolean;
      covered: boolean;
    }) {
      const panelRef = useRef<HTMLDivElement | null>(null);
      useSheetFocusTrap(armed, panelRef, covered);
      return (
        <div ref={panelRef}>
          <button type="button">Close</button>
          <button type="button">Opens</button>
        </div>
      );
    }

    act(() => view.render(<CoverSheet armed covered={false} />));
    act(() => button('Opens').focus());
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    expect(document.activeElement).toBe(document.body);
    act(() => view.render(<CoverSheet armed={false} covered />));
    act(() => view.render(<CoverSheet armed covered={false} />));
    expect(document.activeElement).toBe(button('Opens'));
  });

  it('returns focus to the opener after that control was blurred to body', async () => {
    const opener = document.createElement('button');
    opener.textContent = 'Opens';
    document.body.appendChild(opener);
    opener.focus();
    opener.blur();
    expect(document.activeElement).toBe(document.body);

    try {
      act(() => view.render(<Sheet armed />));
      expect(document.activeElement).toBe(button('Close'));
      act(() => view.render(<Sheet armed={false} />));
      await Promise.resolve();
      expect(document.activeElement).toBe(opener);
    } finally {
      opener.remove();
    }
  });

  it('wraps Tab from the last visible control past an inert side', () => {
    act(() => view.render(<Sheet armed />));
    button('Opens').focus();
    act(() => {
      button('Opens').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })
      );
    });
    expect(document.activeElement).toBe(button('Close'));
  });
});
