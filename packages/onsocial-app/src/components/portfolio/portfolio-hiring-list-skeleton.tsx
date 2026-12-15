import { Divider } from '@onsocial/ui';

/**
 * In-sheet placeholder while offer/job rows load — same row geometry as
 * `.portfolio-hiring-row` (title + optional meta lines).
 */
export function PortfolioHiringListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul className="portfolio-hiring-list" aria-hidden>
      {Array.from({ length: rows }, (_, index) => (
        <li key={index} className="portfolio-hiring-item">
          {index > 0 ? <Divider variant="item" /> : null}
          <div
            className="portfolio-hiring-row portfolio-hiring-row--skeleton"
            aria-hidden
          >
            <span className="standing-row-shimmer portfolio-hiring-skeleton-title" />
            <span className="standing-row-shimmer portfolio-hiring-skeleton-teaser" />
          </div>
        </li>
      ))}
    </ul>
  );
}