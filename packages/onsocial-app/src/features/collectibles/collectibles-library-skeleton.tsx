'use client';

function CreatorHeadingBone() {
  return (
    <div className="collectibles-library-heading collectibles-library-heading--skeleton">
      <span className="standing-row-shimmer collectibles-library-heading-face collectibles-library-heading-face--skeleton" />
      <span className="standing-row-shimmer collectibles-library-heading-name-bone" />
      <span className="standing-row-shimmer collectibles-library-heading-count-bone" />
    </div>
  );
}

function SeriesHeadingBone() {
  return (
    <div className="collectibles-library-series-heading collectibles-library-series-heading--skeleton">
      <span className="standing-row-shimmer collectibles-library-heading-name-bone" />
      <span className="standing-row-shimmer collectibles-library-heading-count-bone" />
    </div>
  );
}

/** Use-first row bone — title|trail, then meta with Play/Read beside. */
function HoldingRowBone({ reserveMenu }: { reserveMenu: boolean }) {
  return (
    <div className="market-listing-row market-listing-row--skeleton collectibles-holding-row--skeleton">
      <span className="standing-row-shimmer market-listing-thumb-shimmer" />
      <div className="drops-discovery-body">
        <div className="drops-discovery-top">
          <div className="market-listing-head">
            <span className="standing-row-shimmer standing-row-shimmer-line market-listing-shimmer-title" />
          </div>
          <div className="market-listing-action-col">
            <div className="drops-discovery-head-trail">
              <span className="standing-row-shimmer standing-row-shimmer-line market-listing-shimmer-time" />
              {reserveMenu ? (
                <span className="standing-row-shimmer collectibles-holding-shimmer-menu" />
              ) : null}
            </div>
          </div>
        </div>
        <div className="drops-discovery-ledger">
          <div className="drops-discovery-stack">
            <span className="standing-row-shimmer standing-row-shimmer-line market-listing-shimmer-meta" />
          </div>
          <div className="market-listing-action-col">
            <span className="standing-row-shimmer market-listing-shimmer-action" />
          </div>
        </div>
      </div>
    </div>
  );
}

function HoldingListBone({
  rows,
  reserveMenu,
}: {
  rows: number;
  reserveMenu: boolean;
}) {
  return (
    <div
      className="market-listing-list market-listing-list--skeleton"
      aria-hidden
    >
      {Array.from({ length: rows }, (_, index) => (
        <HoldingRowBone key={index} reserveMenu={reserveMenu} />
      ))}
    </div>
  );
}

function JumpRailBone() {
  return (
    <div className="collectibles-library-jump" data-collectibles-jump-skeleton>
      <span className="standing-row-shimmer collectibles-library-heading-name-bone" />
      <span className="standing-row-shimmer collectibles-library-heading-name-bone" />
      <span className="standing-row-shimmer collectibles-library-heading-name-bone" />
    </div>
  );
}

/**
 * Vault open shimmer — creator → series → use rows, not a Market list.
 * Two groups, six rows: same count as the old Market skeleton.
 */
export function CollectiblesLibrarySkeleton({
  showJump = false,
  reserveMenu = false,
}: {
  showJump?: boolean;
  /** Owner rows keep a Manage seat. Visitor rows end on the date. */
  reserveMenu?: boolean;
}) {
  return (
    <div
      className="collectibles-library-stack"
      data-collectibles-library-skeleton
      aria-hidden
    >
      {showJump ? <JumpRailBone /> : null}
      <section className="collectibles-library-creator">
        <CreatorHeadingBone />
        <div className="collectibles-library-series">
          <SeriesHeadingBone />
          <HoldingListBone rows={3} reserveMenu={reserveMenu} />
        </div>
      </section>
      <section className="collectibles-library-creator">
        <CreatorHeadingBone />
        <div className="collectibles-library-series">
          <HoldingListBone rows={3} reserveMenu={reserveMenu} />
        </div>
      </section>
    </div>
  );
}
