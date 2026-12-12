import { expect, test, type Page, type Route } from '@playwright/test';
import {
  accountPublicKey,
  buildDmDeviceRecord,
  bytesToBase64,
  canonicalAcctMessage,
  dmAcctRecipient,
  dmConversationId,
  generateDmDevice,
  sealDmMedia,
  sealDmMessage,
  signNep413,
  type DmDeviceKeys,
  type DmDeviceRecord,
  type DmMailboxMessage,
} from '../../onsocial-sdk/dist/modules/dm/index.js';
import {
  dismissNextDevOverlay,
  E2E_CHROME_TIMEOUT_MS,
  gotoApp,
} from './helpers';
import {
  readE2eSignerCalls,
  seedE2eMockSigner,
} from './helpers/e2e-mock-signer';

const DM_PLAINTEXT_DOMAIN = 'onsocial-dm-v1:body';

const ALICE = 'alice.testnet';
const BOB = 'bob.testnet';
const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  )
);

function walletSign(message: string, nonce: Uint8Array, recipient: string) {
  const wallet = generateDmDevice();
  return {
    publicKey: accountPublicKey(wallet.ed25519PublicKey),
    signature: bytesToBase64(
      signNep413({
        secretKey: wallet.ed25519SecretKey,
        message,
        nonce,
        recipient,
      })
    ),
  };
}

function signedRecord(accountId: string, device: DmDeviceKeys): DmDeviceRecord {
  const nonce = new Uint8Array(32);
  crypto.getRandomValues(nonce);
  const network = 'testnet' as const;
  const contractId = 'core.onsocial.testnet';
  const message = canonicalAcctMessage({
    accountId,
    deviceId: device.id,
    ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
    mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
    network,
    contractId,
  });
  const acct = walletSign(message, nonce, dmAcctRecipient(network, contractId));
  return buildDmDeviceRecord({
    accountId,
    network,
    contractId,
    device,
    acct: { nonce, publicKey: acct.publicKey, signature: acct.signature },
  });
}

function rpcBytes(value: unknown): number[] {
  return Array.from(Buffer.from(JSON.stringify(value)));
}

function encodeMediaPlaintext(input: {
  text: string;
  media: Array<{
    id: string;
    contentType: 'image/png';
    key: string;
    nonce: string;
  }>;
}): string {
  return JSON.stringify({
    v: 1,
    domain: DM_PLAINTEXT_DOMAIN,
    text: input.text,
    media: input.media,
  });
}

function gatewayJwt(accountId: string): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'none', typ: 'JWT' })
  ).toString('base64');
  const payload = Buffer.from(
    JSON.stringify({
      accountId,
      exp: Math.floor(Date.now() / 1000) + 60 * 60,
    })
  ).toString('base64');
  return `${header}.${payload}.e2e`;
}

async function seedGatewayJwt(page: Page, accountId: string) {
  const token = gatewayJwt(accountId);
  await page.addInitScript(
    ([id, jwt]) => {
      window.sessionStorage.setItem(`onsocial.app.gateway.jwt.${id}`, jwt);
    },
    [accountId.toLowerCase(), token] as const
  );
}

async function seedLocalDevice(page: Page, device: DmDeviceKeys) {
  const stored = {
    accountId: ALICE,
    id: device.id,
    ed25519PublicKey: bytesToBase64(device.ed25519PublicKey),
    ed25519SecretKey: bytesToBase64(device.ed25519SecretKey),
    mlKemPublicKey: bytesToBase64(device.mlKemPublicKey),
    mlKemSecretKey: bytesToBase64(device.mlKemSecretKey),
  };
  await page.addInitScript((row) => {
    window.localStorage.setItem(
      `onsocial.dm.device.${row.accountId}`,
      JSON.stringify(row)
    );
  }, stored);
}

async function stubPeerPageMood(page: Page, accountId: string, moodId: string) {
  await page.route('**/api/onapi/data/get-one**', async (route) => {
    const value = route.request().url().includes(accountId)
      ? { mood: { id: moodId } }
      : null;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ deleted: false, value }),
    });
  });
}

function installRpc(page: Page, records: Record<string, DmDeviceRecord[]>) {
  const handler = async (route: Route) => {
    const body = route.request().postData() ?? '{}';
    const parsed = JSON.parse(body) as {
      params?: {
        request_type?: string;
        method_name?: string;
        args_base64?: string;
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
          result: { permission: 'FullAccess' },
        }),
      });
      return;
    }
    const args = JSON.parse(
      Buffer.from(params.args_base64 ?? '', 'base64').toString('utf8')
    ) as { prefix?: string; key?: string; account_id?: string };
    let value: unknown = null;
    if (params.method_name === 'get_storage_balance') {
      value = { balance: '0' };
    } else if (params.method_name === 'list_keys') {
      const accountId = Object.keys(records).find((id) =>
        (args.prefix ?? '').startsWith(`${id}/`)
      );
      value = (records[accountId ?? ''] ?? []).map((record) => ({
        key: `${record.acct_sig.account_id}/dm_device/${record.device_id}`,
        block_height: '1',
        value: record,
      }));
    } else if (params.method_name === 'get_one') {
      const accountId = args.account_id ?? '';
      const deviceId = String(args.key ?? '').replace(/^dm_device\//, '');
      const record = (records[accountId] ?? []).find(
        (item) => item.device_id === deviceId
      );
      value = record
        ? { value: record, deleted: false }
        : { value: null, deleted: true };
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'onsocial-dm',
        result: { result: rpcBytes(value) },
      }),
    });
  };
  return page.route(
    /rpc\.testnet\.near\.org|test\.rpc\.fastnear\.com/,
    handler
  );
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .map((animation) => animation.finished.catch(() => undefined))
    );
  });
}

async function still(page: Page, name: string) {
  if (process.env.DM_STILLS !== '1') return;
  const current = page.viewportSize();
  for (const width of [390, 1280]) {
    await page.setViewportSize({
      width,
      height: width === 390 ? 844 : 900,
    });
    await settle(page);
    await page.screenshot({
      path: test.info().outputPath(`${name}-${width}.png`),
      animations: 'disabled',
    });
  }
  if (current) await page.setViewportSize(current);
}

test.describe('DM v1 messages and devices', () => {
  test('shows the inbox, thread, and a sent text and photo', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const aliceRecord = signedRecord(ALICE, alice);
    const bobRecord = signedRecord(BOB, bob);
    const other = generateDmDevice();
    const otherRecord = signedRecord(ALICE, other);
    const conversationId = dmConversationId(ALICE, BOB);
    const text = sealDmMessage({
      id: '11'.repeat(16),
      sender: bob,
      senderAccountId: BOB,
      recipientAccountId: ALICE,
      recipientDevices: [
        {
          accountId: ALICE,
          deviceId: alice.id,
          ed25519PublicKey: alice.ed25519PublicKey,
          mlKemPublicKey: alice.mlKemPublicKey,
        },
      ],
      plaintext: 'See you at the studio.',
    });
    const photo = sealDmMedia(PNG);
    const mediaId = '22'.repeat(16);
    const mediaText = sealDmMessage({
      id: '33'.repeat(16),
      sender: bob,
      senderAccountId: BOB,
      recipientAccountId: ALICE,
      recipientDevices: [
        {
          accountId: ALICE,
          deviceId: alice.id,
          ed25519PublicKey: alice.ed25519PublicKey,
          mlKemPublicKey: alice.mlKemPublicKey,
        },
      ],
      plaintext: encodeMediaPlaintext({
        text: 'Studio still',
        media: [
          {
            id: mediaId,
            contentType: 'image/png',
            key: bytesToBase64(photo.key),
            nonce: bytesToBase64(photo.nonce),
          },
        ],
      }),
    });
    const wrapFor = (
      sealed: ReturnType<typeof sealDmMessage>
    ): DmMailboxMessage['wrap'] => {
      const wrap = sealed.wraps.find(
        (item) => item.recipientDeviceId === alice.id
      );
      if (!wrap) throw new Error('missing wrap');
      return wrap;
    };
    const mailbox = (
      sealed: ReturnType<typeof sealDmMessage>,
      at: string
    ): DmMailboxMessage => ({
      id: sealed.id,
      conversationId,
      senderAccountId: BOB,
      recipientAccountId: ALICE,
      senderDeviceId: bob.id,
      createdAt: at,
      ciphertext: sealed.ciphertext,
      nonce: sealed.nonce,
      signature: sealed.signature,
      signatureDomain: sealed.signatureDomain,
      wrapHashes: sealed.wrapHashes,
      wrap: wrapFor(sealed),
      acks: [],
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [aliceRecord, otherRecord],
      [BOB]: [bobRecord],
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      const bob = (route.request().postData() ?? '').includes(BOB);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: bob
              ? [
                  {
                    accountId: BOB,
                    name: 'Ada Lovelace',
                    avatar: null,
                    bio: null,
                  },
                ]
              : [],
            profileKinds: [],
          },
        }),
      });
    });
    await stubPeerPageMood(page, BOB, 'journal');
    await page.route(
      '**/api/onapi/data/platform-allowance**',
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            current_allowance: 0,
            first_write_ns: 1,
            config: { onboarding_bytes: 6000 },
          }),
        });
      }
    );

    let messages: DmMailboxMessage[] = [];
    await page.route(
      '**/api/onapi/developer/dm/v1/messages**',
      async (route) => {
        if (route.request().method() === 'GET') {
          expect(route.request().headers().authorization ?? '').toMatch(
            /^Bearer /
          );
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ messages, nextCursor: null }),
          });
          return;
        }
        const body = route.request().postDataJSON() as { id?: string };
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            message: {
              id: body.id,
              createdAt: '2026-06-01T12:00:00.000Z',
              conversationId,
            },
          }),
        });
      }
    );
    const mediaPosts: string[] = [];
    await page.route('**/api/onapi/developer/dm/v1/media**', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          headers: {
            'content-type': 'application/octet-stream',
            'X-OnSocial-DM-Media-Content-Type': 'image/png',
            'X-OnSocial-DM-Media-Nonce': bytesToBase64(photo.nonce),
            'X-OnSocial-DM-Media-Sha256': 'ab'.repeat(32),
          },
          body: Buffer.from(photo.ciphertext),
        });
        return;
      }
      mediaPosts.push(route.request().url());
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          media: {
            id: mediaId,
            contentType: 'image/png',
            byteLength: photo.ciphertext.length,
            sha256: 'ab'.repeat(32),
            nonce: bytesToBase64(photo.nonce),
            createdAt: '2026-06-01T12:00:00.000Z',
          },
        }),
      });
    });

    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expect(
      page.getByText('No messages yet.', { exact: true })
    ).toBeVisible();
    await still(page, 'inbox-empty');

    messages = [
      mailbox(text, '2026-06-01T12:00:00.000Z'),
      mailbox(mediaText, '2026-06-01T12:01:00.000Z'),
    ];
    await page.reload();
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Studio still')).toBeVisible();
    await still(page, 'inbox-populated');
    await page.getByRole('button', { name: /Studio still/ }).click();
    await expect(page).toHaveURL(/\/messages\?thread=/);
    await expect(page.getByText('See you at the studio.')).toBeVisible();
    await expect(page.locator('a.messages-thread-subject')).toHaveAttribute(
      'href',
      `/@${BOB}`
    );
    await expect(
      page.getByRole('link', { name: /Ada Lovelace/ })
    ).toBeVisible();
    await expect(
      page.locator('.os-app-screen[data-mood="journal"]')
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Download photo' })
    ).toBeVisible();
    await still(page, 'thread-text-media');

    await page.getByRole('textbox', { name: 'Message' }).fill('On my way.');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'still.png',
      mimeType: 'image/png',
      buffer: Buffer.from(PNG),
    });
    await expect(page.getByText('still.png')).toBeVisible();
    const send = page.getByRole('button', { name: 'Send' });
    await expect(send).toBeEnabled();
    await send.evaluate((button: HTMLButtonElement) => button.click());
    await expect(page.getByText('On my way.')).toBeVisible();
    await expect(page.locator('.messages-bubble.is-mine')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Download photo' })
    ).toHaveCount(2);
    expect(
      mediaPosts.some((url) => url.includes('/developer/dm/v1/media'))
    ).toBe(true);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).not.toHaveURL(/thread=/);
    await expect(
      page.getByRole('navigation', { name: 'Messages' })
    ).toBeVisible();
    await page.getByRole('button', { name: /^You, @/ }).click();
    await page
      .getByRole('button', { name: /Account[\s\S]*Profile, alerts, log out/ })
      .click();
    await page.getByRole('button', { name: /^Devices/ }).click();
    const devices = page.getByRole('dialog', { name: 'Devices' });
    await expect(
      devices.getByText('This browser · This device', { exact: true })
    ).toBeVisible();
    await expect(devices.getByText('Registered device')).toBeVisible();
    await still(page, 'devices-list');
    await devices.getByRole('button', { name: /Registered device/ }).click();
    await expect(
      devices.getByRole('button', { name: 'Revoke device' })
    ).toBeVisible();
    await still(page, 'devices-revoke');
    await devices.getByRole('button', { name: 'Revoke device' }).click();
    await expect(devices.getByText('Registered device')).toHaveCount(0);
    const calls = await readE2eSignerCalls(page);
    expect(JSON.stringify(calls)).toContain(`"dm_device/${other.id}":null`);
  });

  test('registers this device from the Devices sheet', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedGatewayJwt(page, ALICE);
    await installRpc(page, { [ALICE]: [] });
    await page.route(
      '**/api/onapi/data/platform-allowance**',
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            current_allowance: 0,
            first_write_ns: 1,
            config: { onboarding_bytes: 6000 },
          }),
        });
      }
    );
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: [], nextCursor: null }),
      });
    });
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Set up this device')).toBeVisible();
    await page.getByRole('button', { name: /^You, @/ }).click();
    await page
      .getByRole('button', { name: /Account[\s\S]*Profile, alerts, log out/ })
      .click();
    await page.getByRole('button', { name: /^Devices/ }).click();
    const devices = page.getByRole('dialog', { name: 'Devices' });
    await devices.getByRole('button', { name: 'Register this device' }).click();
    await expect(
      devices.getByText('This browser · This device', { exact: true })
    ).toBeVisible({
      timeout: 30_000,
    });
    const calls = await readE2eSignerCalls(page);
    const payload = JSON.stringify(calls);
    expect(payload).toContain('dm_device/');
    expect(payload).toContain('"mldsa":null');
    expect(payload).not.toMatch(/"dm_device\/[0-9a-f]{64}":null/);
  });

  test('unregistered ?thread= shows device setup, not an empty thread', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedGatewayJwt(page, ALICE);
    await installRpc(page, { [ALICE]: [] });
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: [], nextCursor: null }),
      });
    });
    await gotoApp(
      page,
      `/messages?thread=${encodeURIComponent(dmConversationId(ALICE, BOB))}`
    );
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Set up this device')).toBeVisible();
    await expect(
      page.getByText('No messages yet.', { exact: true })
    ).toHaveCount(0);
    await still(page, 'unregistered-thread');
  });

  test('disables Send up front when the peer has no live device', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const alice = generateDmDevice();
    const aliceRecord = signedRecord(ALICE, alice);
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, { [ALICE]: [aliceRecord], [BOB]: [] });
    await page.route('**/api/onapi/graph/query', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { profileSearch: [], profileKinds: [] } }),
      });
    });
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: [], nextCursor: null }),
      });
    });
    await gotoApp(
      page,
      `/messages?thread=${encodeURIComponent(dmConversationId(ALICE, BOB))}`
    );
    await dismissNextDevOverlay(page);
    const reason = page.getByText(
      'They need to register a device before they can read this.'
    );
    await expect(reason).toBeVisible();
    const send = page.getByRole('button', { name: 'Send' });
    await expect(send).toBeDisabled();
    await page.getByRole('textbox', { name: 'Message' }).fill('hello');
    await expect(send).toBeDisabled();
    await still(page, 'peer-unreachable');
  });

  test('?peer= opens that conversation after this device is registered', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [signedRecord(BOB, bob)],
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      const bob = (route.request().postData() ?? '').includes(BOB);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: bob
              ? [
                  {
                    accountId: BOB,
                    name: 'Ada Lovelace',
                    avatar: null,
                    bio: null,
                  },
                ]
              : [],
            profileKinds: [],
          },
        }),
      });
    });
    await stubPeerPageMood(page, BOB, 'journal');
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: [], nextCursor: null }),
      });
    });
    await gotoApp(page, `/messages?peer=${encodeURIComponent(BOB)}`);
    await dismissNextDevOverlay(page);
    await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
    await expect(page.getByText('Set up this device')).toHaveCount(0);
    await expect(page.locator('a.messages-thread-subject')).toHaveAttribute(
      'href',
      `/@${BOB}`
    );
    await expect(
      page.getByRole('link', { name: /Ada Lovelace/ })
    ).toBeVisible();
    await expect(
      page.locator('.os-app-screen[data-mood="journal"]')
    ).toBeVisible();
  });

  test('badges an inbox peer who has no live device', async ({ page }) => {
    test.setTimeout(120_000);
    const alice = generateDmDevice();
    const carol = generateDmDevice();
    const carolId = 'carol.testnet';
    const conversationId = dmConversationId(ALICE, carolId);
    const text = sealDmMessage({
      id: '44'.repeat(16),
      sender: carol,
      senderAccountId: carolId,
      recipientAccountId: ALICE,
      recipientDevices: [
        {
          accountId: ALICE,
          deviceId: alice.id,
          ed25519PublicKey: alice.ed25519PublicKey,
          mlKemPublicKey: alice.mlKemPublicKey,
        },
      ],
      plaintext: 'Are you around?',
    });
    const wrap = text.wraps.find((item) => item.recipientDeviceId === alice.id);
    if (!wrap) throw new Error('missing wrap');
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [carolId]: [],
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { profileSearch: [], profileKinds: [] } }),
      });
    });
    await page.route(
      '**/api/onapi/developer/dm/v1/messages**',
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            messages: [
              {
                id: text.id,
                conversationId,
                senderAccountId: carolId,
                recipientAccountId: ALICE,
                senderDeviceId: carol.id,
                createdAt: '2026-06-01T12:00:00.000Z',
                ciphertext: text.ciphertext,
                nonce: text.nonce,
                signature: text.signature,
                signatureDomain: text.signatureDomain,
                wrapHashes: text.wrapHashes,
                wrap,
                acks: [],
              },
            ],
            nextCursor: null,
          }),
        });
      }
    );
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expect(
      page.getByRole('button', { name: /carol\.testnet/ })
    ).toBeVisible();
    await expect(page.getByText('Not on messages yet')).toBeVisible();
    await still(page, 'inbox-not-on-messages');
  });

  test('Message on a profile opens the compose sheet for that peer', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const alice = generateDmDevice();
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await page.route('**/api/onapi/graph/query', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { profileSearch: [], profileKinds: [] } }),
      });
    });
    await gotoApp(page, '/@bob.testnet');
    await dismissNextDevOverlay(page);
    const message = page.getByRole('button', { name: /^Message\b/ });
    await expect(message).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [],
    });
    await message.click();
    const sheet = page.getByRole('dialog', { name: /Message/ });
    await expect(sheet).toBeVisible();
    await expect(
      sheet.getByText(
        'They need to register a device before they can read this.'
      )
    ).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Send' })).toBeDisabled();
    await still(page, 'compose-sheet-no-device');
  });
});
