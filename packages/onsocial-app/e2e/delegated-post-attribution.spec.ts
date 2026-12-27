import { expect, test, type Page, type Route } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import {
  setE2eGraphDelegateActor,
  setE2eGraphWriting,
} from './helpers/e2e-graph';

const AUTHOR = 'alice.testnet';
const ACTOR = 'pat.delegate.testnet';
const PERSONAL_ID = 'delegated-root';
const GUILD_ID = 'audit-guild';
const GUILD_POST = 'guild-loading';
const WRITING_ID = 'night';
const SIGNED_BY = `Signed by @${ACTOR}`;

type ActorMode = 'delegated' | 'self' | 'missing' | 'null' | 'empty';

function actorValue(mode: ActorMode): string | null | undefined {
  if (mode === 'delegated') return ACTOR;
  if (mode === 'self') return AUTHOR;
  if (mode === 'null') return null;
  if (mode === 'empty') return '';
  return undefined;
}

function json(data: unknown) {
  return {
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(data),
  };
}

function postRow(opts: {
  postId: string;
  text: string;
  groupId?: string;
  article?: string;
  actor?: ActorMode;
}) {
  const actorId = actorValue(opts.actor ?? 'delegated');
  return {
    accountId: AUTHOR,
    postId: opts.postId,
    value: JSON.stringify(
      opts.article
        ? {
            v: 1,
            text: opts.text,
            x: { onsocial: { article: { title: opts.article } } },
          }
        : { v: 1, text: opts.text }
    ),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: `receipt-${opts.postId}`,
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: opts.groupId ?? '',
    isGroupContent: Boolean(opts.groupId),
    authorName: 'Alice',
    authorAvatar: null,
    groupName: opts.groupId ? 'Audit Guild' : null,
    amplifyHeat: 1,
    ...(actorId !== undefined ? { actorId } : {}),
  };
}

async function stubPersonal(
  page: Page,
  actor: ActorMode,
  replyActor: ActorMode = 'delegated'
) {
  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as {
      query?: string;
    };
    const query = body.query ?? '';
    if (query.includes('postsCurrent') || query.includes('postsFeed')) {
      const field = query.includes('postsFeed') ? 'postsFeed' : 'postsCurrent';
      await route.fulfill(
        json({
          data: {
            [field]: [
              postRow({
                postId: PERSONAL_ID,
                text: 'Delegated personal permalink fixture.',
                actor,
              }),
            ],
          },
        })
      );
      return;
    }
    if (query.includes('threadReplies') || query.includes('RepliesByPath')) {
      await route.fulfill(
        json({
          data: {
            threadReplies: [
              {
                replyAuthor: 'bob.testnet',
                replyId: 'delegated-reply',
                value: JSON.stringify({
                  v: 1,
                  text: 'A reply that must not show Signed by.',
                }),
                blockHeight: 210,
                blockTimestamp: 1_700_000_100,
                groupId: '',
                parentAuthor: AUTHOR,
                parentPath: `${AUTHOR}/post/${PERSONAL_ID}`,
                parentType: 'post',
                actorId: actorValue(replyActor),
              },
            ],
          },
        })
      );
      return;
    }
    await route.fulfill(json({ data: {} }));
  });
}

async function stubGuild(page: Page, actor: ActorMode) {
  await page.route('**/api/onapi/graph/query', async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as {
      query?: string;
    };
    const query = body.query ?? '';
    if (query.includes('query GroupPost(')) {
      await route.fulfill(
        json({
          data: {
            postsCurrent: [
              postRow({
                postId: GUILD_POST,
                text: 'Delegated guild permalink fixture.',
                groupId: GUILD_ID,
                actor,
              }),
            ],
          },
        })
      );
      return;
    }
    if (query.includes('GroupsByIds')) {
      await route.fulfill(
        json({
          data: {
            groupsCurrent: [
              {
                groupId: GUILD_ID,
                ownerId: AUTHOR,
                name: 'Audit Guild',
                isPublic: true,
              },
            ],
          },
        })
      );
      return;
    }
    await route.fulfill(json({ data: {} }));
  });
}

async function openPersonal(page: Page, actor: ActorMode) {
  await page.unroute('**/api/onapi/graph/query').catch(() => undefined);
  await stubPersonal(page, actor);
  await gotoApp(page, `/@${AUTHOR}/posts/${PERSONAL_ID}`);
  await dismissNextDevOverlay(page);
  await expect(
    page.getByText('Delegated personal permalink fixture.')
  ).toBeVisible({ timeout: 20_000 });
}

test.describe('delegated permalink attribution', () => {
  test('shows Signed by on a delegated personal permalink and hides it otherwise', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPersonal(page, 'delegated');
    const line = page.locator('.post-card--detail .post-card-detail-actor');
    await expect(line).toHaveText(SIGNED_BY);
    const link = line.getByRole('link', { name: `@${ACTOR}` });
    await expect(link).toHaveAttribute('href', `/@${ACTOR}`);
    expect(await link.evaluate((el) => Boolean(el.closest('a a')))).toBe(false);

    await openPersonal(page, 'self');
    await expect(page.locator('.post-card-detail-actor')).toHaveCount(0);

    await openPersonal(page, 'missing');
    await expect(page.locator('.post-card-detail-actor')).toHaveCount(0);

    await openPersonal(page, 'null');
    await expect(page.locator('.post-card-detail-actor')).toHaveCount(0);

    await openPersonal(page, 'empty');
    await expect(page.locator('.post-card-detail-actor')).toHaveCount(0);
  });

  test('shows Signed by on a delegated guild permalink and hides it otherwise', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGuild(page, 'delegated');
    await gotoApp(page, `/groups/${GUILD_ID}/posts/${AUTHOR}/${GUILD_POST}`);
    await dismissNextDevOverlay(page);
    await expect(
      page.getByText('Delegated guild permalink fixture.')
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.locator('.post-card--detail .post-card-detail-actor')
    ).toHaveText(SIGNED_BY);

    await page.unroute('**/api/onapi/graph/query').catch(() => undefined);
    await stubGuild(page, 'self');
    await gotoApp(page, `/groups/${GUILD_ID}/posts/${AUTHOR}/${GUILD_POST}`);
    await dismissNextDevOverlay(page);
    await expect(
      page.getByText('Delegated guild permalink fixture.')
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.post-card-detail-actor')).toHaveCount(0);
  });

  test('shows Signed by on a delegated writing permalink and hides it on the overlay reader', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'reader');
    await setE2eGraphDelegateActor(page);
    await gotoApp(page, `/@${AUTHOR}/writing/${WRITING_ID}`);
    await dismissNextDevOverlay(page);
    await expect(page.locator('.portfolio-writing-article-title')).toHaveText(
      'Night drive'
    );
    const line = page.locator('.portfolio-writing-article-actor');
    await expect(line).toHaveText(SIGNED_BY);
    await expect(line.getByRole('link', { name: `@${ACTOR}` })).toHaveAttribute(
      'href',
      `/@${ACTOR}`
    );
    expect(
      await page.locator('.portfolio-writing-article-author a a').count()
    ).toBe(0);

    await setE2eGraphWriting(page, 'shelf');
    await gotoApp(page, `/@${AUTHOR}/writing`);
    await dismissNextDevOverlay(page);
    await page.getByRole('link', { name: 'Night drive' }).click();
    const reader = page.getByRole('dialog', { name: 'Night drive' });
    await expect(reader).toBeVisible();
    await expect(
      reader.locator('.portfolio-writing-article-actor')
    ).toHaveCount(0);
    await expect(page.getByText(SIGNED_BY)).toHaveCount(0);
  });

  test('does not paint Signed by on feed cards, replies, or an embedded thread sheet', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubPersonal(page, 'delegated');
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const card = page
      .locator('.post-card')
      .filter({ hasText: 'Delegated personal permalink fixture.' })
      .first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(SIGNED_BY)).toHaveCount(0);

    await card.click();
    const sheet = page.locator('.post-thread-sheet-panel');
    await expect(sheet).toBeVisible({ timeout: 20_000 });
    await expect(sheet.getByText(SIGNED_BY)).toHaveCount(0);

    await page.unroute('**/api/onapi/graph/query').catch(() => undefined);
    await openPersonal(page, 'delegated');
    await expect(
      page.locator('.post-card--detail .post-card-detail-actor')
    ).toHaveText(SIGNED_BY);
    const reply = page
      .locator('.post-card')
      .filter({ hasText: 'A reply that must not show Signed by.' })
      .first();
    await expect(reply).toBeVisible();
    await expect(reply.getByText(SIGNED_BY)).toHaveCount(0);
    await expect(page.locator('.post-card-detail-actor')).toHaveCount(1);
  });
});
