'use client';

import {
  useCallback,
  useEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  chipRevealScrollLeft,
  useChipScrollerEdges,
} from '@/hooks/use-chip-scroller-edges';
import { prefersReducedMotion } from '@/lib/app-smooth-scroll';

export type OsChipRailItem<TId extends string | null = string> = {
  id: TId;
  label: ReactNode;
  /** Override React key when `id` may be null. */
  key?: string;
};

type OsChipRailBase = {
  ariaLabel: string;
  className?: string;
  scrollerClassName?: string;
  /**
   * `chrome` (default) — transparent idle, fill on active, horizontal scroll.
   * `browse` — wrapping green-ink chips (Discover guild topics / hub categories).
   */
  variant?: 'chrome' | 'browse';
  /** Disable every chip (e.g. while submitting). */
  disabled?: boolean;
};

export type OsChipRailSingleProps<TId extends string | null = string> =
  OsChipRailBase & {
    selection?: 'single';
    items: ReadonlyArray<OsChipRailItem<TId>>;
    value: TId;
    onValueChange: (id: TId) => void;
    /**
     * Fire `onValueChange` when the active chip is tapped again.
     * Create-drop uses this so a deep-linked kind still receives its presets.
     * Other rails no-op.
     */
    reselect?: boolean;
    /** Optional `id` on each tab button. */
    tabIdFor?: (id: TId) => string | undefined;
    /** Shared or per-tab `aria-controls`. */
    ariaControls?: string | ((id: TId) => string | undefined);
  };

export type OsChipRailMultiProps<TId extends string = string> =
  OsChipRailBase & {
    selection: 'multi';
    items: ReadonlyArray<OsChipRailItem<TId>>;
    values: ReadonlyArray<TId>;
    onToggle: (id: TId) => void;
  };

export type OsChipRailOptionProps<TId extends string | null = string> =
  OsChipRailBase & {
    selection: 'option';
    items: ReadonlyArray<OsChipRailItem<TId>>;
    value: TId;
    onValueChange: (id: TId) => void;
  };

export type OsChipRailProps<TId extends string | null = string> =
  | OsChipRailSingleProps<TId>
  | OsChipRailMultiProps<Extract<TId, string>>
  | OsChipRailOptionProps<TId>;

function itemKey<TId extends string | null>(
  item: OsChipRailItem<TId>,
  index: number
): string {
  if (item.key != null) return item.key;
  if (item.id == null) return `chip-null-${index}`;
  return String(item.id);
}

/**
 * Tabs keep one Tab stop; arrows, Home, and End move focus. Enter or Space
 * selects, so moving never swaps the panel under a keyboard user.
 */
function moveRailFocus(
  event: KeyboardEvent<HTMLDivElement>,
  role: 'tab' | 'option'
): void {
  const { key } = event;
  if (
    key !== 'ArrowLeft' &&
    key !== 'ArrowRight' &&
    key !== 'Home' &&
    key !== 'End'
  ) {
    return;
  }
  const chips = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(
      `[role="${role}"]:not(:disabled)`
    )
  );
  const index = chips.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const next =
    key === 'Home'
      ? 0
      : key === 'End'
        ? chips.length - 1
        : (index + (key === 'ArrowRight' ? 1 : -1) + chips.length) %
          chips.length;
  chips[next]?.focus();
}

function joinClassNames(
  ...parts: Array<string | undefined | false>
): string | undefined {
  const value = parts.filter(Boolean).join(' ');
  return value || undefined;
}

/**
 * Horizontal discovery chip rail — shared chrome for Discover / Drops /
 * Market / Collectibles / Guilds filter tabs.
 *
 * Keep app-local (OS chrome). Do not move into `@onsocial/ui`.
 *
 * Sanctioned off-rail recipes (kept for product reasons, do not copy):
 * guild room rail (`guild-feed-filter-list` — re-tap facts + add room),
 * protocol board pills (`dao-workspace-panel` fallback), payout kind text
 * filters (`portfolio-payout-kind-filters`).
 */
export function OsChipRail<TId extends string | null = string>(
  props: OsChipRailProps<TId>
) {
  const {
    ariaLabel,
    className,
    scrollerClassName,
    variant = 'chrome',
    disabled = false,
    items,
  } = props;
  const selection = props.selection ?? 'single';
  const { setScrollerNode, edges } = useChipScrollerEdges(variant === 'chrome');
  const scrollerNodeRef = useRef<HTMLDivElement | null>(null);
  const revealedOnceRef = useRef(false);
  const activeValue = 'value' in props ? props.value : null;

  const setScroller = useCallback(
    (node: HTMLDivElement | null) => {
      scrollerNodeRef.current = node;
      setScrollerNode(node);
    },
    [setScrollerNode]
  );

  // A deep link or restored draft can select a chip past the edge.
  useEffect(() => {
    const scroller = scrollerNodeRef.current;
    if (variant !== 'chrome' || !scroller) return;
    const chip = scroller.querySelector<HTMLElement>(':scope > .is-active');
    if (!chip) return;
    const box = scroller.getBoundingClientRect();
    const left = chipRevealScrollLeft(
      { left: box.left, right: box.right, scrollLeft: scroller.scrollLeft },
      chip.getBoundingClientRect()
    );
    const smooth = revealedOnceRef.current && !prefersReducedMotion();
    revealedOnceRef.current = true;
    if (left == null) return;
    scroller.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
  }, [activeValue, variant]);

  const rootRole =
    selection === 'multi'
      ? 'group'
      : selection === 'option'
        ? 'listbox'
        : 'tablist';
  const tabStopId =
    selection === 'single' || selection === 'option'
      ? items.some((item) => item.id === activeValue)
        ? activeValue
        : items[0]?.id
      : undefined;

  return (
    <div
      className={joinClassNames(
        'discover-tab-bar',
        variant === 'browse' ? 'discover-tab-bar--browse' : undefined,
        className
      )}
      role={rootRole}
      aria-label={ariaLabel}
      onKeyDown={
        selection === 'single'
          ? (event) => moveRailFocus(event, 'tab')
          : selection === 'option'
            ? (event) => moveRailFocus(event, 'option')
            : undefined
      }
    >
      <div
        className={joinClassNames(
          'discover-tab-bar-scroller',
          'os-scrollbar-none',
          scrollerClassName
        )}
        ref={setScroller}
        data-chip-overflow-start={
          variant === 'chrome' && edges.start ? '' : undefined
        }
        data-chip-overflow-end={
          variant === 'chrome' && edges.end ? '' : undefined
        }
      >
        {items.map((item, index) => {
          const key = itemKey(item, index);

          if (selection === 'multi') {
            const multi = props as OsChipRailMultiProps<Extract<TId, string>>;
            const id = item.id as Extract<TId, string>;
            const selected = multi.values.includes(id);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={selected}
                className={selected ? 'is-active' : undefined}
                disabled={disabled}
                onClick={() => multi.onToggle(id)}
              >
                {item.label}
              </button>
            );
          }

          if (selection === 'option') {
            const option = props as OsChipRailOptionProps<TId>;
            const selected = option.value === item.id;
            return (
              <button
                key={key}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={item.id === tabStopId ? 0 : -1}
                className={selected ? 'is-active' : undefined}
                disabled={disabled}
                onClick={() => {
                  if (selected) return;
                  option.onValueChange(item.id);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  if (selected) return;
                  option.onValueChange(item.id);
                }}
              >
                {item.label}
              </button>
            );
          }

          const single = props as OsChipRailSingleProps<TId>;
          const selected = single.value === item.id;
          const tabId = single.tabIdFor?.(item.id);
          const controls =
            typeof single.ariaControls === 'function'
              ? single.ariaControls(item.id)
              : single.ariaControls;

          return (
            <button
              key={key}
              type="button"
              role="tab"
              id={tabId}
              aria-controls={controls}
              aria-selected={selected}
              tabIndex={item.id === tabStopId ? 0 : -1}
              className={selected ? 'is-active' : undefined}
              disabled={disabled}
              onClick={() => {
                if (selected && !single.reselect) return;
                single.onValueChange(item.id);
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
