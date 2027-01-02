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
import {
  e2eAccessKeyPermission,
  seedE2eSocialSession,
} from './helpers/e2e-social-session';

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

async function fulfillDmAck(route: Route) {
  let messageId = '';
  try {
    const body = route.request().postDataJSON() as { messageId?: string };
    messageId = body.messageId ?? '';
  } catch {
    messageId = '';
  }
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      ack: {
        messageId,
        accountId: ALICE,
        deviceId: 'e2e',
        ackedAt: '2026-06-01T12:03:00.000Z',
        signature: 'sig',
        signatureDomain: 'onsocial-dm-v1:ack',
      },
    }),
  });
}

/** Ack posts must not fall through to the live gateway or a messages stub. */
async function stubDmAcks(page: Page) {
  await page.route('**/api/onapi/developer/dm/v1/acks**', fulfillDmAck);
}

function installRpc(page: Page, records: Record<string, DmDeviceRecord[]>) {
  const handler = async (route: Route) => {
    const body = route.request().postData() ?? '{}';
    const parsed = JSON.parse(body) as {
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
  return Promise.all([
    page.route(/rpc\.testnet\.near\.org|test\.rpc\.fastnear\.com/, handler),
    page.route('**/api/near/rpc', handler),
  ]);
}

async function scrollThreadToEnd(page: Page) {
  await page.evaluate(() => {
    const body = document.querySelector('.os-app-screen-body');
    if (body) body.scrollTop = body.scrollHeight;
  });
}

async function stillThemes(
  page: Page,
  name: string,
  beforeShot?: () => Promise<void>
) {
  if (process.env.DM_STILLS !== '1') return;
  const dir = process.env.DM_STILLS_DIR;
  if (!dir) return;
  const current = page.viewportSize();
  for (const theme of ['dark', 'light'] as const) {
    await page.evaluate((next) => {
      document.documentElement.setAttribute('data-theme', next);
      document.documentElement.style.colorScheme = next;
    }, theme);
    for (const width of [390, 1280] as const) {
      await page.setViewportSize({
        width,
        height: width === 390 ? 844 : 900,
      });
      await settle(page);
      if (beforeShot) await beforeShot();
      await scrollThreadToEnd(page);
      await page.screenshot({
        path: `${dir}/${name}-${theme}-${width}.png`,
        animations: 'disabled',
      });
    }
  }
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.style.colorScheme = 'dark';
  });
  if (current) await page.setViewportSize(current);
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    const pending = document.getAnimations().filter((animation) => {
      const iterations = animation.effect?.getComputedTiming().iterations;
      return iterations !== Infinity;
    });
    await Promise.all(
      pending.map((animation) => animation.finished.catch(() => undefined))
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
    await scrollThreadToEnd(page);
    await page.screenshot({
      path: process.env.DM_STILLS_DIR
        ? `${process.env.DM_STILLS_DIR}/${name}-${width}.png`
        : test.info().outputPath(`${name}-${width}.png`),
      animations: 'disabled',
    });
  }
  if (current) await page.setViewportSize(current);
}

test.describe('DM v1 messages and devices', () => {
  test.beforeEach(async ({ page }) => {
    await stubDmAcks(page);
  });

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
    const replyText = sealDmMessage({
      id: '44'.repeat(16),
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
      plaintext: JSON.stringify({
        v: 1,
        domain: DM_PLAINTEXT_DOMAIN,
        text: 'On my way.',
        media: [],
        replyToMessageId: '11'.repeat(16),
      }),
    });
    const reactionText = sealDmMessage({
      id: '55'.repeat(16),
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
      plaintext: JSON.stringify({
        v: 1,
        domain: DM_PLAINTEXT_DOMAIN,
        text: '',
        media: [],
        reaction: { messageId: '11'.repeat(16), emoji: '👍' },
      }),
    });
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
    await seedE2eSocialSession(page, ALICE);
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

    const earlier = Array.from({ length: 10 }, (_, index) => {
      const sealed = sealDmMessage({
        id: (index + 4).toString(16).padStart(2, '0').repeat(16),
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
        plaintext: `Earlier note ${index + 1}.`,
      });
      return mailbox(
        sealed,
        `2026-06-01T11:${String(index).padStart(2, '0')}:00.000Z`
      );
    });
    messages = [
      ...earlier,
      mailbox(text, '2026-06-01T12:00:00.000Z'),
      mailbox(reactionText, '2026-06-01T12:00:30.000Z'),
      mailbox(mediaText, '2026-06-01T12:01:00.000Z'),
      mailbox(replyText, '2026-06-01T12:02:00.000Z'),
    ];
    await page.reload();
    await dismissNextDevOverlay(page);
    await expect(page.getByText('On my way.')).toBeVisible();
    await still(page, 'inbox-populated');
    await page.getByRole('button', { name: /On my way/ }).click();
    await expect(page).toHaveURL(/\/messages\?thread=/);
    await expect(
      page.locator('.messages-bubble-text').getByText('See you at the studio.')
    ).toBeVisible();
    await expect(
      page.locator('.messages-bubble-text').getByText('On my way.')
    ).toBeVisible();
    await expect(page.getByRole('group', { name: 'Reactions' })).toBeVisible();
    await expect(
      page.locator('.messages-bubble-reaction').getByText('👍')
    ).toBeVisible();
    await page.getByRole('button', { name: '👍 reactions' }).click();
    await expect(
      page.getByRole('dialog', { name: 'See you at the studio.' })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'React 👍' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('menuitem', { name: 'Reply' })).toHaveCount(0);
    await expect(
      page.locator('.messages-bubble-text').getByText('See you at the studio.')
    ).toBeVisible();
    const reactionClearOfTime = await page.evaluate(() => {
      const bubble = document.querySelector<HTMLElement>(
        '.messages-bubble:has(.messages-bubble-reactions)'
      );
      const time = bubble?.querySelector('time');
      const reactions = bubble?.querySelector('.messages-bubble-reactions');
      if (!time || !reactions) return null;
      return (
        reactions.getBoundingClientRect().top -
        time.getBoundingClientRect().bottom
      );
    });
    expect(reactionClearOfTime).toBeGreaterThan(0);
    const receivedHug = await page.evaluate(() => {
      const row = document.querySelector<HTMLElement>(
        '.messages-bubble-row:not(.is-mine)'
      );
      const bubble = row?.querySelector<HTMLElement>('.messages-bubble');
      return {
        row: row?.getBoundingClientRect().width ?? 0,
        bubble: bubble?.getBoundingClientRect().width ?? 0,
      };
    });
    expect(receivedHug.bubble).toBeGreaterThan(0);
    expect(receivedHug.bubble).toBeLessThan(receivedHug.row - 8);
    await expect(
      page.locator('.messages-bubble-swipe-hint path').first()
    ).toHaveAttribute('d', /m14\.68 3\.5/);
    const quoted = page.getByRole('button', {
      name: 'Show Ada Lovelace’s message, See you at the studio.',
    });
    await expect(quoted).toBeVisible();
    await expect(quoted.locator('.messages-bubble-quote-preview')).toHaveCSS(
      'white-space',
      'nowrap'
    );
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
    await page
      .getByRole('button', { name: /Open Photo/ })
      .first()
      .click();
    await expect(
      page.getByRole('link', { name: 'Download photo' })
    ).toBeVisible();
    await expect(page.locator('.messages-media-face-el')).toHaveCSS(
      'border-radius',
      '13.6px'
    );
    await page.getByRole('button', { name: 'Back from photo' }).click();
    await still(page, 'thread-text-media');
    const originId = '11'.repeat(16);
    const origin = page.locator(`[data-dm-row-key="${originId}"]`);
    const reply = origin.getByRole('button', {
      name: 'Reply to “See you at the studio.”',
    });
    await origin.hover();
    await expect(reply).toBeVisible();
    await expect(
      origin.getByRole('button', { name: 'React', exact: true })
    ).toHaveCount(0);
    await expect(reply).toHaveText('');
    await reply.click();
    await expect(page.locator('.os-write-dock-reply-preview')).toHaveText(
      'See you at the studio.'
    );
    await stillThemes(page, 'thread-reply-chip', async () => {
      if ((await page.locator('.os-write-dock-reply-preview').count()) > 0)
        return;
      await origin.hover();
      await reply.click();
      await expect(page.locator('.os-write-dock-reply-preview')).toHaveText(
        'See you at the studio.'
      );
    });
    await page
      .getByLabel('Conversation')
      .locator('.messages-day')
      .first()
      .click();
    await expect(page.locator('.os-write-dock-reply-preview')).toHaveCount(0);

    await origin.locator('.messages-bubble').click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Reply' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'React 👍' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'More reactions' })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'React 💚' })).toHaveCount(0);
    await page.getByRole('button', { name: 'More reactions' }).click();
    await expect(page.getByRole('button', { name: 'React 💚' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'React 🐱' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'React 🌱' })).toBeVisible();
    await page
      .getByRole('dialog', { name: 'See you at the studio.' })
      .getByRole('button', { name: 'Close message actions' })
      .click();
    await expect(page.getByRole('menuitem', { name: 'Reply' })).toHaveCount(0);

    await page
      .getByRole('textbox', { name: 'Message' })
      .fill('Line 1\nLine 2\nLine 3\nLine 4');
    await page.locator('.os-write-dock input[type="file"]').setInputFiles({
      name: 'still.png',
      mimeType: 'image/png',
      buffer: Buffer.from(PNG),
    });
    const preview = page.locator('.os-write-dock-preview-el');
    await expect(preview).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Remove attached media' })
    ).toBeVisible();
    const clearance = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>(
        '.os-app-screen-body'
      );
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
      const bubble = document.querySelector<HTMLElement>(
        '.messages-thread .messages-bubble-row:last-of-type .messages-bubble'
      );
      const dock = document.querySelector<HTMLElement>('.os-write-dock');
      return {
        bubbleBottom: bubble?.getBoundingClientRect().bottom ?? null,
        dockTop: dock?.getBoundingClientRect().top ?? null,
      };
    });
    expect(clearance.bubbleBottom).not.toBeNull();
    expect(clearance.dockTop).not.toBeNull();
    expect(clearance.bubbleBottom!).toBeLessThanOrEqual(clearance.dockTop! + 1);
    await page.locator('.os-write-dock').scrollIntoViewIfNeeded();
    await stillThemes(page, 'thread-composer-attachment');
    await page.getByRole('textbox', { name: 'Message' }).fill('On my way.');
    const send = page.getByRole('button', { name: 'Send' });
    await expect(send).toBeEnabled();
    const sendBox = await send.boundingBox();
    expect(sendBox).not.toBeNull();
    expect(sendBox!.width).toBeGreaterThanOrEqual(40);
    expect(sendBox!.height).toBeGreaterThanOrEqual(40);
    await send.click();
    await expect(
      page.locator('.messages-bubble.is-mine').getByText('On my way.')
    ).toBeVisible();
    await expect(page.locator('.messages-bubble.is-mine')).toBeVisible();
    await expect(page.getByRole('button', { name: /Open Photo/ })).toHaveCount(
      2
    );
    await expect
      .poll(() =>
        mediaPosts.some((url) => url.includes('/developer/dm/v1/media'))
      )
      .toBe(true);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).not.toHaveURL(/thread=/);
    await expect(page.getByRole('list', { name: 'Messages' })).toBeVisible();
    await page.getByRole('button', { name: /^You, @/ }).click();
    await page
      .getByRole('button', { name: /Account[\s\S]*Profile, log out/ })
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
    await seedE2eSocialSession(page, ALICE);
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
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: [], nextCursor: null }),
      });
    });
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Set up this device')).toBeVisible();
    await expect(
      page.getByText(
        /The wallet asks you to sign to set up Messages on this device/
      )
    ).toBeVisible();
    await expect(page.getByText(/NEP-413/)).toHaveCount(0);
    await expect(page.getByText(/storage allowance/i)).toHaveCount(0);
    await page.getByRole('button', { name: /^You, @/ }).click();
    await page
      .getByRole('button', { name: /Account[\s\S]*Profile, log out/ })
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

  test('registers this device with a sponsored wallet delegate when storage is covered', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await installRpc(page, { [ALICE]: [] });
    await page.route(
      '**/api/onapi/data/platform-allowance**',
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            current_allowance: 6000,
            first_write_ns: null,
            config: { onboarding_bytes: 6000 },
          }),
        });
      }
    );
    await page.route('**/api/onapi/relay/delegate**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ txHash: 'e2e-sponsored-delegate' }),
      });
    });
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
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
      .getByRole('button', { name: /Account[\s\S]*Profile, log out/ })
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
    expect(calls.every((call) => call.methodName === 'execute')).toBe(true);
    expect(payload).not.toContain('execute_session');
  });

  test('unregistered ?thread= shows device setup, not an empty thread', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await installRpc(page, { [ALICE]: [] });
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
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
    await seedE2eSocialSession(page, ALICE);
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
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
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
    const field = page.getByRole('textbox', {
      name: 'They need to register a device before they can read this.',
    });
    await expect(field).toBeDisabled();
    await expect(page.locator('.messages-composer-blocked')).toHaveCount(0);
    await still(page, 'peer-unreachable');
  });

  test('?peer= opens that conversation after this device is registered', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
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
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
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
    await page.getByRole('button', { name: 'About private messages' }).click();
    const info = page.getByRole('dialog', { name: 'Private messages' });
    await expect(info).toBeVisible();
    await page.goBack();
    await expect(info).toBeHidden();
    const ready = page.getByRole('textbox', { name: 'Message' });
    await expect(ready).toBeEnabled();
    await ready.fill('Still here.');
    await expect(
      page.getByRole('button', { name: 'Send', exact: true })
    ).toBeEnabled();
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
    await seedE2eSocialSession(page, ALICE);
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

  test('Message on a profile opens the write dock for that peer', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const alice = generateDmDevice();
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    let bobHasDevice = true;
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      if (raw.includes('dataUpdates') && raw.includes('dm_device')) {
        let accountId = BOB;
        try {
          const body = JSON.parse(raw) as {
            variables?: { accountId?: string };
          };
          accountId = body.variables?.accountId?.trim() || BOB;
        } catch {
          accountId = BOB;
        }
        const live =
          accountId !== BOB || bobHasDevice
            ? [
                {
                  path: `${accountId}/dm_device/e2e`,
                  value: JSON.stringify({ device_id: 'e2e', role: null }),
                  accountId,
                  dataId: 'e2e',
                  blockHeight: 1,
                  blockTimestamp: '1',
                  operation: 'set',
                },
              ]
            : [];
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              dataUpdates: live,
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { profileSearch: [], profileKinds: [] } }),
      });
    });
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [],
    });
    await gotoApp(page, '/@bob.testnet');
    await dismissNextDevOverlay(page);
    const message = page.getByRole('button', { name: /^Message\b/ });
    await expect(message).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    bobHasDevice = false;
    await message.click();
    await expect(page).toHaveURL(/\/@bob\.testnet/);
    await expect(
      page.getByRole('textbox', {
        name: 'They need to register a device before they can read this.',
      })
    ).toBeDisabled();
    await expect(page.getByRole('dialog', { name: /Message/ })).toHaveCount(0);
    await still(page, 'profile-message-dock-no-device');
    await stillThemes(page, 'profile-message-dock');
  });

  test('Message on a ready profile writes on the dock and Expand opens the thread', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const alice = generateDmDevice();
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      if (raw.includes('dataUpdates') && raw.includes('dm_device')) {
        let accountId = BOB;
        try {
          const body = JSON.parse(raw) as {
            variables?: { accountId?: string };
          };
          accountId = body.variables?.accountId?.trim() || BOB;
        } catch {
          accountId = BOB;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              dataUpdates: [
                {
                  path: `${accountId}/dm_device/e2e`,
                  value: JSON.stringify({ device_id: 'e2e', role: null }),
                  accountId,
                  dataId: 'e2e',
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
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { profileSearch: [], profileKinds: [] } }),
      });
    });
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [signedRecord(BOB, generateDmDevice())],
    });
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: [], nextCursor: null }),
      });
    });
    await gotoApp(page, '/@bob.testnet');
    await dismissNextDevOverlay(page);
    const message = page.getByRole('button', { name: /^Message\b/ });
    await expect(message).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await message.click();
    await expect(page).toHaveURL(/\/@bob\.testnet/);
    const field = page.getByRole('textbox', { name: 'Message' });
    await expect(field).toBeEnabled({ timeout: E2E_CHROME_TIMEOUT_MS });
    await field.fill('hello from the face');
    await page.getByRole('button', { name: 'Open full composer' }).click();
    await expect(page).toHaveURL(/\/messages\?peer=bob\.testnet/);
    await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue(
      'hello from the face'
    );
    await expect(page.getByRole('dialog', { name: /Message/ })).toHaveCount(0);
  });

  test('searches people, shows unread, retries a failed send, and explains DM v1', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const conversationId = dmConversationId(ALICE, BOB);
    const dave = 'dave.testnet';
    const rich = 'see #gm @bob.testnet $SOCIAL https://onsocial.id/hello';
    const sealed = sealDmMessage({
      id: '55'.repeat(16),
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
      plaintext: rich,
    });
    const wrap = sealed.wraps.find(
      (item) => item.recipientDeviceId === alice.id
    );
    if (!wrap) throw new Error('missing wrap');
    let sendPosts = 0;

    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [signedRecord(BOB, bob)],
    });
    await page.route('**/api/profile/support-balance**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ balanceYocto: '0' }),
      });
    });
    await page.route('**/api/seasons/registry', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ seasons: [] }),
      });
    });
    await page.route('**/api/onapi/data/boost-**', async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{}',
      });
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      const body = route.request().postData() ?? '';
      if (body.includes('profileDiscover')) {
        const hit = body.toLowerCase().includes('dave');
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              profileDiscover: hit
                ? [
                    {
                      accountId: dave,
                      name: 'Dave',
                      bio: null,
                      avatar: null,
                      banner: null,
                      standingCount: 0,
                      standingWithCount: 0,
                      mutualStandingCount: 0,
                      endorsementsReceivedCount: 0,
                      endorsementsGivenCount: 0,
                      firstProfileTimestamp: null,
                      lastProfileBlock: 0,
                      lastProfileTimestamp: 0,
                      lastActivityBlock: 0,
                    },
                  ]
                : [],
            },
          }),
        });
        return;
      }
      const named = body.includes(BOB);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: named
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
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
      const request = route.request();
      if (
        request.method() === 'POST' &&
        request.url().includes('/developer/dm/v1/messages')
      ) {
        sendPosts += 1;
        if (sendPosts === 1) {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'send failed' }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            message: {
              id: '66'.repeat(16),
              createdAt: '2026-06-02T12:00:00.000Z',
              conversationId,
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          messages: [
            {
              id: sealed.id,
              conversationId,
              senderAccountId: BOB,
              recipientAccountId: ALICE,
              senderDeviceId: bob.id,
              createdAt: '2026-06-01T12:00:00.000Z',
              ciphertext: sealed.ciphertext,
              nonce: sealed.nonce,
              signature: sealed.signature,
              signatureDomain: sealed.signatureDomain,
              wrapHashes: sealed.wrapHashes,
              wrap,
              acks: [],
            },
          ],
          nextCursor: null,
        }),
      });
    });

    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    const search = page.getByRole('textbox', {
      name: 'Search messages and people',
    });
    await expect(search).toBeVisible();
    const row = page.getByRole('button', { name: /Ada Lovelace/ });
    await expect(row).toBeVisible();
    await expect(row).toContainText('unread');
    const pip = page
      .locator('.messages-inbox-row')
      .filter({ has: row })
      .locator('.messages-unread-pip');
    await expect(pip).toHaveAttribute('aria-hidden', 'true');
    await expect(pip).not.toHaveAttribute('aria-label');
    await search.fill('zzz');
    await expect(page.getByText('No matches.')).toBeVisible();
    await search.fill('dave');
    const daveRow = page.getByRole('button', { name: /Dave/ });
    await expect(daveRow).toBeVisible();
    await expect(daveRow).toBeDisabled();
    await expect(
      page.locator('.messages-inbox-row').filter({ has: daveRow })
    ).toContainText('Not on messages yet');
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(row).toBeVisible();
    await stillThemes(page, 'inbox-search-unread');

    await row.click();
    await expect(page).toHaveURL(/thread=/);
    const hashtag = page.getByRole('link', { name: '#gm' });
    await expect(hashtag).toBeVisible();
    await expect(
      page.getByRole('link', { name: '@bob.testnet', exact: true })
    ).toBeVisible();
    await expect(page.getByRole('link', { name: '$SOCIAL' })).toBeVisible();
    await expect(
      page.getByRole('link', { name: /onsocial\.id/ })
    ).toBeVisible();
    const decoration = await hashtag.evaluate(
      (element) => getComputedStyle(element).textDecorationLine
    );
    expect(decoration).toContain('underline');

    await page
      .getByRole('textbox', { name: 'Message', exact: true })
      .fill('On my way.');
    const send = page.getByRole('button', { name: 'Send', exact: true });
    await expect(send).toBeEnabled();
    await send.click();
    const retry = page.getByRole('button', { name: "Couldn't send · Retry" });
    await expect(retry).toBeVisible();
    await expect(page.locator('.messages-bubble [role="alert"]')).toHaveCount(
      1
    );
    // The clearance observer reflows the thread on the next frame, so the
    // retry can lose its layout box between visible and the first measure.
    await expect
      .poll(async () => {
        const next = await retry.boundingBox();
        return next != null && next.width >= 24 && next.height >= 24;
      })
      .toBe(true);
    const box = await retry.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(24);
    expect(box!.height).toBeGreaterThanOrEqual(24);
    expect(await retry.getAttribute('tabindex')).not.toBe('-1');
    await stillThemes(page, 'thread-rich-retry');

    const about = page.getByRole('button', { name: 'About private messages' });
    await expect(about).toHaveAttribute('aria-haspopup', 'dialog');
    await about.click();
    const dialog = page.getByRole('dialog', { name: 'Private messages' });
    await expect(dialog).toBeVisible();
    const detail = dialog.locator('.os-info-drawer-detail');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText(/passkey/i);
    await expect(detail).toContainText('12-word');
    await expect(dialog.getByText(/Register this device/)).toBeVisible();
    await expect(dialog.getByText(/recovery code/i)).toHaveCount(0);
    await expect(dialog.getByText(/\bunlock\b/i)).toHaveCount(0);
    await stillThemes(page, 'private-info-drawer');
    await dialog.getByRole('button', { name: 'Got it' }).click();
    await expect(dialog).toBeHidden();

    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect(page.getByText('On my way.')).toBeVisible();
    await expect.poll(() => sendPosts).toBe(2);

    const unreadTimes = Array.from(
      { length: 12 },
      (_, index) => `2026-07-01T12:${String(index).padStart(2, '0')}:00.000Z`
    );
    await page.addInitScript(
      ([account, times]) => {
        localStorage.setItem(
          `onsocial.dm.read-cursor.v1:${account}`,
          JSON.stringify({
            readAt: {},
            peerAt: { 'alice.testnet::zoe.testnet': times },
          })
        );
      },
      [ALICE, unreadTimes] as const
    );
    await page.route(
      '**/api/onapi/developer/dm/v1/messages**',
      async (route) => {
        if (route.request().method() !== 'GET') {
          await route.fallback();
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ messages: [], nextCursor: null }),
        });
      }
    );
    await gotoApp(page, '/@alice.testnet');
    await dismissNextDevOverlay(page);
    const stored = await page.evaluate(() =>
      localStorage.getItem('onsocial.dm.read-cursor.v1:alice.testnet')
    );
    expect(stored ?? 'missing cursor').toContain('zoe.testnet');
    const messages = page.getByRole('button', {
      name: 'Messages, 12 unread',
    });
    await expect(messages).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(messages).toContainText('9+');
    await expect(messages).not.toContainText('12');
    await stillThemes(page, 'portfolio-messages-badge');
  });

  test('keeps the viewer mood until the peer mood loads, then pins a reopened thread to the latest message', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const conversationId = dmConversationId(ALICE, BOB);
    const notes = Array.from({ length: 16 }, (_, index) => {
      const sealed = sealDmMessage({
        id: (index + 20).toString(16).padStart(2, '0').repeat(16),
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
        plaintext:
          index === 15
            ? 'Latest studio note.'
            : `Earlier studio note ${index}.`,
      });
      const wrap = sealed.wraps.find(
        (item) => item.recipientDeviceId === alice.id
      );
      if (!wrap) throw new Error('missing wrap');
      return {
        id: sealed.id,
        conversationId,
        senderAccountId: BOB,
        recipientAccountId: ALICE,
        senderDeviceId: bob.id,
        createdAt: `2026-06-01T12:${String(index).padStart(2, '0')}:00.000Z`,
        ciphertext: sealed.ciphertext,
        nonce: sealed.nonce,
        signature: sealed.signature,
        signatureDomain: sealed.signatureDomain,
        wrapHashes: sealed.wrapHashes,
        wrap,
        acks: [],
      };
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [signedRecord(BOB, bob)],
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: [
              {
                accountId: BOB,
                name: 'Ada Lovelace',
                avatar: null,
                bio: null,
              },
            ],
            profileKinds: [],
          },
        }),
      });
    });
    let releasePeerMood: (() => void) | undefined;
    const peerMoodGate = new Promise<void>((resolve) => {
      releasePeerMood = resolve;
    });
    await page.route('**/api/onapi/data/get-one**', async (route) => {
      if (route.request().url().includes(BOB)) {
        await peerMoodGate;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            deleted: false,
            value: { mood: { id: 'journal' } },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ deleted: false, value: null }),
      });
    });
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: notes, nextCursor: null }),
      });
    });

    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: /Ada Lovelace/ }).click();
    await expect(page.getByText('Latest studio note.')).toBeVisible();
    await expect(page.locator('.os-app-screen[data-mood]')).toBeVisible();
    await expect(
      page.locator('.os-app-screen[data-mood="journal"]')
    ).toHaveCount(0);
    releasePeerMood?.();
    await expect(
      page.locator('.os-app-screen[data-mood="journal"]')
    ).toBeVisible();

    const frost = await page
      .locator('.messages-bubble')
      .first()
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          filter: style.backdropFilter,
          radius: style.borderRadius,
          border: style.borderTopWidth,
          shadow: style.boxShadow,
        };
      });
    expect(frost.filter).toContain('blur(20px)');
    expect(frost.radius).toBe('16.8px');
    expect(frost.border).toBe('0px');
    expect(frost.shadow).toContain('inset');
    const day = page.locator('.messages-day').filter({ visible: true }).first();
    await expect(day).toBeVisible();
    const dayPaint = await day.evaluate((el) => {
      const style = getComputedStyle(el);
      const stuck = document.querySelector('.messages-day-rule.is-stuck');
      return {
        radius: style.borderRadius,
        filter: style.backdropFilter,
        sticky: stuck ? getComputedStyle(stuck).position : '',
        size: style.fontSize,
      };
    });
    expect(dayPaint.radius).toBe('999px');
    expect(dayPaint.filter).toContain('blur(20px)');
    expect(dayPaint.sticky === '' || dayPaint.sticky === 'sticky').toBe(true);
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
    });
    const reduced = await page
      .locator('.messages-bubble')
      .first()
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          filter: style.backdropFilter,
          shadow: style.boxShadow,
        };
      });
    expect(reduced.filter === 'none' || reduced.filter === '').toBe(true);
    expect(reduced.shadow).toContain('inset');

    const latestInView = async () => {
      const latest = page
        .locator('.messages-bubble-text')
        .getByText('Latest studio note.');
      await expect(latest).toBeVisible();
      const box = await latest.boundingBox();
      const viewport = page.viewportSize();
      expect(box).not.toBeNull();
      expect(viewport).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height + 1);
    };
    await latestInView();

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(
      page.getByRole('button', { name: /Ada Lovelace/ })
    ).toBeVisible();
    await page.getByRole('button', { name: /Ada Lovelace/ }).click();
    await expect(page.getByText('Latest studio note.')).toBeVisible();
    await latestInView();
  });

  test('sticks the day pill just below the thread header and keeps it above that day’s first message', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const conversationId = dmConversationId(ALICE, BOB);
    const notes = Array.from({ length: 18 }, (_, index) => {
      const sealed = sealDmMessage({
        id: (index + 40).toString(16).padStart(2, '0').repeat(16),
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
        plaintext:
          index === 17 ? 'Latest studio note.' : `Studio note ${index + 1}.`,
      });
      const wrap = sealed.wraps.find(
        (item) => item.recipientDeviceId === alice.id
      );
      if (!wrap) throw new Error('missing wrap');
      const day = index < 8 ? '2026-06-01' : '2026-06-02';
      return {
        id: sealed.id,
        conversationId,
        senderAccountId: BOB,
        recipientAccountId: ALICE,
        senderDeviceId: bob.id,
        createdAt: `${day}T12:${String(index).padStart(2, '0')}:00.000Z`,
        ciphertext: sealed.ciphertext,
        nonce: sealed.nonce,
        signature: sealed.signature,
        signatureDomain: sealed.signatureDomain,
        wrapHashes: sealed.wrapHashes,
        wrap,
        acks: [],
      };
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [signedRecord(BOB, bob)],
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: [
              {
                accountId: BOB,
                name: 'Ada Lovelace',
                avatar: null,
                bio: null,
              },
            ],
            profileKinds: [],
          },
        }),
      });
    });
    await stubPeerPageMood(page, BOB, 'journal');
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: notes, nextCursor: null }),
      });
    });

    await gotoApp(
      page,
      `/messages?thread=${encodeURIComponent(conversationId)}`
    );
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Latest studio note.')).toBeVisible();
    await expect(
      page.locator('.messages-day').filter({ hasText: /Jun 2/ }).first()
    ).toBeVisible();

    const stuck = await page.evaluate(() => {
      const header = document.querySelector('.os-app-screen-header');
      const pill = [...document.querySelectorAll('.messages-day')].find(
        (el) =>
          (el.textContent ?? '').includes('Jun 2') &&
          getComputedStyle(el.closest('.messages-day-rule') ?? el).opacity !==
            '0'
      );
      const first = [
        ...document.querySelectorAll('.messages-bubble-text'),
      ].find((el) => el.textContent === 'Studio note 9.');
      return {
        headerBottom: header?.getBoundingClientRect().bottom ?? null,
        pillTop: pill?.getBoundingClientRect().top ?? null,
        firstTop: first?.getBoundingClientRect().top ?? null,
      };
    });
    expect(stuck.headerBottom).not.toBeNull();
    expect(stuck.pillTop).not.toBeNull();
    expect(stuck.pillTop!).toBeGreaterThanOrEqual(stuck.headerBottom! - 1);
    expect(stuck.pillTop! - stuck.headerBottom!).toBeLessThan(12);

    await page.evaluate(() => {
      const body = document.querySelector('.os-app-screen-body');
      if (body) body.scrollTop = 0;
    });
    const top = await page.evaluate(() => {
      const pill = [...document.querySelectorAll('.messages-day')].find(
        (el) =>
          (el.textContent ?? '').includes('Jun 1') &&
          getComputedStyle(el.closest('.messages-day-rule') ?? el).opacity !==
            '0'
      );
      const first = [
        ...document.querySelectorAll('.messages-bubble-text'),
      ].find((el) => el.textContent === 'Studio note 1.');
      return {
        pillBottom: pill?.getBoundingClientRect().bottom ?? null,
        firstTop: first?.getBoundingClientRect().top ?? null,
      };
    });
    expect(top.pillBottom).not.toBeNull();
    expect(top.firstTop).not.toBeNull();
    expect(top.pillBottom!).toBeLessThanOrEqual(top.firstTop! + 1);

    await page.evaluate(() => {
      const body = document.querySelector('.os-app-screen-body');
      if (body) body.scrollTop = Math.round(body.scrollHeight / 2);
    });
    const stacked = await page.evaluate(() => {
      const header = document.querySelector('.os-app-screen-header');
      const stick = (header?.getBoundingClientRect().bottom ?? 0) + 12;
      const pills = [...document.querySelectorAll('.messages-day')]
        .filter((el) => {
          const rule = el.closest('.messages-day-rule');
          if (!rule || getComputedStyle(rule).opacity === '0') return false;
          const box = el.getBoundingClientRect();
          return box.bottom > 0 && box.top <= stick + 48;
        })
        .map((el) => {
          const box = el.getBoundingClientRect();
          return {
            text: el.textContent ?? '',
            top: box.top,
            bottom: box.bottom,
          };
        });
      const overlap = pills.some((pill, index) =>
        pills
          .slice(index + 1)
          .some((other) => pill.top < other.bottom && other.top < pill.bottom)
      );
      return {
        labels: pills.map((pill) => pill.text),
        overlap,
      };
    });
    expect(new Set(stacked.labels).size).toBe(stacked.labels.length);
    expect(stacked.overlap).toBe(false);
  });

  test('a new message banners on Home and opens that thread', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const conversationId = dmConversationId(ALICE, BOB);
    const sealed = sealDmMessage({
      id: '55'.repeat(16),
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
      plaintext: 'On my way.',
    });
    const wrap = sealed.wraps.find(
      (item) => item.recipientDeviceId === alice.id
    );
    if (!wrap) throw new Error('missing wrap');
    const incoming: DmMailboxMessage = {
      id: sealed.id,
      conversationId,
      senderAccountId: BOB,
      recipientAccountId: ALICE,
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

    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [signedRecord(BOB, bob)],
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { postsFeed: [], postsCurrent: [] } }),
      });
    });

    let messages: DmMailboxMessage[] = [];
    let listed = 0;
    await page.route(
      '**/api/onapi/developer/dm/v1/messages**',
      async (route) => {
        if (route.request().method() !== 'GET') {
          await route.fulfill({ status: 405, body: '' });
          return;
        }
        if (route.request().url().includes('/messages/wait')) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              changed: messages.length > 0,
              latestId: messages[0]?.id ?? null,
            }),
          });
          return;
        }
        listed += 1;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ messages, nextCursor: null }),
        });
      }
    );

    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await expect.poll(() => listed, { timeout: 15_000 }).toBeGreaterThan(0);
    messages = [incoming];
    const banner = page.getByRole('status').filter({ hasText: 'On my way.' });
    await expect(banner).toBeVisible({ timeout: 15_000 });
    await banner.getByRole('button', { name: /On my way/ }).click();
    await expect(page).toHaveURL(new RegExp(`/messages\\?thread=`));
    await expect(page.getByText('On my way.', { exact: true })).toBeVisible();
    await expect(banner).toHaveCount(0);
  });

  test('a stored account does not flash Connect on Messages', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const alice = generateDmDevice();
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'onsocial.app.wallet.accountId',
        'alice.testnet'
      );
      const seen = { connect: false, access: false };
      (
        window as Window & {
          __dmConnectFlash?: { connect: boolean; access: boolean };
        }
      ).__dmConnectFlash = seen;
      const watch = () => {
        const text = document.body?.innerText ?? '';
        if (text.includes('Connect to read your messages.')) {
          seen.connect = true;
        }
        if (text.includes('Allow access so this device can sign for you.')) {
          seen.access = true;
        }
      };
      const start = () => {
        watch();
        new MutationObserver(watch).observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      };
      if (document.documentElement) start();
      else document.addEventListener('DOMContentLoaded', start);
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, { [ALICE]: [signedRecord(ALICE, alice)] });
    await page.route(
      '**/api/onapi/developer/dm/v1/messages**',
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ messages: [], nextCursor: null }),
        });
      }
    );
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expect(page.getByText('No messages yet.')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    expect(
      await page.evaluate(
        () =>
          (window as Window & { __dmConnectFlash?: { connect: boolean } })
            .__dmConnectFlash?.connect === true
      )
    ).toBe(false);
    expect(
      await page.evaluate(
        () =>
          (
            window as Window & {
              __dmConnectFlash?: { access: boolean };
            }
          ).__dmConnectFlash?.access === true
      )
    ).toBe(false);
  });

  test('a cold thread load paints thread bones, not inbox rows', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    let releaseMailbox: (() => void) | undefined;
    const mailboxGate = new Promise<void>((resolve) => {
      releaseMailbox = resolve;
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [signedRecord(BOB, bob)],
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: [
              {
                accountId: BOB,
                name: 'Ada Lovelace',
                avatar: null,
                bio: null,
              },
            ],
            profileKinds: [],
          },
        }),
      });
    });
    await stubPeerPageMood(page, BOB, 'journal');
    await page.route(
      '**/api/onapi/developer/dm/v1/messages**',
      async (route) => {
        if (route.request().method() !== 'GET') {
          await route.fulfill({ status: 405, body: '' });
          return;
        }
        await mailboxGate;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ messages: [], nextCursor: null }),
        });
      }
    );
    await gotoApp(page, `/messages?peer=${BOB}`);
    await dismissNextDevOverlay(page);
    await expect(page.getByLabel('Loading messages')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(
      page.locator('.messages-thread-subject .os-chrome-subject__handle')
    ).toHaveCount(0);
    await expect(page.locator('.messages-bubble-skel')).toHaveCount(3);
    await expect(page.locator('.messages-inbox-avatar-skel')).toHaveCount(0);
    await expect(page.locator('.standing-list-skeleton')).toHaveCount(0);
    releaseMailbox?.();
    await expect(page.getByText('No messages yet.')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
  });

  test('a cold inbox load keeps search in the header', async ({ page }) => {
    test.setTimeout(60_000);
    const alice = generateDmDevice();
    let releaseMailbox: (() => void) | undefined;
    const mailboxGate = new Promise<void>((resolve) => {
      releaseMailbox = resolve;
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
    });
    await page.route(
      '**/api/onapi/developer/dm/v1/messages**',
      async (route) => {
        if (route.request().method() !== 'GET') {
          await route.fulfill({ status: 405, body: '' });
          return;
        }
        await mailboxGate;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ messages: [], nextCursor: null }),
        });
      }
    );
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expect(page.getByLabel('Loading messages')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(
      page.getByRole('textbox', { name: 'Search messages and people' })
    ).toBeVisible();
    releaseMailbox?.();
    await expect(page.getByText('No messages yet.')).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(
      page.getByRole('textbox', { name: 'Search messages and people' })
    ).toBeVisible();
  });

  test('the person header does not paint a letter before the photo', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    let releaseProfile: (() => void) | undefined;
    const profileGate = new Promise<void>((resolve) => {
      releaseProfile = resolve;
    });
    await page.addInitScript(() => {
      const seen = { letter: false };
      (
        window as Window & { __dmFaceFlash?: { letter: boolean } }
      ).__dmFaceFlash = seen;
      const watch = () => {
        const face = document.querySelector(
          '.messages-thread-subject .profile-avatar'
        );
        if (!face) return;
        if (face.classList.contains('is-shell-loading')) return;
        if (face.querySelector('img')) return;
        const text = face.textContent?.trim() ?? '';
        if (text.length === 1) seen.letter = true;
      };
      const start = () => {
        watch();
        new MutationObserver(watch).observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      };
      if (document.documentElement) start();
      else document.addEventListener('DOMContentLoaded', start);
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [signedRecord(BOB, bob)],
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      await profileGate;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: [
              {
                accountId: BOB,
                name: 'Ada Lovelace',
                avatar: 'https://cdn.example/ada.png',
                bio: null,
              },
            ],
            profileKinds: [],
          },
        }),
      });
    });
    await page.route('https://cdn.example/ada.png', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          'base64'
        ),
      });
    });
    await stubPeerPageMood(page, BOB, 'journal');
    await page.route(
      '**/api/onapi/developer/dm/v1/messages**',
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ messages: [], nextCursor: null }),
        });
      }
    );
    await gotoApp(page, `/messages?peer=${BOB}`);
    await dismissNextDevOverlay(page);
    await expect(
      page.locator('.messages-thread-subject .profile-avatar.is-shell-loading')
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    releaseProfile?.();
    await expect(
      page.locator('.messages-thread-subject .os-chrome-subject__name')
    ).toHaveText('Ada Lovelace', { timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      page.locator('.messages-thread-subject .os-chrome-subject__handle')
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        () =>
          (window as Window & { __dmFaceFlash?: { letter: boolean } })
            .__dmFaceFlash?.letter === true
      )
    ).toBe(false);
  });

  test('thread DM keeps 4,100 characters and blocks send until 4,000', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [signedRecord(BOB, bob)],
    });
    await page.route('**/api/onapi/graph/query', async (route) => {
      const hit = (route.request().postData() ?? '').includes(BOB);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: hit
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
    let sendPosts = 0;
    const mailbox: DmMailboxMessage[] = [];
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
      if (route.request().method() === 'POST') {
        sendPosts += 1;
        const body = route.request().postDataJSON() as { id?: string };
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            message: {
              id: body.id,
              createdAt: '2026-06-01T12:00:00.000Z',
              conversationId: dmConversationId(ALICE, BOB),
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: mailbox, nextCursor: null }),
      });
    });
    await gotoApp(page, `/messages?peer=${encodeURIComponent(BOB)}`);
    await dismissNextDevOverlay(page);
    const field = page.getByRole('textbox', { name: 'Message' });
    await expect(field).toBeEnabled({ timeout: E2E_CHROME_TIMEOUT_MS });
    const over = `${'a'.repeat(4092)}THREADMK`;
    expect(over).toHaveLength(4100);
    await field.click();
    await page.keyboard.insertText(over);
    await expect(field).toHaveValue(over);
    await expect(page.locator('.os-write-dock-char-count')).toHaveText('-100');
    await expect(
      page.getByRole('alert').filter({
        hasText: 'Messages can be at most 4,000 characters.',
      })
    ).toBeVisible();
    const send = page.getByRole('button', { name: 'Send', exact: true });
    await expect(send).toBeVisible();
    await expect(send).toBeDisabled();
    const threadUrl = page.url();
    await field.press('Enter');
    await page.locator('form.os-write-dock').evaluate((form) => {
      (form as HTMLFormElement).requestSubmit();
    });
    expect(sendPosts).toBe(0);
    expect(await readE2eSignerCalls(page)).toEqual([]);
    await expect(page).toHaveURL(threadUrl);
    await expect(field).toHaveValue(over);
    await field.press('Shift+Enter');
    await expect(field).toHaveValue(`${over}\n`);
    await page.reload();
    await dismissNextDevOverlay(page);
    const restored = page.getByRole('textbox', { name: 'Message' });
    await expect(restored).toBeEnabled({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(restored).toHaveValue(`${over}\n`);
    await expect(page.locator('.os-write-dock-char-count')).toHaveText('-101');
    await expect(
      page.getByRole('alert').filter({
        hasText: 'Messages can be at most 4,000 characters.',
      })
    ).toBeVisible();
    const exact = `${'a'.repeat(3991)}EXACT4000`;
    expect(exact).toHaveLength(4000);
    await restored.fill(exact);
    await expect(
      page.getByText('Messages can be at most 4,000 characters.')
    ).toHaveCount(0);
    await expect(page.locator('.os-write-dock-char-count')).toHaveText('0');
    await expect(send).toBeEnabled();
    await send.click();
    await expect(page.locator('.messages-bubble.is-mine')).toContainText(
      'EXACT4000',
      { timeout: 20_000 }
    );
    await expect(restored).toHaveValue('');
    expect(sendPosts).toBe(1);
  });

  test('profile DM keeps 4,100 characters, blocks send, and Expand keeps the draft', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    const alice = generateDmDevice();
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await seedLocalDevice(page, alice);
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      if (raw.includes('dataUpdates') && raw.includes('dm_device')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              dataUpdates: [
                {
                  path: `${BOB}/dm_device/e2e`,
                  value: JSON.stringify({ device_id: 'e2e', role: null }),
                  accountId: BOB,
                  dataId: 'e2e',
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
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { profileSearch: [], profileKinds: [] } }),
      });
    });
    await installRpc(page, {
      [ALICE]: [signedRecord(ALICE, alice)],
      [BOB]: [signedRecord(BOB, generateDmDevice())],
    });
    let sendPosts = 0;
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      if (route.request().url().includes('/developer/dm/v1/acks')) {
        await fulfillDmAck(route);
        return;
      }
      if (route.request().method() === 'POST') sendPosts += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: [], nextCursor: null }),
      });
    });
    await gotoApp(page, '/@bob.testnet');
    await dismissNextDevOverlay(page);
    const message = page.getByRole('button', { name: /^Message\b/ });
    await expect(message).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await message.click();
    const field = page.getByRole('textbox', { name: 'Message' });
    await expect(field).toBeEnabled({ timeout: E2E_CHROME_TIMEOUT_MS });
    const over = `${'b'.repeat(4091)}PROFILEMK`;
    expect(over).toHaveLength(4100);
    await field.click();
    await page.keyboard.insertText(over);
    await expect(field).toHaveValue(over);
    await expect(page.locator('.os-write-dock-char-count')).toHaveText('-100');
    await expect(
      page.getByRole('alert').filter({
        hasText: 'Messages can be at most 4,000 characters.',
      })
    ).toBeVisible();
    const send = page.getByRole('button', { name: 'Send', exact: true });
    await expect(send).toBeVisible();
    await expect(send).toBeDisabled();
    await field.press('Enter');
    expect(sendPosts).toBe(0);
    await expect(page).toHaveURL(/\/@bob\.testnet/);
    await expect(field).toHaveValue(over);
    await page.getByRole('button', { name: 'Open full composer' }).click();
    await expect(page).toHaveURL(/\/messages\?peer=bob\.testnet/);
    const thread = page.getByRole('textbox', { name: 'Message' });
    await expect(thread).toBeEnabled({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(thread).toHaveValue(over);
    await expect(page.locator('.os-write-dock-char-count')).toHaveText('-100');
    await expect(
      page.getByRole('alert').filter({
        hasText: 'Messages can be at most 4,000 characters.',
      })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Send', exact: true })
    ).toBeDisabled();

    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/@bob.testnet');
    await dismissNextDevOverlay(page);
    await page.getByRole('button', { name: /^Message\b/ }).click();
    const phone = page.getByRole('textbox', { name: 'Message' });
    await expect(phone).toBeEnabled({ timeout: E2E_CHROME_TIMEOUT_MS });
    await phone.click();
    await phone.fill('');
    await page.keyboard.insertText(over);
    await expect(phone).toHaveValue(over);
    await expect(page.locator('.os-write-dock-reply')).toBeVisible();
    await expect(
      page.getByRole('alert').filter({
        hasText: 'Messages can be at most 4,000 characters.',
      })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Send', exact: true })
    ).toBeDisabled();
    await phone.press('Enter');
    await expect(phone).toHaveValue(`${over}\n`);
    await expect(page).toHaveURL(/\/@bob\.testnet/);
    expect(sendPosts).toBe(0);
  });
});
