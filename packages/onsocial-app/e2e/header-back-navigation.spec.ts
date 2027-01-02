import { expect, test, type Page, type Route } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';

const AUTHOR = 'alice.testnet';
const PERSONAL_ID = 'delegated-root';
const GUILD_ID = 'audit-guild';
const GUILD_POST = 'guild-loading';
const PERSONAL_TEXT = 'Delegated personal permalink fixture.';
const GUILD_TEXT = 'Delegated guild permalink fixture.';
const PERSONAL_PATH = `/@${AUTHOR}/posts/${PERSONAL_ID}`;
const GUILD_PATH = `/groups/${GUILD_ID}/posts/${AUTHOR}/${GUILD_POST}`;
const GUILD_PARENT = `/groups/${GUILD_ID}`;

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
}) {
  return {
    accountId: AUTHOR,
    postId: opts.postId,
    value: JSON.stringify({ v: 1, text: opts.text }),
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
  };
}

async function stubPersonal(page: Page) {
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
                text: PERSONAL_TEXT,
              }),
            ],
          },
        })
      );
      return;
    }
    if (query.includes('threadReplies') || query.includes('RepliesByPath')) {
      await route.fulfill(json({ data: { threadReplies: [] } }));
      return;
    }
    await route.fulfill(json({ data: {} }));
  });
}

async function stubGuild(page: Page) {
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
                text: GUILD_TEXT,
                groupId: GUILD_ID,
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

async function expectOneVisibleBack(page: Page) {
  const backs = page.getByRole('button', { name: 'Back', exact: true });
  await expect(backs).toHaveCount(1);
  await expect(backs).toBeVisible();
}

/** Path tracker sits in Suspense, so the trail can lag the hydrated chrome. */
async function waitForTrail(page: Page, href: string) {
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem('onsocial.os.in-app-trail'))
    )
    .toContain(href);
}

async function expectMessagesInbox(page: Page) {
  await expect(page).toHaveURL(/\/messages(?:\?|$)/);
  await expect(page.locator('.messages-panel')).toBeVisible();
  await expect(page.getByText('Connect to read your messages.')).toBeVisible();
  await expectOneVisibleBack(page);
}

async function expectDiscover(page: Page) {
  await expect(page).toHaveURL(/\/discover(?:\?|$)/);
  await expect(page.getByRole('heading', { name: 'Discover' })).toBeVisible();
}

async function openPersonalFromMessages(page: Page) {
  await stubPersonal(page);
  await gotoApp(page, '/discover');
  await dismissNextDevOverlay(page);
  await expectDiscover(page);
  await waitForTrail(page, '/discover');
  await gotoApp(page, '/messages');
  await dismissNextDevOverlay(page);
  await expectMessagesInbox(page);
  await waitForTrail(page, '/messages');
  await gotoApp(page, PERSONAL_PATH);
  await dismissNextDevOverlay(page);
  await expect(page.getByText(PERSONAL_TEXT)).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(new RegExp(`${PERSONAL_PATH}$`));
  await expectOneVisibleBack(page);
  await waitForTrail(page, PERSONAL_PATH);
}

test.describe('header Back on a standalone post', () => {
  test('header Back on a post page returns to the screen that opened it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPersonalFromMessages(page);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expectMessagesInbox(page);
    await waitForTrail(page, '/messages');

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expectDiscover(page);
    await expectOneVisibleBack(page);
  });

  test('system Back from the same post returns to the same opener', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPersonalFromMessages(page);

    await page.goBack();
    await expectMessagesInbox(page);
    await waitForTrail(page, '/messages');

    await page.goBack();
    await expectDiscover(page);
    await expectOneVisibleBack(page);
  });

  test('guild post header Back returns to the opener', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGuild(page);
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expectMessagesInbox(page);
    await waitForTrail(page, '/messages');
    await gotoApp(page, GUILD_PATH);
    await dismissNextDevOverlay(page);
    await expect(page.getByText(GUILD_TEXT)).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(new RegExp(`${GUILD_PATH}$`));
    await expectOneVisibleBack(page);
    await waitForTrail(page, GUILD_PATH);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expectMessagesInbox(page);
  });

  test('cold personal post header Back opens the parent', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubPersonal(page);
    await gotoApp(page, PERSONAL_PATH);
    await dismissNextDevOverlay(page);
    await expect(page.getByText(PERSONAL_TEXT)).toBeVisible({ timeout: 20_000 });
    await expectOneVisibleBack(page);
    await waitForTrail(page, PERSONAL_PATH);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/home\/?$/);
    await expect(page.locator('.home-feed-block, .home-feed').first()).toBeVisible({
      timeout: 20_000,
    });
  });

  test('cold guild post header Back opens the parent', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubGuild(page);
    await gotoApp(page, GUILD_PATH);
    await dismissNextDevOverlay(page);
    await expect(page.getByText(GUILD_TEXT)).toBeVisible({ timeout: 20_000 });
    await expectOneVisibleBack(page);
    await waitForTrail(page, GUILD_PATH);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${GUILD_PARENT}/?$`));
    await expect(
      page.getByRole('heading', { name: 'Guild audit-guild' }).first()
    ).toBeVisible({ timeout: 20_000 });
  });
});
