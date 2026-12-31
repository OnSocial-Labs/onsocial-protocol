import { expect, test, type Route } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

type GraphBody = {
  query?: string;
};

function postRow(
  accountId: string,
  postId: string,
  value: unknown,
  extra: Record<string, unknown> = {}
) {
  return {
    accountId,
    postId,
    value: typeof value === 'string' ? value : JSON.stringify(value),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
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
    authorName: accountId,
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
    ...extra,
  };
}

function graphField(
  query: string
): 'feedPulse' | 'postsFeed' | 'postsCurrent' | null {
  if (query.includes('feedPulse')) return 'feedPulse';
  if (query.includes('postsFeed')) return 'postsFeed';
  if (query.includes('postsCurrent')) return 'postsCurrent';
  return null;
}

const QUOTED = {
  drop: postRow('bob.near', 'drop-1', {
    v: 1,
    text: 'Check this out',
    x: {
      onsocial: {
        drop: {
          collectionId: 'drop.near',
          title: 'Album',
          mediumKind: 'audio',
        },
      },
    },
  }),
  article: postRow('bob.near', 'article-1', {
    v: 1,
    text: 'Life is quiet and long.',
    x: { onsocial: { article: { title: 'A Quiet Miracle' } } },
  }),
  poll: postRow('bob.near', 'poll-1', {
    v: 1,
    text: 'Favorite color?',
    embeds: [
      { kind: 'poll', question: 'Favorite color?', options: ['Red', 'Blue'] },
    ],
  }),
  link: postRow('bob.near', 'link-1', {
    v: 1,
    text: 'Jump in at 8:01 https://meet.google.com/yke-hftp-yci',
  }),
};

const QUOTES = [
  postRow(
    'alice.near',
    'quote-drop',
    { v: 1, text: 'Hello drop' },
    {
      refPath: 'bob.near/post/drop-1',
      refAuthor: 'bob.near',
      refType: 'quote',
    }
  ),
  postRow(
    'alice.near',
    'quote-article',
    { v: 1, text: 'Hello article' },
    {
      refPath: 'bob.near/post/article-1',
      refAuthor: 'bob.near',
      refType: 'quote',
    }
  ),
  postRow(
    'alice.near',
    'quote-poll',
    { v: 1, text: 'Hello poll' },
    {
      refPath: 'bob.near/post/poll-1',
      refAuthor: 'bob.near',
      refType: 'quote',
    }
  ),
  postRow(
    'alice.near',
    'quote-link',
    { v: 1, text: 'Hello link' },
    {
      refPath: 'bob.near/post/link-1',
      refAuthor: 'bob.near',
      refType: 'quote',
    }
  ),
];

test.describe('Quote attachments', () => {
  test('keeps the quoted drop, article, poll, and link on the feed quote', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/onapi/graph/query', async (route: Route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
      const query = body.query ?? '';
      if (
        query.includes('ProfileStatsBatch') ||
        query.includes('profileSearch')
      ) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: {} }),
        });
        return;
      }
      const field = graphField(query);
      if (!field) {
        await route.continue();
        return;
      }
      const rows = field === 'postsCurrent' ? Object.values(QUOTED) : QUOTES;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { [field]: rows } }),
      });
    });
    await page.route('**/api/link-preview?**', async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          url: 'https://meet.google.com/yke-hftp-yci',
          host: 'meet.google.com',
          title: 'Community room',
          description: 'Tuesdays and Thursdays',
          image: null,
        }),
      });
    });

    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const dropQuote = page
      .locator('.post-card')
      .filter({ hasText: 'Hello drop' })
      .locator('.post-card-quote-inset');
    await expect(dropQuote.locator('.post-card-quote-jacket')).toBeVisible();
    await expect(dropQuote).toContainText('Check this out');

    const articleQuote = page
      .locator('.post-card')
      .filter({ hasText: 'Hello article' })
      .locator('.post-card-quote-inset');
    await expect(articleQuote).toContainText('A Quiet Miracle');
    await expect(
      articleQuote.locator('.post-card-quote-jacket, .post-card-article-cover')
    ).toBeVisible();

    const pollQuote = page
      .locator('.post-card')
      .filter({ hasText: 'Hello poll' })
      .locator('.post-card-quote-inset');
    await expect(pollQuote.locator('.post-poll-embed')).toBeVisible();
    await expect(pollQuote).toContainText('Red');
    await expect(pollQuote).toContainText('Blue');

    const linkQuote = page
      .locator('.post-card')
      .filter({ hasText: 'Hello link' })
      .locator('.post-card-quote-inset');
    await expect(linkQuote.locator('.post-card-link-seat')).toBeVisible();
    await expect(linkQuote).toContainText('Community room');
    await expect(linkQuote).not.toContainText('meet.google.com/yke-hftp-yci');
  });
});
