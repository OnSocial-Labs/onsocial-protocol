// Builds one dm_device record with the SDK that ships in this repo.
// The sandbox passes the account id and its ed25519 seed on stdin.

import { ed25519 } from '../../packages/onsocial-sdk/node_modules/@noble/curves/esm/ed25519.js';
import {
  DM_BACKUP_KDF,
  accountPublicKey,
  buildDmBackupDeviceRecord,
  buildDmDeviceRecord,
  buildDmPqCompanion,
  bytesToBase64,
  canonicalAcctMessage,
  dmAcctRecipient,
  dmDeviceStorageBytes,
  dmPqCompanionStorageBytes,
  generateDmDevice,
  generateDmPqDevice,
  generateMlDsa65Keypair,
  mldsaSha256Hex,
  nep413Hash,
  signMlDsa65,
  signNep413,
} from '../../packages/onsocial-sdk/dist/index.js';

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
const raw = Buffer.from(String(input.seedHex ?? ''), 'hex');
const secret = raw.length === 64 ? raw.subarray(0, 32) : raw;
if (secret.length !== 32) {
  throw new Error('account seed must be 32 bytes');
}

const pq = input.pq === true;
const device = pq ? generateDmPqDevice() : generateDmDevice();
const walletPq =
  pq && input.ed25519Wallet !== true ? generateMlDsa65Keypair() : null;
const mldsaSha256 =
  pq && device.mldsaPublicKey ? mldsaSha256Hex(device.mldsaPublicKey) : undefined;
const nonce = new Uint8Array(32);
crypto.getRandomValues(nonce);
const network = input.network;
const contractId = input.contractId;
const backup = input.backup === true;
const callbackUrl =
  typeof input.callbackUrl === 'string' && input.callbackUrl.length > 0
    ? input.callbackUrl
    : undefined;
const deviceId = backup ? 'backup' : device.id;
const message = canonicalAcctMessage({
  accountId: input.accountId,
  deviceId,
  ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
  mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
  network,
  contractId,
  ...(backup ? { role: 'backup', kdf: DM_BACKUP_KDF } : {}),
  ...(mldsaSha256 ? { mldsaSha256 } : {}),
});
const recipient = dmAcctRecipient(network, contractId);
const signature = walletPq
  ? signMlDsa65(
      nep413Hash(message, nonce, recipient, callbackUrl),
      walletPq.secretKey
    )
  : signNep413({
      secretKey: secret,
      message,
      nonce,
      recipient,
      callbackUrl,
    });
const acct = {
  nonce,
  publicKey: walletPq
    ? accountPublicKey(walletPq.publicKey)
    : accountPublicKey(ed25519.getPublicKey(secret)),
  signature: bytesToBase64(signature),
};
const record = backup
  ? buildDmBackupDeviceRecord({
      accountId: input.accountId,
      network,
      contractId,
      device,
      kdf: DM_BACKUP_KDF,
      acct,
      callbackUrl,
    })
  : buildDmDeviceRecord({
      accountId: input.accountId,
      network,
      contractId,
      device,
      ...(mldsaSha256 ? { mldsaSha256 } : {}),
      acct,
      callbackUrl,
    });
const companion =
  pq && device.mldsaPublicKey
    ? buildDmPqCompanion(record.device_id, device.mldsaPublicKey)
    : null;
const storageBytes =
  dmDeviceStorageBytes(input.accountId, record) +
  (companion ? dmPqCompanionStorageBytes(input.accountId, companion) : 0);

process.stdout.write(
  JSON.stringify({
    record,
    ...(companion ? { companion } : {}),
    storageBytes,
    deviceId: record.device_id,
    valueBytes: Buffer.byteLength(JSON.stringify(record)),
  })
);
