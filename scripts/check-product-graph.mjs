#!/usr/bin/env node
/**
 * Live product-graph check. profilesCurrent and tickerCounts must answer
 * the same queries the app uses for profile names and Discover Tickers.
 *
 * Usage:
 *   node scripts/check-product-graph.mjs
 *   GRAPH_QUERY_URL=http://127.0.0.1:3060/api/onapi/graph/query node scripts/check-product-graph.mjs
 */
const url =
  process.env.GRAPH_QUERY_URL ??
  'http://127.0.0.1:3060/api/onapi/graph/query';

const PROFILE_QUERY = `query Profile($id: String!) {
  profilesCurrent(where: {accountId: {_eq: $id}}) {
    accountId field value
  }
}`;

const TICKER_QUERY = `query TrendingTickers($limit: Int!) {
  tickerCounts(orderBy: [{postCount: DESC}], limit: $limit) {
    ticker postCount lastBlock
  }
}`;

async function post(query, variables) {
  const origin = new URL(url).origin;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      referer: `${origin}/`,
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

const profile = await post(PROFILE_QUERY, { id: 'onsocial.testnet' });
if (profile.body?.errors?.length) {
  fail(
    `profilesCurrent failed: ${profile.body.errors.map((e) => e.message).join('; ')}`
  );
}
if (!Array.isArray(profile.body?.data?.profilesCurrent)) {
  fail(
    `profilesCurrent did not answer (HTTP ${profile.status}): ${JSON.stringify(profile.body)}`
  );
}

const tickers = await post(TICKER_QUERY, { limit: 3 });
if (tickers.body?.errors?.length) {
  fail(
    `tickerCounts failed: ${tickers.body.errors.map((e) => e.message).join('; ')}`
  );
}
if (!Array.isArray(tickers.body?.data?.tickerCounts)) {
  fail(
    `tickerCounts did not answer (HTTP ${tickers.status}): ${JSON.stringify(tickers.body)}`
  );
}

console.log(
  `Product graph OK: profilesCurrent=${profile.body.data.profilesCurrent.length} tickerCounts=${tickers.body.data.tickerCounts.length}`
);
