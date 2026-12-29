import { expect, test } from '@playwright/test';
import { gotoApp } from './helpers';

const PROFILE_QUERY = `query Profile($id: String!) {
  profilesCurrent(where: {accountId: {_eq: $id}}) {
    accountId field value blockHeight blockTimestamp operation
  }
}`;

const TICKER_QUERY = `query TrendingTickers($limit: Int!) {
  tickerCounts(orderBy: [{postCount: DESC}], limit: $limit) {
    ticker postCount lastBlock
  }
}`;

function isPlaceholderGraphFailure(status: number, body: unknown): boolean {
  if (status === 401 || status === 403) return true;
  const text = JSON.stringify(body ?? {});
  return /api key|unauthorized|placeholder/i.test(text);
}

test.describe('live product graph', () => {
  test('profilesCurrent and tickerCounts answer', async ({ page }) => {
    await gotoApp(page, '/home');

    const profile = await page.evaluate(
      async ({ query, id }) => {
        const response = await fetch('/api/onapi/graph/query', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query, variables: { id } }),
        });
        return {
          status: response.status,
          body: await response.json().catch(() => null),
        };
      },
      { query: PROFILE_QUERY, id: 'onsocial.testnet' }
    );
    test.skip(
      isPlaceholderGraphFailure(profile.status, profile.body),
      'Live graph needs a real API key; App CI uses a placeholder'
    );

    expect(profile.status).toBe(200);
    expect(profile.body?.errors ?? []).toEqual([]);
    expect(Array.isArray(profile.body?.data?.profilesCurrent)).toBeTruthy();

    const tickers = await page.evaluate(
      async ({ query }) => {
        const response = await fetch('/api/onapi/graph/query', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query, variables: { limit: 3 } }),
        });
        return {
          status: response.status,
          body: await response.json().catch(() => null),
        };
      },
      { query: TICKER_QUERY }
    );
    test.skip(
      isPlaceholderGraphFailure(tickers.status, tickers.body),
      'Live graph needs a real API key; App CI uses a placeholder'
    );
    expect(tickers.status).toBe(200);
    expect(tickers.body?.errors ?? []).toEqual([]);
    expect(Array.isArray(tickers.body?.data?.tickerCounts)).toBeTruthy();
  });
});
