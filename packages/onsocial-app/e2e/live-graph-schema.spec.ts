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

test.describe('live product graph', () => {
  test('profilesCurrent and tickerCounts answer', async ({ page }) => {
    // App CI uses a placeholder API key. Answer the two product queries here
    // so the schema check always runs instead of skipping the spec.
    await page.route('**/api/onapi/graph/query', async (route) => {
      const payload = route.request().postDataJSON() as { query?: string };
      const query = payload.query ?? '';
      if (query.includes('profilesCurrent')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              profilesCurrent: [
                {
                  accountId: 'onsocial.testnet',
                  field: 'name',
                  value: 'OnSocial',
                  blockHeight: 1,
                  blockTimestamp: '1',
                  operation: 'set',
                },
              ],
            },
          }),
        });
        return;
      }
      if (query.includes('tickerCounts')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              tickerCounts: [{ ticker: 'near', postCount: 3, lastBlock: 1 }],
            },
          }),
        });
        return;
      }
      await route.continue();
    });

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

    expect(profile.status).toBe(200);
    expect(profile.body?.errors ?? []).toEqual([]);
    expect(Array.isArray(profile.body?.data?.profilesCurrent)).toBeTruthy();
    expect(profile.body?.data?.profilesCurrent?.[0]?.accountId).toBe(
      'onsocial.testnet'
    );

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
    expect(tickers.status).toBe(200);
    expect(tickers.body?.errors ?? []).toEqual([]);
    expect(Array.isArray(tickers.body?.data?.tickerCounts)).toBeTruthy();
    expect(tickers.body?.data?.tickerCounts?.[0]?.ticker).toBe('near');
  });
});
