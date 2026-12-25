'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import Link from 'next/link';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { OsChipRail } from '@/components/os/os-chip-rail';
import { compareHeldEditionTokenIds } from '@/features/collectibles/held-editions';
import { CollectiblesHoldingRow } from '@/features/collectibles/collectibles-holding-row';
import { rememberCollectiblesManageFocus } from '@/features/collectibles/collectibles-manage-focus';
import { HeldEditionFollow } from '@/features/collectibles/held-edition-follow';
import {
  collectionCreatorNameLine,
  type CollectionCreatorFace,
} from '@/features/scarces/collection-creator-face';
import type { OwnedScarceItem } from '@/features/market/market-listings';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { accountIdsEqual } from '@/lib/account-match';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { prefersReducedMotion } from '@/lib/app-smooth-scroll';
import { CATALOG_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { seriesDisplayTitle } from '@/features/scarces/series-page-view';
import { seriesPagePath } from '@/lib/app-routes';
import {
  COLLECTIBLES_LIBRARY_JUMP_MIN,
  collectiblesLibraryHeadingId,
  countLibraryCreatorDrops,
  type CollectiblesLibraryCreatorGroup,
  type CollectiblesLibraryDrop,
} from '@/lib/portfolio-holdings';

export { collectiblesLibraryHeadingId };

/**
 * Set on a grouped drop row. The ⋮ Transfer action opens that row's edition
 * list instead of sending the representative token.
 */
const HeldEditionPickerContext = createContext<(() => void) | null>(null);

export function useHeldEditionPicker(): (() => void) | null {
  return useContext(HeldEditionPickerContext);
}

function ownedEditionsForDrop(
  drop: CollectiblesLibraryDrop,
  ownedByToken: Map<string, OwnedScarceItem>
): OwnedScarceItem[] {
  return drop.editions
    .map((edition) => {
      const row = ownedByToken.get(edition.tokenId);
      if (!row) return null;
      if (row.mediumKind || !edition.mediumKind) return row;
      return { ...row, mediumKind: edition.mediumKind };
    })
    .filter((row): row is OwnedScarceItem => row != null)
    .sort((a, b) => compareHeldEditionTokenIds(a.tokenId, b.tokenId));
}

function jumpToHeading(headingId: string) {
  document.getElementById(headingId)?.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: 'start',
  });
}

const LEAVING_STRIP_CLASS = 'is-leaving';
const ACCOUNT_STRIP_SELECTOR =
  'h2.collectibles-library-heading, button.collectibles-library-heading';

/**
 * Account strip chrome against the one-pane glass sheet:
 * - Slot: measure one rendered strip into `--collectibles-strip-slot` (on the
 *   page root) so the sheet always reaches one strip below the rail — a
 *   docking account glides into frost that is already there instead of the
 *   sheet growing at the dock moment. Layout-time only, never per-scroll.
 * - Leaving: `position: sticky` exposes no stuck state, so measure each strip
 *   against its clamp line (scroller content-box top + the strip's computed
 *   `top`, which includes the search-tuck offset). A strip pushed above the
 *   line is leaving — toggle `is-leaving` so it slides out UNDER the sheet
 *   and blurs away with the rows instead of riding over the rail.
 */
function useAccountStripChrome(
  stackRef: RefObject<HTMLDivElement | null>,
  disabled: boolean,
  groups: readonly CollectiblesLibraryCreatorGroup[]
) {
  useEffect(() => {
    const stack = stackRef.current;
    if (disabled || !stack) return;
    const page = stack.closest<HTMLElement>('.collectibles-page');
    const scroller = stack.closest<HTMLElement>('.os-app-screen-body');
    if (!page || !scroller) return;
    const header = stack
      .closest('.os-app-screen')
      ?.querySelector('.os-app-screen-header');

    const measureSlot = () => {
      const strip = stack.querySelector<HTMLElement>(ACCOUNT_STRIP_SELECTOR);
      if (strip) {
        page.style.setProperty(
          '--collectibles-strip-slot',
          `${strip.getBoundingClientRect().height.toFixed(2)}px`
        );
      } else {
        // No account strips (single creator) — sheet stays rail-height.
        page.style.removeProperty('--collectibles-strip-slot');
      }
    };

    let raf = 0;
    const measureLeaving = () => {
      raf = 0;
      const clipLine =
        scroller.getBoundingClientRect().top +
        (parseFloat(getComputedStyle(scroller).paddingTop) || 0);
      stack
        .querySelectorAll<HTMLElement>(ACCOUNT_STRIP_SELECTOR)
        .forEach((strip) => {
          const stickTop = parseFloat(getComputedStyle(strip).top) || 0;
          const leaving =
            strip.getBoundingClientRect().top < clipLine + stickTop - 2;
          strip.classList.toggle(LEAVING_STRIP_CLASS, leaving);
        });
      const jump = page.querySelector<HTMLElement>(
        '.collectibles-library-jump'
      );
      const rail = stack
        .closest('.os-app-screen')
        ?.querySelector<HTMLElement>('.collectibles-filter-toolbar');
      const jumpClear =
        !jump ||
        !rail ||
        jump.getBoundingClientRect().top >=
          rail.getBoundingClientRect().bottom - 1;
      page.toggleAttribute('data-jump-clear', jumpClear);
    };
    const scheduleLeaving = () => {
      if (!raf) raf = requestAnimationFrame(measureLeaving);
    };

    measureSlot();
    measureLeaving();
    scroller.addEventListener('scroll', scheduleLeaving, { passive: true });
    const resizeObserver = new ResizeObserver(() => {
      measureSlot();
      scheduleLeaving();
    });
    resizeObserver.observe(stack);
    // Search tuck / pin flips header classes (and the stick offset) without
    // necessarily scrolling — re-measure on chrome class changes too.
    const chromeObserver = new MutationObserver(scheduleLeaving);
    if (header) {
      chromeObserver.observe(header, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      scroller.removeEventListener('scroll', scheduleLeaving);
      resizeObserver.disconnect();
      chromeObserver.disconnect();
      page.style.removeProperty('--collectibles-strip-slot');
      page.removeAttribute('data-jump-clear');
    };
  }, [stackRef, disabled, groups]);
}

function CreatorHeading({
  creatorId,
  headingId,
  dropCount,
  face,
  selected,
  filterable,
  onSelect,
}: {
  creatorId: string | null;
  headingId: string;
  dropCount: number | null;
  face?: CollectionCreatorFace | null;
  selected: boolean;
  filterable: boolean;
  onSelect?: () => void;
}) {
  const name = creatorId
    ? collectionCreatorNameLine(creatorId, face?.displayName)
    : 'Other';
  const accessibleName = dropCount == null ? name : `${name}, ${dropCount}`;
  const inner = (
    <>
      {creatorId ? (
        <AccountAvatar
          accountId={creatorId}
          src={face?.avatarUrl}
          fallbackInitial={name}
          size="sm"
          className="collectibles-library-heading-face"
        />
      ) : null}
      <span className="collectibles-library-heading-name">{name}</span>
      {dropCount == null ? null : (
        <span className="collectibles-library-heading-count">{dropCount}</span>
      )}
    </>
  );
  const className = [
    'collectibles-library-heading',
    filterable && onSelect ? 'collectibles-library-heading--action' : '',
    selected ? 'is-selected' : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (filterable && onSelect) {
    return (
      <button
        type="button"
        id={headingId}
        className={className}
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={accessibleName}
      >
        {inner}
      </button>
    );
  }
  return (
    <h2 id={headingId} className={className}>
      {inner}
    </h2>
  );
}

function SeriesHeading({
  title,
  headingId,
  dropCount,
  href,
}: {
  title: string;
  headingId: string;
  dropCount: number | null;
  href?: string;
}) {
  const accessibleName = dropCount == null ? title : `${title}, ${dropCount}`;
  const inner = (
    <>
      <span className="collectibles-library-heading-name">{title}</span>
      {dropCount == null ? null : (
        <span className="collectibles-library-heading-count">{dropCount}</span>
      )}
    </>
  );
  const className = [
    'collectibles-library-series-heading',
    href ? 'collectibles-library-heading--action' : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (href) {
    return (
      <Link
        id={headingId}
        href={href}
        scroll={false}
        className={className}
        aria-label={accessibleName}
      >
        {inner}
      </Link>
    );
  }
  return (
    <h3 id={headingId} className={className}>
      {inner}
    </h3>
  );
}

/** One series list inside the vault, windowed per series. */
function VaultSeriesList({
  drops,
  renderRow,
}: {
  drops: readonly CollectiblesLibraryDrop[];
  renderRow: (item: CollectiblesLibraryDrop) => ReactNode;
}) {
  const keys = useMemo(() => drops.map((item) => item.tokenId), [drops]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const { windowed, start, end, topSpacer, bottomSpacer, registerRow } =
    useFeedWindow({
      keys,
      hostRef: listRef,
      anchorQuery: CATALOG_ANCHOR_QUERY,
      estimate: 112,
    });

  return (
    <div ref={listRef} className="market-listing-list" role="list">
      {windowed && topSpacer > 0 ? (
        <div
          style={{ height: topSpacer }}
          aria-hidden="true"
          data-feed-window-spacer="top"
        />
      ) : null}
      {drops.slice(start, end).map((item) => (
        <div
          key={item.tokenId}
          ref={registerRow(item.tokenId)}
          data-catalog-key={item.tokenId}
          data-feed-key={item.tokenId}
        >
          {renderRow(item)}
        </div>
      ))}
      {windowed && bottomSpacer > 0 ? (
        <div
          style={{ height: bottomSpacer }}
          aria-hidden="true"
          data-feed-window-spacer="bottom"
        />
      ) : null}
    </div>
  );
}

/** Creator → series → use-first drop rows. */
export function CollectiblesVaultLibrary({
  groups,
  ownedByToken,
  showCreatorHeadings,
  renderOwnerMenu,
  onTransferEdition,
  onSellEdition,
  onEditionListOpenChange,
  onSelectCreator,
  selectedCreator = null,
  creatorFaces,
  embedded = false,
  refreshing = false,
  countsReady = true,
}: {
  groups: CollectiblesLibraryCreatorGroup[];
  ownedByToken: Map<string, OwnedScarceItem>;
  showCreatorHeadings: boolean;
  renderOwnerMenu?: (
    owned: OwnedScarceItem,
    openEditions?: () => void
  ) => ReactNode;
  /** Transfer / Sell from the edition list, after the holder picks a copy. */
  onTransferEdition?: (item: OwnedScarceItem) => void;
  onSellEdition?: (item: OwnedScarceItem) => void;
  /** Copy list opened or closed, so a sell sheet can sit above it. */
  onEditionListOpenChange?: (open: boolean) => void;
  onSelectCreator?: (creatorKey: string) => void;
  selectedCreator?: string | null;
  creatorFaces?: ReadonlyMap<string, CollectionCreatorFace>;
  /** Drawer preview — keep the parent Collectibles heading. */
  embedded?: boolean;
  /** Keep painted rows visible while the vault revalidates in the background. */
  refreshing?: boolean;
  /** Heading counts wait until the loaded shelf is the full shelf. */
  countsReady?: boolean;
}) {
  const { accountId: viewerAccountId } = useAppWallet();
  const showJump =
    !embedded &&
    showCreatorHeadings &&
    groups.length >= COLLECTIBLES_LIBRARY_JUMP_MIN;
  const stackRef = useRef<HTMLDivElement | null>(null);
  useAccountStripChrome(stackRef, embedded, groups);
  const [pickerDrop, setPickerDrop] = useState<CollectiblesLibraryDrop | null>(
    null
  );
  const [pickerChoose, setPickerChoose] = useState<'open' | 'send'>('open');
  const openPicker = (
    drop: CollectiblesLibraryDrop,
    choose: 'open' | 'send'
  ) => {
    const active = document.activeElement;
    rememberCollectiblesManageFocus(
      active instanceof HTMLElement ? active : null
    );
    setPickerChoose(choose);
    setPickerDrop(drop);
    onEditionListOpenChange?.(true);
  };
  const pickerEditions = useMemo(
    () => (pickerDrop ? ownedEditionsForDrop(pickerDrop, ownedByToken) : []),
    [ownedByToken, pickerDrop]
  );
  const stack = (
    <div
      ref={stackRef}
      id={embedded ? undefined : 'collectibles-results'}
      className="collectibles-library-stack"
    >
      {showJump ? (
        <nav className="collectibles-library-jump" aria-label="Jump to creator">
          <OsChipRail<string | null>
            selection="option"
            className="collectibles-library-jump-rail"
            ariaLabel="Jump to creator"
            value={null}
            onValueChange={(id) => {
              if (!id) return;
              jumpToHeading(collectiblesLibraryHeadingId('from', id));
            }}
            items={groups.map((creator) => {
              const face = creator.creatorId
                ? creatorFaces?.get(creator.creatorId)
                : undefined;
              const label = creator.creatorId
                ? collectionCreatorNameLine(
                    creator.creatorId,
                    face?.displayName
                  )
                : 'Other';
              return { id: creator.creatorKey, label };
            })}
          />
        </nav>
      ) : null}
      {groups.map((creator) => {
        const creatorHeadingId = collectiblesLibraryHeadingId(
          'from',
          creator.creatorKey
        );
        const face = creator.creatorId
          ? creatorFaces?.get(creator.creatorId)
          : undefined;
        return (
          <section
            key={creator.creatorKey}
            className="collectibles-library-creator"
            aria-labelledby={showCreatorHeadings ? creatorHeadingId : undefined}
          >
            {showCreatorHeadings ? (
              <CreatorHeading
                creatorId={creator.creatorId}
                headingId={creatorHeadingId}
                dropCount={
                  countsReady ? countLibraryCreatorDrops(creator) : null
                }
                face={face}
                selected={selectedCreator === creator.creatorKey}
                filterable={Boolean(onSelectCreator)}
                onSelect={
                  onSelectCreator
                    ? () => onSelectCreator(creator.creatorKey)
                    : undefined
                }
              />
            ) : null}
            {creator.series.map((series) => {
              const seriesHeadingId = series.seriesKey
                ? collectiblesLibraryHeadingId(
                    'series',
                    `${creator.creatorKey}-${series.seriesKey}`
                  )
                : undefined;
              return (
                <div
                  key={series.seriesKey ?? `open:${creator.creatorKey}`}
                  className="collectibles-library-series"
                >
                  {series.seriesTitle && seriesHeadingId ? (
                    <SeriesHeading
                      title={seriesDisplayTitle({
                        dropSeriesTitle: series.seriesTitle,
                        seriesId: series.seriesId ?? series.seriesKey ?? '',
                      })}
                      headingId={seriesHeadingId}
                      dropCount={countsReady ? series.drops.length : null}
                      href={
                        creator.creatorId && series.seriesId
                          ? seriesPagePath(creator.creatorId, series.seriesId)
                          : undefined
                      }
                    />
                  ) : null}
                  <VaultSeriesList
                    drops={series.drops}
                    renderRow={(item) => {
                      const owned = ownedByToken.get(item.tokenId);
                      const face = creator.creatorId
                        ? creatorFaces?.get(creator.creatorId)
                        : undefined;
                      const grouped = item.editionCount > 1;
                      const viewerHolds = Boolean(
                        viewerAccountId &&
                          owned?.ownerId &&
                          accountIdsEqual(owned.ownerId, viewerAccountId)
                      );
                      const row = (
                        <CollectiblesHoldingRow
                          item={item}
                          editionCount={item.editionCount}
                          viewerHolds={viewerHolds}
                          isSelf={viewerHolds}
                          onOpenEditions={
                            grouped ? () => openPicker(item, 'open') : undefined
                          }
                          hideCreator={showCreatorHeadings}
                          authorDisplayName={face?.displayName}
                          authorAvatarUrl={face?.avatarUrl}
                          ownerMenu={
                            owned && renderOwnerMenu
                              ? renderOwnerMenu(
                                  owned,
                                  grouped
                                    ? () => openPicker(item, 'open')
                                    : undefined
                                )
                              : null
                          }
                        />
                      );
                      if (!grouped) return row;
                      return (
                        <HeldEditionPickerContext.Provider
                          value={() => openPicker(item, 'send')}
                        >
                          {row}
                        </HeldEditionPickerContext.Provider>
                      );
                    }}
                  />
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );

  const editionSheet = (
    <HeldEditionFollow
      open={pickerDrop != null}
      title={pickerDrop?.title ?? ''}
      editions={pickerEditions}
      choose={pickerChoose}
      onClose={() => {
        setPickerDrop(null);
        onEditionListOpenChange?.(false);
      }}
      onTransfer={onTransferEdition}
      onSell={onSellEdition}
      renderOwnerMenu={renderOwnerMenu}
    />
  );

  if (embedded) {
    return (
      <div className="collectibles-library">
        {stack}
        {editionSheet}
      </div>
    );
  }

  return (
    <section
      className={`market-section collectibles-library${
        refreshing ? ' is-refreshing' : ''
      }`}
      aria-label="Collectibles"
      aria-busy={refreshing || undefined}
    >
      {stack}
      {editionSheet}
    </section>
  );
}
