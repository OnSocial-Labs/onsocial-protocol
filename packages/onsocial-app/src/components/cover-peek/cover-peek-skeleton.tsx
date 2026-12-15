/** Cover-peek placeholders — same box as live thumb + copy. */

export function CoverPeekListSkeleton({
  count = 4,
}: {
  count?: number;
}) {
  return (
    <ul className="discover-cover-peeks" aria-hidden>
      {Array.from({ length: count }, (_, index) => (
        <li
          key={index}
          className="discover-cover-peek discover-cover-peek--skeleton"
        >
          <span className="discover-cover-peek-thumb market-listing-thumb">
            <span className="standing-row-shimmer market-listing-thumb-fallback" />
          </span>
          <span className="discover-cover-peek-copy">
            <span className="standing-row-shimmer standing-row-shimmer-line discover-cover-shimmer-title" />
            <span className="standing-row-shimmer standing-row-shimmer-line-sm discover-cover-shimmer-meta" />
          </span>
        </li>
      ))}
    </ul>
  );
}
