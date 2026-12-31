'use client';

import Link from 'next/link';
import { NoteTextFillIcon, osChromeSubjectClassName } from '@onsocial/ui';
import { OsAppChromeNavSearch } from '@/components/app/os-app-chrome-nav-search';
import { OsChromeSubject } from '@/components/profile/os-chrome-subject';
import { formatWritingArticleCountLabel } from '@/lib/article-post-payload';
import { portfolioPath } from '@/lib/overlay-routes';
import { PROFILE_SEARCH_MAX_QUERY_LENGTH } from '@/lib/profile-account-search';

export function WritingSearchHeading({
  query = '',
  onQueryChange,
  onFocus,
  onBlur,
  interactive = true,
}: {
  query?: string;
  onQueryChange?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  interactive?: boolean;
}) {
  return (
    <OsAppChromeNavSearch
      value={query}
      onValueChange={
        interactive && onQueryChange ? onQueryChange : () => undefined
      }
      onFocus={onFocus}
      onBlur={onBlur}
      placeholder="Search writing"
      maxLength={PROFILE_SEARCH_MAX_QUERY_LENGTH}
      clearAriaLabel="Clear search"
      ariaLabel="Search writing"
      idleClassName="discover-nav-search-field"
      leadingIcon={
        <NoteTextFillIcon className="search-field-icon" aria-hidden />
      }
    />
  );
}

/** Slim sticky identity — count trails opposite; matches the visible list. */
export function WritingIdentityToolbar({
  accountId,
  titleLabel,
  avatarUrl = null,
  articleCount = 0,
}: {
  accountId: string;
  titleLabel: string;
  avatarUrl?: string | null;
  /** `null` keeps the count seat empty until the shelf is known. */
  articleCount?: number | null;
}) {
  const countKnown = articleCount != null;
  const countLabel = countKnown
    ? formatWritingArticleCountLabel(articleCount)
    : '\u00a0';

  return (
    <div className="portfolio-writing-chrome-identity">
      <Link
        href={portfolioPath(accountId)}
        className={`${osChromeSubjectClassName} portfolio-writing-chrome-subject`}
        scroll={false}
        title={`${titleLabel} (@${accountId})`}
      >
        <OsChromeSubject
          accountId={accountId}
          profileName={titleLabel}
          avatarUrl={avatarUrl}
          primaryLabel={titleLabel}
          showHandle={false}
          avatarSize="sm"
          unstyled
        />
      </Link>
      <p
        className="portfolio-writing-chrome-kicker"
        aria-hidden={countKnown ? undefined : true}
      >
        {countLabel}
      </p>
    </div>
  );
}
