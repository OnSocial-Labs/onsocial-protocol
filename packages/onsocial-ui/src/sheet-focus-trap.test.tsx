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

  it('leaves a control tapped before the trap armed focused', () => {
    act(() => view.render(<Sheet armed={false} />));
    button('Opens').focus();
    act(() => view.render(<Sheet armed />));
    expect(document.activeElement).toBe(button('Opens'));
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
