/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CollectionQtyStepper,
  collectionQtyClassName,
} from './collection-qty-stepper.js';

afterEach(() => {
  cleanup();
});

describe('CollectionQtyStepper', () => {
  it('exports the stepper and class token', () => {
    expect(typeof CollectionQtyStepper).toBe('function');
    expect(collectionQtyClassName).toBe('collection-qty');
  });

  it('shows displayMax while clamp, typing, and + stay on max', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CollectionQtyStepper
        value={50}
        min={1}
        max={99}
        displayMax={100}
        suffix="%"
        aria-label="Share percent of royalty cut"
        decreaseLabel="Decrease share"
        increaseLabel="Increase share"
        onChange={onChange}
      />
    );

    const input = screen.getByRole('textbox', {
      name: 'Share percent of royalty cut, 50 of 100',
    }) as HTMLInputElement;
    expect(input.value).toBe('50');
    expect(input.style.width).toBe('3ch');
    expect(input.maxLength).toBe(3);
    expect(screen.getByText('/100').className).toContain('collection-qty-max');
    expect(screen.getByText('%').className).toContain('collection-qty-suffix');
    expect(screen.queryByText('/99')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Increase share' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(51);

    rerender(
      <CollectionQtyStepper
        value={51}
        min={1}
        max={99}
        displayMax={100}
        suffix="%"
        aria-label="Share percent of royalty cut"
        decreaseLabel="Decrease share"
        increaseLabel="Increase share"
        onChange={onChange}
      />
    );
    const stepped = screen.getByRole('textbox', {
      name: 'Share percent of royalty cut, 51 of 100',
    }) as HTMLInputElement;
    expect(screen.getByText('/100')).toBeTruthy();

    fireEvent.change(stepped, { target: { value: '1' } });
    expect(stepped.value).toBe('1');
    fireEvent.change(stepped, { target: { value: '10' } });
    expect(stepped.value).toBe('10');
    fireEvent.change(stepped, { target: { value: '100' } });
    expect(stepped.value).toBe('99');
    fireEvent.blur(stepped);
    expect(onChange).toHaveBeenLastCalledWith(99);

    rerender(
      <CollectionQtyStepper
        value={99}
        min={1}
        max={99}
        displayMax={100}
        suffix="%"
        aria-label="Share percent of royalty cut"
        decreaseLabel="Decrease share"
        increaseLabel="Increase share"
        onChange={onChange}
      />
    );
    const capped = screen.getByRole('textbox', {
      name: 'Share percent of royalty cut, 99 of 100',
    }) as HTMLInputElement;
    expect(capped.maxLength).toBe(3);
    expect(screen.getByText('/100')).toBeTruthy();
    const increase = screen.getByRole('button', {
      name: 'Increase share',
    }) as HTMLButtonElement;
    expect(increase.disabled).toBe(true);
    fireEvent.click(increase);
    expect(onChange).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(capped, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('keeps /max, the of-N label, and the value width when displayMax is omitted', () => {
    const onChange = vi.fn();
    render(
      <CollectionQtyStepper
        value={50}
        min={1}
        max={99}
        decreaseLabel="Decrease quantity"
        increaseLabel="Increase quantity"
        onChange={onChange}
      />
    );

    const input = screen.getByRole('textbox', {
      name: 'Quantity, 50 of 99',
    }) as HTMLInputElement;
    expect(input.style.width).toBe('2ch');
    expect(input.maxLength).toBe(2);
    expect(screen.getByText('/99')).toBeTruthy();
    expect(screen.queryByText('/100')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Increase quantity' }));
    expect(onChange).toHaveBeenCalledWith(51);
  });

  it('raises a smaller displayMax to max so the field stays wide enough to type the cap', () => {
    render(
      <CollectionQtyStepper
        value={50}
        min={1}
        max={100}
        displayMax={10}
        decreaseLabel="Decrease quantity"
        increaseLabel="Increase quantity"
        onChange={() => {}}
      />
    );

    const input = screen.getByRole('textbox', {
      name: 'Quantity, 50 of 100',
    }) as HTMLInputElement;
    expect(input.maxLength).toBe(3);
    expect(input.style.width).toBe('3ch');
    expect(screen.getByText('/100')).toBeTruthy();
    expect(screen.queryByText('/10')).toBeNull();
  });
});
