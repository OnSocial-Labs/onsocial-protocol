import { expect, test, type Page, type Route } from '@playwright/test';
import {
  DM_BACKUP_DEVICE_ID,
  accountPublicKey,
  buildDmBackupDeviceRecord,
  buildDmDeviceRecord,
  bytesToBase64,
  canonicalAcctMessage,
  dmAcctRecipient,
  dmDeviceFingerprint,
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

function signedBackup(accountId: string, device: DmDeviceKeys): DmDeviceRecord {
  const nonce = new Uint8Array(32);
  crypto.getRandomValues(nonce);
  const network = 'testnet' as const;
  const contractId = 'core.onsocial.testnet';
  const kdf = { alg: 'argon2id' as const, m: 8, t: 1, p: 1 };
  const message = canonicalAcctMessage({
    accountId,
    deviceId: DM_BACKUP_DEVICE_ID,
    ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
    mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
    network,
    contractId,
    role: 'backup',
    kdf,
  });
  const acct = walletSign(message, nonce, dmAcctRecipient(network, contractId));
  return buildDmBackupDeviceRecord({
    accountId,
    network,
    contractId,
    device,
    kdf,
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

async function still(page: Page, name: string) {
  if (process.env.DM_STILLS !== '1') return;
  const current = page.viewportSize();
  const dir = process.env.DM_STILLS_DIR;
  for (const width of [390, 1280]) {
    await page.setViewportSize({
      width,
      height: width === 390 ? 844 : 900,
    });
    await page.waitForTimeout(400);
    await page.screenshot({
      path: dir
        ? `${dir}/${name}-${width}.png`
        : test.info().outputPath(`${name}-${width}.png`),
      animations: 'disabled',
    });
  }
  if (current) await page.setViewportSize(current);
}

test.describe('DM v1 backup restore and QR transfer', () => {
  test('offers restore and rejects the wrong recovery words', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const other = generateDmDevice();
    const backupKeys = generateDmDevice();
    const records = [
      signedDevice(ALICE, other),
      signedBackup(ALICE, backupKeys),
    ];
    expect(
      dmDeviceFingerprint({
        accountId: ALICE,
        deviceId: records[1]!.device_id,
        ed25519: records[1]!.ed25519,
        mlKem1024: records[1]!.ml_kem1024,
      })
    ).toHaveLength(64);

    await page.setViewportSize({ width: 1280, height: 900 });
    await seedE2eMockSigner(page, ALICE, { succeed: true });
    await seedE2eSocialSession(page, ALICE);
    await seedGatewayJwt(page, ALICE);
    await installRpc(page, records);
    await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          messages: [],
          nextCursor: null,
          blob: null,
          grants: [],
        }),
      });
    });
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Restore history')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Enter recovery words' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Receive on this device' })
    ).toBeVisible();
    await still(page, 'restore-choice');

    await page.getByRole('button', { name: 'Enter recovery words' }).click();
    await page
      .getByLabel('12 words')
      .fill('nope nope nope nope nope nope nope nope nope nope nope nope');
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByText('Wrong words.', { exact: true })).toBeVisible();
    await still(page, 'wrong-words');
  });

  test('shows backup setup and a five-minute QR code', async ({ page }) => {
    test.setTimeout(120_000);
    const local = generateDmDevice();
    const record = signedDevice(ALICE, local);
    await page.setViewportSize({ width: 390, height: 844 });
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
    await gotoApp(page, '/messages');
    await dismissNextDevOverlay(page);
    await expect(
      page.getByText('No messages yet.', { exact: true })
    ).toBeVisible();
    await page.getByRole('button', { name: /^You, @/ }).click();
    await page
      .getByRole('button', { name: /Account[\s\S]*Profile, log out/ })
      .click();
    await page.getByRole('button', { name: /^Devices/ }).click();
    const devices = page.getByRole('dialog', { name: 'Devices' });
    await expect(devices.getByText('Backup & Restore')).toBeVisible();
    await expect(
      devices.getByRole('button', { name: /Set up backup/ })
    ).toBeVisible();
    await expect(
      devices.getByRole('button', { name: /Transfer history via QR/ })
    ).toBeVisible();
    await still(page, 'backup-section');
    await devices.getByRole('button', { name: /Set up backup/ }).click();
    const setup = page.getByRole('dialog', { name: 'Set up backup' });
    await expect(
      setup.getByRole('button', { name: 'Use recovery words' })
    ).toBeVisible();
    await expect(setup.locator('.messages-backup-title')).toHaveCount(0);
    await still(page, 'backup-setup');
    await setup.getByRole('button', { name: 'Back', exact: true }).click();
    await devices
      .getByRole('button', { name: /Receive on this device/ })
      .click();
    const receive = page.getByRole('dialog', {
      name: 'Receive on this device',
    });
    await expect(
      receive.getByRole('img', { name: 'History transfer QR' })
    ).toBeVisible();
    await expect(receive.getByText(/Expires in/)).toBeVisible();
    await still(page, 'qr-receive');
    await receive.getByRole('button', { name: 'Back', exact: true }).click();
    await devices
      .getByRole('button', { name: /Transfer history via QR/ })
      .click();
    const transfer = page.getByRole('dialog', {
      name: 'Transfer history via QR',
    });
    await expect(transfer.getByLabel('Transfer camera')).toBeVisible();
    await expect(transfer.getByLabel('Paste a transfer code')).toBeVisible();
    await still(page, 'qr-transfer');
  });
});
