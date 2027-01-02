import { expect, test, type Page, type Route } from '@playwright/test';
import {
  DM_BACKUP_DEVICE_ID,
  accountPublicKey,
  backupDeviceFromRoot,
  buildDmBackupDeviceRecord,
  buildDmDeviceRecord,
  bytesToBase64,
  canonicalAcctMessage,
  dmAcctRecipient,
  dmDeviceFingerprint,
  generateDmDevice,
  signNep413,
  wrapBackupRoot,
  type DmDeviceKeys,
  type DmDeviceRecord,
} from '../../onsocial-sdk/dist/modules/dm/index.js';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import {
  E2E_MOCK_SIGNER_SUCCESS_KEY,
  readE2eSignerCalls,
  seedE2eMockSigner,
} from './helpers/e2e-mock-signer';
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

const RESTORE_ROOT = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
const RESTORE_PRF = Uint8Array.from({ length: 32 }, (_, index) => 40 + index);
const RESTORE_OTHER_PRF = Uint8Array.from(
  { length: 32 },
  (_, index) => 80 + index
);
const RESTORE_CREDENTIAL_ID = 'AQIDBA';
const FAKE_RESTORE_LEAK = 'FAKE_RESTORE_LEAK_xyz';
const REGISTER_COPY = "This device didn't register.";
const CANCELLED_COPY =
  "Passkey unlock didn't finish. Try again or enter recovery words.";
const UNAVAILABLE_COPY =
  "This passkey isn't available. Enter recovery words or choose Receive on this device.";
const GENERIC_COPY = "That passkey didn't restore.";
const MISMATCH_COPY = "This passkey doesn't match your backup.";

type RestoreBlob = {
  credentialId: string;
  seq: number;
  nonce: string;
  ciphertext: string;
} | null;

type PasskeyMode =
  | 'ok'
  | 'not-allowed'
  | 'abort'
  | 'null'
  | 'no-prf'
  | 'not-supported'
  | 'leak';

type RestoreHarness = {
  backupReads: () => number;
  passkeyGets: () => Promise<number>;
};

function restoreRecords(): DmDeviceRecord[] {
  return [
    signedDevice(ALICE, generateDmDevice()),
    signedBackup(ALICE, backupDeviceFromRoot(RESTORE_ROOT)),
  ];
}

function wrappedRestoreBlob(prf: Uint8Array): RestoreBlob {
  const blob = wrapBackupRoot({ root: RESTORE_ROOT, prfOut: prf });
  return {
    credentialId: RESTORE_CREDENTIAL_ID,
    seq: 1,
    nonce: blob.nonce,
    ciphertext: blob.ciphertext,
  };
}

async function walkthroughStill(page: Page, name: string) {
  const dir = process.env.E2E_WALKTHROUGH_DIR;
  if (!dir) return;
  const current = page.viewportSize();
  for (const width of [390, 1280]) {
    await page.setViewportSize({
      width,
      height: width === 390 ? 844 : 900,
    });
    await page.waitForTimeout(400);
    await page.screenshot({
      path: `${dir}/${name}-${width}.png`,
      animations: 'disabled',
    });
  }
  if (current) await page.setViewportSize(current);
}

async function installPasskeyMock(
  page: Page,
  mode: PasskeyMode,
  prf: number[]
) {
  await page.addInitScript(
    ([nextMode, prfBytes]) => {
      const bag = window as Window & {
        __e2ePasskeyGets?: number;
        __e2ePasskeyMode?: string;
      };
      bag.__e2ePasskeyGets = 0;
      bag.__e2ePasskeyMode = nextMode;
      const credentials = navigator.credentials;
      if (!credentials) return;
      credentials.get = (async () => {
        bag.__e2ePasskeyGets = (bag.__e2ePasskeyGets ?? 0) + 1;
        const current = bag.__e2ePasskeyMode ?? nextMode;
        if (current === 'not-allowed') {
          throw new DOMException(
            'The operation either timed out or was not allowed.',
            'NotAllowedError'
          );
        }
        if (current === 'abort') {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (current === 'not-supported') {
          throw new DOMException('Not supported', 'NotSupportedError');
        }
        if (current === 'null') return null;
        if (current === 'leak') {
          const error = new Error(
            'FAKE_RESTORE_LEAK_xyz stack at restorePasskey'
          );
          error.stack = 'Error: FAKE_RESTORE_LEAK_xyz\n    at restorePasskey';
          throw error;
        }
        const rawId = Uint8Array.from([1, 2, 3, 4, 5, 6]).buffer;
        if (current === 'no-prf') {
          return {
            rawId,
            getClientExtensionResults: () => ({}),
          };
        }
        const first = Uint8Array.from(prfBytes).buffer;
        return {
          rawId,
          getClientExtensionResults: () => ({
            prf: { results: { first } },
          }),
        };
      }) as typeof credentials.get;
    },
    [mode, prf] as const
  );
}

async function openRestoreHistory(
  page: Page,
  opts: {
    blob?: RestoreBlob;
    backupStatus?: number;
    backupBody?: unknown;
    passkey?: PasskeyMode;
    succeed?: boolean;
  } = {}
): Promise<RestoreHarness> {
  let backupReads = 0;
  const records = restoreRecords();
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedE2eMockSigner(page, ALICE, { succeed: opts.succeed === true });
  await seedE2eSocialSession(page, ALICE);
  await seedGatewayJwt(page, ALICE);
  await installPasskeyMock(page, opts.passkey ?? 'ok', Array.from(RESTORE_PRF));
  await installRpc(page, records);
  await page.route('**/api/onapi/data/platform-allowance**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        current_allowance: 0,
        first_write_ns: 1,
        config: { onboarding_bytes: 6000 },
      }),
    });
  });
  await page.route('**/api/onapi/developer/dm/v1/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/backup')) {
      backupReads += 1;
      if (opts.backupStatus && opts.backupStatus !== 200) {
        await route.fulfill({
          status: opts.backupStatus,
          contentType: 'application/json',
          body: JSON.stringify(
            opts.backupBody ?? {
              error: `${FAKE_RESTORE_LEAK} stack at gateway`,
            }
          ),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          blob:
            opts.blob === undefined
              ? wrappedRestoreBlob(RESTORE_PRF)
              : opts.blob,
        }),
      });
      return;
    }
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
  await expect(restorePanel(page).getByRole('alert')).toHaveCount(0);
  return {
    backupReads: () => backupReads,
    passkeyGets: () =>
      page.evaluate(
        () =>
          (window as Window & { __e2ePasskeyGets?: number }).__e2ePasskeyGets ??
          0
      ),
  };
}

function restorePanel(page: Page) {
  return page.locator('.messages-backup').filter({
    has: page.getByText('Restore history', { exact: true }),
  });
}

async function expectRestoreAlert(page: Page, copy: string, retry: boolean) {
  await expect(page).toHaveURL(/\/messages/);
  await expect(page.getByText('Restore history')).toBeVisible();
  const panel = restorePanel(page);
  await expect(panel.getByRole('alert')).toHaveCount(1);
  await expect(panel.getByRole('alert')).toContainText(copy);
  await expect(page.getByText(FAKE_RESTORE_LEAK)).toHaveCount(0);
  await expect(page.getByText('restorePasskey')).toHaveCount(0);
  const tryAgain = panel.getByRole('button', { name: 'Try again' });
  if (retry) await expect(tryAgain).toBeVisible();
  else await expect(tryAgain).toHaveCount(0);
}

async function waitForChoiceIdle(page: Page, name: string) {
  await expect(page.getByRole('button', { name })).toBeVisible();
}

test.describe('DM restore history errors', () => {
  test('shows Start fresh registration failure and retries register', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openRestoreHistory(page);
    await page.getByRole('button', { name: 'Start fresh' }).click();
    await waitForChoiceIdle(page, 'Start fresh');
    await walkthroughStill(page, 'after-start-fresh');
    await expectRestoreAlert(page, REGISTER_COPY, true);
    const writes = (await readE2eSignerCalls(page)).length;
    expect(writes).toBeGreaterThan(0);
    await page.waitForTimeout(1200);
    expect((await readE2eSignerCalls(page)).length).toBe(writes);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expectRestoreAlert(page, REGISTER_COPY, true);
    expect((await readE2eSignerCalls(page)).length).toBe(writes + 1);
  });

  test('shows Receive registration failure and retries receive', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openRestoreHistory(page);
    await page.getByRole('button', { name: 'Receive on this device' }).click();
    await waitForChoiceIdle(page, 'Receive on this device');
    await expect(
      page.getByRole('dialog', { name: 'Receive on this device' })
    ).toHaveCount(0);
    await walkthroughStill(page, 'after-receive');
    await expectRestoreAlert(page, REGISTER_COPY, true);
    const writes = (await readE2eSignerCalls(page)).length;
    expect(writes).toBeGreaterThan(0);
    await page.waitForTimeout(1200);
    expect((await readE2eSignerCalls(page)).length).toBe(writes);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expectRestoreAlert(page, REGISTER_COPY, true);
    expect((await readE2eSignerCalls(page)).length).toBe(writes + 1);
  });

  test('retries Receive successfully after a registration failure', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openRestoreHistory(page);
    await page.getByRole('button', { name: 'Receive on this device' }).click();
    await expectRestoreAlert(page, REGISTER_COPY, true);
    await page.evaluate((key) => {
      window.localStorage.setItem(key, '1');
    }, E2E_MOCK_SIGNER_SUCCESS_KEY);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Receive on this device' })
    ).toBeVisible();
    await expect(
      page.getByRole('img', { name: 'History transfer QR' })
    ).toBeVisible();
    await expect(page.getByText(REGISTER_COPY)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(
      0
    );
  });

  test('shows passkey registration failure and retries the whole passkey flow', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const harness = await openRestoreHistory(page, { passkey: 'ok' });
    await expect(
      page.getByRole('button', { name: 'Unlock with passkey' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Unlock with passkey' }).click();
    await waitForChoiceIdle(page, 'Unlock with passkey');
    await walkthroughStill(page, 'after-passkey-registration');
    await expectRestoreAlert(page, REGISTER_COPY, true);
    const writes = (await readE2eSignerCalls(page)).length;
    const reads = harness.backupReads();
    const gets = await harness.passkeyGets();
    expect(writes).toBeGreaterThan(0);
    expect(reads).toBeGreaterThan(0);
    expect(gets).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expectRestoreAlert(page, REGISTER_COPY, true);
    expect((await readE2eSignerCalls(page)).length).toBe(writes + 1);
    expect(harness.backupReads()).toBe(reads + 1);
    expect(await harness.passkeyGets()).toBe(gets + 1);
  });

  for (const mode of ['not-allowed', 'abort', 'null'] as const) {
    test(`shows cancelled passkey copy for ${mode} and retries restore`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const harness = await openRestoreHistory(page, { passkey: mode });
      await page.getByRole('button', { name: 'Unlock with passkey' }).click();
      await waitForChoiceIdle(page, 'Unlock with passkey');
      if (mode === 'not-allowed') {
        await walkthroughStill(page, 'after-passkey-cancelled');
      }
      await expectRestoreAlert(page, CANCELLED_COPY, true);
      expect((await readE2eSignerCalls(page)).length).toBe(0);
      const reads = harness.backupReads();
      const gets = await harness.passkeyGets();
      await page.getByRole('button', { name: 'Try again' }).click();
      await expectRestoreAlert(page, CANCELLED_COPY, true);
      expect(harness.backupReads()).toBe(reads + 1);
      expect(await harness.passkeyGets()).toBe(gets + 1);
      expect((await readE2eSignerCalls(page)).length).toBe(0);
    });
  }

  test('shows unavailable copy without Try again when passkey is not supported', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const harness = await openRestoreHistory(page, {
      passkey: 'not-supported',
    });
    await page.getByRole('button', { name: 'Unlock with passkey' }).click();
    await waitForChoiceIdle(page, 'Unlock with passkey');
    await walkthroughStill(page, 'after-passkey-unavailable');
    await expectRestoreAlert(page, UNAVAILABLE_COPY, false);
    expect((await readE2eSignerCalls(page)).length).toBe(0);
    const reads = harness.backupReads();
    await page.waitForTimeout(1200);
    expect(harness.backupReads()).toBe(reads);
  });

  test('shows unavailable copy without Try again when the credential has no PRF', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openRestoreHistory(page, { passkey: 'no-prf' });
    await page.getByRole('button', { name: 'Unlock with passkey' }).click();
    await waitForChoiceIdle(page, 'Unlock with passkey');
    await expectRestoreAlert(page, UNAVAILABLE_COPY, false);
    expect((await readE2eSignerCalls(page)).length).toBe(0);
  });

  test('shows unavailable copy without Try again when no passkey backup is stored', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const harness = await openRestoreHistory(page, { blob: null });
    await page.getByRole('button', { name: 'Unlock with passkey' }).click();
    await waitForChoiceIdle(page, 'Unlock with passkey');
    await expectRestoreAlert(page, UNAVAILABLE_COPY, false);
    expect(await harness.passkeyGets()).toBe(0);
    expect((await readE2eSignerCalls(page)).length).toBe(0);
  });

  test('shows generic copy when the backup read fails and hides leaked text', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const harness = await openRestoreHistory(page, { backupStatus: 500 });
    await page.getByRole('button', { name: 'Unlock with passkey' }).click();
    await waitForChoiceIdle(page, 'Unlock with passkey');
    await walkthroughStill(page, 'after-passkey-generic');
    await expectRestoreAlert(page, GENERIC_COPY, true);
    const reads = harness.backupReads();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expectRestoreAlert(page, GENERIC_COPY, true);
    expect(harness.backupReads()).toBe(reads + 1);
  });

  test('shows generic copy when the passkey blob is malformed', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openRestoreHistory(page, {
      blob: {
        credentialId: RESTORE_CREDENTIAL_ID,
        seq: 1,
        nonce: '@@@',
        ciphertext: '@@@',
      },
    });
    await page.getByRole('button', { name: 'Unlock with passkey' }).click();
    await waitForChoiceIdle(page, 'Unlock with passkey');
    await expectRestoreAlert(page, GENERIC_COPY, true);
  });

  test('shows generic copy when the passkey request throws a leaked message', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openRestoreHistory(page, { passkey: 'leak' });
    await page.getByRole('button', { name: 'Unlock with passkey' }).click();
    await waitForChoiceIdle(page, 'Unlock with passkey');
    await expectRestoreAlert(page, GENERIC_COPY, true);
  });

  test('shows mismatch copy when the passkey does not match the backup', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const harness = await openRestoreHistory(page, {
      blob: wrappedRestoreBlob(RESTORE_OTHER_PRF),
      passkey: 'ok',
    });
    await page.getByRole('button', { name: 'Unlock with passkey' }).click();
    await waitForChoiceIdle(page, 'Unlock with passkey');
    await walkthroughStill(page, 'after-passkey-mismatch');
    await expectRestoreAlert(page, MISMATCH_COPY, true);
    expect((await readE2eSignerCalls(page)).length).toBe(0);
    const gets = await harness.passkeyGets();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expectRestoreAlert(page, MISMATCH_COPY, true);
    expect(await harness.passkeyGets()).toBe(gets + 1);
    expect((await readE2eSignerCalls(page)).length).toBe(0);
  });

  test('shows only the latest restore failure when switching choices', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openRestoreHistory(page, { passkey: 'not-allowed' });
    await page.getByRole('button', { name: 'Start fresh' }).click();
    await expectRestoreAlert(page, REGISTER_COPY, true);
    await page.getByRole('button', { name: 'Unlock with passkey' }).click();
    await expectRestoreAlert(page, CANCELLED_COPY, true);
    await expect(page.getByText(REGISTER_COPY)).toHaveCount(0);
    const gets = await page.evaluate(
      () =>
        (window as Window & { __e2ePasskeyGets?: number }).__e2ePasskeyGets ?? 0
    );
    await page.getByRole('button', { name: 'Try again' }).click();
    await expectRestoreAlert(page, CANCELLED_COPY, true);
    expect(
      await page.evaluate(
        () =>
          (window as Window & { __e2ePasskeyGets?: number }).__e2ePasskeyGets ??
          0
      )
    ).toBe(gets + 1);
  });

  test('keeps keyboard focus after Try again fails', async ({ page }) => {
    test.setTimeout(120_000);
    await openRestoreHistory(page);
    await page.getByRole('button', { name: 'Start fresh' }).click();
    await expectRestoreAlert(page, REGISTER_COPY, true);
    const tryAgain = page.getByRole('button', { name: 'Try again' });
    await tryAgain.focus();
    await expect(tryAgain).toBeFocused();
    await page.keyboard.press('Enter');
    await expectRestoreAlert(page, REGISTER_COPY, true);
    await expect(page.locator('body')).not.toBeFocused();
    await expect(
      restorePanel(page).locator('.messages-backup-title')
    ).toBeFocused();
    await walkthroughStill(page, 'after-try-again-focus');
  });
});
