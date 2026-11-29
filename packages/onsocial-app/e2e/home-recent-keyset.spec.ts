import { expect, test, type Page, type Route } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

/**
 * Recent load-more must POST a keyset page that Hasura can parse.
 * CI sets E2E_GRAPH_STUBS=1 and has no live graph. A cookie stub or a
 * blanket 200 would hide the broken `where`, so this route returns 400
 * only when the body still has that where.
 */

const PAGE_SIZE = 24;

type GraphVariables = {
  beforeBlockHeight?: number;
  beforePostKey?: string;
};

type GraphBody = {
  query?: string;
  variables?: GraphVariables;
};

type KeysetHit = {
  url: string;
  method: string;
  status: number;
  beforeBlockHeight: number;
  beforePostKey: string;
};

function feedRow(pageLabel: 'one' | 'two', index: number) {
  const postId = `${pageLabel}-${String(index).padStart(2, '0')}`;
  const blockHeight = (pageLabel === 'one' ? 2400 : 1200) - index;
  return {
    accountId: 'alice.near',
    postId,
    value: JSON.stringify({
      v: 1,
      text: `Recent ${pageLabel} ${postId}`,
    }),
    blockHeight,
    blockTimestamp: 1_700_000_000 + blockHeight,
    receiptId: `receipt-${postId}`,
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: 'Alice',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

const PAGE_ONE = Array.from({ length: PAGE_SIZE }, (_, index) =>
  feedRow('one', index)
);
const PAGE_TWO = Array.from({ length: PAGE_SIZE }, (_, index) =>
  feedRow('two', index)
);

function graphField(query: string): 'postsFeed' | 'postsCurrent' | null {
  if (query.includes('postsFeed')) return 'postsFeed';
  if (query.includes('postsCurrent')) return 'postsCurrent';
  return null;
}

/** `where: {{_or` or `where: {accountId: …, {_or` — the live parse error. */
function hasInvalidKeysetWhere(query: string): boolean {
  if (/where:\s*\{\s*\{/.test(query)) return true;
  return /where:\s*\{(?!_and\b)[\s\S]*?\{_or:/.test(query);
}

function isRecentChrono(query: string): boolean {
  return (
    query.includes('blockHeight: DESC') &&
    !query.includes('amplifyHeat: DESC') &&
    !query.includes('feedHot')
  );
}

function isRecentKeyset(body: GraphBody): boolean {
  const beforeBlockHeight = body.variables?.beforeBlockHeight;
  const beforePostKey = body.variables?.beforePostKey;
  return (
    typeof beforeBlockHeight === 'number' &&
    beforeBlockHeight > 0 &&
    typeof beforePostKey === 'string' &&
    beforePostKey.length > 0 &&
    isRecentChrono(body.query ?? '')
  );
}

function scrollFeedToBottom(page: Page) {
  return page.locator('.os-app-screen-body').evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
}

test.describe('Home Recent keyset load-more', () => {
  test.describe.configure({ retries: 0 });

  test('loads a second Recent page from a keyset query Hasura accepts', async ({
    page,
  }) => {
    const keysetHits: KeysetHit[] = [];
    let recentFirstPages = 0;

    await page.route('**/api/onapi/graph/query', async (route: Route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
      const query = body.query ?? '';
      const field = graphField(query);
      const keyset = isRecentKeyset(body);
      const invalid = hasInvalidKeysetWhere(query);

      if (keyset) {
        const status = invalid ? 400 : 200;
        keysetHits.push({
          url: route.request().url(),
          method: route.request().method(),
          status,
          beforeBlockHeight: body.variables?.beforeBlockHeight ?? 0,
          beforePostKey: body.variables?.beforePostKey ?? '',
        });
        if (invalid) {
          await route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({
              errors: [{ message: 'Expected Name, found `{`' }],
            }),
          });
          return;
        }
      }

      if (!field) {
        await route.continue();
        return;
      }

      if (isRecentChrono(query) && !keyset) recentFirstPages += 1;

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { [field]: keyset ? PAGE_TWO : PAGE_ONE },
        }),
      });
    });

    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const recent = page.getByRole('button', { name: 'Recent' });
    await expect(recent).toBeVisible();
    await recent.click();
    await expect(recent).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => recentFirstPages).toBeGreaterThan(0);

    const feed = page.locator('.home-feed-list');
    await expect(feed).toContainText('Recent one one-00');
    await expect(page.getByText('Recent one one-00')).toBeVisible();

    await scrollFeedToBottom(page);
    await scrollFeedToBottom(page);
    await expect
      .poll(() => keysetHits.length, { timeout: 15_000 })
      .toBeGreaterThan(0);

    expect(new URL(page.url()).pathname).toBe('/home');
    for (const hit of keysetHits) {
      expect(hit.method).toBe('POST');
      expect(hit.url).toContain('/api/onapi/graph/query');
      expect(hit.status).not.toBe(400);
      expect(hit.beforeBlockHeight).toBeGreaterThan(0);
      expect(hit.beforePostKey.length).toBeGreaterThan(0);
    }
    await scrollFeedToBottom(page);
    const pageTwo = page.getByText(/^Recent two two-/);
    await expect(pageTwo.first()).toBeVisible({ timeout: 15_000 });
    await expect(feed).toContainText('Recent two two-');
  });
});
