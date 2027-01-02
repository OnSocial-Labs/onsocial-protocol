import { expect, test, type Page, type Route } from '@playwright/test';
import {
  accountPublicKey,
  buildDmDeviceRecord,
  bytesToBase64,
  canonicalAcctMessage,
  dmAcctRecipient,
  generateDmDevice,
  signNep413,
  type DmDeviceKeys,
  type DmDeviceRecord,
} from '../../onsocial-sdk/dist/modules/dm/index.js';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import {
  e2eAccessKeyPermission,
  seedE2eSocialSession,
} from './helpers/e2e-social-session';

const ALICE = 'alice.testnet';
const DECODER_MARK = 'dontInvert';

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

function signedDevice(accountId: string, device: DmDeviceKeys): DmDeviceRecord {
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

function gatewayJwt(accountId: string): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'none', typ: 'JWT' })
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      accountId,
      exp: Math.floor(Date.now() / 1000) + 60 * 60,
    })
  ).toString('base64url');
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

function installRpc(page: Page, records: DmDeviceRecord[]) {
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
    ) as { key?: string };
    let value: unknown = null;
    if (params.method_name === 'get_storage_balance') {
      value = { balance: '0' };
    } else if (params.method_name === 'list_keys') {
      value = records.map((record) => ({
        key: `${record.acct_sig.account_id}/dm_device/${record.device_id}`,
        block_height: '1',
        value: record,
      }));
    } else if (params.method_name === 'get_one') {
      const deviceId = String(args.key ?? '').replace(/^dm_device\//, '');
      const record = records.find((item) => item.device_id === deviceId);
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

async function decoderRequested(page: Page, urls: string[]): Promise<boolean> {
  for (const url of urls) {
    if (!url.includes('/_next/static/') || !url.endsWith('.js')) continue;
    const response = await page.request.get(url);
    if (!response.ok()) continue;
    const body = await response.text();
    if (body.includes(DECODER_MARK)) return true;
  }
  return false;
}

async function seedMessagesSession(page: Page) {
  const local = generateDmDevice();
  const record = signedDevice(ALICE, local);
  await seedE2eMockSigner(page, ALICE, { succeed: true });
  await seedE2eSocialSession(page, ALICE);
  await seedGatewayJwt(page, ALICE);
  await page.addInitScript(
    (row) => {
      window.localStorage.setItem(
        `onsocial.dm.device.${row.accountId}`,
        JSON.stringify(row)
      );
    },
    {
      accountId: ALICE,
      id: local.id,
      ed25519PublicKey: bytesToBase64(local.ed25519PublicKey),
      ed25519SecretKey: bytesToBase64(local.ed25519SecretKey),
      mlKemPublicKey: bytesToBase64(local.mlKemPublicKey),
      mlKemSecretKey: bytesToBase64(local.mlKemSecretKey),
    }
  );
  await installRpc(page, [record]);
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
      body: JSON.stringify({ messages: [], nextCursor: null, blob: null }),
    });
  });
}

async function openTransferScan(page: Page) {
  await page.getByRole('button', { name: /^You, @/ }).click();
  await page
    .getByRole('button', { name: /Account[\s\S]*Profile, log out/ })
    .click();
  await page.getByRole('button', { name: /^Devices/ }).click();
  const devices = page.getByRole('dialog', { name: 'Devices' });
  await expect(
    devices.getByRole('button', { name: /Transfer history via QR/ })
  ).toBeVisible();
  await devices.getByRole('button', { name: /Transfer history via QR/ }).click();
  return page.getByRole('dialog', { name: 'Transfer history via QR' });
}

test.describe('DM transfer QR decoder chunk', () => {
  test('loads the decoder only when the scan step opens', async ({ page }) => {
    test.setTimeout(120_000);
    const requested: string[] = [];
    page.on('request', (request) => {
      requested.push(request.url());
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await seedMessagesSession(page);
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expect(
      page.getByText('No messages yet.', { exact: true })
    ).toBeVisible();
    expect(await decoderRequested(page, requested)).toBe(false);

    const afterLoad = requested.length;
    const transfer = await openTransferScan(page);
    await expect(transfer.getByLabel('Transfer camera')).toBeVisible();
    await expect(transfer.getByLabel('Paste a transfer code')).toBeVisible();
    await expect
      .poll(async () => decoderRequested(page, requested.slice(afterLoad)))
      .toBe(true);

    const walkthrough = process.env.E2E_WALKTHROUGH_DIR;
    if (walkthrough) {
      for (const width of [390, 1280]) {
        await page.setViewportSize({
          width,
          height: width === 390 ? 844 : 900,
        });
        await expect(transfer.getByLabel('Transfer camera')).toBeVisible();
        await expect(
          transfer.getByLabel('Paste a transfer code')
        ).toBeVisible();
        await expect(
          transfer.getByText('Paste a transfer code', { exact: true })
        ).toBeVisible();
        await page.waitForTimeout(400);
        await page.screenshot({
          path: `${walkthrough}/messages-scan-step-${width}.png`,
          animations: 'disabled',
        });
      }
    }
  });
});
