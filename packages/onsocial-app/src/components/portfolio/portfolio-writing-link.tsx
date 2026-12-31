'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { MouseEvent } from 'react';
import { writingArticlesAttr } from '@/lib/article-post-payload';
import { writingPath } from '@/lib/overlay-routes';
import { openPortfolioFaceOverlay } from '@/lib/portfolio-face-overlay-nav';
import { startWritingShelfWarm } from '@/lib/writing-shelf-warm';

function modifiedClick(event: MouseEvent<HTMLAnchorElement>) {
  return (
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  );
}

/** Presentational Writing door. Visibility is the server presence plus CSS. */
export function PortfolioWritingAnchor({ accountId }: { accountId: string }) {
  const router = useRouter();
  const href = writingPath(accountId);
  return (
    <Link
      href={href}
      className="portfolio-about-link portfolio-writing-entry"
      scroll={false}
      onPointerDown={() => {
        startWritingShelfWarm(accountId);
      }}
      onClick={(event) => {
        startWritingShelfWarm(accountId);
        if (modifiedClick(event)) return;
        event.preventDefault();
        openPortfolioFaceOverlay(href, (next) => router.replace(next));
      }}
    >
      Writing
    </Link>
  );
}

/**
 * Face / About entry. The anchor stays in the tree so the first paint matches
 * hydration. No articles (or an unknown count) are hidden in CSS before paint
 * for every viewer — compose owns create.
 */
export function PortfolioWritingLink({
  accountId,
  articlePresence,
}: {
  accountId: string;
  articlePresence: boolean | null;
}) {
  return (
    <span
      className="portfolio-writing-slot"
      data-articles={writingArticlesAttr(articlePresence)}
    >
      <PortfolioWritingAnchor accountId={accountId} />
    </span>
  );
}
