import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test';
import {
  accountPublicKey,
  buildDmDeviceRecord,
  bytesToBase64,
  canonicalAcctMessage,
  dmAcctRecipient,
  dmConversationId,
  generateDmDevice,
  sealDmMessage,
  signNep413,
  type DmDeviceKeys,
  type DmDeviceRecord,
  type DmMailboxMessage,
} from '../../onsocial-sdk/dist/modules/dm/index.js';
import { e2eAccessKeyPermission } from './helpers/e2e-social-session';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import { seedE2eWallet } from './helpers/collection-page';
import { stubCollectionPageGraph } from './helpers/collection-page';
import { setE2eGraphDrop, setE2eGraphHub } from './helpers/e2e-graph';
import { HUB_E2E_PATH, stubHubPage } from './helpers/hub-page';
import {
  NOTIFICATIONS_E2E_ACCOUNT,
  seedAuthenticatedNotifications,
} from './helpers/notifications-auth';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import { seedE2eSocialSession } from './helpers/e2e-social-session';

const AVATAR =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="32" fill="#4f7cff"/></svg>'
  );

const HAIRLINE = {
  borderTopWidth: '1px',
  borderTopColor: 'rgba(17, 19, 24, 0.1)',
  backgroundColor: 'rgba(17, 19, 24, 0.04)',
  backgroundImage: 'none',
  borderRadius: '9999px',
};

async function expectFace(locator: Locator, size: string, fallback: string) {
  const got = await face(locator);
  expect(got).toEqual({
    width: size,
    height: size,
    ...HAIRLINE,
    fallback,
  });
}

async function face(locator: Locator) {
  await expect(locator).toBeVisible({ timeout: 20_000 });
  return locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    const img = el.querySelector('.profile-avatar__img');
    const initial = el.querySelector('.profile-avatar__initial');
    const glyph = el.querySelector('.profile-avatar__fallback--glyph, svg');
    return {
      width: cs.width,
      height: cs.height,
      borderTopWidth: cs.borderTopWidth,
      borderTopColor: cs.borderTopColor,
      backgroundColor: cs.backgroundColor,
      backgroundImage: cs.backgroundImage,
      borderRadius: cs.borderRadius,
      fallback: img
        ? 'photo'
        : initial
          ? `initial:${initial.textContent ?? ''}`
          : glyph
            ? 'glyph'
            : 'none',
    };
  });
}

async function stubProfiles(page: Page) {
  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    let query = '';
    try {
      query = String((JSON.parse(raw) as { query?: string }).query ?? '');
    } catch {
      query = raw;
    }
    if (
      query.includes('profileSearch') ||
      query.includes('ProfileStatsBatch') ||
      query.includes('profiles')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: [
              {
                accountId: 'bob.testnet',
                name: 'Bob',
                avatar: AVATAR,
                avatarUrl: AVATAR,
              },
              {
                accountId: 'alice.testnet',
                name: 'Alice',
                avatar: AVATAR,
                avatarUrl: AVATAR,
              },
            ],
            profileKinds: [],
            reputationScores: [],
          },
        }),
      });
      return;
    }
    await route.continue();
  });
}

test.describe('avatar surface frames', () => {
  test('signed-in surfaces keep the deployed avatar frame', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 412, height: 915 });
    await seedAuthenticatedNotifications(page);
    await page.route(
      '**/api/onapi/developer/notifications**',
      async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/count')) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              recipient: NOTIFICATIONS_E2E_ACCOUNT,
              unread: 1,
            }),
          });
          return;
        }
        if (url.pathname.endsWith('/push/status')) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              configured: false,
              enabled: false,
              subscriptionCount: 0,
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            notifications: [
              {
                id: 'note-1',
                recipient: NOTIFICATIONS_E2E_ACCOUNT,
                actor: 'bob.testnet',
                type: 'mention',
                dedupeKey: 'note-1',
                read: false,
                source: { contract: null, receiptId: null, blockHeight: null },
                context: {
                  snippet: 'Measure note',
                  path: 'bob.testnet/post/1',
                },
                createdAt: new Date().toISOString(),
              },
            ],
            nextCursor: null,
          }),
        });
      }
    );
    await stubProfiles(page);
    await gotoApp(page, '/notifications');
    await dismissNextDevOverlay(page);
    await expectFace(
      page.locator('.notifications-activity-row .profile-avatar').first(),
      '40px',
      'initial:B'
    );

    await seedE2eWallet(page, 'alice.testnet');
    await seedE2eMockSigner(page, 'alice.testnet');
    await seedE2eSocialSession(page, 'alice.testnet');
    await page.route('**/api/governance/my-daos**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          accountId: 'alice.testnet',
          daos: [
            {
              daoAccountId: 'adf-aureveil-278286663.sputnik-dao.near',
              roleNames: ['council'],
              updatedAt: '2026-12-01T00:00:00.000Z',
              name: 'Aureveil',
            },
          ],
          indexedDaoAccountIds: ['adf-aureveil-278286663.sputnik-dao.near'],
        }),
      });
    });
    await page.route('**/api/governance/proposal-peeks**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          daoAccountIds: ['adf-aureveil-278286663.sputnik-dao.near'],
          limit: 24,
          peeks: [
            {
              daoAccountId: 'adf-aureveil-278286663.sputnik-dao.near',
              daoName: 'Aureveil',
              proposalId: 168,
              proposer: 'bob.testnet',
              label: 'Newest approved payout',
              status: 'Approved',
              createdAt: '2026-12-20T00:00:00.000Z',
              open: false,
            },
          ],
        }),
      });
    });
    await gotoApp(page, '/daos');
    await expectFace(
      page.locator('.launcher-home-peek-row .profile-avatar').first(),
      '21.5938px',
      'initial:B'
    );

    await setE2eGraphHub(page, 'catalog');
    await stubHubPage(page, { rows: 'catalog' });
    await gotoApp(page, HUB_E2E_PATH);
    await page.getByRole('button', { name: /View roster/ }).click();
    await expectFace(
      page.getByRole('dialog').locator('.profile-avatar').first(),
      '40px',
      'initial:A'
    );

    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/chapter-one');
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expectFace(
      page.locator('.os-media-face-identity .profile-avatar').first(),
      '40px',
      'initial:A'
    );

    const season = 'season-one';
    await page.route('**/api/seasons/registry', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          live: {
            seasonId: season,
            label: 'OnSocial Rally',
            phase: 'live',
            is_live: true,
            claim_open: false,
          },
          upcoming: null,
          claim: null,
          seasons: [
            {
              seasonId: season,
              label: 'OnSocial Rally',
              phase: 'live',
              is_live: true,
              claim_open: false,
            },
          ],
          resolvedActiveSeasonId: season,
        }),
      });
    });
    await page.route(`**/api/seasons/${season}/status`, async (route) => {
      const now = BigInt(Date.now()) * 1_000_000n;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          onChainConfig: {
            label: 'OnSocial Rally',
            active: true,
            starts_at_ns: (now - 3_600n * 1_000_000_000n).toString(),
            ends_at_ns: (now + 86_400n * 1_000_000_000n).toString(),
            is_live: true,
            claim_open: false,
          },
          settlement: null,
          joinMinYocto: '1',
          indexedPoolYocto: '1',
        }),
      });
    });
    await page.route(`**/api/seasons/${season}/standings**`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          total: 1,
          standings: [
            {
              rank: 1,
              score: 90,
              accountId: 'bob.testnet',
              displayName: 'Bob',
              avatarUrl: AVATAR,
            },
          ],
        }),
      });
    });
    await page.route(`**/api/seasons/${season}/me**`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ standing: null }),
      });
    });
    await gotoApp(page, '/@alice.testnet?sheet=rally');
    await expectFace(
      page.locator('.portfolio-rally-strip .profile-avatar').first(),
      '21.5938px',
      'initial:B'
    );
  });

  test('home new-posts chip keeps the deployed avatar frame', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 412, height: 915 });
    await seedE2eMockSigner(page, 'alice.testnet');
    await seedE2eSocialSession(page, 'alice.testnet');
    let newer = false;
    const row = (
      accountId: string,
      postId: string,
      text: string,
      ts: number
    ) => ({
      accountId,
      postId,
      value: JSON.stringify({ v: 1, text }),
      blockHeight: 200,
      blockTimestamp: ts,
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
      authorName: accountId.startsWith('bob') ? 'Bob' : 'Alice',
      authorAvatar: null,
      groupName: null,
      amplifyHeat: 1,
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      if (raw.includes('postsFeed') || raw.includes('postsCurrent')) {
        const field = raw.includes('postsFeed') ? 'postsFeed' : 'postsCurrent';
        const rows = newer
          ? [
              row(
                'bob.testnet',
                'new-bob',
                'A newer post from Bob.',
                1_800_000_000
              ),
              row(
                'alice.near',
                'old-alice',
                'An older feed row.',
                1_700_000_000
              ),
            ]
          : [
              row(
                'alice.near',
                'old-alice',
                'An older feed row.',
                1_700_000_000
              ),
            ];
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { [field]: rows } }),
        });
        return;
      }
      await route.continue();
    });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    const globalTab = page.getByRole('tab', { name: 'Global' });
    if ((await globalTab.count()) > 0) await globalTab.click();
    await expect(page.locator('.home-feed-list')).toContainText(
      'An older feed row.',
      { timeout: 30_000 }
    );
    newer = true;
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const chip = page.locator('.home-feed-new-posts-face').first();
    await expect(chip).toBeVisible({ timeout: 20_000 });
    await expectFace(chip, '21.5938px', 'initial:B');
  });

  test('messages inbox keeps the deployed avatar frame', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 412, height: 915 });
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const record = (
      accountId: string,
      device: DmDeviceKeys
    ): DmDeviceRecord => {
      const nonce = new Uint8Array(32);
      crypto.getRandomValues(nonce);
      const message = canonicalAcctMessage({
        accountId,
        deviceId: device.id,
        ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
        mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
        network: 'testnet',
        contractId: 'core.onsocial.testnet',
      });
      const wallet = generateDmDevice();
      return buildDmDeviceRecord({
        accountId,
        network: 'testnet',
        contractId: 'core.onsocial.testnet',
        device,
        acct: {
          nonce,
          publicKey: accountPublicKey(wallet.ed25519PublicKey),
          signature: bytesToBase64(
            signNep413({
              secretKey: wallet.ed25519SecretKey,
              message,
              nonce,
              recipient: dmAcctRecipient('testnet', 'core.onsocial.testnet'),
            })
          ),
        },
      });
    };
    await seedE2eMockSigner(page, 'alice.testnet', { succeed: true });
    await seedE2eSocialSession(page, 'alice.testnet');
    await page.addInitScript(
      ([id, jwt]) => {
        window.sessionStorage.setItem(`onsocial.app.gateway.jwt.${id}`, jwt);
      },
      [
        'alice.testnet',
        `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64')}.${Buffer.from(JSON.stringify({ accountId: 'alice.testnet', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64')}.e2e`,
      ] as const
    );
    await page.addInitScript(
      (row) => {
        window.localStorage.setItem(
          `onsocial.dm.device.${row.accountId}`,
          JSON.stringify(row)
        );
      },
      {
        accountId: 'alice.testnet',
        id: alice.id,
        ed25519PublicKey: bytesToBase64(alice.ed25519PublicKey),
        ed25519SecretKey: bytesToBase64(alice.ed25519SecretKey),
        mlKemPublicKey: bytesToBase64(alice.mlKemPublicKey),
        mlKemSecretKey: bytesToBase64(alice.mlKemSecretKey),
      }
    );
    const records = {
      'alice.testnet': [record('alice.testnet', alice)],
      'bob.testnet': [record('bob.testnet', bob)],
    };
    const rpc = async (route: Route) => {
      const parsed = JSON.parse(route.request().postData() ?? '{}') as {
        params?: {
          request_type?: string;
          method_name?: string;
          args_base64?: string;
          public_key?: string;
        };
      };
      const params = parsed.params ?? {};
      if (params.request_type === 'view_access_key') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 'onsocial-dm',
            result: {
              permission: e2eAccessKeyPermission(page, params.public_key),
            },
          }),
        });
        return;
      }
      const args = JSON.parse(
        Buffer.from(params.args_base64 ?? '', 'base64').toString('utf8')
      ) as { prefix?: string; key?: string; account_id?: string };
      let value: unknown = null;
      if (params.method_name === 'get_storage_balance')
        value = { balance: '0' };
      else if (params.method_name === 'list_keys') {
        const accountId = Object.keys(records).find((id) =>
          (args.prefix ?? '').startsWith(`${id}/`)
        );
        value = (records[accountId as keyof typeof records] ?? []).map(
          (item) => ({
            key: `${item.acct_sig.account_id}/dm_device/${item.device_id}`,
            block_height: '1',
            value: item,
          })
        );
      } else if (params.method_name === 'get_one') {
        const accountId = args.account_id ?? '';
        const deviceId = String(args.key ?? '').replace(/^dm_device\//, '');
        const found = (records[accountId as keyof typeof records] ?? []).find(
          (item) => item.device_id === deviceId
        );
        value = found
          ? { value: found, deleted: false }
          : { value: null, deleted: true };
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'onsocial-dm',
          result: {
            result: Array.from(Buffer.from(JSON.stringify(value))),
          },
        }),
      });
    };
    await page.route('**/api/near/rpc', rpc);
    const conversationId = dmConversationId('alice.testnet', 'bob.testnet');
    const sealed = sealDmMessage({
      id: '11'.repeat(16),
      sender: bob,
      senderAccountId: 'bob.testnet',
      recipientAccountId: 'alice.testnet',
      recipientDevices: [
        {
          accountId: 'alice.testnet',
          deviceId: alice.id,
          ed25519PublicKey: alice.ed25519PublicKey,
          mlKemPublicKey: alice.mlKemPublicKey,
        },
      ],
      plaintext: 'See you at the studio.',
    });
    const wrap = sealed.wraps.find(
      (item) => item.recipientDeviceId === alice.id
    );
    if (!wrap) throw new Error('missing wrap');
    const mailbox: DmMailboxMessage = {
      id: sealed.id,
      conversationId,
      senderAccountId: 'bob.testnet',
      recipientAccountId: 'alice.testnet',
      senderDeviceId: bob.id,
      createdAt: '2026-06-01T12:00:00.000Z',
      ciphertext: sealed.ciphertext,
      nonce: sealed.nonce,
      signature: sealed.signature,
      signatureDomain: sealed.signatureDomain,
      wrapHashes: sealed.wrapHashes,
      wrap,
      acks: [],
    };
    await page.route(
      '**/api/onapi/developer/dm/v1/messages**',
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ messages: [mailbox], nextCursor: null }),
        });
      }
    );
    await page.route('**/api/onapi/developer/dm/v1/acks**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ack: { messageId: sealed.id } }),
      });
    });
    await stubProfiles(page);
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    const inbox = page.locator('.messages-inbox-row .profile-avatar').first();
    await expect(inbox).toBeVisible({ timeout: 30_000 });
    await expectFace(inbox, '40px', 'initial:B');
  });
});
