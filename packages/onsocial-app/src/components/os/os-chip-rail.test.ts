// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { fireEvent, render, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OsChipRail } from '@/components/os/os-chip-rail';

const chipRailTs = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'os-chip-rail.tsx'),
  'utf8'
);

describe('OsChipRail', () => {
  it('no-ops when the active single or option chip is re-tapped', () => {
    expect(chipRailTs).toMatch(
      /selection === 'option'[\s\S]*?if \(selected\) return;/
    );
    expect(chipRailTs).toMatch(
      /OsChipRailSingleProps[\s\S]*?if \(selected && !single\.reselect\) return;/
    );
    expect(chipRailTs).not.toMatch(
      /onClick=\{\(\) => single\.onValueChange\(item\.id\)\}/
    );
    expect(chipRailTs).not.toMatch(
      /onClick=\{\(\) => option\.onValueChange\(item\.id\)\}/
    );
  });

  it('renders a single-select tablist with aria-selected', () => {
    const html = renderToStaticMarkup(
      createElement(OsChipRail, {
        ariaLabel: 'Drop sort',
        className: 'market-listing-filters',
        value: 'live',
        onValueChange: () => undefined,
        items: [
          { id: 'live', label: 'Live' },
          { id: 'new', label: 'New' },
        ],
      })
    );

    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Drop sort"');
    expect(html).toContain('discover-tab-bar market-listing-filters');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('>Live<');
    expect(html).toContain('>New<');
  });

  it('renders multi-select chips with aria-pressed', () => {
    const html = renderToStaticMarkup(
      createElement(OsChipRail, {
        selection: 'multi',
        ariaLabel: 'Genre',
        values: ['ambient'],
        onToggle: () => undefined,
        items: [
          { id: 'ambient', label: 'Ambient' },
          { id: 'techno', label: 'Techno' },
        ],
      })
    );

    expect(html).toContain('role="group"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
  });

  it('renders listbox options for sheet pickers', () => {
    const html = renderToStaticMarkup(
      createElement(OsChipRail, {
        selection: 'option',
        ariaLabel: 'Medium',
        value: 'audio',
        onValueChange: () => undefined,
        items: [
          { id: 'audio', label: 'Audio' },
          { id: 'ticket', label: 'Tickets' },
        ],
      })
    );

    expect(html).toContain('role="listbox"');
    expect(html).toContain('role="option"');
    expect(html).toContain('aria-selected="true"');
  });

  it('fires a re-tap only when reselect is set', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    const onValueChange = vi.fn();
    const items = [
      { id: 'art', label: 'Art' },
      { id: 'ticket', label: 'Tickets' },
    ];
    const view = render(
      createElement(OsChipRail, {
        ariaLabel: 'Kind',
        value: 'ticket',
        onValueChange,
        items,
      })
    );
    fireEvent.click(view.getByRole('tab', { name: 'Tickets' }));
    expect(onValueChange).not.toHaveBeenCalled();
    view.rerender(
      createElement(OsChipRail, {
        ariaLabel: 'Kind',
        value: 'ticket',
        reselect: true,
        onValueChange,
        items,
      })
    );
    fireEvent.click(view.getByRole('tab', { name: 'Tickets' }));
    expect(onValueChange).toHaveBeenCalledWith('ticket');
  });

  it('keeps one Tab stop and moves focus with arrows without selecting', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    const onValueChange = vi.fn();
    const view = render(
      createElement(OsChipRail, {
        ariaLabel: 'Kind',
        value: 'ticket',
        onValueChange,
        items: [
          { id: 'art', label: 'Art' },
          { id: 'ticket', label: 'Tickets' },
          { id: 'audio', label: 'Audio' },
        ],
      })
    );
    const rail = within(view.container);
    const art = rail.getByRole('tab', { name: 'Art' });
    const tickets = rail.getByRole('tab', { name: 'Tickets' });
    const audio = rail.getByRole('tab', { name: 'Audio' });
    expect([art, tickets, audio].map((tab) => tab.tabIndex)).toEqual([
      -1, 0, -1,
    ]);

    tickets.focus();
    fireEvent.keyDown(tickets, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(audio);
    fireEvent.keyDown(audio, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(art);
    fireEvent.keyDown(art, { key: 'End' });
    expect(document.activeElement).toBe(audio);
    fireEvent.keyDown(audio, { key: 'Home' });
    expect(document.activeElement).toBe(art);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('keeps one Tab stop on option rails and Enter selects the focused chip', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    const onValueChange = vi.fn();
    const view = render(
      createElement(OsChipRail, {
        selection: 'option',
        ariaLabel: 'Jump to creator',
        value: null,
        onValueChange,
        items: [
          { id: 'ada', label: 'Ada' },
          { id: 'finn', label: 'Finn' },
          { id: 'other', label: 'Other' },
        ],
      })
    );
    const rail = within(view.container);
    const ada = rail.getByRole('option', { name: 'Ada' });
    const finn = rail.getByRole('option', { name: 'Finn' });
    const other = rail.getByRole('option', { name: 'Other' });
    expect([ada, finn, other].map((chip) => chip.tabIndex)).toEqual([
      0, -1, -1,
    ]);

    ada.focus();
    fireEvent.keyDown(ada, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(finn);
    fireEvent.keyDown(finn, { key: 'Enter' });
    expect(onValueChange).toHaveBeenCalledWith('finn');
    fireEvent.keyDown(finn, { key: 'End' });
    expect(document.activeElement).toBe(other);
    fireEvent.keyDown(other, { key: 'Home' });
    expect(document.activeElement).toBe(ada);
  });

  it('puts the Tab stop on the first tab when nothing is selected', () => {
    const html = renderToStaticMarkup(
      createElement(OsChipRail, {
        ariaLabel: 'Kind',
        value: 'gone',
        onValueChange: () => undefined,
        items: [
          { id: 'art', label: 'Art' },
          { id: 'ticket', label: 'Tickets' },
        ],
      })
    );
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html).toMatch(/tabindex="0"[^>]*>Art</);
  });
});
