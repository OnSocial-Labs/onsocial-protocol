// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DropCreateExtraRow,
  DropScheduleCell,
} from '@/features/scarces/drop-create-extra-row';

afterEach(cleanup);

const noop = () => {};

describe('drop create missing marks', () => {
  it('marks an empty required schedule time only when asked', () => {
    const { container, rerender } = render(
      createElement(DropScheduleCell, {
        label: 'Ends',
        value: '',
        empty: 'Required',
        clearLabel: 'Clear event end',
        onOpen: noop,
        onClear: noop,
      })
    );
    const cell = container.querySelector('.drop-schedule-cell')!;
    expect(cell.className).not.toContain('is-missing');
    expect(cell.hasAttribute('data-drop-create-missing')).toBe(false);
    expect(screen.getByRole('button').getAttribute('aria-invalid')).toBeNull();

    rerender(
      createElement(DropScheduleCell, {
        label: 'Ends',
        value: '',
        empty: 'Required',
        clearLabel: 'Clear event end',
        missing: true,
        onOpen: noop,
        onClear: noop,
      })
    );
    expect(cell.className).toContain('is-missing');
    expect(cell.hasAttribute('data-drop-create-missing')).toBe(true);
    expect(screen.getByRole('button').getAttribute('aria-invalid')).toBe(
      'true'
    );
  });

  it('marks an empty required row and keeps its spoken value', () => {
    render(
      createElement(DropCreateExtraRow, {
        label: 'Location',
        value: 'Required',
        missing: true,
        onClick: noop,
      })
    );
    const row = screen.getByRole('button', { name: 'Location: Required' });
    expect(row.className).toContain('is-missing');
    expect(row.getAttribute('aria-invalid')).toBe('true');
    expect(row.hasAttribute('data-drop-create-missing')).toBe(true);
  });
});
