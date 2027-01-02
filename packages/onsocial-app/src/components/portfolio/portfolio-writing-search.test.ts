import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const chrome = readFileSync(join(here, 'portfolio-writing-chrome.tsx'), 'utf8');
const panel = readFileSync(join(here, 'portfolio-writing-panel.tsx'), 'utf8');
const list = readFileSync(join(here, 'portfolio-writing-list.tsx'), 'utf8');
const opening = readFileSync(join(here, 'writing-shelf-opening.tsx'), 'utf8');
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');
const navSearch = readFileSync(
  join(here, '../../../../onsocial-ui/src/os-app-chrome-nav-search.tsx'),
  'utf8'
);
const searchField = readFileSync(
  join(here, '../../../../onsocial-ui/src/search-field.tsx'),
  'utf8'
);

describe('Writing shelf search', () => {
  it('uses the shared heading search, not a hand-rolled type=search field', () => {
    expect(chrome).toContain('OsAppChromeNavSearch');
    expect(chrome).toContain('PROFILE_SEARCH_MAX_QUERY_LENGTH');
    expect(chrome).toContain('placeholder="Search writing"');
    expect(chrome).not.toContain('type="search"');
    expect(panel).toContain('WritingSearchHeading');
    expect(panel).toContain('query={query}');
    expect(panel).toContain('onQueryChange={search.setDraft}');
    expect(panel).not.toContain('type="search"');
    expect(navSearch).toContain('<SearchField');
    expect(navSearch).not.toContain('type="search"');
    expect(searchField).toContain('type="text"');
    expect(searchField).toContain('inputMode="search"');
    expect(searchField).not.toContain('type="search"');
    expect(globalsCss).not.toContain('.portfolio-writing-search {');
    expect(globalsCss).not.toContain('.portfolio-writing-search-input');
  });

  it('keeps typing live and defers the article-card filter', () => {
    expect(panel).toContain('useSearchDraft');
    expect(panel).toContain('resolveWritingListQuery');
    expect(panel).toContain('resolveWritingShelfCount');
    expect(panel).toContain('query={listQuery}');
    expect(panel).toContain('articleCount={shelfCount}');
    expect(list).toContain('memo(function PortfolioWritingList');
  });

  it('opens from the reader with the shelf list, not a second card tree', () => {
    expect(opening).toContain('<PortfolioWritingList');
    expect(opening).toContain('<PortfolioWritingPending');
    expect(opening).toContain('filterDeletedPersonalPosts(warm.articles)');
    expect(opening).toContain('usePersonalPostDeleteEpoch()');
    expect(opening).toContain(
      'articleCount={articles ? articles.length : null}'
    );
    expect(opening).toContain('articles={articles}');
    expect(opening).not.toContain('portfolio-writing-card');
    expect(opening).not.toContain('parseArticleSnapshot');
    expect(list).toContain('WritingShelfFrame');
    expect(list).toContain('portfolio-writing portfolio-writing--list');
  });

  it('windows the shelf list and matches pending to card geometry', () => {
    expect(list).toContain('useFeedWindow');
    expect(list).toContain('portfolio-writing-pending-card');
    expect(list).toContain('portfolio-writing-pending-cover');
    expect(list).not.toContain('portfolio-writing-pending-row');
  });
});
