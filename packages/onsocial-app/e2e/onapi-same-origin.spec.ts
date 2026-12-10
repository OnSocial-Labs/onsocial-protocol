import { expect, test } from '@playwright/test';

const CROSS_ORIGIN = 'Cross-origin OnAPI proxy requests are not allowed';
const PROXY = '/api/onapi/intents/near-usd';

test('a script request with no browser site headers is rejected', async ({
  request,
}) => {
  const response = await request.get(PROXY);
  expect(response.status()).toBe(403);
  expect(await response.json()).toEqual({ error: CROSS_ORIGIN });
});

test('Playwright request fixture sends same-origin fetch metadata', async ({
  request,
}) => {
  const response = await request.get(PROXY, {
    headers: { 'sec-fetch-site': 'same-origin' },
  });
  expect(await response.text()).not.toContain(CROSS_ORIGIN);
});

test('a same-app Referer is enough when fetch metadata is absent', async ({
  request,
  baseURL,
}) => {
  const response = await request.get(PROXY, {
    headers: { referer: `${baseURL}/` },
  });
  expect(await response.text()).not.toContain(CROSS_ORIGIN);
});

test('opening the proxy in the address bar is rejected', async ({ page }) => {
  const response = await page.goto(PROXY);
  expect(response?.status()).toBe(403);
  expect(await response?.json()).toEqual({ error: CROSS_ORIGIN });
});

test('a browser fetch on this origin may omit Origin', async ({ page }) => {
  await page.goto('/');
  const body = await page.evaluate(async (path) => {
    const response = await fetch(path, { credentials: 'same-origin' });
    return response.text();
  }, PROXY);
  expect(body).not.toContain(CROSS_ORIGIN);
});
