import { expect, test, type Page, type Route } from '@playwright/test';
import {
  openAccountMenu,
  openWalletFromDock,
} from './helpers/account-customize';
import {
  extractPreparedAction,
  readE2eSignerCalls,
  seedE2eMockSigner,
} from './helpers/e2e-mock-signer';
import {
  dismissNextDevOverlay,
  E2E_CHROME_TIMEOUT_MS,
  gotoApp,
} from './helpers';

const OWNER = 'alice.testnet';
const DELEGATE = 'bob.testnet';
const PAGE_LIMIT = 50;

type GrantRow = {
  key: string;
  grantee: string | null;
  public_key: string | null;
  path: string;
  level: number;
  expires_at: string;
  byte_cap?: string | null;
  bytes_used?: string | null;
};

function json(data: unknown, status = 200) {
  return {
    status,
    contentType: 'application/json',
    body: JSON.stringify(data),
  };
}

function personalGrant(
  index: number,
  overrides: Partial<GrantRow> = {}
): GrantRow {
  return {
    key: `${OWNER}/permissions/delegate${index}.testnet/post/`,
    grantee: `delegate${index}.testnet`,
    public_key: null,
    path: `${OWNER}/post/`,
    level: 4,
    expires_at: '0',
    ...overrides,
  };
}

async function stubAccountExists(page: Page): Promise<void> {
  await page.route('**/api/account-exists**', async (route) => {
    await route.fulfill(json({ exists: true }));
  });
}

async function stubGrants(
  page: Page,
  handler: (url: URL) => { status?: number; body: unknown }
): Promise<void> {
  await page.route('**/api/onapi/data/grants**', async (route: Route) => {
    const url = new URL(route.request().url());
    const result = handler(url);
    await route.fulfill(json(result.body, result.status ?? 200));
  });
}

async function openDelegates(page: Page) {
  await openWalletFromDock(page);
  const accountMenu = await openAccountMenu(page);
  await expect(
    accountMenu.getByRole('button', { name: /Delegates/ })
  ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  await accountMenu.getByRole('button', { name: /Delegates/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Delegates' });
  await expect(sheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  return { accountMenu, sheet };
}

async function fillDelegateAccount(page: Page, account: string) {
  const sheet = page.getByRole('dialog', { name: 'Delegates' });
  await sheet.getByRole('button', { name: 'Add delegate' }).click();
  const field = sheet.getByLabel('Account');
  await field.fill(account);
  await expect(sheet.locator('.os-account-field.is-available')).toBeVisible({
    timeout: E2E_CHROME_TIMEOUT_MS,
  });
}

test.describe('account delegates sheet', () => {
  test.beforeEach(async ({ page }) => {
    await stubAccountExists(page);
  });

  test('opens Delegates from the account menu shortcut', async ({ page }) => {
    await seedE2eMockSigner(page, OWNER, { succeed: true });
    await stubGrants(page, () => ({ body: [] }));
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const shortcuts = page.getByRole('navigation', {
      name: 'Account shortcuts',
    });
    const labels = await shortcuts.getByRole('button').allTextContents();
    const devicesAt = labels.findIndex((label) => label.includes('Devices'));
    const delegatesAt = labels.findIndex((label) =>
      label.includes('Delegates')
    );
    expect(devicesAt).toBeGreaterThanOrEqual(0);
    expect(delegatesAt).toBe(devicesAt + 1);
    await expect(
      shortcuts.getByText('People who can post for you')
    ).toBeVisible();

    await shortcuts.getByRole('button', { name: /Delegates/ }).click();
    await expect(
      page.getByRole('dialog', { name: 'Delegates' })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(page.getByRole('dialog', { name: 'Account' })).toBeVisible();
  });

  test('lists personal grants, hides key and group paths, and pages', async ({
    page,
  }) => {
    await seedE2eMockSigner(page, OWNER, { succeed: true });
    const firstPage: GrantRow[] = [
      personalGrant(0, {
        key: `${OWNER}/permissions/${DELEGATE}/post/`,
        grantee: DELEGATE,
        expires_at: '1893456000000000000',
        byte_cap: '1000000',
        bytes_used: '12000',
      }),
      {
        key: `${OWNER}/key_permissions/ed25519:abc/post/`,
        grantee: null,
        public_key: 'ed25519:abc',
        path: `${OWNER}/post/`,
        level: 1,
        expires_at: '0',
      },
      personalGrant(1, {
        key: `${OWNER}/permissions/carol.testnet/groups/dao/content/`,
        grantee: 'carol.testnet',
        path: `${OWNER}/groups/dao/content/`,
      }),
      ...Array.from({ length: PAGE_LIMIT - 3 }, (_, index) =>
        personalGrant(index + 2)
      ),
    ];
    expect(firstPage).toHaveLength(PAGE_LIMIT);

    await stubGrants(page, (url) => {
      const fromKey = url.searchParams.get('fromKey');
      if (!fromKey) return { body: firstPage };
      return {
        body: [
          personalGrant(99, {
            key: `${OWNER}/permissions/erin.testnet/`,
            grantee: 'erin.testnet',
            path: OWNER,
            level: 1,
          }),
        ],
      };
    });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const { sheet } = await openDelegates(page);
    await expect(sheet.getByText(DELEGATE)).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(sheet.getByText('12 KB of 1 MB')).toBeVisible();
    await expect(sheet.getByText('No expiry').first()).toBeVisible();
    await expect(sheet.getByText('ed25519:abc')).toHaveCount(0);
    await expect(sheet.getByText('carol.testnet')).toHaveCount(0);
    await expect(sheet.getByText('erin.testnet')).toBeVisible();
    await expect(sheet.getByText('Whole account')).toBeVisible();
    await expect(sheet.getByText('Can add, edit, and delete')).toBeVisible();
  });

  test('shows the empty state when there are no personal grants', async ({
    page,
  }) => {
    await seedE2eMockSigner(page, OWNER, { succeed: true });
    await stubGrants(page, () => ({ body: [] }));
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const { sheet } = await openDelegates(page);
    await expect(sheet.getByText('No delegates yet.')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
  });

  test('shows a read error and retries after a 502', async ({ page }) => {
    await seedE2eMockSigner(page, OWNER, { succeed: true });
    let reads = 0;
    await stubGrants(page, () => {
      reads += 1;
      if (reads === 1) {
        return { status: 502, body: { error: 'Bad gateway' } };
      }
      return { body: [] };
    });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const { accountMenu, sheet } = await openDelegates(page);
    await expect(sheet.getByText("Delegates didn't load.")).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(accountMenu).toBeVisible();
    await sheet.getByRole('button', { name: 'Try again' }).click();
    await expect(sheet.getByText('No delegates yet.')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
  });

  test('adds a delegate with locked defaults', async ({ page }) => {
    await seedE2eMockSigner(page, OWNER, { succeed: true });
    await stubGrants(page, () => ({ body: [] }));
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    await openDelegates(page);
    await fillDelegateAccount(page, DELEGATE);
    const sheet = page.getByRole('dialog', { name: 'Delegates' });
    await expect(
      sheet.getByRole('button', { name: 'Can add new posts' })
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      sheet.getByRole('button', { name: 'Posts', exact: true })
    ).toHaveAttribute('aria-pressed', 'true');
    await sheet.getByRole('button', { name: 'Add delegate' }).click();

    await expect
      .poll(async () => (await readE2eSignerCalls(page)).length, {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);
    const call = (await readE2eSignerCalls(page))[0]!;
    expect(call.methodName).toBe('execute_admin');
    expect(call.deposit).toBe('1');
    const action = extractPreparedAction(call);
    expect(action).toMatchObject({
      type: 'set_permission',
      grantee: DELEGATE,
      path: 'post/',
      level: 4,
    });
    expect(action).not.toHaveProperty('expires_at');
    expect(action).not.toHaveProperty('byte_cap');
  });

  test('adds a delegate with custom role, scope, expiry, and storage', async ({
    page,
  }) => {
    const nowMs = 1_798_390_800_000;
    await page.addInitScript((fixedNow) => {
      Date.now = () => fixedNow;
    }, nowMs);
    await seedE2eMockSigner(page, OWNER, { succeed: true });
    await stubGrants(page, () => ({ body: [] }));
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    await openDelegates(page);
    await fillDelegateAccount(page, DELEGATE);
    const sheet = page.getByRole('dialog', { name: 'Delegates' });
    await expect(sheet.getByRole('button', { name: 'Limit storage' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: '100 KB' })).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Whole account' }).click();
    await expect(
      sheet.getByRole('button', { name: 'Can add anywhere' })
    ).toBeVisible();
    await expect(
      sheet.getByText(
        'Whole account covers all account data (profile, DMs, and posts), not just posts.'
      )
    ).toBeVisible();
    await sheet.getByRole('button', { name: 'Can add, edit, and delete' }).click();
    await sheet.getByRole('button', { name: '7 days' }).click();
    await sheet.getByRole('button', { name: 'Limit storage' }).click();
    await sheet.getByRole('button', { name: '100 KB' }).click();
    await sheet.getByRole('button', { name: 'Add delegate' }).click();

    await expect
      .poll(async () => (await readE2eSignerCalls(page)).length, {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);
    const call = (await readE2eSignerCalls(page))[0]!;
    expect(call.methodName).toBe('execute_admin');
    expect(call.deposit).toBe('1');
    const action = extractPreparedAction(call);
    expect(action).toMatchObject({
      type: 'set_permission',
      grantee: DELEGATE,
      path: OWNER,
      level: 1,
      byte_cap: '100000',
      expires_at: String((nowMs + 7 * 24 * 60 * 60 * 1000) * 1_000_000),
    });
  });

  test('rejects adding the owner as a delegate', async ({ page }) => {
    await seedE2eMockSigner(page, OWNER, { succeed: true });
    await stubGrants(page, () => ({ body: [] }));
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    await openDelegates(page);
    await fillDelegateAccount(page, OWNER);
    const sheet = page.getByRole('dialog', { name: 'Delegates' });
    await expect(
      sheet.getByText('You cannot add yourself as a delegate.')
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await sheet.getByRole('button', { name: 'Add delegate' }).click();
    expect(await readE2eSignerCalls(page)).toHaveLength(0);
  });

  test('keeps the add form after a wallet write error', async ({ page }) => {
    await seedE2eMockSigner(page, OWNER);
    await stubGrants(page, () => ({ body: [] }));
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    await openDelegates(page);
    await fillDelegateAccount(page, DELEGATE);
    const sheet = page.getByRole('dialog', { name: 'Delegates' });
    await sheet.getByRole('button', { name: 'Can add and edit' }).click();
    await sheet.getByRole('button', { name: 'Add delegate' }).click();
    await expect(sheet.getByRole('alert')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(sheet.getByRole('alert')).not.toContainText('{');
    await expect(sheet.getByLabel('Account')).toHaveValue(DELEGATE);
    await expect(
      sheet.getByRole('button', { name: 'Can add and edit' })
    ).toHaveAttribute('aria-pressed', 'true');
  });

  test('warns when the grant list hits the page cap', async ({ page }) => {
    await seedE2eMockSigner(page, OWNER, { succeed: true });
    await stubGrants(page, (url) => {
      const fromKey = url.searchParams.get('fromKey') ?? '';
      const start = fromKey
        ? Number(fromKey.replace('cap-', '')) + 1
        : 0;
      return {
        body: Array.from({ length: PAGE_LIMIT }, (_, index) => ({
          key: `cap-${start + index}`,
          grantee: null,
          public_key: `ed25519:cap${start + index}`,
          path: `${OWNER}/post/`,
          level: 1,
          expires_at: '0',
        })),
      };
    });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const { sheet } = await openDelegates(page);
    await expect(
      sheet.getByRole('status').filter({
        hasText: 'Some grants may be missing. This list stopped early.',
      })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  });

  test('revokes a delegate only after confirm', async ({ page }) => {
    await seedE2eMockSigner(page, OWNER, { succeed: true });
    let revoked = false;
    await stubGrants(page, () => ({
      body: revoked
        ? [
            personalGrant(1, {
              key: `${OWNER}/permissions/${DELEGATE}/`,
              grantee: DELEGATE,
              path: OWNER,
              level: 1,
            }),
          ]
        : [
            personalGrant(0, {
              key: `${OWNER}/permissions/${DELEGATE}/post/`,
              grantee: DELEGATE,
            }),
            personalGrant(1, {
              key: `${OWNER}/permissions/${DELEGATE}/`,
              grantee: DELEGATE,
              path: OWNER,
              level: 1,
            }),
          ],
    }));
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);

    const { sheet } = await openDelegates(page);
    await sheet.getByRole('button', { name: new RegExp(`${DELEGATE}[\\s\\S]*Posts`) }).click();
    await expect(sheet.getByRole('button', { name: 'Revoke' })).toBeVisible();
    await expect(
      sheet.getByText(`This removes Posts (post/) for ${DELEGATE}.`)
    ).toBeVisible();
    await expect(
      sheet.getByText('Their other active grant(s) will remain active.')
    ).toBeVisible();
    expect(await readE2eSignerCalls(page)).toHaveLength(0);
    revoked = true;
    await sheet.getByRole('button', { name: 'Revoke' }).click();
    await expect
      .poll(async () => (await readE2eSignerCalls(page)).length, {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);
    const call = (await readE2eSignerCalls(page))[0]!;
    expect(call.methodName).toBe('execute_admin');
    expect(call.deposit).toBe('1');
    const action = extractPreparedAction(call);
    expect(action).toMatchObject({
      type: 'set_permission',
      grantee: DELEGATE,
      path: `${OWNER}/post/`,
      level: 0,
    });
    await expect(sheet.getByText('Whole account')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(sheet.getByText('Can add, edit, and delete')).toBeVisible();
  });
});
