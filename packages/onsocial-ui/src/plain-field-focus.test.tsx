/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AmountField } from './amount-field.js';
import { SuffixField } from './suffix-field.js';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('plain field shell', () => {
  let host: HTMLDivElement;
  let view: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    view = createRoot(host);
  });

  afterEach(() => {
    act(() => view.unmount());
    host.remove();
  });

  it('puts the caret at the end when the unit is tapped', () => {
    act(() =>
      view.render(
        <SuffixField
          chrome="plain"
          value="25"
          onValueChange={() => undefined}
          suffix="editions"
          aria-label="Total supply"
        />
      )
    );
    const input = host.querySelector('input')!;
    act(() => {
      host.querySelector<HTMLElement>('.os-suffix-field-unit')!.click();
    });
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(2);
  });

  it('leaves a trailing button to its own click', () => {
    const onUnit = vi.fn();
    act(() =>
      view.render(
        <AmountField
          chrome="plain"
          value=""
          onValueChange={() => undefined}
          aria-label="Price"
          trailing={
            <button type="button" onClick={onUnit}>
              USD
            </button>
          }
        />
      )
    );
    act(() => {
      host.querySelector('button')!.click();
    });
    expect(onUnit).toHaveBeenCalledOnce();
    expect(document.activeElement).not.toBe(host.querySelector('input'));

    act(() => {
      host.querySelector<HTMLElement>('.os-amount-field')!.click();
    });
    expect(document.activeElement).toBe(host.querySelector('input'));
  });

  it('does nothing on boxed chrome', () => {
    act(() =>
      view.render(
        <SuffixField
          value=""
          onValueChange={() => undefined}
          suffix="%"
          aria-label="Cut"
        />
      )
    );
    act(() => {
      host.querySelector<HTMLElement>('.os-suffix-field-unit')!.click();
    });
    expect(document.activeElement).not.toBe(host.querySelector('input'));
  });
});
