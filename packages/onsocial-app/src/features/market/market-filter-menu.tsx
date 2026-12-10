'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDownIcon,
  osFloatingPanelTriggerChevronClassName,
  osFloatingPanelTriggerClassName,
  osFloatingPanelTriggerLabelClassName,
  osFloatingPanelTriggerMetaClassName,
  useScrollLock,
} from '@onsocial/ui';
import { ActionDrawer } from '@/components/ui/action-drawer';
import { OsChipRail } from '@/components/os/os-chip-rail';
import { OsSheetAction, OsSheetActions } from '@onsocial/ui';
import type { MarketAudioFormatFilter } from '@/features/market/market-audio-format';
import {
  MARKET_MEDIUM_FILTERS,
  type MarketMediumFilter,
} from '@/features/market/market-medium';
import {
  dropFacetFieldLabel,
  dropFacetSuggestionsForMedium,
  type DropFacetMedium,
} from '@/features/scarces/drop-facets';
import {
  collectiblesLibraryHeadingId,
  type CollectiblesLibrarySort,
} from '@/lib/portfolio-holdings';

const AUDIO_FORMAT_OPTIONS: ReadonlyArray<{
  id: MarketAudioFormatFilter;
  label: string;
}> = [
  { id: null, label: 'All' },
  { id: 'single', label: 'Single' },
  { id: 'album', label: 'Album' },
  { id: 'podcast', label: 'Podcast' },
  { id: 'audiobook', label: 'Audiobook' },
];

function mediumLabel(medium: MarketMediumFilter): string {
  return (
    MARKET_MEDIUM_FILTERS.find((entry) => entry.id === medium)?.label ?? medium
  );
}

function facetLabel(medium: DropFacetMedium, facetId: string): string {
  const hit = dropFacetSuggestionsForMedium(medium).find(
    (entry) => entry.id === facetId
  );
  return hit?.label ?? facetId;
}

export type VaultFilterChip = {
  id: string;
  label: string;
};

/** Trigger copy — "Filter" when open catalog; summary when narrowed. */
export function marketFilterTriggerLabel(opts: {
  medium: MarketMediumFilter;
  audioFormat: MarketAudioFormatFilter;
  selectedFacets: string[];
  facetMedium: DropFacetMedium | null;
  creatorLabel?: string | null;
  seriesLabel?: string | null;
  sort?: CollectiblesLibrarySort | null;
}): string {
  const parts: string[] = [];
  if (opts.medium !== 'all') parts.push(mediumLabel(opts.medium));
  if (opts.audioFormat) {
    parts.push(
      AUDIO_FORMAT_OPTIONS.find((entry) => entry.id === opts.audioFormat)
        ?.label ?? opts.audioFormat
    );
  }
  if (opts.facetMedium && opts.selectedFacets.length === 1) {
    parts.push(facetLabel(opts.facetMedium, opts.selectedFacets[0]!));
  } else if (opts.selectedFacets.length > 1) {
    parts.push(String(opts.selectedFacets.length));
  }
  if (opts.creatorLabel?.trim()) parts.push(opts.creatorLabel.trim());
  if (opts.seriesLabel?.trim()) parts.push(opts.seriesLabel.trim());
  if (opts.sort === 'name') parts.push('A–Z');
  return parts.length > 0 ? parts.join(' · ') : 'Filter';
}

/**
 * Market discovery filter — medium + format/genres in one ActionDrawer.
 * Genres stay as chip rails (same density as the old facet row), not buried
 * under a long medium radio list.
 */
export function MarketFilterMenu({
  medium,
  onMediumChange,
  facetMedium,
  audioFormat,
  selectedFacets,
  onAudioFormatChange,
  onFacetsChange,
  onClear,
  onOpenChange,
  disabled = false,
  showFacets = true,
  vaultCreators = [],
  vaultSeries = [],
  selectedCreator = null,
  selectedSeries = null,
  onCreatorChange,
  onSeriesChange,
  sort = 'newest',
  onSortChange,
  jumpCreators = [],
}: {
  medium: MarketMediumFilter;
  onMediumChange: (medium: MarketMediumFilter) => void;
  facetMedium: DropFacetMedium | null;
  audioFormat: MarketAudioFormatFilter;
  selectedFacets: string[];
  onAudioFormatChange: (format: MarketAudioFormatFilter) => void;
  onFacetsChange: (facets: string[]) => void;
  onClear: () => void;
  onOpenChange?: (open: boolean) => void;
  /** Loading shell — keep the drawer mounted; only lock the trigger. */
  disabled?: boolean;
  /** Drops catalog omits genre facets until indexer supports them. */
  showFacets?: boolean;
  /** Creators actually held — Collectibles vault only. */
  vaultCreators?: VaultFilterChip[];
  /** Series actually held — Collectibles vault only. */
  vaultSeries?: VaultFilterChip[];
  selectedCreator?: string | null;
  selectedSeries?: string | null;
  onCreatorChange?: (creator: string | null) => void;
  onSeriesChange?: (series: string | null) => void;
  /** Collectibles vault only. */
  sort?: CollectiblesLibrarySort;
  onSortChange?: (sort: CollectiblesLibrarySort) => void;
  /** Visible creator groups — jump when the shelf has many From headings. */
  jumpCreators?: VaultFilterChip[];
}) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const openEpoch = useRef(0);
  const closeEpoch = useRef(0);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const creatorLabel =
    selectedCreator &&
    (vaultCreators.find((entry) => entry.id === selectedCreator)?.label ??
      selectedCreator);
  const seriesLabel =
    selectedSeries &&
    (vaultSeries.find((entry) => entry.id === selectedSeries)?.label ??
      selectedSeries);
  const triggerLabel = marketFilterTriggerLabel({
    medium,
    audioFormat,
    selectedFacets,
    facetMedium,
    creatorLabel: creatorLabel || null,
    seriesLabel: seriesLabel || null,
    sort: onSortChange ? sort : null,
  });
  const narrowed =
    medium !== 'all' ||
    selectedFacets.length > 0 ||
    Boolean(audioFormat) ||
    Boolean(selectedCreator) ||
    Boolean(selectedSeries) ||
    Boolean(onSortChange && sort === 'name');
  const showSort = Boolean(onSortChange);
  const showJump = jumpCreators.length > 0;
  const showVaultCreators =
    vaultCreators.length >= 2 && Boolean(onCreatorChange);
  const showVaultSeries = vaultSeries.length > 0 && Boolean(onSeriesChange);
  const suggestions = facetMedium
    ? dropFacetSuggestionsForMedium(facetMedium)
    : [];
  const showFormat = facetMedium === 'audio';

  useEffect(() => {
    onOpenChange?.(sheetOpen);
    return () => onOpenChange?.(false);
  }, [onOpenChange, sheetOpen]);

  const requestOpen = useCallback(() => {
    openEpoch.current += 1;
    setClosing(false);
    setOpen(true);
  }, []);

  const requestClose = useCallback(() => {
    closeEpoch.current = openEpoch.current;
    setClosing(true);
  }, []);

  const handleClosed = useCallback(() => {
    const started = closeEpoch.current;
    setClosing(false);
    if (started !== openEpoch.current) return;
    setOpen(false);
  }, []);

  const toggleFacet = (id: string) => {
    if (selectedFacets.includes(id)) {
      onFacetsChange(selectedFacets.filter((slug) => slug !== id));
      return;
    }
    onFacetsChange([...selectedFacets, id]);
  };

  return (
    <div className="standing-view-menu market-listing-sort-menu">
      <button
        type="button"
        className={`${osFloatingPanelTriggerClassName}${
          sheetOpen ? ' is-open' : ''
        }`}
        onClick={() => {
          if (disabled) return;
          requestOpen();
        }}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={sheetOpen}
        aria-label={
          sheetOpen ? 'Close filter menu' : `Open filter menu, ${triggerLabel}`
        }
      >
        <span className={osFloatingPanelTriggerLabelClassName}>
          {triggerLabel}
        </span>
        <span className={osFloatingPanelTriggerMetaClassName}>
          <ChevronDownIcon
            className={`${osFloatingPanelTriggerChevronClassName}${
              sheetOpen ? ' is-open' : ''
            }`}
            aria-hidden
          />
        </span>
      </button>

      <ActionDrawer
        open={sheetOpen}
        onClose={requestClose}
        onClosed={handleClosed}
        label="Filter"
        closeAriaLabel="Close filter"
        endAccessory={
          narrowed ? (
            <button
              type="button"
              className="market-filter-clear"
              onClick={onClear}
            >
              Clear
            </button>
          ) : null
        }
        panelClassName="market-filter-sheet-panel"
        bodyClassName="market-filter-sheet-body"
        footer={
          <div className="market-filter-sheet-footer">
            <OsSheetActions layout="stack" tone="frosted-primary" borderless>
              <OsSheetAction
                type="button"
                variant="primary"
                ready
                onClick={requestClose}
              >
                Done
              </OsSheetAction>
            </OsSheetActions>
          </div>
        }
      >
        <div className="market-filter-sheet">
          <section className="market-filter-sheet-block" aria-label="Medium">
            <p className="os-choice-sheet-section-title">Medium</p>
            <OsChipRail
              selection="option"
              className="market-filter-chip-row"
              ariaLabel="Medium"
              value={medium}
              onValueChange={onMediumChange}
              items={MARKET_MEDIUM_FILTERS.map((entry) => ({
                id: entry.id,
                label: entry.label,
              }))}
            />
          </section>

          {showFormat ? (
            <section className="market-filter-sheet-block" aria-label="Format">
              <p className="os-choice-sheet-section-title">Format</p>
              <OsChipRail
                className="market-filter-chip-row"
                ariaLabel="Release format"
                value={audioFormat}
                onValueChange={onAudioFormatChange}
                items={AUDIO_FORMAT_OPTIONS.map((entry) => ({
                  id: entry.id,
                  label: entry.label,
                  key: entry.label,
                }))}
              />
            </section>
          ) : null}

          {showFacets && suggestions.length > 0 && facetMedium ? (
            <section
              className="market-filter-sheet-block"
              aria-label={dropFacetFieldLabel(facetMedium)}
            >
              <p className="os-choice-sheet-section-title">
                {dropFacetFieldLabel(facetMedium)}
              </p>
              <OsChipRail
                selection="multi"
                className="market-filter-chip-row"
                scrollerClassName="market-filter-chip-wrap"
                ariaLabel={dropFacetFieldLabel(facetMedium)}
                values={selectedFacets}
                onToggle={toggleFacet}
                items={suggestions.map((entry) => ({
                  id: entry.id,
                  label: entry.label,
                }))}
              />
            </section>
          ) : null}

          {showVaultCreators ? (
            <section className="market-filter-sheet-block" aria-label="From">
              <p className="os-choice-sheet-section-title">From</p>
              <OsChipRail
                selection="option"
                className="market-filter-chip-row"
                scrollerClassName="market-filter-chip-wrap"
                ariaLabel="From"
                value={selectedCreator}
                onValueChange={(next) => onCreatorChange?.(next || null)}
                items={[
                  { id: null, label: 'All', key: 'all-creators' },
                  ...vaultCreators.map((entry) => ({
                    id: entry.id,
                    label: entry.label,
                  })),
                ]}
              />
            </section>
          ) : null}

          {showVaultSeries ? (
            <section className="market-filter-sheet-block" aria-label="Series">
              <p className="os-choice-sheet-section-title">Series</p>
              <OsChipRail
                selection="option"
                className="market-filter-chip-row"
                scrollerClassName="market-filter-chip-wrap"
                ariaLabel="Series"
                value={selectedSeries}
                onValueChange={(next) => onSeriesChange?.(next || null)}
                items={[
                  { id: null, label: 'All', key: 'all-series' },
                  ...vaultSeries.map((entry) => ({
                    id: entry.id,
                    label: entry.label,
                  })),
                ]}
              />
            </section>
          ) : null}

          {showSort ? (
            <section className="market-filter-sheet-block" aria-label="Sort">
              <p className="os-choice-sheet-section-title">Sort</p>
              <OsChipRail
                selection="option"
                className="market-filter-chip-row"
                ariaLabel="Sort"
                value={sort}
                onValueChange={(next) =>
                  onSortChange?.(next === 'name' ? 'name' : 'newest')
                }
                items={[
                  { id: 'newest', label: 'Newest' },
                  { id: 'name', label: 'A–Z' },
                ]}
              />
            </section>
          ) : null}

          {showJump ? (
            <section className="market-filter-sheet-block" aria-label="Jump to">
              <p className="os-choice-sheet-section-title">Jump to</p>
              <OsChipRail<string | null>
                selection="option"
                className="market-filter-chip-row"
                scrollerClassName="market-filter-chip-wrap"
                ariaLabel="Jump to creator"
                value={null}
                onValueChange={(id) => {
                  if (!id) return;
                  requestClose();
                  window.requestAnimationFrame(() => {
                    document
                      .getElementById(collectiblesLibraryHeadingId('from', id))
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  });
                }}
                items={jumpCreators.map((entry) => ({
                  id: entry.id,
                  label: entry.label,
                }))}
              />
            </section>
          ) : null}
        </div>
      </ActionDrawer>
    </div>
  );
}
