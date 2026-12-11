// Builds one dm_device record with the SDK that ships in this repo.
// The sandbox passes the account id and its ed25519 seed on stdin.

import { ed25519 } from '../../packages/onsocial-sdk/node_modules/@noble/curves/esm/ed25519.js';
import {
  accountPublicKey,
  buildDmDeviceRecord,
  bytesToBase64,
  canonicalAcctMessage,
  dmAcctRecipient,
  dmDeviceStorageBytes,
  generateDmDevice,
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

const device = generateDmDevice();
const nonce = new Uint8Array(32);
crypto.getRandomValues(nonce);
const network = input.network;
const contractId = input.contractId;
const message = canonicalAcctMessage({
  accountId: input.accountId,
  deviceId: device.id,
  ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
  mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
  network,
  contractId,
});
const recipient = dmAcctRecipient(network, contractId);
const signature = signNep413({
  secretKey: secret,
  message,
  nonce,
  recipient,
});
const record = buildDmDeviceRecord({
  accountId: input.accountId,
  network,
  contractId,
  device,
  acct: {
    nonce,
    publicKey: accountPublicKey(ed25519.getPublicKey(secret)),
    signature: bytesToBase64(signature),
  },
});

process.stdout.write(
  JSON.stringify({
    record,
    storageBytes: dmDeviceStorageBytes(input.accountId, record),
    deviceId: record.device_id,
  })
);
